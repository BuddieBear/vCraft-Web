// Production journal and lot-coverage rules (#69, #70, #71, #77).
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { batchImageParts } from "../../../frontend/src/data/batch-media.js";
import { batchTracePath } from "../../../frontend/src/site-paths.js";
import { privateBatchDirectory, uploadDirectory } from "../../src/config/media-storage.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { coveredLot, evidenceImage } from "../lot-fixtures.js";

assertIsolatedTestDatabase();
process.env.JWT_SECRET ??= randomBytes(48).toString("base64url");
const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/database/prisma.js");
const { createBatch, createBatchLog } = await import("../../src/services/traceability.service.js");

const suffix = randomUUID().slice(0, 8);
let server, base, artisan, workshopId;

before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + server.address().port;
    artisan = await account("ARTISAN");
    workshopId = (await prisma.artisanProfile.create({ data: {
        userId: artisan.id, workshopName: "Xưởng luật lô " + suffix, verificationStatus: "APPROVED",
        address: "Nha Xá, Ninh Bình", latitude: "20.6", longitude: "105.9", galleryImages: [],
    } })).id;
});
after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
});

async function account(role) {
    const user = await prisma.user.create({ data: {
        role, email: `lot-${randomUUID()}@example.test`, fullName: "Luật lô " + role, passwordHash: "disabled",
    } });
    const jti = randomUUID();
    await prisma.authSession.create({ data: { userId: user.id, jti, expiresAt: new Date(Date.now() + 3600_000) } });
    const token = jwt.sign({}, process.env.JWT_SECRET, {
        algorithm: "HS256", subject: user.id, jwtid: jti, issuer: "vcraft", audience: "vcraft-api", expiresIn: "1h",
    });
    return { id: user.id, token };
}

async function call(path, { token = artisan.token, body, method = body === undefined ? "GET" : "POST" } = {}) {
    const response = await fetch(base + "/api" + path, {
        method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { ...(token && { Authorization: "Bearer " + token }), ...(body !== undefined && { "Content-Type": "application/json" }) },
    });
    const text = await response.text();
    return { status: response.status, type: response.headers.get("content-type"), json: response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null };
}

function expect(result, status, code) {
    assert.equal(result.status, status, JSON.stringify(result.json?.error));
    if (code) assert.equal(result.json.error.code, code);
    return result.json?.error ?? result.json?.data;
}

const daysAgo = count => vietnamToday(new Date(Date.now() - count * 86_400_000));
const steps = ["Dệt lụa", "Nhuộm màu", "Hoàn thiện"];
const newProduct = (name, stockQuantity = 10) => prisma.product.create({ data: {
    artisanId: workshopId, name: `${name} ${suffix}`, slug: "lot-" + randomUUID(), price: "100", pricingMode: "FIXED",
    saleUnit: "PIECE", stockQuantity, isPublished: true, mediaUrls: [], productionSteps: steps,
} });
const newLot = async (product, extra = {}) => expect(await call("/traceability/batches", {
    body: { productId: product.id, batchCode: "LR-" + randomUUID().slice(0, 13), totalQuantity: 6, ...extra },
}), 201);
const addLog = (lot, stepOrder, loggedOn, evidenceImageUrls) => call(`/traceability/batches/${lot.id}/logs`, {
    body: { stepOrder, stageTitle: steps[stepOrder - 1], description: "Đã làm", ...(loggedOn && { loggedOn }), ...(evidenceImageUrls && { evidenceImageUrls }) },
});
const complete = lot => call(`/traceability/batches/${lot.id}/complete`, { method: "POST" });
const lotStatus = async lot => (await prisma.productBatch.findUniqueOrThrow({ where: { id: lot.id } })).status;
const imageFile = url => join(privateBatchDirectory(batchImageParts(url).batchId), batchImageParts(url).filename);

test("#70 completing a lot needs one of its own evidence images still on disk", async () => {
    const product = await newProduct("Lụa ảnh");
    const lot = await newLot(product);
    const other = await newLot(product);
    for (const step of [1, 2, 3]) expect(await addLog(lot, step), 201);
    const refused = async () => {
        const error = expect(await complete(lot), 409, "EVIDENCE_IMAGE_REQUIRED");
        assert.match(error.message, /ảnh minh chứng/);
        assert.equal(await lotStatus(lot), "IN_PROGRESS");
    };
    await refused();
    const [first] = await prisma.batchLog.findMany({ where: { batchId: lot.id }, orderBy: { stepOrder: "asc" } });
    const setImages = evidenceImageUrls => prisma.batchLog.update({ where: { id: first.id }, data: { evidenceImageUrls } });

    const broken = await evidenceImage(lot.id);
    await setImages([broken]);
    await unlink(imageFile(broken));
    await refused();
    await setImages([await evidenceImage(other.id)]);
    await refused();

    // Images attached before lots had private folders still count.
    const legacy = randomUUID() + ".webp";
    await setImages(["/uploads/" + legacy]);
    await refused();
    await mkdir(uploadDirectory, { recursive: true });
    await writeFile(join(uploadDirectory, legacy), "legacy");
    expect(await complete(lot), 200);
    assert.equal(await lotStatus(lot), "COMPLETED");

    const timeline = expect(await call(`/traceability/batches/${lot.batchCode}/timeline`, { token: null }), 200);
    const [shown] = timeline.logs[0].evidenceImageUrls;
    assert.ok(shown.endsWith(legacy));
    assert.ok((await (await fetch(base + batchTracePath(lot.batchCode))).text()).includes(shown));
});

test("#71 start date ≤ stages in order, correctable while the lot is in progress", async () => {
    const product = await newProduct("Lụa ngày");
    const body = { productId: product.id, batchCode: "LR-F-" + suffix, totalQuantity: 1, startedAt: daysAgo(-1) };
    assert.equal(expect(await call("/traceability/batches", { body }), 400, "INVALID_START_DATE").fields[0].name, "startedAt");
    assert.equal((await newLot(product)).startedAt.slice(0, 10), daysAgo(0));

    const lot = await newLot(product, { startedAt: daysAgo(10) });
    assert.equal(lot.startedAt.slice(0, 10), daysAgo(10));
    assert.equal(vietnamToday(new Date(lot.createdAt)), daysAgo(0));
    assert.equal(expect(await addLog(lot, 1, daysAgo(11)), 409, "LOG_BEFORE_START").fields[0].name, "loggedOn");
    expect(await addLog(lot, 1, daysAgo(10), [await evidenceImage(lot.id)]), 201);
    expect(await addLog(lot, 2, daysAgo(11)), 409, "LOG_BEFORE_START");
    const middle = expect(await addLog(lot, 2, daysAgo(8)), 201);
    expect(await addLog(lot, 3, daysAgo(9)), 409, "LOG_DATE_ORDER");
    expect(await addLog(lot, 3, daysAgo(5)), 201);

    let revision = middle.revision;
    const editMiddle = loggedOn => call(`/traceability/batches/${lot.id}/logs/${middle.id}`, {
        method: "PUT", body: { stageTitle: steps[1], description: "Sửa ngày", loggedOn, expectedRevision: revision, evidenceImageUrls: [] },
    });
    expect(await editMiddle(daysAgo(11)), 409, "LOG_BEFORE_START");
    expect(await editMiddle(daysAgo(4)), 409, "LOG_DATE_ORDER");
    revision = expect(await editMiddle(daysAgo(10)), 200).revision;
    expect(await editMiddle(daysAgo(5)), 200);

    const setStart = startedAt => call(`/traceability/batches/${lot.id}/start-date`, { method: "PATCH", body: { startedAt } });
    assert.equal(expect(await setStart(daysAgo(9)), 409, "LOG_DATE_ORDER").fields[0].name, "startedAt");
    expect(await setStart(daysAgo(-1)), 400, "INVALID_START_DATE");
    expect(await setStart(daysAgo(12)), 200);

    // A lot from before this rule: its journal is older than the recorded start.
    await prisma.productBatch.update({ where: { id: lot.id }, data: { startedAt: new Date(daysAgo(0)) } });
    assert.match(expect(await complete(lot), 409, "LOG_BEFORE_START").message, /sửa ngày bắt đầu/);
    expect(await setStart(daysAgo(10)), 200);
    expect(await complete(lot), 200);
    expect(await setStart(daysAgo(10)), 404);

    const timeline = expect(await call(`/traceability/batches/${lot.batchCode}/timeline`, { token: null }), 200);
    assert.equal(timeline.startedAt.slice(0, 10), daysAgo(10));
    const page = await (await fetch(base + batchTracePath(lot.batchCode))).text();
    assert.match(page, /Bắt đầu sản xuất:/);
    assert.match(page, /khai bổ sung sau ngày làm/);
});

test("#71 the production day follows Vietnam time around midnight", async t => {
    const product = await newProduct("Lụa nửa đêm");
    const lot = extra => createBatch(artisan.id, { productId: product.id, batchCode: "LR-T-" + randomUUID().slice(0, 13), totalQuantity: 1, ...extra });
    const day = batch => batch.startedAt.toISOString().slice(0, 10);
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2032-01-01T16:30:00Z") }); // 23:30 ngày 01/01
    await assert.rejects(lot({ startedAt: "2032-01-02" }), { code: "INVALID_START_DATE" });
    assert.equal(day(await lot()), "2032-01-01");
    t.mock.timers.setTime(Date.parse("2032-01-01T17:30:00Z")); // 00:30 ngày 02/01
    assert.equal(day(await lot()), "2032-01-02");
    const next = await lot({ startedAt: "2032-01-02" });
    const stage = { stepOrder: 1, stageTitle: steps[0], description: "Đã làm" };
    await assert.rejects(createBatchLog(artisan.id, next.id, { ...stage, loggedOn: "2032-01-01" }), { code: "LOG_BEFORE_START" });
    await createBatchLog(artisan.id, next.id, { ...stage, loggedOn: "2032-01-02" });
});

test("#77 an empty lot's QR works and exposes no order data; cancelled and unknown lots are not public", async () => {
    const lot = await newLot(await newProduct("Lụa QR"));
    const read = code => call(`/traceability/batches/${code}/timeline`, { token: null });
    const qr = code => call(`/traceability/batches/${code}/qr`, { token: null });
    const timeline = expect(await read(lot.batchCode), 200);
    assert.deepEqual(timeline.logs, []);
    assert.ok(timeline.landingUrl.endsWith("/batch/" + lot.batchCode));
    assert.doesNotMatch(JSON.stringify(timeline), /buyer|order|recipient|shipping|assignment|email|phone/i);
    assert.match((await qr(lot.batchCode)).type, /image\/png/);
    expect(await call(`/traceability/batches/${lot.id}/cancel`, { body: {} }), 200);
    for (const code of [lot.batchCode, "LR-KHONG-CO"]) {
        expect(await read(code), 404, "NOT_FOUND");
        expect(await qr(code), 404, "NOT_FOUND");
    }
});

const listed = async () => (await call(`/products?artisanId=${workshopId}&inStock=true&limit=50`, { token: null })).json.data.map(row => row.id);
const buyable = async product => (await call("/products/" + product.slug, { token: null })).json.data.buyableQuantity;
const put = (buyer, product, quantity) => call("/retail/cart/" + product.id, { token: buyer.token, method: "PUT", body: { quantity } });
const checkout = (buyer, lines) => call("/retail/checkout", { token: buyer.token, body: {
    recipientName: "Khách kiểm thử", recipientPhone: "0912345678", paymentMethod: "COD",
    shippingAddress: "Làng lụa Nha Xá, phường Duy Tân, Ninh Bình",
    confirmedItems: lines.map(([product, quantity]) => ({ productId: product.id, saleUnit: "PIECE", quantity, unitPrice: "100" })),
} });
const cancel = (buyer, order) => call(`/retail/orders/${order.id}/status`, { token: buyer.token, method: "PATCH", body: { status: "CANCELLED" } });
const stockOf = async product => (await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockQuantity;

test("#69 only stock covered by completed lots can be bought, and cancelling returns it once", async () => {
    const product = await newProduct("Lụa phủ");
    const buyer = await account("BUYER");
    assert.equal(await buyable(product), 0);
    assert.ok(!(await listed()).includes(product.id));
    assert.match(expect(await put(buyer, product, 1), 409, "INSUFFICIENT_STOCK").message, /chưa mở bán/);

    // A cart line saved before the rule: explained, refused at checkout, removable.
    await prisma.cartItem.create({ data: { userId: buyer.id, productId: product.id, quantity: 1 } });
    const [line] = expect(await call("/retail/cart", { token: buyer.token }), 200);
    assert.equal(line.product.unavailableReason, "NO_JOURNAL");
    expect(await checkout(buyer, [[product, 1]]), 409);
    expect(await put(buyer, product, 0), 200);

    await newLot(product); // still in progress: covers nothing
    assert.equal(await buyable(product), 0);
    await coveredLot(prisma, product.id, 6);
    assert.equal(await buyable(product), 6);
    assert.ok((await listed()).includes(product.id));
    const mine = expect(await call("/products/mine?limit=50"), 200).find(row => row.id === product.id);
    assert.deepEqual([mine.stockQuantity, mine.coveredQuantity], [10, 6]);
    assert.match(expect(await put(buyer, product, 7), 409, "INSUFFICIENT_STOCK").message, /chỉ còn 6/);
    expect(await put(buyer, product, 6), 200);
    const order = expect(await checkout(buyer, [[product, 6]]), 201);
    assert.deepEqual([await stockOf(product), await buyable(product)], [4, 0]);
    expect(await cancel(buyer, order), 200);
    expect(await cancel(buyer, order), 409);
    assert.deepEqual([await stockOf(product), await buyable(product)], [10, 6]);
});

test("#69 a checkout that cannot cover every line writes nothing", async () => {
    const [kept, lost] = [await newProduct("Lụa giữ"), await newProduct("Lụa mất lô")];
    const buyer = await account("BUYER");
    await coveredLot(prisma, kept.id, 2);
    const lot = await coveredLot(prisma, lost.id, 2);
    expect(await put(buyer, kept, 2), 200);
    expect(await put(buyer, lost, 2), 200);
    await prisma.productBatch.update({ where: { id: lot.id }, data: { totalQuantity: 1 } });
    expect(await checkout(buyer, [[kept, 2], [lost, 2]]), 409);
    assert.deepEqual([await stockOf(kept), await stockOf(lost)], [10, 10]);
    assert.equal(await prisma.retailOrder.count({ where: { buyerId: buyer.id } }), 0);
    assert.equal(await prisma.retailItemLot.count({ where: { batch: { productId: kept.id } } }), 0);
});

test("#69 two buyers racing for the last covered unit: exactly one gets it", async () => {
    const product = await newProduct("Lụa cuối", 5);
    const lot = await coveredLot(prisma, product.id, 1);
    const buyers = [await account("BUYER"), await account("BUYER")];
    for (const buyer of buyers) expect(await put(buyer, product, 1), 200);
    // Hold both real checkout transactions at entry so they overlap.
    const transaction = prisma.$transaction;
    const gate = Promise.withResolvers();
    let entered = 0;
    prisma.$transaction = (work, options) => options?.isolationLevel !== "Serializable"
        ? transaction.call(prisma, work, options)
        : transaction.call(prisma, async tx => {
            await tx.$queryRaw`SELECT 1`;
            if (++entered === 2) gate.resolve();
            const timer = setTimeout(() => gate.reject(new Error("Concurrent checkout timed out")), 3000);
            try { await gate.promise; } finally { clearTimeout(timer); }
            return work(tx);
        }, options);
    let results;
    try {
        results = await Promise.all(buyers.map(buyer => checkout(buyer, [[product, 1]])));
    } finally {
        prisma.$transaction = transaction;
    }
    assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
    assert.equal(await stockOf(product), 4);
    assert.equal(await prisma.retailItemLot.count({ where: { batchId: lot.id } }), 1);
    const loser = buyers[results.findIndex(result => result.status === 409)];
    assert.match(expect(await checkout(loser, [[product, 1]]), 409).message, /chưa có nhật ký|chưa mở bán|thay đổi/i);
});
