import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { reviewLimit } from "../../src/middlewares/rate-limit.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("phase 5 reviews support partial multi-workshop eligibility, artisan inbox, edit, and moderated delete", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const tag = "review-p5-" + randomUUID().slice(0, 8);
    const userIds = [];
    const workshopIds = [];
    const productIds = [];
    const orderIds = [];
    const auditLogIds = [];
    const tokens = [];

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = token ? { Authorization: "Bearer " + token } : {};
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(12000),
        });
        return {
            status: response.status,
            headers: response.headers,
            json: response.status === 204 ? null : await response.json(),
        };
    }

    function expect(response, status, code) {
        assert.equal(response.status, status, JSON.stringify(response.json?.error));
        if (code) assert.equal(response.json?.error?.code, code);
        return response.json?.data;
    }

    const assertPrivate = response => assert.equal(response.headers.get("cache-control"), "private, no-store");

    async function login(identifier) {
        const response = await call("/auth/login", { body: { identifier, password: process.env.SEED_DEMO_PASSWORD } });
        const token = expect(response, 200).accessToken;
        tokens.push(token);
        return token;
    }

    async function makeBuyer(label) {
        const email = `${tag}-${label}@example.test`;
        const { id } = expect(await call("/auth/register", {
            body: { email, fullName: "Khách P5 " + label, password: process.env.SEED_DEMO_PASSWORD },
        }), 201);
        userIds.push(id);
        return { id, token: await login(email) };
    }

    async function makeArtisanWorkshop(label, { verificationStatus = "APPROVED", isSuspended = false } = {}) {
        const email = `${tag}-art-${label}@example.test`;
        const reg = expect(await call("/auth/register", {
            body: { email, fullName: "Nghệ nhân P5 " + label, password: process.env.SEED_DEMO_PASSWORD },
        }), 201);
        userIds.push(reg.id);
        await prisma.user.update({ where: { id: reg.id }, data: { role: "ARTISAN" } });
        const profile = await prisma.artisanProfile.create({
            data: {
                userId: reg.id,
                workshopName: "Xưởng P5 " + label,
                address: "Nha Xá",
                latitude: 20.66,
                longitude: 106.02,
                verificationStatus,
                isSuspended,
            },
        });
        workshopIds.push(profile.id);
        const token = await login(email);
        return { userId: reg.id, id: profile.id, token };
    }

    async function makeProduct(artisanId, label, isPublished = true) {
        const product = await prisma.product.create({
            data: {
                artisanId,
                name: "Lụa P5 " + label,
                slug: `${tag}-${label}`,
                price: "150000",
                stockQuantity: 10,
                isPublished,
            },
        });
        productIds.push(product.id);
        return product;
    }

    try {
        const [buyerA, buyerB, adminToken] = await Promise.all([
            makeBuyer("a"),
            makeBuyer("b"),
            login("admin@nhaxa.example"),
        ]);
        const adminUser = await prisma.user.findUniqueOrThrow({ where: { email: "admin@nhaxa.example" }, select: { id: true } });

        const [workshopA, workshopB, workshopC] = await Promise.all([
            makeArtisanWorkshop("a"),
            makeArtisanWorkshop("b"),
            makeArtisanWorkshop("c"),
        ]);
        const [prodA, prodAUnpub, prodB, prodC] = await Promise.all([
            makeProduct(workshopA.id, "a-pub", true),
            makeProduct(workshopA.id, "a-unpub", false),
            makeProduct(workshopB.id, "b-pub", true),
            makeProduct(workshopC.id, "c-pub", true),
        ]);

        // B#10: Multi-workshop retail order where parent order is NOT DELIVERED/PAID,
        // Workshop A is DELIVERED+PAID, Workshop B is SHIPPING+UNPAID, Workshop C is DELIVERED+UNPAID.
        const multiOrder = await prisma.retailOrder.create({
            data: {
                buyerId: buyerA.id,
                orderCode: tag + "-multi",
                status: "SHIPPING",
                paymentStatus: "UNPAID",
                totalAmount: "600000",
                recipientName: "Khách P5",
                recipientPhone: "0912345678",
                shippingAddress: "Nha Xá, Duy Tân",
                items: {
                    create: [
                        { productId: prodA.id, artisanId: workshopA.id, quantity: 1, unitPrice: "150000", subtotal: "150000" },
                        { productId: prodAUnpub.id, artisanId: workshopA.id, quantity: 1, unitPrice: "150000", subtotal: "150000" },
                        { productId: prodB.id, artisanId: workshopB.id, quantity: 1, unitPrice: "150000", subtotal: "150000" },
                        { productId: prodC.id, artisanId: workshopC.id, quantity: 1, unitPrice: "150000", subtotal: "150000" },
                    ],
                },
                fulfillments: {
                    create: [
                        { artisanId: workshopA.id, status: "DELIVERED", paymentStatus: "PAID" },
                        { artisanId: workshopB.id, status: "SHIPPING", paymentStatus: "UNPAID" },
                        { artisanId: workshopC.id, status: "DELIVERED", paymentStatus: "UNPAID" },
                    ],
                },
            },
        });
        orderIds.push(multiOrder.id);

        // Eligible: Workshop A product + unpublished product + Workshop A itself
        const revProdA = expect(await call("/reviews", {
            token: buyerA.token,
            body: { targetType: "PRODUCT", productId: prodA.id, artisanId: workshopA.id, retailOrderId: multiOrder.id, rating: 5, comment: "Lụa rất đẹp." },
        }), 201);
        const revProdAUnpub = expect(await call("/reviews", {
            token: buyerA.token,
            body: { targetType: "PRODUCT", productId: prodAUnpub.id, artisanId: workshopA.id, retailOrderId: multiOrder.id, rating: 4, comment: "Mẫu cũ chất lượng tốt." },
        }), 201);
        const revArtisanA = expect(await call("/reviews", {
            token: buyerA.token,
            body: { targetType: "ARTISAN", artisanId: workshopA.id, retailOrderId: multiOrder.id, rating: 3, comment: "Đóng gói ổn." },
        }), 201);

        // Ineligible: Workshop B (SHIPPING/UNPAID), Workshop C (DELIVERED/UNPAID), wrong buyer
        for (const body of [
            { targetType: "PRODUCT", productId: prodB.id, artisanId: workshopB.id, retailOrderId: multiOrder.id, rating: 5, comment: "Chưa giao." },
            { targetType: "ARTISAN", artisanId: workshopB.id, retailOrderId: multiOrder.id, rating: 5, comment: "Chưa giao." },
            { targetType: "PRODUCT", productId: prodC.id, artisanId: workshopC.id, retailOrderId: multiOrder.id, rating: 5, comment: "Chưa thanh toán." },
            { targetType: "ARTISAN", artisanId: workshopC.id, retailOrderId: multiOrder.id, rating: 5, comment: "Chưa thanh toán." },
        ]) {
            expect(await call("/reviews", { token: buyerA.token, body }), 409, "CONFLICT");
        }
        expect(await call("/reviews", {
            token: buyerB.token,
            body: { targetType: "ARTISAN", artisanId: workshopA.id, retailOrderId: multiOrder.id, rating: 5, comment: "Không phải đơn của tôi." },
        }), 409, "CONFLICT");

        // B#9: GET /api/reviews/mine auth & visibility (including suspended & pending workshops)
        for (const [token, status, code] of [
            [undefined, 401, "UNAUTHENTICATED"],
            [buyerA.token, 403, "FORBIDDEN"],
            [adminToken, 403, "FORBIDDEN"],
        ]) {
            const res = await call("/reviews/mine", { token });
            if (status === 401) assert.equal(res.headers.get("cache-control"), "no-store");
            else assertPrivate(res);
            expect(res, status, code);
        }

        // Suspend workshop A (while APPROVED, per chk_artisan_suspension_requires_approval) and verify artisan STILL sees all 3 reviews (including unpublished product)
        await prisma.artisanProfile.update({ where: { id: workshopA.id }, data: { isSuspended: true, verificationStatus: "APPROVED" } });
        const mineSuspended = await call("/reviews/mine?page=1&limit=10", { token: workshopA.token });
        assertPrivate(mineSuspended);
        expect(mineSuspended, 200);
        assert.equal(mineSuspended.json.summary.totalReviews, 3);
        // Also verify pending workshop (not suspended) still sees all 3 reviews
        await prisma.artisanProfile.update({ where: { id: workshopA.id }, data: { isSuspended: false, verificationStatus: "PENDING" } });
        const mineAll = await call("/reviews/mine?page=1&limit=10", { token: workshopA.token });
        assertPrivate(mineAll);
        expect(mineAll, 200);
        assert.equal(mineAll.json.summary.totalReviews, 3);
        assert.equal(mineAll.json.summary.averageRating, 4);
        assert.deepEqual(mineAll.json.distribution, { 5: 1, 4: 1, 3: 1, 2: 0, 1: 0 });
        assert.equal(mineAll.json.data.length, 3);
        const pubItem = mineAll.json.data.find(row => row.id === revProdA.id);
        const unpubItem = mineAll.json.data.find(row => row.id === revProdAUnpub.id);
        const artItem = mineAll.json.data.find(row => row.id === revArtisanA.id);
        assert.deepEqual(pubItem.product, { id: prodA.id, name: prodA.name, slug: prodA.slug });
        assert.deepEqual(unpubItem.product, { id: prodAUnpub.id, name: prodAUnpub.name, slug: prodAUnpub.slug });
        assert.equal(artItem.product, null);

        // Filter keeps summary & distribution independent
        const mineFiltered = await call("/reviews/mine?rating=5", { token: workshopA.token });
        assertPrivate(mineFiltered);
        expect(mineFiltered, 200);
        assert.equal(mineFiltered.json.data.length, 1);
        assert.equal(mineFiltered.json.data[0].id, revProdA.id);
        assert.equal(mineFiltered.json.summary.totalReviews, 3);
        assert.deepEqual(mineFiltered.json.distribution, { 5: 1, 4: 1, 3: 1, 2: 0, 1: 0 });

        // Workshop B sees 0 reviews (no cross-workshop leak)
        const mineB = await call("/reviews/mine", { token: workshopB.token });
        assertPrivate(mineB);
        expect(mineB, 200);
        assert.equal(mineB.json.summary.totalReviews, 0);
        assert.equal(mineB.json.data.length, 0);

        // Restore workshop A for rollup verification via public API
        await prisma.artisanProfile.update({ where: { id: workshopA.id }, data: { isSuspended: false, verificationStatus: "APPROVED" } });

        // B#11: PATCH /api/reviews/:id
        await reviewLimit.resetKey(buyerA.id);
        const patchUnauth = await call(`/reviews/${revProdA.id}`, { method: "PATCH", body: { rating: 2 } });
        assert.equal(patchUnauth.headers.get("cache-control"), "no-store");
        expect(patchUnauth, 401, "UNAUTHENTICATED");

        for (const [token, status, code] of [
            [workshopA.token, 403, "FORBIDDEN"],
            [adminToken, 403, "FORBIDDEN"],
            [buyerB.token, 403, "FORBIDDEN"],
        ]) {
            const res = await call(`/reviews/${revProdA.id}`, { method: "PATCH", token, body: { rating: 2 } });
            assertPrivate(res);
            expect(res, status, code);
        }

        expect(await call(`/reviews/${randomUUID()}`, { method: "PATCH", token: buyerA.token, body: { rating: 2 } }), 404, "NOT_FOUND");

        for (const badBody of [
            {},
            { comment: "   " },
            { comment: "a".repeat(10001) },
            { rating: 0 },
            { rating: 6 },
            { rating: 3.5 },
            { mediaUrls: Array(5).fill("https://example.test/x.webp") },
        ]) {
            const res = await call(`/reviews/${revProdA.id}`, { method: "PATCH", token: buyerA.token, body: badBody });
            assertPrivate(res);
            expect(res, 400, "VALIDATION_ERROR");
        }

        await reviewLimit.resetKey(buyerA.id);
        const patched = await call(`/reviews/${revProdA.id}`, {
            method: "PATCH",
            token: buyerA.token,
            body: { rating: 2, comment: "  Đã cập nhật nhận xét.  ", mediaUrls: ["https://example.test/updated.webp"] },
        });
        assertPrivate(patched);
        const updatedReview = expect(patched, 200);
        assert.equal(updatedReview.rating, 2);
        assert.equal(updatedReview.comment, "Đã cập nhật nhận xét.");
        assert.deepEqual(updatedReview.mediaUrls, ["https://example.test/updated.webp"]);

        // DB triggers updated rollups after PATCH: product A = 2 (1), workshop A = (2+4+3)/3 = 3 (3)
        const afterPatchProduct = await prisma.product.findUniqueOrThrow({ where: { id: prodA.id }, select: { averageRating: true, totalReviews: true } });
        const afterPatchWorkshop = await prisma.artisanProfile.findUniqueOrThrow({ where: { id: workshopA.id }, select: { averageRating: true, totalReviews: true } });
        assert.deepEqual([Number(afterPatchProduct.averageRating), afterPatchProduct.totalReviews], [2, 1]);
        assert.deepEqual([Number(afterPatchWorkshop.averageRating), afterPatchWorkshop.totalReviews], [3, 3]);

        // B#11: DELETE /api/reviews/:id (auth checks)
        const delUnauth = await call(`/reviews/${revArtisanA.id}`, { method: "DELETE" });
        assert.equal(delUnauth.headers.get("cache-control"), "no-store");
        expect(delUnauth, 401, "UNAUTHENTICATED");

        for (const token of [workshopA.token, buyerB.token]) {
            const res = await call(`/reviews/${revArtisanA.id}`, { method: "DELETE", token });
            assertPrivate(res);
            expect(res, 403, "FORBIDDEN");
        }
        expect(await call(`/reviews/${randomUUID()}`, { method: "DELETE", token: adminToken }), 404, "NOT_FOUND");

        // Buyer deletes own review (no AuditLog)
        const buyerDelete = await call(`/reviews/${revArtisanA.id}`, { method: "DELETE", token: buyerA.token });
        assertPrivate(buyerDelete);
        assert.equal(buyerDelete.status, 204);
        assert.equal(await prisma.review.findUnique({ where: { id: revArtisanA.id } }), null);
        assert.equal(await prisma.auditLog.count({ where: { action: "REVIEW_DELETED", targetRecordId: revArtisanA.id } }), 0);

        // Workshop A rollup now (2+4)/2 = 3 (2)
        const afterBuyerDelWorkshop = await prisma.artisanProfile.findUniqueOrThrow({ where: { id: workshopA.id }, select: { averageRating: true, totalReviews: true } });
        assert.deepEqual([Number(afterBuyerDelWorkshop.averageRating), afterBuyerDelWorkshop.totalReviews], [3, 2]);

        // Admin deletes review with reason -> AuditLog created with REVIEW_DELETED
        const adminDelete = await call(`/reviews/${revProdA.id}`, {
            method: "DELETE",
            token: adminToken,
            body: { reason: "Nội dung spam kiểm duyệt" },
        });
        assertPrivate(adminDelete);
        assert.equal(adminDelete.status, 204);
        assert.equal(await prisma.review.findUnique({ where: { id: revProdA.id } }), null);

        const log = await prisma.auditLog.findFirstOrThrow({
            where: { action: "REVIEW_DELETED", targetTable: "reviews", targetRecordId: revProdA.id },
        });
        auditLogIds.push(log.id);
        assert.equal(log.userId, adminUser.id);
        assert.deepEqual(log.metadata, {
            reason: "Nội dung spam kiểm duyệt",
            authorId: buyerA.id,
            targetType: "PRODUCT",
            targetId: prodA.id,
            rating: 2,
        });

        // Product A rollup reset to 0 reviews; Workshop A rollup now 4 (1)
        const afterAdminDelProduct = await prisma.product.findUniqueOrThrow({ where: { id: prodA.id }, select: { totalReviews: true } });
        const afterAdminDelWorkshop = await prisma.artisanProfile.findUniqueOrThrow({ where: { id: workshopA.id }, select: { averageRating: true, totalReviews: true } });
        assert.equal(afterAdminDelProduct.totalReviews, 0);
        assert.deepEqual([Number(afterAdminDelWorkshop.averageRating), afterAdminDelWorkshop.totalReviews], [4, 1]);
    } finally {
        await Promise.allSettled(tokens.map(token => call("/auth/logout", { token, method: "POST" })));
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            await prisma.$transaction(async tx => {
                if (auditLogIds.length) await tx.auditLog.deleteMany({ where: { id: { in: auditLogIds } } });
                if (workshopIds.length) await tx.review.deleteMany({ where: { artisanId: { in: workshopIds } } });
                if (orderIds.length) await tx.retailOrder.deleteMany({ where: { id: { in: orderIds } } });
                if (productIds.length) await tx.product.deleteMany({ where: { id: { in: productIds } } });
                if (workshopIds.length) await tx.artisanProfile.deleteMany({ where: { id: { in: workshopIds } } });
                if (userIds.length) await tx.user.deleteMany({ where: { id: { in: userIds } } });
            });
        } finally {
            await prisma.$disconnect();
        }
    }
});
