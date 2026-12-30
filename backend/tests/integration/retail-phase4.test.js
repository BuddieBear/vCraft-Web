import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import jwt from "jsonwebtoken";
import { assertIsolatedTestDatabase } from "../test-env.js";

assertIsolatedTestDatabase();
process.env.JWT_SECRET ??= randomBytes(48).toString("base64url");

const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/database/prisma.js");
const { restoreStock } = await import("../../src/repositories/retail-stock.js");
const { coveredLot } = await import("../lot-fixtures.js");

const recipientBase = {
    recipientPhone: "0912345678",
    shippingAddress: "Làng lụa Nha Xá, phường Duy Tân, Ninh Bình",
    shippingNote: null,
};

test("phase 4: order financial breakdown, buyer orders filter/sort/counts, and unique piece stock invariant", async () => {
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const suffix = randomUUID().slice(0, 8);
    const userIds = [];
    const productIds = [];

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = token ? { Authorization: "Bearer " + token } : {};
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(12000),
        });
        const text = await response.text();
        return { status: response.status, headers: response.headers, json: text ? JSON.parse(text) : null };
    }

    function expectStatus(result, expected, code) {
        assert.equal(result.status, expected, JSON.stringify(result.json?.error ?? result.json));
        if (code) assert.equal(result.json.error.code, code);
        return result.json;
    }

    async function makeAccount(role, label) {
        const user = await prisma.user.create({
            data: {
                role,
                email: `phase4-${suffix}-${label}@example.test`,
                fullName: `Phase4 ${label}`,
                passwordHash: "disabled",
            },
        });
        userIds.push(user.id);
        const jti = randomUUID();
        await prisma.authSession.create({
            data: { userId: user.id, jti, expiresAt: new Date(Date.now() + 3600_000) },
        });
        const token = jwt.sign({}, process.env.JWT_SECRET, {
            algorithm: "HS256",
            subject: user.id,
            jwtid: jti,
            issuer: "vcraft",
            audience: "vcraft-api",
            expiresIn: "1h",
        });
        return { id: user.id, token };
    }

    async function makeWorkshop(label) {
        const account = await makeAccount("ARTISAN", label);
        const profile = await prisma.artisanProfile.create({
            data: {
                userId: account.id,
                workshopName: `Xưởng Phase4 ${label} ${suffix}`,
                verificationStatus: "APPROVED",
                address: "Nha Xá, Ninh Bình",
                latitude: "20.6",
                longitude: "105.9",
                galleryImages: [],
            },
        });
        return { ...account, artisanId: profile.id, workshopName: profile.workshopName };
    }

    async function makeProduct(workshop, name, price, stockQuantity, { isUniquePiece = false } = {}) {
        const product = await prisma.product.create({
            data: {
                artisanId: workshop.artisanId,
                name,
                slug: `phase4-${suffix}-${productIds.length}`,
                price,
                pricingMode: "FIXED",
                saleUnit: "PIECE",
                stockQuantity,
                isUniquePiece,
                isPublished: true,
                mediaUrls: [],
                productionSteps: [],
            },
        });
        productIds.push(product.id);
        await coveredLot(prisma, product.id, stockQuantity);
        return product;
    }

    async function placeOrder(buyerToken, lines, { recipientName, paymentMethod = "COD" }) {
        for (const { product, quantity } of lines) {
            expectStatus(await call(`/retail/cart/${product.id}`, {
                token: buyerToken, method: "PUT", body: { quantity },
            }), 200);
        }
        const res = await call("/retail/checkout", {
            token: buyerToken,
            body: {
                ...recipientBase,
                recipientName,
                paymentMethod,
                confirmedItems: lines.map(({ product, quantity }) => ({
                    productId: product.id,
                    saleUnit: product.saleUnit,
                    quantity,
                    unitPrice: product.price.toString(),
                })),
            },
        });
        return expectStatus(res, 201).data;
    }

    try {
        const admin = await makeAccount("ADMIN", "admin");
        const buyer1 = await makeAccount("BUYER", "buyer1");
        const buyer2 = await makeAccount("BUYER", "buyer2");
        const wsA = await makeWorkshop("wsA");
        const wsB = await makeWorkshop("wsB");

        const pA = await makeProduct(wsA, `Khăn lụa Hoa Sen ${suffix}`, "100000", 20);
        const pB = await makeProduct(wsB, `Áo dài Gấm Vàng ${suffix}`, "250000", 20);
        const pUnique = await makeProduct(wsA, `Độc bản Nha Xá ${suffix}`, "500000", 1, { isUniquePiece: true });

        // -----------------------------------------------------------------
        // 1. Unique piece stock invariant (B#16)
        // -----------------------------------------------------------------
        const createBad = expectStatus(await call("/products", {
            token: wsA.token,
            body: {
                name: "Độc bản sai tồn kho",
                slug: `unique-bad-${suffix}`,
                pricingMode: "FIXED",
                price: "150000",
                saleUnit: "PIECE",
                stockQuantity: 2,
                mediaUrls: [],
                isUniquePiece: true,
                isPublished: true,
            },
        }), 400, "VALIDATION_ERROR");
        assert.deepEqual(
            createBad.error.fields.find(f => f.name === "stockQuantity"),
            { name: "stockQuantity", message: "Sản phẩm độc bản chỉ có tồn kho tối đa là 1." },
        );

        const createdUnique = expectStatus(await call("/products", {
            token: wsA.token,
            body: {
                name: "Độc bản hợp lệ",
                slug: `unique-ok-${suffix}`,
                pricingMode: "FIXED",
                price: "150000",
                saleUnit: "PIECE",
                stockQuantity: 1,
                mediaUrls: [],
                isUniquePiece: true,
                isPublished: true,
            },
        }), 201).data;
        productIds.push(createdUnique.id);
        assert.equal(createdUnique.stockQuantity, 1);

        const updateBad = expectStatus(await call(`/products/${createdUnique.id}`, {
            token: wsA.token,
            method: "PUT",
            body: {
                name: "Độc bản hợp lệ",
                slug: `unique-ok-${suffix}`,
                pricingMode: "FIXED",
                price: "150000",
                saleUnit: "PIECE",
                stockQuantity: 2,
                mediaUrls: [],
                isUniquePiece: true,
                isPublished: true,
                expectedStockQuantity: 1,
                expectedRevision: createdUnique.revision,
            },
        }), 400, "VALIDATION_ERROR");
        assert.deepEqual(
            updateBad.error.fields.find(f => f.name === "stockQuantity"),
            { name: "stockQuantity", message: "Sản phẩm độc bản chỉ có tồn kho tối đa là 1." },
        );

        // restoreStock must never push a unique piece above stockQuantity 1
        await assert.rejects(
            () => prisma.$transaction(tx => restoreStock(tx, [{ id: randomUUID(), productId: pUnique.id, quantity: 1 }])),
            /Stock limit exceeded on cancellation/,
        );
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: pUnique.id } })).stockQuantity, 1);

        await prisma.product.update({ where: { id: pUnique.id }, data: { stockQuantity: 0 } });
        await assert.rejects(
            () => prisma.$transaction(tx => restoreStock(tx, [{ id: randomUUID(), productId: pUnique.id, quantity: 2 }])),
            /Stock limit exceeded on cancellation/,
        );
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: pUnique.id } })).stockQuantity, 0);

        await prisma.$transaction(tx => restoreStock(tx, [{ id: randomUUID(), productId: pUnique.id, quantity: 1 }]));
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: pUnique.id } })).stockQuantity, 1);

        // -----------------------------------------------------------------
        // 2. Order Financial Breakdown (B-M01)
        // -----------------------------------------------------------------
        // Active 2-workshop order: 100000 (wsA) + 250000 (wsB) = 350000
        const activeOrder = await placeOrder(buyer1.token, [
            { product: pA, quantity: 1 },
            { product: pB, quantity: 1 },
        ], { recipientName: "Nguyen Van An" });

        const activeDetail = expectStatus(await call(`/retail/orders/${activeOrder.id}`, { token: buyer1.token }), 200).data;
        assert.equal("paymentAttempts" in activeDetail, false);
        assert.equal(activeDetail.originalTotalAmount, "350000");
        assert.equal(activeDetail.cancelledAmount, "0");
        assert.equal(activeDetail.totalAmount, "350000");
        assert.equal(activeDetail.refundedAmount, "0");
        const activePartA = activeDetail.fulfillments.find(f => f.artisanId === wsA.artisanId);
        const activePartB = activeDetail.fulfillments.find(f => f.artisanId === wsB.artisanId);
        assert.equal(activePartA.originalAmount, "100000");
        assert.equal(activePartA.activeAmount, "100000");
        assert.equal(activePartA.refundedAmount, "0");
        assert.equal(activePartB.originalAmount, "250000");
        assert.equal(activePartB.activeAmount, "250000");
        assert.equal(activePartB.refundedAmount, "0");

        // Partially cancel wsA portion: 100000 cancelled, 250000 active
        const partialOrder = await placeOrder(buyer1.token, [
            { product: pA, quantity: 1 },
            { product: pB, quantity: 1 },
        ], { recipientName: "Tran Thi Binh" });
        expectStatus(await call(`/retail/orders/${partialOrder.id}/workshops/${wsA.artisanId}/status`, {
            token: wsA.token, method: "PATCH", body: { status: "CANCELLED" },
        }), 200);
        expectStatus(await call(`/retail/orders/${partialOrder.id}/workshops/${wsB.artisanId}/status`, {
            token: wsB.token, method: "PATCH", body: { status: "CONFIRMED" },
        }), 200);

        const partialDetail = expectStatus(await call(`/retail/orders/${partialOrder.id}`, { token: buyer1.token }), 200).data;
        assert.equal("paymentAttempts" in partialDetail, false);
        assert.equal(partialDetail.originalTotalAmount, "350000");
        assert.equal(partialDetail.cancelledAmount, "100000");
        assert.equal(partialDetail.totalAmount, "250000");
        assert.equal(partialDetail.refundedAmount, "0");
        assert.equal(partialDetail.fulfillments.find(f => f.artisanId === wsA.artisanId).originalAmount, "100000");
        assert.equal(partialDetail.fulfillments.find(f => f.artisanId === wsA.artisanId).activeAmount, "0");
        assert.equal(partialDetail.fulfillments.find(f => f.artisanId === wsA.artisanId).refundedAmount, "0");
        assert.equal(partialDetail.fulfillments.find(f => f.artisanId === wsB.artisanId).originalAmount, "250000");
        assert.equal(partialDetail.fulfillments.find(f => f.artisanId === wsB.artisanId).activeAmount, "250000");

        // Artisan sales view exposes breakdown for workshop portion and hides paymentAttempts
        const wsASales = expectStatus(await call("/retail/sales", { token: wsA.token }), 200).data;
        const wsAPartial = wsASales.find(o => o.id === partialOrder.id);
        assert.ok(wsAPartial);
        assert.equal("paymentAttempts" in wsAPartial, false);
        assert.equal(wsAPartial.totalAmount, "0");
        assert.equal(wsAPartial.originalTotalAmount, "100000");
        assert.equal(wsAPartial.cancelledAmount, "100000");
        assert.equal(wsAPartial.refundedAmount, "0");

        // Admin orders view exposes breakdown and hides paymentAttempts
        const adminList = expectStatus(await call("/retail/admin/orders?limit=50", { token: admin.token }), 200).data;
        const adminPartial = adminList.find(o => o.id === partialOrder.id);
        assert.ok(adminPartial);
        assert.equal("paymentAttempts" in adminPartial, false);
        assert.equal(adminPartial.originalTotalAmount, "350000");
        assert.equal(adminPartial.cancelledAmount, "100000");
        assert.equal(adminPartial.totalAmount, "250000");
        assert.equal(adminPartial.refundedAmount, "0");

        // Fully cancelled order: 200000 (wsA x2)
        const cancelledOrder = await placeOrder(buyer1.token, [
            { product: pA, quantity: 2 },
        ], { recipientName: "Le Minh Chau" });
        expectStatus(await call(`/retail/orders/${cancelledOrder.id}/status`, {
            token: buyer1.token, method: "PATCH", body: { status: "CANCELLED" },
        }), 200);
        const cancelledDetail = expectStatus(await call(`/retail/orders/${cancelledOrder.id}`, { token: buyer1.token }), 200).data;
        assert.equal(cancelledDetail.originalTotalAmount, "200000");
        assert.equal(cancelledDetail.cancelledAmount, "200000");
        assert.equal(cancelledDetail.totalAmount, "0");
        assert.equal(cancelledDetail.refundedAmount, "0");

        // Refunded 2-workshop order (wsA refunded 100000, wsB active 250000)
        const refundedOrder = await placeOrder(buyer1.token, [
            { product: pA, quantity: 1 },
            { product: pB, quantity: 1 },
        ], { recipientName: "Pham Quoc Dung" });
        const attemptRef = randomUUID();
        await prisma.$transaction([
            prisma.retailPaymentAttempt.create({
                data: {
                    reference: attemptRef,
                    orderId: refundedOrder.id,
                    amount: "350000",
                    currency: "VND",
                    status: "PARTIALLY_REFUNDED",
                    transactionId: `TX-${suffix}`,
                    expiresAt: new Date(Date.now() + 900_000),
                    settledAt: new Date(),
                },
            }),
            prisma.retailPaymentRefund.create({
                data: {
                    reference: randomUUID(),
                    attemptReference: attemptRef,
                    artisanId: wsA.artisanId,
                    amount: "100000",
                    transactionId: `RF-${suffix}`,
                },
            }),
            prisma.retailFulfillment.update({
                where: { orderId_artisanId: { orderId: refundedOrder.id, artisanId: wsA.artisanId } },
                data: { status: "CANCELLED", paymentStatus: "REFUNDED" },
            }),
            prisma.retailFulfillment.update({
                where: { orderId_artisanId: { orderId: refundedOrder.id, artisanId: wsB.artisanId } },
                data: { status: "CONFIRMED", paymentStatus: "PAID" },
            }),
            prisma.retailOrder.update({
                where: { id: refundedOrder.id },
                data: { status: "CONFIRMED", paymentStatus: "PAID", totalAmount: "250000" },
            }),
        ]);
        const refundedDetail = expectStatus(await call(`/retail/orders/${refundedOrder.id}`, { token: buyer1.token }), 200).data;
        assert.equal("paymentAttempts" in refundedDetail, false);
        assert.equal(refundedDetail.originalTotalAmount, "350000");
        assert.equal(refundedDetail.cancelledAmount, "100000");
        assert.equal(refundedDetail.totalAmount, "250000");
        assert.equal(refundedDetail.refundedAmount, "100000");
        assert.equal(refundedDetail.fulfillments.find(f => f.artisanId === wsA.artisanId).refundedAmount, "100000");
        assert.equal(refundedDetail.fulfillments.find(f => f.artisanId === wsB.artisanId).refundedAmount, "0");

        const wsASalesAfterRefund = expectStatus(await call("/retail/sales", { token: wsA.token }), 200).data;
        const wsARefunded = wsASalesAfterRefund.find(o => o.id === refundedOrder.id);
        assert.ok(wsARefunded);
        assert.equal(wsARefunded.refundedAmount, "100000");
        assert.equal(wsARefunded.originalTotalAmount, "100000");
        assert.equal(wsARefunded.cancelledAmount, "100000");
        assert.equal(wsARefunded.totalAmount, "0");

        // Another buyer's order (must never leak into buyer1's list or counts)
        const otherBuyerOrder = await placeOrder(buyer2.token, [
            { product: pB, quantity: 2 },
        ], { recipientName: "Khach Khac" });

        // -----------------------------------------------------------------
        // 3. Buyer Retail Orders Search, Filter, Sort & Counts (B#13)
        // -----------------------------------------------------------------
        const allRes = expectStatus(await call("/retail/orders", { token: buyer1.token }), 200);
        assert.equal(allRes.data.length, 4);
        assert.deepEqual(allRes.counts, {
            ALL: 4,
            PENDING: 1,
            CONFIRMED: 2,
            SHIPPING: 0,
            DELIVERED: 0,
            CANCELLED: 1,
        });
        assert.equal(allRes.data.some(o => o.id === otherBuyerOrder.id), false);

        const pendingRes = expectStatus(await call("/retail/orders?status=PENDING", { token: buyer1.token }), 200);
        assert.deepEqual(pendingRes.data.map(o => o.id), [activeOrder.id]);
        assert.deepEqual(pendingRes.counts, allRes.counts);

        const cancelledRes = expectStatus(await call("/retail/orders?status=CANCELLED", { token: buyer1.token }), 200);
        assert.deepEqual(cancelledRes.data.map(o => o.id), [cancelledOrder.id]);

        const allExplicitRes = expectStatus(await call("/retail/orders?status=ALL", { token: buyer1.token }), 200);
        assert.equal(allExplicitRes.data.length, 4);

        // Search by orderCode (case-insensitive)
        const byCode = expectStatus(await call(`/retail/orders?q=${encodeURIComponent(activeOrder.orderCode.toLowerCase())}`, {
            token: buyer1.token,
        }), 200);
        assert.deepEqual(byCode.data.map(o => o.id), [activeOrder.id]);
        assert.equal(byCode.counts.ALL, 1);
        assert.equal(byCode.counts.PENDING, 1);

        // Search by recipientName (case-insensitive)
        const byName = expectStatus(await call(`/retail/orders?q=${encodeURIComponent("tran thi binh")}`, {
            token: buyer1.token,
        }), 200);
        assert.deepEqual(byName.data.map(o => o.id), [partialOrder.id]);

        // Search by productNameAtPurchase (case-insensitive for ASCII in C locale)
        const byProductExact = expectStatus(await call(`/retail/orders?q=${encodeURIComponent("Áo dài gấm vàng")}`, {
            token: buyer1.token,
        }), 200);
        assert.deepEqual(
            new Set(byProductExact.data.map(o => o.id)),
            new Set([activeOrder.id, partialOrder.id, refundedOrder.id]),
        );
        assert.equal(byProductExact.counts.ALL, 3);
        assert.equal(byProductExact.counts.PENDING, 1);
        assert.equal(byProductExact.counts.CONFIRMED, 2);
        assert.equal(byProductExact.counts.CANCELLED, 0);

        // q > 120 chars rejected
        expectStatus(await call(`/retail/orders?q=${"a".repeat(121)}`, { token: buyer1.token }), 400, "VALIDATION_ERROR");

        // Sort oldest vs newest
        const oldest = expectStatus(await call("/retail/orders?sort=oldest", { token: buyer1.token }), 200);
        assert.equal(oldest.data[0].id, activeOrder.id);
        assert.equal(oldest.data[3].id, refundedOrder.id);

        const newest = expectStatus(await call("/retail/orders?sort=newest", { token: buyer1.token }), 200);
        assert.equal(newest.data[0].id, refundedOrder.id);
        assert.equal(newest.data[3].id, activeOrder.id);

        // Sort by totalAmount desc / asc (active totals: 350000, 250000, 250000, 0)
        const totalDesc = expectStatus(await call("/retail/orders?sort=total_desc", { token: buyer1.token }), 200);
        assert.equal(totalDesc.data[0].totalAmount, "350000");
        assert.equal(totalDesc.data[3].totalAmount, "0");

        const totalAsc = expectStatus(await call("/retail/orders?sort=total_asc", { token: buyer1.token }), 200);
        assert.equal(totalAsc.data[0].totalAmount, "0");
        assert.equal(totalAsc.data[3].totalAmount, "350000");
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            const orders = await prisma.retailOrder.findMany({
                where: { buyerId: { in: userIds } },
                select: { orderCode: true },
            });
            for (const { orderCode } of orders) {
                await prisma.notification.deleteMany({ where: { message: { contains: orderCode } } });
            }
            await prisma.review.deleteMany({ where: { buyerId: { in: userIds } } });
            await prisma.retailOrder.deleteMany({ where: { buyerId: { in: userIds } } });
            await prisma.cartItem.deleteMany({ where: { userId: { in: userIds } } });
            await prisma.productBatch.deleteMany({ where: { productId: { in: productIds } } });
            await prisma.product.deleteMany({ where: { id: { in: productIds } } });
            await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        } finally {
            await prisma.$disconnect();
        }
    }
});
