import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { assertIsolatedTestDatabase } from "../test-env.js";

assertIsolatedTestDatabase();
process.env.PAYMENT_PROVIDER = "mock";
process.env.MOCK_PAYMENT_SECRET = randomBytes(48).toString("hex");
process.env.JWT_SECRET = randomBytes(48).toString("base64url");

const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/database/prisma.js");
const { signMockEvent } = await import("../../src/services/mock-payment.js");
const { expireMockPayments, reconcileMockDay } = await import("../../src/services/payment.service.js");
const { getAdminAnalyticsSnapshot } = await import("../../src/repositories/admin-analytics.repository.js");
const { vietnamToday } = await import("../../../frontend/src/data/input-values.js");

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

async function request(path, expected, { token, method = "GET", body, signature } = {}) {
    const headers = {};
    if (token) headers.Authorization = "Bearer " + token;
    if (body) headers["Content-Type"] = "application/json";
    if (signature) headers["x-mock-signature"] = signature;
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/api" + path, {
        method, headers, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(12000),
    });
    assert.equal(res.status, expected, method + " " + path + " returned " + res.status);
    if (expected >= 400 || signature) {
        await res.body?.cancel();
        return;
    }
    return (await res.json()).data;
}

function ipn(body, expected = 200, secret = process.env.MOCK_PAYMENT_SECRET) {
    return request("/payments/mock/ipn", expected, {
        method: "POST", body, signature: signMockEvent(body, secret),
    });
}

async function purchase(t, prices = ["100000"], expected = 201) {
    const ids = [];
    const products = [];
    t.after(async () => {
        await prisma.retailOrder.deleteMany({ where: { buyerId: { in: ids } } });
        await prisma.cartItem.deleteMany({ where: { userId: { in: ids } } });
        const artisan = { userId: { in: ids } };
        await prisma.productBatch.deleteMany({ where: { product: { artisan } } });
        await prisma.product.deleteMany({ where: { artisan } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
    });

    async function account(role) {
        const { id } = await prisma.user.create({ data: {
            role, email: randomUUID() + "@example.test", fullName: "P5 " + role, passwordHash: "disabled",
        } });
        ids.push(id);
        const jti = randomUUID();
        await prisma.authSession.create({ data: { userId: id, jti, expiresAt: new Date(Date.now() + 3600000) } });
        const token = jwt.sign({}, process.env.JWT_SECRET, {
            algorithm: "HS256", subject: id, jwtid: jti, issuer: "vcraft", audience: "vcraft-api", expiresIn: "1h",
        });
        return { id, token };
    }

    const { token } = await account("BUYER");
    const confirmedItems = [];
    for (const unitPrice of prices) {
        const seller = await account("ARTISAN");
        const { id: artisanId } = await prisma.artisanProfile.create({ data: {
            userId: seller.id, workshopName: "Workshop P5", verificationStatus: "APPROVED",
            address: "Nha Xa, Ninh Binh", latitude: "20.6", longitude: "105.9", galleryImages: [],
        } });
        const { id: productId } = await prisma.product.create({ data: {
            artisanId, name: "Silk P5", slug: "p5-" + randomUUID(), price: unitPrice, saleUnit: "PIECE",
            pricingMode: "FIXED", stockQuantity: 5, isPublished: true, mediaUrls: [], productionSteps: [],
        } });
        const { id: batchId } = await prisma.productBatch.create({ data: {
            productId, batchCode: "P5-" + randomUUID(), qrCodeUrl: "/nhat-ky-lo",
            startedAt: new Date("2026-01-01"), completedAt: new Date("2026-01-02"),
            totalQuantity: 5, status: "COMPLETED", productionSteps: [],
        } });
        const quantity = prices.length === 1 ? 2 : 1;
        products.push({ artisanId, productId, batchId, seller, quantity });
        await request("/retail/cart/" + productId, 200, { token, method: "PUT", body: { quantity } });
        confirmedItems.push({ productId, quantity, unitPrice, saleUnit: "PIECE" });
    }
    const order = await request("/retail/checkout", expected, { token, method: "POST", body: {
        recipientName: "Buyer P5", recipientPhone: "0912345678", paymentMethod: "VNPAY",
        shippingAddress: "Lang lua Nha Xa, phuong Duy Tan, Ninh Binh", shippingNote: null, confirmedItems,
    } });
    if (expected !== 201) {
        assert.equal((await request("/retail/cart", 200, { token })).length, products.length);
        for (const { productId, batchId } of products) {
            assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).stockQuantity, 5);
            assert.equal(await prisma.retailItemLot.count({ where: { batchId } }), 0);
        }
        return;
    }
    assert.equal(order.totalAmount, "200000");
    const { reference, amount, currency, expiresAt, status } = order.paymentAttempt;
    assert.match(reference, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
    assert.equal(amount, "200000");
    assert.equal(currency, "VND");
    assert.ok(Date.parse(expiresAt) > Date.now());
    assert.equal(status, "PENDING");
    const event = { reference, orderId: order.id, amount, currency, status: "PAID", transactionId: randomUUID() };
    const path = "/payments/" + reference;
    const orderPath = "/retail/orders/" + order.id;

    async function verify(attemptStatus, paymentStatus, total, stocks) {
        const attempts = await prisma.retailPaymentAttempt.findMany({ where: { orderId: order.id } });
        assert.equal(attempts.length, 1);
        assert.equal(attempts[0].reference, reference);
        assert.equal(attempts[0].amount.toString(), "200000");
        assert.equal(attempts[0].status, attemptStatus);
        if (paymentStatus === "PAID") assert.equal(attempts[0].transactionId, event.transactionId);
        const saved = await prisma.retailOrder.findUniqueOrThrow({
            where: { id: order.id }, include: { fulfillments: true },
        });
        assert.equal(saved.paymentStatus, paymentStatus);
        assert.equal(saved.status, total === "0" ? "CANCELLED" : "PENDING");
        assert.equal(saved.totalAmount.toString(), total);
        assert.equal(saved.fulfillments.length, products.length);
        for (const [i, { artisanId, productId, batchId, quantity }] of products.entries()) {
            const part = saved.fulfillments.find(row => row.artisanId === artisanId);
            assert.equal(part.status, stocks[i] === 5 ? "CANCELLED" : "PENDING");
            if (stocks[i] !== 5 || total === "0") assert.equal(part.paymentStatus, paymentStatus);
            const product = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
            assert.equal(product.stockQuantity, stocks[i]);
            const lots = await prisma.retailItemLot.findMany({ where: { batchId } });
            assert.deepEqual(lots.map(lot => lot.quantity), stocks[i] === 5 ? [] : [quantity]);
        }
    }
    await verify("PENDING", "UNPAID", "200000", prices.length === 1 ? [3] : [4, 4]);
    return { token, account, products, event, path, orderPath, verify };
}

test("P5 rejects fractional workshop amounts even when the full invoice is whole VND", async t => {
    await purchase(t, ["120000.5", "79999.5"], 422);
});

test("P5 a provider transaction cannot pay two orders and rejection rolls back", async t => {
    const first = await purchase(t);
    const second = await purchase(t);
    await ipn(first.event);
    await ipn({ ...second.event, transactionId: first.event.transactionId }, 409);
    await second.verify("PENDING", "UNPAID", "200000", [3]);
    await ipn(second.event);
    await second.verify("PAID", "PAID", "200000", [3]);
});

test("P5 return query cannot pay an order and payment details are buyer-scoped", async t => {
    const { token, account, path, event, verify } = await purchase(t);
    const other = await account("BUYER");
    await request(path, 404, { token: other.token });
    await request(path, 401);
    const pending = await request(path + "?status=PAID&vnp_ResponseCode=00&vnp_TransactionStatus=00", 200, { token });
    assert.equal(pending.status, "PENDING");
    assert.equal(pending.amount, "200000");
    await verify("PENDING", "UNPAID", "200000", [3]);
    await ipn(event);
    const paid = await request(path, 200, { token });
    assert.equal(paid.status, "PAID");
    assert.equal(paid.amount, "200000");
    await verify("PAID", "PAID", "200000", [3]);
});

test("P5 rejects unauthenticated, malformed and mismatched IPNs without capturing funds", async t => {
    const { event, verify } = await purchase(t);
    await ipn(event, 401, randomBytes(48).toString("hex"));
    await ipn({ ...event, amount: "199999" }, 409);
    await ipn({ ...event, orderId: randomUUID() }, 409);
    await ipn({ ...event, reference: randomUUID() }, 404);
    // The signer rejects malformed events. Alter the body after signing to exercise HTTP validation.
    const signature = signMockEvent(event, process.env.MOCK_PAYMENT_SECRET);
    for (const invalid of [
        { amount: "0" }, { amount: "1.5" }, { amount: "10000000000" }, { amount: 200000 },
        { currency: "USD" }, { transactionId: "bad id" }, { transactionId: "x".repeat(65) },
        { status: "REFUNDED" }, { refundReference: randomUUID() }, { extra: true },
    ]) {
        await request("/payments/mock/ipn", 400, { method: "POST", body: { ...event, ...invalid }, signature });
    }
    await verify("PENDING", "UNPAID", "200000", [3]);
});

test("P5 concurrent capture and retry after a lost acknowledgement apply once", async t => {
    const { event, verify } = await purchase(t);
    await Promise.all([ipn(event), ipn(event)]);
    await verify("PAID", "PAID", "200000", [3]);
    await ipn(event);
    await ipn({ ...event, transactionId: randomUUID() }, 409);
    await ipn({ ...event, status: "FAILED" }, 409);
    await verify("PAID", "PAID", "200000", [3]);
});

test("P5 unpaid checkout blocks confirmation on both seller routes", async t => {
    const { orderPath, products: [{ seller, artisanId }], verify } = await purchase(t);
    for (const path of [orderPath, orderPath + "/workshops/" + artisanId]) {
        await request(path + "/status", 409, { token: seller.token, method: "PATCH", body: { status: "CONFIRMED" } });
    }
    await verify("PENDING", "UNPAID", "200000", [3]);
});

for (const status of ["FAILED", "CANCELLED"]) {
    test("P5 " + status + " releases stock and lots once even on retry", async t => {
        const { event, verify } = await purchase(t);
        const failure = { ...event, status };
        await ipn(failure);
        await verify(status, "UNPAID", "0", [5]);
        await ipn(failure);
        await ipn(event, 409);
        await verify(status, "UNPAID", "0", [5]);
    });
}

test("P5 late success cannot reopen a buyer-cancelled order", async t => {
    const { token, orderPath, event, verify } = await purchase(t);
    await request(orderPath + "/status", 200, { token, method: "PATCH", body: { status: "CANCELLED" } });
    await verify("CANCELLED", "UNPAID", "0", [5]);
    await ipn(event, 409);
    await verify("CANCELLED", "UNPAID", "0", [5]);
});

test("P5 expiry is repeatable and blocks late success", async t => {
    const { event, verify, path, token } = await purchase(t);
    await prisma.retailPaymentAttempt.update({
        where: { reference: event.reference }, data: { expiresAt: new Date(Date.now() - 60000) },
    });
    assert.equal((await request(path, 200, { token })).status, "EXPIRED");
    await request("/payments/order/" + event.orderId, 404, { token });
    await verify("PENDING", "UNPAID", "200000", [3]);
    await expireMockPayments();
    await verify("EXPIRED", "UNPAID", "0", [5]);
    await expireMockPayments();
    await ipn(event, 409);
    await verify("EXPIRED", "UNPAID", "0", [5]);
});

test("P5 refund releases only the 80000 workshop and rejects an overrefund", async t => {
    const report = async () => (await getAdminAnalyticsSnapshot()).retail;
    const before = await report();
    const { event, products, verify } = await purchase(t, ["120000", "80000"]);
    const pending = await report();
    assert.equal(pending.grossRevenue, before.grossRevenue);
    assert.equal(pending.totalOrders, before.totalOrders + 1);
    assert.equal(pending.dailySeries.at(-1).revenue, before.dailySeries.at(-1).revenue);
    await ipn(event);
    assert.equal(Number((await report()).grossRevenue) - Number(before.grossRevenue), 200000);
    await verify("PAID", "PAID", "200000", [4, 4]);
    const artisanId = products[1].artisanId;
    const refund = {
        ...event, status: "REFUNDED", amount: "80000", artisanId,
        refundReference: randomUUID(), transactionId: randomUUID(),
    };
    await ipn({ ...refund, amount: "80001", refundReference: randomUUID(), transactionId: randomUUID() }, 409);
    await verify("PAID", "PAID", "200000", [4, 4]);
    await ipn(refund);
    await verify("PARTIALLY_REFUNDED", "PAID", "120000", [4, 5]);
    await ipn(refund);
    await ipn({ ...refund, refundReference: randomUUID(), transactionId: randomUUID() }, 409);
    await verify("PARTIALLY_REFUNDED", "PAID", "120000", [4, 5]);
    const refunds = await prisma.retailPaymentRefund.findMany({ where: { attemptReference: event.reference } });
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].reference, refund.refundReference);
    assert.equal(refunds[0].transactionId, refund.transactionId);
    assert.equal(refunds[0].artisanId, artisanId);
    assert.equal(refunds[0].amount.toString(), "80000");
    assert.equal(Number((await report()).grossRevenue) - Number(before.grossRevenue), 120000);
    const day = vietnamToday();
    assert.equal((await reconcileMockDay(day, [refund, event])).ok, true);
    assert.equal((await reconcileMockDay(day, [event])).ok, false);
    assert.equal((await reconcileMockDay(day, [event, refund])).ok, true);
    const rest = { ...refund, amount: "120000", artisanId: products[0].artisanId,
        transactionId: randomUUID(), refundReference: randomUUID() };
    await Promise.all([ipn(rest), ipn(rest)]);
    await verify("REFUNDED", "REFUNDED", "0", [5, 5]);
    assert.equal((await report()).grossRevenue, before.grossRevenue);
});

test("P5 dropping a workshop replaces the unpaid reference within the original hold", async t => {
    const { token, event, orderPath, products: [x, y] } = await purchase(t, ["120000", "80000"]);
    const route = "/payments/order/" + event.orderId;
    const first = await request(route, 200, { token });
    await request(orderPath + "/workshops/" + x.artisanId + "/status", 200, {
        token: x.seller.token, method: "PATCH", body: { status: "CANCELLED" },
    });
    const next = await request(route, 200, { token });
    assert.notEqual(next.reference, event.reference);
    assert.equal(next.amount, "80000");
    assert.equal(next.expiresAt, first.expiresAt);
    await ipn(event, 409);
    await ipn({ ...event, amount: next.amount, reference: next.reference, transactionId: randomUUID() });
    const order = await request(orderPath, 200, { token });
    assert.equal(order.paymentStatus, "PAID");
    assert.equal(order.fulfillments.find(row => row.artisanId === x.artisanId).paymentStatus, "UNPAID");
    for (const [item, stock] of [[x, 5], [y, 4]]) {
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: item.productId } })).stockQuantity, stock);
    }
});

test("P5 an expired callback racing the timeout job never captures or restores twice", async t => {
    const { event, verify } = await purchase(t);
    await prisma.retailPaymentAttempt.update({ where: { reference: event.reference }, data: { expiresAt: new Date(0) } });
    await Promise.all([ipn(event, 409), expireMockPayments()]);
    await verify("EXPIRED", "UNPAID", "0", [5]);
});

test("P5 a stock overflow during expiry does not block unrelated orders", async t => {
    const blocked = await purchase(t);
    const other = await purchase(t);
    const where = { id: blocked.products[0].productId };
    await prisma.product.update({ where, data: { stockQuantity: 2147483647 } });
    for (const [index, order] of [blocked, other].entries()) {
        await prisma.retailPaymentAttempt.update({
            where: { reference: order.event.reference }, data: { expiresAt: new Date(index * 1000) },
        });
    }
    await assert.rejects(expireMockPayments(), AggregateError);
    await other.verify("EXPIRED", "UNPAID", "0", [5]);
    await blocked.verify("PENDING", "UNPAID", "200000", [2147483647]);
    await prisma.product.update({ where, data: { stockQuantity: 3 } });
    await expireMockPayments();
    await blocked.verify("EXPIRED", "UNPAID", "0", [5]);
});
