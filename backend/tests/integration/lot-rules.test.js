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
process.env.PAYMENT_PROVIDER = "mock";
process.env.MOCK_PAYMENT_SECRET = randomBytes(48).toString("hex");
const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/database/prisma.js");
const { createBatch, createBatchLog } = await import("../../src/services/traceability.service.js");
const { signMockEvent } = await import("../../src/services/mock-payment.js");
const { expireMockPayments } = await import("../../src/services/payment.service.js");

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

async function call(path, { token = artisan.token, body, headers, method = body === undefined ? "GET" : "POST" } = {}) {
    const response = await fetch(base + "/api" + path, {
        method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { ...headers, ...(token && { Authorization: "Bearer " + token }), ...(body !== undefined && { "Content-Type": "application/json" }) },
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
    const stranger = await account("ARTISAN");
    await prisma.artisanProfile.create({ data: {
        userId: stranger.id, workshopName: "Xưởng khác " + suffix, verificationStatus: "APPROVED",
        address: "Nha Xá, Ninh Bình", latitude: "20.6", longitude: "105.9", galleryImages: [],
    } });
    expect(await call(`/traceability/batches/${lot.id}/start-date`, { method: "PATCH", token: stranger.token, body: { startedAt: daysAgo(12) } }), 404);
    assert.equal((await prisma.productBatch.findUniqueOrThrow({ where: { id: lot.id } })).startedAt.toISOString().slice(0, 10), daysAgo(10));
    expect(await setStart(daysAgo(12)), 200);

    // A lot from before this rule: its journal is older than the recorded start.
    await prisma.productBatch.update({ where: { id: lot.id }, data: { startedAt: new Date(daysAgo(0)) } });
    assert.match(expect(await complete(lot), 409, "LOG_BEFORE_START").message, /sửa ngày bắt đầu/);
    // The contradictory date is left out of the public page but stays stored.
    const stale = await (await fetch(base + batchTracePath(lot.batchCode))).text();
    assert.doesNotMatch(stale, /Bắt đầu sản xuất:/);
    assert.match(stale, /Lập lô trên hệ thống: /);
    assert.equal(expect(await call(`/traceability/batches/${lot.batchCode}/timeline`, { token: null }), 200).startedAt.slice(0, 10), daysAgo(0));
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
const checkout = (buyer, lines, paymentMethod = "COD") => call("/retail/checkout", { token: buyer.token, body: {
    recipientName: "Khách kiểm thử", recipientPhone: "0912345678", paymentMethod,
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

test("a lot hidden by the admin stops being sold, keeps its orders and comes back when unhidden", async () => {
    const product = await newProduct("Lụa bị ẩn");
    const [buyer, admin] = [await account("BUYER"), await account("ADMIN")];
    const lot = await coveredLot(prisma, product.id, 6);
    expect(await put(buyer, product, 2), 200);
    const order = expect(await checkout(buyer, [[product, 2]]), 201);
    expect(await put(buyer, product, 4), 200);

    const setHidden = async isHidden => expect(await call(`/admin/batches/${lot.id}/visibility`, {
        token: admin.token, method: "PATCH", body: { isHidden, reason: "Ảnh minh chứng sai lô" },
    }), 200);
    await setHidden(true);
    assert.equal(await buyable(product), 0);
    assert.ok(!(await listed()).includes(product.id));
    const [line] = expect(await call("/retail/cart", { token: buyer.token }), 200);
    assert.equal(line.product.unavailableReason, "NO_JOURNAL");
    expect(await checkout(buyer, [[product, 4]]), 409);
    expect(await put(buyer, product, 5), 409, "INSUFFICIENT_STOCK");
    expect(await call(`/traceability/batches/${lot.batchCode}/timeline`, { token: null }), 404, "NOT_FOUND");
    const mine = expect(await call("/products/mine?limit=50"), 200).find(row => row.id === product.id);
    assert.deepEqual([mine.coveredQuantity, mine.hasHiddenLot], [0, true]);
    const [kept] = expect(await call("/retail/orders", { token: buyer.token }), 200);
    assert.deepEqual(kept.items[0].lots, [{ quantity: 2, batch: { batchCode: lot.batchCode, isHidden: true } }]);

    // Cancelling an order that holds units of a hidden lot returns the stock; nothing goes negative.
    expect(await cancel(buyer, order), 200);
    assert.deepEqual([await stockOf(product), await buyable(product)], [10, 0]);

    await setHidden(false);
    assert.equal(await buyable(product), 6);
    assert.ok((await listed()).includes(product.id));
});

const hide = async (admin, lot, isHidden = true) => expect(await call(`/admin/batches/${lot.id}/visibility`, {
    token: admin.token, method: "PATCH", body: { isHidden, reason: "Ảnh minh chứng sai lô" },
}), 200);

test("units of a hidden lot cannot be sold again through a second lot", async () => {
    const [product, other] = [await newProduct("Lụa bán lại"), await newProduct("Lụa cùng giỏ")];
    const [buyer, admin] = [await account("BUYER"), await account("ADMIN")];
    const hidden = await coveredLot(prisma, product.id, 10);
    await coveredLot(prisma, other.id, 1);
    expect(await put(buyer, product, 1), 200);
    expect(await put(buyer, other, 1), 200);
    await hide(admin, hidden);
    await coveredLot(prisma, product.id, 10);

    const refused = async () => {
        assert.equal(await buyable(product), 0);
        assert.ok(!(await listed()).includes(product.id));
        expect(await put(buyer, product, 2), 409, "INSUFFICIENT_STOCK");
        const [line] = expect(await call("/retail/cart", { token: buyer.token }), 200);
        assert.equal(line.product.unavailableReason, "NO_JOURNAL");
        expect(await checkout(buyer, [[product, 1], [other, 1]]), 409, "INSUFFICIENT_STOCK");
        expect(await call("/retail/checkout", { token: buyer.token, body: {
            recipientName: "Khách kiểm thử", recipientPhone: "0912345678", paymentMethod: "COD",
            shippingAddress: "Làng lụa Nha Xá, phường Duy Tân, Ninh Bình", partialSelection: true,
            confirmedItems: [{ productId: product.id, saleUnit: "PIECE", quantity: 1, unitPrice: "100" }],
        } }), 409, "INSUFFICIENT_STOCK");
        assert.deepEqual([await stockOf(product), await stockOf(other)], [10, 10]);
        assert.equal(await prisma.retailOrder.count({ where: { buyerId: buyer.id } }), 0);
    };
    await refused();
    let row = await ownRow(product);
    assert.deepEqual([row.coveredQuantity, row.hiddenQuantity, row.recordingQuantity, row.hasHiddenLot], [0, 10, 0, true]);

    await hide(admin, hidden, false);
    assert.equal(await buyable(product), 10);
    await hide(admin, hidden);
    await refused();

    await prisma.product.update({ where: { id: product.id }, data: { stockQuantity: 20 } });
    assert.equal(await buyable(product), 10);
    assert.ok((await listed()).includes(product.id));
    row = await ownRow(product);
    assert.deepEqual([row.coveredQuantity, row.hiddenQuantity, row.recordingQuantity], [10, 10, 0]);
    // A cart line above the limit is stopped inside the checkout transaction, not only on the cart.
    const line = { userId_productId: { userId: buyer.id, productId: product.id } };
    await prisma.cartItem.update({ where: line, data: { quantity: 11 } });
    assert.match(expect(await checkout(buyer, [[product, 11], [other, 1]]), 409, "INSUFFICIENT_STOCK").message, /chỉ còn 10/);
    expect(await put(buyer, product, 10), 200);
    expect(await checkout(buyer, [[product, 10], [other, 1]]), 201);
    assert.deepEqual([await stockOf(product), await buyable(product)], [10, 0]);
    assert.equal(await prisma.retailItemLot.count({ where: { batchId: hidden.id } }), 0);
});

test("hidden lots hold back their remaining units whatever their status, except cancelled ones", async () => {
    const admin = await account("ADMIN");
    const product = await newProduct("Lụa lô ẩn dở");
    await coveredLot(prisma, product.id, 4, { status: "IN_PROGRESS", completedAt: null, isHidden: true });
    await coveredLot(prisma, product.id, 5, { status: "CANCELLED", completedAt: null, isHidden: true });
    await coveredLot(prisma, product.id, 10);
    assert.equal(await buyable(product), 6);
    const row = await ownRow(product);
    assert.deepEqual([row.coveredQuantity, row.hiddenQuantity, row.recordingQuantity], [6, 4, 0]);

    const sold = await newProduct("Lụa lô ẩn bán dở");
    const buyer = await account("BUYER");
    const first = await coveredLot(prisma, sold.id, 6);
    expect(await put(buyer, sold, 4), 200);
    expect(await checkout(buyer, [[sold, 4]]), 201);
    await hide(admin, first);
    await coveredLot(prisma, sold.id, 10);
    // 6 on the shelf, 2 of the hidden lot unsold: 4 may be sold.
    assert.equal(await buyable(sold), 4);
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

// Holds both real serializable transactions at entry, so their snapshots overlap.
async function overlapping(requests) {
    const transaction = prisma.$transaction;
    const gate = Promise.withResolvers();
    let entered = 0;
    prisma.$transaction = (work, options) => options?.isolationLevel !== "Serializable"
        ? transaction.call(prisma, work, options)
        : transaction.call(prisma, async tx => {
            await tx.$queryRaw`SELECT 1`;
            if (++entered === requests.length) gate.resolve();
            const timer = setTimeout(() => gate.reject(new Error("Concurrent requests timed out")), 3000);
            try { await gate.promise; } finally { clearTimeout(timer); }
            return work(tx);
        }, options);
    try {
        return await Promise.all(requests.map(send => send()));
    } finally {
        prisma.$transaction = transaction;
    }
}

test("#69 two buyers racing for the last covered unit: exactly one gets it", async () => {
    const product = await newProduct("Lụa cuối", 5);
    const lot = await coveredLot(prisma, product.id, 1);
    const buyers = [await account("BUYER"), await account("BUYER")];
    for (const buyer of buyers) expect(await put(buyer, product, 1), 200);
    const results = await overlapping(buyers.map(buyer => () => checkout(buyer, [[product, 1]])));
    assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
    assert.equal(await stockOf(product), 4);
    assert.equal(await prisma.retailItemLot.count({ where: { batchId: lot.id } }), 1);
    const loser = buyers[results.findIndex(result => result.status === 409)];
    assert.match(expect(await checkout(loser, [[product, 1]]), 409).message, /chưa có nhật ký|chưa mở bán|thay đổi/i);
});

const reason = "Đính chính sau khi kiểm kê lại tại xưởng";
const ownRow = async product => expect(await call("/products/mine?limit=100"), 200).find(row => row.id === product.id);

async function wholesaleAssignment() {
    const buyer = await account("BUYER");
    const quote = await prisma.quotationRequest.create({ data: {
        buyerId: buyer.id, title: "Đơn sỉ " + randomUUID().slice(0, 8), specifications: "Lụa", targetQuantity: 3,
        deadline: new Date("2035-01-01"), status: "IN_PRODUCTION",
    } });
    const bid = await prisma.bid.create({ data: {
        quotationRequestId: quote.id, artisanId: workshopId, proposedPrice: "100", proposedCompletionDays: 10, status: "ACCEPTED",
    } });
    const assignment = await prisma.orderAssignment.create({ data: {
        quotationRequestId: quote.id, artisanId: workshopId, bidId: bid.id, allocatedQuantity: 3, agreedPrice: "100", status: "IN_PRODUCTION",
    } });
    return { quoteId: quote.id, orderAssignmentId: assignment.id };
}

test("#69 wholesale, unfinished and cancelled lots cover nothing, and open lots are reported apart", async () => {
    const product = await newProduct("Lụa ngoài phủ");
    const { quoteId, orderAssignmentId } = await wholesaleAssignment();
    const assigned = await coveredLot(prisma, product.id, 3, { orderAssignmentId, startedAt: new Date("2030-01-01") });
    await coveredLot(prisma, product.id, 2, { orderAssignmentId, status: "IN_PROGRESS", completedAt: null });
    await newLot(product);
    const gone = await coveredLot(prisma, product.id, 4);
    expect(await call(`/traceability/batches/${gone.id}/cancel`, { body: { reason } }), 200);
    assert.equal(await buyable(product), 0);
    let row = await ownRow(product);
    assert.deepEqual([row.stockQuantity, row.coveredQuantity, row.recordingQuantity], [10, 0, 6]);
    await coveredLot(prisma, product.id, 7);
    assert.equal(await buyable(product), 7);
    row = await ownRow(product);
    // Only 3 units are not covered yet, however many the open lot holds.
    assert.deepEqual([row.coveredQuantity, row.recordingQuantity], [7, 3]);

    // #71: the board needs the earliest stage date to decide whether to show the start date.
    const admin = await account("ADMIN");
    const quotes = expect(await call("/wholesale/admin/quotes?status=ALL&limit=50", { token: admin.token }), 200);
    const shown = quotes.find(quote => quote.id === quoteId).assignments[0].batches.find(batch => batch.id === assigned.id);
    assert.equal(shown.logs.length, 1);
    assert.ok(Date.parse(shown.logs[0].loggedAt) < Date.parse(shown.startedAt));
});

const startDate = lot => call(`/traceability/batches/${lot.id}/start-date`, { method: "PATCH", body: { startedAt: daysAgo(3) } });
const editLog = (lot, log) => call(`/traceability/batches/${lot.id}/logs/${log.id}`, {
    method: "PUT", body: { stageTitle: "Viết lại", description: "Viết lại", expectedRevision: log.revision, evidenceImageUrls: [] },
});
const setQuantity = (lot, totalQuantity) => call(`/traceability/batches/${lot.id}`, { method: "PATCH", body: { totalQuantity, reason } });
const cancelLot = lot => call(`/traceability/batches/${lot.id}/cancel`, { body: { reason } });
const storedLot = lot => prisma.productBatch.findUniqueOrThrow({ where: { id: lot.id }, include: { logs: { orderBy: { stepOrder: "asc" } } } });
const refusedHidden = async (...requests) => {
    for (const send of requests) assert.match(expect(await send(), 409, "BATCH_HIDDEN").message, /Ban quản lý để được hiển thị lại/);
};

test("a workshop cannot alter or cancel a hidden lot, but can still add stages and complete it", async () => {
    const admin = await account("ADMIN");
    const product = await newProduct("Lụa ẩn khóa");
    const lot = await newLot(product);
    const first = expect(await addLog(lot, 1, undefined, [await evidenceImage(lot.id)]), 201);
    await hide(admin, lot);
    const before = await storedLot(lot);
    await refusedHidden(() => startDate(lot), () => editLog(lot, first), () => setQuantity(lot, 3), () => cancelLot(lot));
    assert.deepEqual(await storedLot(lot), before);

    expect(await addLog(lot, 2), 201);
    expect(await addLog(lot, 3), 201);
    expect(await complete(lot), 200);
    const done = await storedLot(lot);
    assert.deepEqual([done.status, done.isHidden, done.hiddenReason], ["COMPLETED", true, before.hiddenReason]);
    assert.deepEqual([done.startedAt, done.totalQuantity, done.logs[0]], [before.startedAt, before.totalQuantity, before.logs[0]]);
    expect(await call(`/traceability/batches/${lot.batchCode}/timeline`, { token: null }), 404, "NOT_FOUND");
    await refusedHidden(() => setQuantity(lot, 3), () => cancelLot(lot));
    assert.deepEqual(await storedLot(lot), done);

    await hide(admin, lot, false);
    expect(await setQuantity(lot, 3), 200);
    expect(await cancelLot(lot), 200);
});

test("a hidden wholesale lot cannot be cancelled by the workshop and does not block the board", async () => {
    const admin = await account("ADMIN");
    const product = await newProduct("Lụa sỉ ẩn");
    const { quoteId, orderAssignmentId } = await wholesaleAssignment();
    const lot = await coveredLot(prisma, product.id, 3, { orderAssignmentId, status: "IN_PROGRESS", completedAt: null });
    await hide(admin, lot);
    await refusedHidden(() => cancelLot(lot));
    assert.equal(await lotStatus(lot), "IN_PROGRESS");
    // Once workshops are assigned the board's only intervention is a follow-up, for a suspended one.
    const suspend = isSuspended => prisma.artisanProfile.update({ where: { id: workshopId }, data: { isSuspended } });
    await suspend(true);
    try {
        const { revision } = await prisma.quotationRequest.findUniqueOrThrow({ where: { id: quoteId } });
        expect(await call(`/wholesale/admin/quotes/${quoteId}/intervention`, {
            token: admin.token, body: { expectedVersion: revision, action: "FOLLOW_UP", reason },
        }), 200);
    } finally {
        await suspend(false);
    }
});

// The board's hide is still uncommitted when the workshop's change arrives: the change must wait
// for the row and then see the flag.
for (const [name, change] of [["start date", startDate], ["cancellation", cancelLot]]) {
    test(`a ${name} change racing a hide never goes through`, async () => {
        const lot = await newLot(await newProduct("Lụa đua ẩn"));
        const locked = Promise.withResolvers(), release = Promise.withResolvers();
        const hiding = prisma.$transaction(async tx => {
            await tx.productBatch.update({ where: { id: lot.id }, data: { isHidden: true } });
            locked.resolve();
            await release.promise;
        });
        await locked.promise;
        const changing = change(lot);
        await new Promise(resolve => setTimeout(resolve, 300));
        release.resolve();
        await hiding;
        const result = await changing;
        assert.equal(result.status, 409, JSON.stringify(result.json?.error));
        const after = await storedLot(lot);
        assert.deepEqual([after.status, after.startedAt.toISOString().slice(0, 10)], ["IN_PROGRESS", daysAgo(0)]);
    });
}

test("#69 a unique piece needs a journal and returns to sale exactly once", async () => {
    const product = await newProduct("Lụa độc bản", 1);
    await prisma.product.update({ where: { id: product.id }, data: { isUniquePiece: true } });
    const buyer = await account("BUYER");
    assert.equal(await buyable(product), 0);
    expect(await put(buyer, product, 1), 409, "INSUFFICIENT_STOCK");
    await coveredLot(prisma, product.id, 1);
    expect(await put(buyer, product, 1), 200);
    const order = expect(await checkout(buyer, [[product, 1]]), 201);
    assert.deepEqual([await stockOf(product), await buyable(product)], [0, 0]);
    expect(await cancel(buyer, order), 200);
    expect(await cancel(buyer, order), 409);
    assert.deepEqual([await stockOf(product), await buyable(product)], [1, 1]);
});

test("#69 workshop cancel, board cancel, payment expiry and refund each return stock and coverage once", async () => {
    const product = await newProduct("Lụa hoàn");
    const lot = await coveredLot(prisma, product.id, 6);
    const [buyer, admin] = [await account("BUYER"), await account("ADMIN")];
    const state = async () => [await stockOf(product), await buyable(product), await prisma.retailItemLot.count({ where: { batchId: lot.id } })];
    const held = [4, 0, 1], returned = [10, 6, 0];
    const place = async method => {
        expect(await put(buyer, product, 6), 200);
        const order = expect(await checkout(buyer, [[product, 6]], method), 201);
        assert.deepEqual(await state(), held);
        return order;
    };
    const setStatus = (path, who) => call(path + "/status", { token: who.token, method: "PATCH", body: { status: "CANCELLED" } });
    const ipn = body => call("/payments/mock/ipn", { token: null, body, headers: { "x-mock-signature": signMockEvent(body, process.env.MOCK_PAYMENT_SECRET) } });

    let order = await place();
    const part = `/retail/orders/${order.id}/workshops/${workshopId}`;
    expect(await setStatus(part, artisan), 200);
    expect(await setStatus(part, artisan), 409);
    expect(await setStatus(`/retail/orders/${order.id}`, admin), 409);
    assert.deepEqual(await state(), returned);

    order = await place();
    expect(await setStatus(`/retail/orders/${order.id}`, admin), 200);
    expect(await setStatus(`/retail/orders/${order.id}`, admin), 409);
    expect(await setStatus(`/retail/orders/${order.id}/workshops/${workshopId}`, artisan), 409);
    assert.deepEqual(await state(), returned);

    const event = placed => ({ reference: placed.paymentAttempt.reference, orderId: placed.id, amount: "600", currency: "VND", status: "PAID", transactionId: randomUUID() });
    order = await place("VNPAY");
    await prisma.retailPaymentAttempt.update({ where: { reference: order.paymentAttempt.reference }, data: { expiresAt: new Date(Date.now() - 60_000) } });
    await expireMockPayments();
    await expireMockPayments();
    // Before any callback: the sweeper alone returned the stock, since a late IPN also expires the attempt.
    assert.deepEqual(await state(), returned);
    expect(await ipn(event(order)), 409);
    expect(await setStatus(`/retail/orders/${order.id}`, admin), 409);
    assert.deepEqual(await state(), returned);

    order = await place("VNPAY");
    const paid = event(order);
    expect(await ipn(paid), 200);
    const refund = { ...paid, status: "REFUNDED", transactionId: randomUUID(), refundReference: randomUUID(), artisanId: workshopId };
    expect(await ipn(refund), 200);
    expect(await ipn(refund), 200);
    expect(await setStatus(`/retail/orders/${order.id}`, admin), 409);
    assert.deepEqual(await state(), returned);
});

// The lot change takes its snapshot first, but reads only after the checkout committed: the
// stale snapshot shows nothing allocated, so only serializability stops an oversell.
async function saleFirst(change, sale) {
    const transaction = prisma.$transaction;
    const snapshot = Promise.withResolvers(), sold = Promise.withResolvers();
    let entered = 0;
    prisma.$transaction = (work, options) => options?.isolationLevel !== "Serializable"
        ? transaction.call(prisma, work, options)
        : transaction.call(prisma, async tx => {
            if (++entered === 1) {
                await tx.$queryRaw`SELECT 1`;
                snapshot.resolve();
                await sold.promise;
            }
            return work(tx);
        }, options);
    try {
        const changing = change();
        await snapshot.promise;
        const order = await sale();
        sold.resolve();
        return [order, await changing];
    } finally {
        prisma.$transaction = transaction;
    }
}

for (const change of ["reduce", "cancel"]) {
    test(`#69 a checkout racing a lot ${change}: no oversell and no partial order`, async () => {
        for (const saleWins of [false, true]) {
            const [kept, contested] = [await newProduct("Lụa đua giữ"), await newProduct("Lụa đua")];
            const buyer = await account("BUYER");
            const other = await coveredLot(prisma, kept.id, 1);
            const lot = await coveredLot(prisma, contested.id, 2);
            expect(await put(buyer, kept, 1), 200);
            expect(await put(buyer, contested, 2), 200);
            const sale = () => checkout(buyer, [[kept, 1], [contested, 2]]);
            const edit = () => change === "reduce"
                ? call(`/traceability/batches/${lot.id}`, { method: "PATCH", body: { totalQuantity: 1, reason } })
                : call(`/traceability/batches/${lot.id}/cancel`, { body: { reason } });
            const [order, changed] = saleWins ? await saleFirst(edit, sale) : await overlapping([sale, edit]);
            assert.deepEqual([order.status, changed.status], saleWins ? [201, 409] : [409, 200], JSON.stringify([order.json?.error, changed.json?.error]));

            const after = await prisma.productBatch.findUniqueOrThrow({ where: { id: lot.id } });
            assert.deepEqual([after.totalQuantity, after.status], saleWins ? [2, "COMPLETED"]
                : change === "cancel" ? [2, "CANCELLED"] : [1, "COMPLETED"]);
            const allocated = async batchId => (await prisma.retailItemLot.aggregate({ where: { batchId }, _sum: { quantity: true } }))._sum.quantity ?? 0;
            assert.deepEqual([await allocated(other.id), await allocated(lot.id)], saleWins ? [1, 2] : [0, 0]);
            assert.deepEqual([await stockOf(kept), await stockOf(contested)], saleWins ? [9, 8] : [10, 10]);
            assert.equal(await prisma.retailOrder.count({ where: { buyerId: buyer.id } }), saleWins ? 1 : 0);
        }
    });
}
