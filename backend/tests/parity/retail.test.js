import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";

const mysql = process.env.DATABASE_DIALECT === "mysql";
function checkTarget() {
    const { NODE_ENV, DATABASE_DIALECT, DATABASE_URL, MIGRATION_DATABASE_URL, MYSQL_TEST_DATABASE_URL } = process.env;
    assert.equal(NODE_ENV, "test");
    assert.ok(mysql || DATABASE_DIALECT === "postgresql");
    assert.ok(DATABASE_URL && DATABASE_URL === MIGRATION_DATABASE_URL);
    if (mysql) assert.ok(DATABASE_URL === MYSQL_TEST_DATABASE_URL);
    assert.ok(URL.canParse(DATABASE_URL));
    const url = new URL(DATABASE_URL);
    assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    assert.ok(mysql ? url.protocol === "mysql:" : ["postgres:", "postgresql:"].includes(url.protocol));
    assert.match(url.pathname, mysql ? /^\/vcraft_mysql_test_p4_[a-z0-9_]+$/ : /^\/vcraft_orm_test_p4_[a-z0-9_]+$/);
    for (const [key, value] of url.searchParams) {
        assert.ok(["connection_limit", "pool_timeout", "connect_timeout", "sslmode"].includes(key)
            || (!mysql && key === "schema" && value === "public"), "Unexpected test database option");
    }
}

checkTarget();
process.env.JWT_SECRET = randomBytes(48).toString("base64url");
const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/database/prisma.js");
let server;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await prisma.$disconnect();
});

async function request(path, buyer, method = "GET", body) {
    const headers = {};
    if (buyer) headers.Authorization = "Bearer " + buyer.token;
    if (body) headers["Content-Type"] = "application/json";
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/api" + path, {
        method, headers, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(12000),
    });
    return { status: res.status, ...await res.json() };
}

function expect(result, status, code) {
    assert.equal(result.status, status, JSON.stringify(result.error));
    if (code) assert.equal(result.error.code, code);
    return result.data;
}

const price = "11.99";
async function fixture(t) {
    const ids = [];
    const buyers = [];
    const buyerWhere = { buyerId: { in: [] } };
    t.after(async () => {
        await prisma.retailOrder.deleteMany({ where: buyerWhere });
        await prisma.cartItem.deleteMany({ where: { userId: { in: ids } } });
        await prisma.productBatch.deleteMany({ where: { product: { artisan: { userId: { in: ids } } } } });
        await prisma.product.deleteMany({ where: { artisan: { userId: { in: ids } } } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
    });
    async function user(role) {
        const account = await prisma.user.create({ data: {
            role, email: randomUUID() + "@example.test", fullName: "P4 " + role, passwordHash: "disabled",
        } });
        ids.push(account.id);
        return account.id;
    }
    const seller = await user("ARTISAN");
    const workshop = await prisma.artisanProfile.create({ data: {
        userId: seller, workshopName: "Xưởng P4", verificationStatus: "APPROVED",
        address: "Nha Xá, Ninh Bình", latitude: "20.6", longitude: "105.9", galleryImages: [],
    } });
    const product = await prisma.product.create({ data: {
        artisanId: workshop.id, name: "Khăn lụa P4", slug: "p4-" + randomUUID(), price,
        saleUnit: "PIECE", pricingMode: "FIXED", stockQuantity: 1, isPublished: true, mediaUrls: [], productionSteps: [],
    } });
    const batch = await prisma.productBatch.create({ data: {
        productId: product.id, batchCode: "P4-" + randomUUID(), qrCodeUrl: "/nhat-ky-lo",
        startedAt: new Date("2026-01-01"), completedAt: new Date("2026-01-02"),
        totalQuantity: 1, status: "COMPLETED", productionSteps: [],
    } });
    for (let i = 0; i < 2; i++) {
        const id = await user("BUYER");
        buyerWhere.buyerId.in.push(id);
        const jti = randomUUID();
        await prisma.authSession.create({ data: { userId: id, jti, expiresAt: new Date(Date.now() + 3600000) } });
        const token = jwt.sign({}, process.env.JWT_SECRET, {
            algorithm: "HS256", subject: id, jwtid: jti, issuer: "vcraft", audience: "vcraft-api", expiresIn: "1h",
        });
        buyers.push({ id, token });
    }
    const put = (buyer, quantity) => request("/retail/cart/" + product.id, buyer, "PUT", { quantity });
    const checkout = buyer => request("/retail/checkout", buyer, "POST", {
        recipientName: "Khách kiểm thử", recipientPhone: "0912345678", paymentMethod: "COD",
        shippingAddress: "Làng lụa Nha Xá, phường Duy Tân, Ninh Bình", shippingNote: null,
        confirmedItems: [{ productId: product.id, saleUnit: "PIECE", quantity: 1, unitPrice: price }],
    });
    async function cart(buyer, quantity, reason = null) {
        const rows = expect(await request("/retail/cart", buyer), 200);
        assert.equal(rows.length, quantity);
        if (quantity) {
            const row = rows[0];
            assert.equal(row.quantity, quantity);
            assert.equal(row.product.id, product.id);
            assert.equal(row.product.price, price);
            assert.equal(row.product.unavailableReason, reason);
            assert.equal(row.product.isAvailable, !reason);
        }
    }
    async function verify(winner, order, cancelled = false) {
        const item = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
        assert.equal(item.stockQuantity, order && !cancelled ? 0 : 1);
        assert.equal(item.price.toString(), price);
        const orders = await prisma.retailOrder.findMany({ where: buyerWhere, include: { items: true, fulfillments: true } });
        const notes = await prisma.notification.findMany({ where: { userId: { in: ids } } });
        const lots = await prisma.retailItemLot.findMany({ where: { batchId: batch.id } });
        assert.equal(lots.length, order && !cancelled ? 1 : 0);
        if (!order) {
            assert.deepEqual(orders, []);
            assert.deepEqual(notes, []);
            return;
        }
        assert.equal(orders.length, 1);
        const [saved] = orders;
        assert.equal(saved.id, order.id);
        assert.equal(saved.buyerId, winner.id);
        assert.equal(saved.status, cancelled ? "CANCELLED" : "PENDING");
        assert.equal(saved.paymentMethod, "COD");
        assert.equal(saved.paymentStatus, "UNPAID");
        assert.equal(saved.totalAmount.toString(), cancelled ? "0" : price);
        assert.equal(saved.fulfillments.length, 1);
        assert.equal(saved.fulfillments[0].artisanId, workshop.id);
        assert.equal(saved.fulfillments[0].status, saved.status);
        assert.equal(saved.items.length, 1);
        const [line] = saved.items;
        assert.equal(line.productId, product.id);
        assert.equal(line.quantity, 1);
        assert.equal(line.unitPrice.toString(), price);
        assert.equal(line.subtotal.toString(), price);
        assert.equal(line.productNameAtPurchase, product.name);
        assert.equal(line.saleUnitAtPurchase, product.saleUnit);
        if (!cancelled) {
            assert.equal(lots[0].itemId, line.id);
            assert.equal(lots[0].quantity, 1);
        }
        assert.deepEqual(notes.map(n => n.userId).sort(), (cancelled ? [seller, seller, winner.id] : [seller]).sort());
        assert.ok(notes.every(n => n.type === "ORDER_STATUS" && n.message.includes(saved.orderCode)));
        await cart(winner, 0);
    }
    return { buyers, seller, product, put, cart, checkout, verify };
}

test("P4 catalog", async t => {
    const { product, seller, verify } = await fixture(t);
    const path = "/products?storefront=true&artisanId=" + product.artisanId;
    const search = path + "&q=khan%20lua&inStock=true&sort=asc";
    const rows = expect(await request(path), 200);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, product.id);
    assert.equal(rows[0].saleUnit, "PIECE");
    assert.equal(rows[0].price, price);
    assert.equal(rows[0].stockQuantity, 1);
    assert.deepEqual(expect(await request(search), 200), rows);
    for (const term of ["KHĂN  LỤA".normalize("NFD"), "́ khăn lụa", "khän lua"]) {
        const query = path + "&q=" + encodeURIComponent(term) + "&minPrice=11.99&maxPrice=11.99";
        assert.deepEqual(expect(await request(query), 200), rows, term);
        assert.deepEqual(expect(await request(query + "&page=2&limit=1"), 200), []);
    }
    assert.deepEqual(expect(await request(search + "&maxPrice=11.98"), 200), []);
    await prisma.user.update({ where: { id: seller }, data: { email: randomUUID() + "@NHAXA.EXAMPLE" } });
    assert.deepEqual(expect(await request(path), 200), []);
    assert.deepEqual(expect(await request(search), 200), []);
    await verify();
});

test("P4 cart", async t => {
    const { buyers: [a, b], put, cart, verify } = await fixture(t);
    expect(await put(a, 1), 200);
    expect(await put(a, 2), 409, "INSUFFICIENT_STOCK");
    await cart(a, 1);
    await cart(b, 0);
    await verify();
});

async function purchase(t) {
    const { buyers: [buyer], put, checkout, verify } = await fixture(t);
    expect(await put(buyer, 1), 200);
    const order = expect(await checkout(buyer), 201);
    assert.equal(order.totalAmount, price);
    assert.equal(order.status, "PENDING");
    await verify(buyer, order);
    return { buyer, order, verify };
}

test("P4 checkout", async t => { await purchase(t); });

test("P4 cancellation restores stock once", async t => {
    const { buyer, order, verify } = await purchase(t);
    const cancel = () => request("/retail/orders/" + order.id + "/status", buyer, "PATCH", { status: "CANCELLED" });
    const result = expect(await cancel(), 200);
    assert.equal(result.status, "CANCELLED");
    assert.equal(result.totalAmount, "0");
    await verify(buyer, order, true);
    expect(await cancel(), 409, "CONFLICT");
    await verify(buyer, order, true);
});

test("P4 concurrent checkout on two live connections", async t => {
    const { buyers, put, cart, checkout, verify } = await fixture(t);
    for (const buyer of buyers) {
        expect(await put(buyer, 1), 200);
        await cart(buyer, 1);
    }
    await verify();
    // Hold the real interactive transactions at entry. No synthetic reads or writes.
    const transaction = prisma.$transaction;
    const connections = new Set();
    const gate = Promise.withResolvers();
    prisma.$transaction = (work, options) => {
        if (options?.isolationLevel !== "Serializable") return transaction.call(prisma, work, options);
        return transaction.call(prisma, async tx => {
            const [session] = mysql ? await tx.$queryRaw`SELECT CONNECTION_ID() AS id`
                : await tx.$queryRaw`SELECT pg_backend_pid() AS id`;
            connections.add(String(session.id));
            if (connections.size === 2) gate.resolve();
            const timer = setTimeout(() => gate.reject(new Error("Concurrent checkout timed out")), 3000);
            try { await gate.promise; } finally { clearTimeout(timer); }
            return work(tx);
        }, options);
    };
    let results;
    try {
        results = await Promise.all(buyers.map(checkout));
    } finally {
        prisma.$transaction = transaction;
    }
    assert.equal(connections.size, 2, "Expected two simultaneous database sessions");
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
    const i = results.findIndex(r => r.status === 201);
    expect(results[1 - i], 409, "CART_CHANGED");
    await verify(buyers[i], results[i].data);
    await cart(buyers[1 - i], 1, "OUT_OF_STOCK");
});
