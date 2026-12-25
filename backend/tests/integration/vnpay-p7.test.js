import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { assertIsolatedTestDatabase } from "../test-env.js";

assertIsolatedTestDatabase();
process.env.PAYMENT_PROVIDER = "vnpay";
process.env.VNP_TMN_CODE = "VCRAFT01";
process.env.VNP_HASH_SECRET = randomBytes(32).toString("hex");
process.env.VNP_URL = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
process.env.VNP_RETURN_URL = "http://127.0.0.1:5189/thanh-toan/vnpay";
process.env.VNP_IPN_URL = "http://127.0.0.1:5000/api/payments/vnpay/ipn";
process.env.JWT_SECRET = randomBytes(48).toString("base64url");

const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/database/prisma.js");
const { signVnpayParams } = await import("../../src/services/vnpay.service.js");

let server;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect();
});

function baseUrl() {
    return `http://127.0.0.1:${server.address().port}/api`;
}

async function apiRequest(path, expected, { token, method = "GET", body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(baseUrl() + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(12000),
    });
    assert.equal(res.status, expected, `${method} ${path} returned ${res.status}`);
    if (expected >= 400) {
        await res.body?.cancel();
        return null;
    }
    return { body: await res.json(), headers: res.headers };
}

function buildSignedPath(endpoint, params, secret = process.env.VNP_HASH_SECRET) {
    const encode = (value) => encodeURIComponent(String(value)).replace(/%20/g, "+");
    const qs = Object.entries(params)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `${encode(k)}=${encode(v)}`)
        .join("&");
    const hash = signVnpayParams(params, secret);
    return `${endpoint}?${qs}&vnp_SecureHash=${hash}`;
}

async function createVnpayOrder(t) {
    const ids = [];
    const products = [];
    const orderIds = [];
    t.after(async () => {
        if (orderIds.length) {
            await prisma.auditLog.deleteMany({ where: { targetRecordId: { in: orderIds } } });
        }
        await prisma.retailOrder.deleteMany({ where: { buyerId: { in: ids } } });
        await prisma.cartItem.deleteMany({ where: { userId: { in: ids } } });
        const artisan = { userId: { in: ids } };
        await prisma.productBatch.deleteMany({ where: { product: { artisan } } });
        await prisma.product.deleteMany({ where: { artisan } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
    });

    async function account(role) {
        const { id } = await prisma.user.create({
            data: { role, email: `${randomUUID()}@example.test`, fullName: `P7 ${role}`, passwordHash: "disabled" },
        });
        ids.push(id);
        const jti = randomUUID();
        await prisma.authSession.create({ data: { userId: id, jti, expiresAt: new Date(Date.now() + 3_600_000) } });
        const token = jwt.sign({}, process.env.JWT_SECRET, {
            algorithm: "HS256", subject: id, jwtid: jti, issuer: "vcraft", audience: "vcraft-api", expiresIn: "1h",
        });
        return { id, token };
    }

    const buyer = await account("BUYER");
    const seller = await account("ARTISAN");
    const { id: artisanId } = await prisma.artisanProfile.create({
        data: {
            userId: seller.id,
            workshopName: "Workshop P7",
            verificationStatus: "APPROVED",
            address: "Nha Xa, Ninh Binh",
            latitude: "20.6",
            longitude: "105.9",
            galleryImages: [],
        },
    });
    const { id: productId } = await prisma.product.create({
        data: {
            artisanId,
            name: "Silk P7",
            slug: `p7-${randomUUID()}`,
            price: "150000",
            saleUnit: "PIECE",
            pricingMode: "FIXED",
            stockQuantity: 5,
            isPublished: true,
            mediaUrls: [],
            productionSteps: [],
        },
    });
    const { id: batchId } = await prisma.productBatch.create({
        data: {
            productId,
            batchCode: `P7-${randomUUID()}`,
            qrCodeUrl: "/nhat-ky-lo",
            startedAt: new Date("2026-01-01"),
            completedAt: new Date("2026-01-02"),
            totalQuantity: 5,
            status: "COMPLETED",
            productionSteps: [],
        },
    });
    products.push({ artisanId, productId, batchId });

    const { order, attempt } = await prisma.$transaction(async (tx) => {
        await tx.product.update({ where: { id: productId }, data: { stockQuantity: 3 } });
        const created = await tx.retailOrder.create({
            data: {
                orderCode: `P7${randomUUID().slice(0, 8).toUpperCase()}`,
                buyerId: buyer.id,
                recipientName: "Buyer P7",
                recipientPhone: "0912345678",
                shippingAddress: "Lang lua Nha Xa, Ninh Binh",
                totalAmount: "300000",
                paymentMethod: "VNPAY",
                paymentStatus: "UNPAID",
                status: "PENDING",
                items: {
                    create: [{
                        productId,
                        artisanId,
                        quantity: 2,
                        unitPrice: "150000",
                        subtotal: "300000",
                        lots: { create: [{ batchId, quantity: 2 }] },
                    }],
                },
                fulfillments: { create: [{ artisanId, status: "PENDING", paymentStatus: "UNPAID" }] },
            },
        });
        const createdAttempt = await tx.retailPaymentAttempt.create({
            data: {
                reference: randomUUID(),
                orderId: created.id,
                amount: "300000",
                currency: "VND",
                status: "PENDING",
                expiresAt: new Date(Date.now() + 15 * 60_000),
            },
        });
        return { order: created, attempt: createdAttempt };
    });
    orderIds.push(order.id);
    return { buyer, account, order, attempt, products };
}

test("P7 capabilities reports VNPay sandbox mode without caching", async () => {
    const res = await apiRequest("/payments/capabilities", 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.body.data.vnpay.enabled, true);
    assert.equal(res.body.data.vnpay.mode, "sandbox");
    assert.equal(typeof res.body.data.bankTransfer.enabled, "boolean");
});

test("P7 buyer creates VNPay session URL and return endpoint never settles order", async (t) => {
    const { buyer, account, order, attempt } = await createVnpayOrder(t);
    const other = await account("BUYER");

    await apiRequest(`/payments/vnpay/url/${order.id}`, 401, { method: "POST" });
    await apiRequest(`/payments/vnpay/url/${order.id}`, 404, { token: other.token, method: "POST" });

    const sessionRes = await apiRequest(`/payments/vnpay/url/${order.id}`, 200, { token: buyer.token, method: "POST" });
    const session = sessionRes.body.data;
    assert.equal(session.reference, attempt.reference);
    assert.equal(session.orderId, order.id);
    assert.equal(session.orderCode, order.orderCode);
    assert.equal(session.amount, "300000");
    assert.ok(session.paymentUrl.startsWith(process.env.VNP_URL));

    // Valid return query does NOT settle the order
    const returnPath = buildSignedPath("/payments/vnpay/return", {
        vnp_TmnCode: process.env.VNP_TMN_CODE,
        vnp_TxnRef: attempt.reference,
        vnp_Amount: "30000000",
        vnp_ResponseCode: "00",
        vnp_TransactionStatus: "00",
        vnp_TransactionNo: "12345678",
    });
    const returnRes = await apiRequest(returnPath, 200);
    assert.equal(returnRes.headers.get("cache-control"), "private, no-store");
    assert.equal(returnRes.body.data.signatureValid, true);
    assert.equal(returnRes.body.data.status, "PENDING");
    assert.equal(returnRes.body.data.orderCode, order.orderCode);
    assert.equal(returnRes.body.data.amount, "300000");

    const stillPending = await prisma.retailOrder.findUniqueOrThrow({ where: { id: order.id } });
    assert.equal(stillPending.paymentStatus, "UNPAID");

    // Invalid signature on return
    const badReturn = await apiRequest(`${returnPath.slice(0, -4)}0000`, 200);
    assert.equal(badReturn.body.data.signatureValid, false);
    assert.equal(badReturn.body.data.orderId, null);
});

test("P7 VNPay IPN validates signature, amount, idempotency, failure with txnNo=0, and expiry", async (t) => {
    const first = await createVnpayOrder(t);
    const second = await createVnpayOrder(t);
    const third = await createVnpayOrder(t);
    const expired = await createVnpayOrder(t);

    const ipnParams = {
        vnp_TmnCode: process.env.VNP_TMN_CODE,
        vnp_TxnRef: first.attempt.reference,
        vnp_Amount: "30000000",
        vnp_ResponseCode: "00",
        vnp_TransactionStatus: "00",
        vnp_TransactionNo: `VNP${randomUUID().slice(0, 10).replace(/-/g, "")}`,
    };

    // 97 - Invalid signature & duplicate query param
    const validPath = buildSignedPath("/payments/vnpay/ipn", ipnParams);
    assert.deepEqual(
        (await apiRequest(`${validPath.slice(0, -4)}ffff`, 200)).body,
        { RspCode: "97", Message: "Invalid signature" },
    );
    assert.deepEqual(
        (await apiRequest(`${validPath}&vnp_Amount=30000000`, 200)).body,
        { RspCode: "97", Message: "Invalid signature" },
    );

    // 01 - Order not found
    const missingPath = buildSignedPath("/payments/vnpay/ipn", { ...ipnParams, vnp_TxnRef: randomUUID() });
    assert.deepEqual((await apiRequest(missingPath, 200)).body, { RspCode: "01", Message: "Order not found" });

    // 04 - Invalid amount
    const wrongAmountPath = buildSignedPath("/payments/vnpay/ipn", { ...ipnParams, vnp_Amount: "10000000" });
    assert.deepEqual((await apiRequest(wrongAmountPath, 200)).body, { RspCode: "04", Message: "Invalid amount" });

    // 00 - Confirm success
    const okRes = await apiRequest(validPath, 200);
    assert.equal(okRes.headers.get("cache-control"), "no-store");
    assert.deepEqual(okRes.body, { RspCode: "00", Message: "Confirm Success" });

    const paidAttempt = await prisma.retailPaymentAttempt.findUniqueOrThrow({ where: { reference: first.attempt.reference } });
    assert.equal(paidAttempt.status, "PAID");
    assert.equal(paidAttempt.transactionId, ipnParams.vnp_TransactionNo);
    const paidOrder = await prisma.retailOrder.findUniqueOrThrow({ where: { id: first.order.id } });
    assert.equal(paidOrder.paymentStatus, "PAID");
    const confirmLogs = await prisma.auditLog.findMany({
        where: { targetRecordId: first.order.id, action: "VNPAY_PAYMENT_CONFIRMED" },
    });
    assert.equal(confirmLogs.length, 1);

    // 02 - Replay already confirmed
    assert.deepEqual((await apiRequest(validPath, 200)).body, { RspCode: "02", Message: "Order already confirmed" });

    // Two cancelled orders with vnp_TransactionNo=0 must not collide on unique transactionId
    for (const ctx of [second, third]) {
        const cancelPath = buildSignedPath("/payments/vnpay/ipn", {
            vnp_TmnCode: process.env.VNP_TMN_CODE,
            vnp_TxnRef: ctx.attempt.reference,
            vnp_Amount: "30000000",
            vnp_ResponseCode: "24",
            vnp_TransactionStatus: "02",
            vnp_TransactionNo: "0",
        });
        assert.deepEqual((await apiRequest(cancelPath, 200)).body, { RspCode: "00", Message: "Confirm Success" });
        const failed = await prisma.retailPaymentAttempt.findUniqueOrThrow({ where: { reference: ctx.attempt.reference } });
        assert.equal(failed.status, "FAILED");
        assert.equal(failed.transactionId, null);
        const restored = await prisma.product.findUniqueOrThrow({ where: { id: ctx.products[0].productId } });
        assert.equal(restored.stockQuantity, 5);
    }

    // Expired attempt rejects late success with 02 and restores stock
    await prisma.retailPaymentAttempt.update({
        where: { reference: expired.attempt.reference },
        data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const latePath = buildSignedPath("/payments/vnpay/ipn", {
        ...ipnParams,
        vnp_TxnRef: expired.attempt.reference,
        vnp_TransactionNo: `LATE${randomUUID().slice(0, 8)}`,
    });
    assert.deepEqual((await apiRequest(latePath, 200)).body, { RspCode: "02", Message: "Order already confirmed" });
    const expiredAttempt = await prisma.retailPaymentAttempt.findUniqueOrThrow({ where: { reference: expired.attempt.reference } });
    assert.equal(expiredAttempt.status, "EXPIRED");
    const restoredExpired = await prisma.product.findUniqueOrThrow({ where: { id: expired.products[0].productId } });
    assert.equal(restoredExpired.stockQuantity, 5);
});
