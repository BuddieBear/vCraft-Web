import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { basename, join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { app } from "../../src/app.js";
import { reviewLimit } from "../../src/middlewares/rate-limit.js";
import { prisma } from "../../src/database/prisma.js";
import { uploadDirectory } from "../../src/services/media.service.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("verified reviews enforce completed purchases and keep rating summaries independent of filters", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const tag = "review-qa113-" + randomUUID().slice(0, 8);
    const userIds = [];
    const orderIds = [];
    const productIds = [];
    const tokens = [];
    const uploaded = [];
    let workshopId;
    let quoteId;

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = token ? { Authorization: "Bearer " + token } : {};
        const multipart = body instanceof FormData;
        if (body !== undefined && !multipart) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method, headers, body: multipart ? body : JSON.stringify(body), signal: AbortSignal.timeout(12000),
        });
        return { status: response.status, headers: response.headers, json: response.status === 204 ? null : await response.json() };
    }

    function result(response, status, code) {
        assert.equal(response.status, status, JSON.stringify(response.json?.error));
        if (code) assert.equal(response.json.error.code, code);
        return response.json?.data;
    }

    async function login(identifier) {
        const response = await call("/auth/login", { body: { identifier, password: process.env.SEED_DEMO_PASSWORD } });
        const token = result(response, 200).accessToken;
        tokens.push(token);
        return token;
    }

    async function buyer(name) {
        const email = `${tag}-${name}@example.test`;
        const { id } = result(await call("/auth/register", {
            body: { email, fullName: "Khách kiểm thử " + name, password: process.env.SEED_DEMO_PASSWORD },
        }), 201);
        userIds.push(id);
        return { id, token: await login(email) };
    }

    async function makeProduct(artisanId, note) {
        const item = await prisma.product.create({ data: {
            artisanId, name: "Lụa kiểm thử " + note, slug: tag + "-" + note, price: "120000", stockQuantity: 5,
        } });
        productIds.push(item.id);
        return item;
    }

    async function retail(buyerId, products, status = "PENDING", paymentStatus = "UNPAID") {
        const order = await prisma.retailOrder.create({ data: {
            buyerId, orderCode: tag + "-" + orderIds.length, status, paymentStatus, totalAmount: "120000",
            recipientName: "Khách kiểm thử", recipientPhone: "0912345678", shippingAddress: "Nha Xá, phường Duy Tân",
            items: { create: products.map(item => ({ productId: item.id, artisanId: item.artisanId, quantity: 1, unitPrice: "120000", subtotal: "120000" })) },
            fulfillments: { create: products.map(item => ({ artisanId: item.artisanId, status, paymentStatus })) },
        } });
        orderIds.push(order.id);
        return order;
    }

    const create = (token, body) => call("/reviews", { token, body });
    const assertPrivate = response => assert.equal(response.headers.get("cache-control"), "private, no-store");
    function saved(response) {
        assertPrivate(response);
        const review = result(response, 201);
        assert.equal(review.isVerifiedPurchase, true);
        return review;
    }
    function duplicate(response) {
        assertPrivate(response);
        result(response, 409, "REVIEW_ALREADY_EXISTS");
        assert.equal(response.json.error.message, "Bạn đã gửi đánh giá cho mục này trong đơn hàng rồi.");
    }

    try {
        const [first, second, admin, artisan] = await Promise.all([
            buyer("a"), buyer("b"), login("admin@nhaxa.example"), login("luom-to@nhaxa.example"),
        ]);
        const workshop = await prisma.artisanProfile.create({ data: {
            workshopName: "Xưởng đánh giá " + tag, address: "Nha Xá", latitude: 20.66, longitude: 106.02, verificationStatus: "APPROVED",
            user: { create: { email: tag + "@example.test", passwordHash: "fixture-unusable", fullName: "Nghệ nhân thử nghiệm", role: "ARTISAN" } },
        } });
        userIds.push(workshop.userId);
        workshopId = workshop.id;
        const otherWorkshop = await prisma.artisanProfile.findFirstOrThrow({ where: { user: { email: "luom-to@nhaxa.example" } } });
        const [item, cancelledItem, batchItem] = await Promise.all([
            makeProduct(workshop.id, "retail"), makeProduct(otherWorkshop.id, "cancelled"), makeProduct(workshop.id, "wholesale"),
        ]);
        const order = await retail(first.id, [item, cancelledItem]);
        const comment = '<script type="text/plain">Nội dung thử</script><em>Nhận xét dạng chữ</em>';
        const productBody = { targetType: "PRODUCT", productId: item.id, artisanId: workshopId, retailOrderId: order.id, rating: 5, comment };
        const artisanBody = { targetType: "ARTISAN", artisanId: workshopId, retailOrderId: order.id, rating: 4, comment: "Xưởng giao đúng ngày." };
        for (const [token, status] of [[undefined, 401], [artisan, 403], [admin, 403]]) {
            const response = await create(token, productBody);
            if (token) assertPrivate(response);
            result(response, status, token ? "FORBIDDEN" : "UNAUTHENTICATED");
        }
        for (const [field, values] of [["rating", [0, 6, 3.5, -1]], ["comment", ["", "   ", "a".repeat(10001)]]]) {
            for (const value of values) {
                const response = await create(first.token, { ...productBody, [field]: value });
                assertPrivate(response);
                result(response, 400, "VALIDATION_ERROR");
                assert.equal(response.json.error.fields[0].name, field);
            }
        }
        // Exercise the real per-buyer boundary before starting a separate validation window.
        const invalidTargets = [
            { quotationRequestId: randomUUID() }, { retailOrderId: null }, { productId: null },
            { targetType: "ARTISAN" }, { mediaUrls: Array(5).fill("https://example.test/image.webp") },
        ];
        for (const overrides of invalidTargets.slice(0, 3)) {
            result(await create(first.token, { ...productBody, ...overrides }), 400, "VALIDATION_ERROR");
        }
        const limited = await create(first.token, productBody);
        result(limited, 429, "RATE_LIMITED");
        assertPrivate(limited);
        assert.ok(Number(limited.headers.get("retry-after")) > 0);
        assert.equal(await prisma.review.count({ where: { buyerId: first.id } }), 0);
        result(await create(second.token, productBody), 409, "CONFLICT");
        await reviewLimit.resetKey(first.id);
        for (const overrides of invalidTargets.slice(3)) {
            result(await create(first.token, { ...productBody, ...overrides }), 400, "VALIDATION_ERROR");
        }
        for (const status of ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED"]) {
            await prisma.retailOrder.update({ where: { id: order.id }, data: { status } });
            await prisma.retailFulfillment.updateMany({ where: { orderId: order.id }, data: { status } });
            result(await create(first.token, productBody), 409, "CONFLICT");
        }
        await prisma.retailOrder.update({ where: { id: order.id }, data: { paymentStatus: "PAID" } });
        await prisma.retailFulfillment.updateMany({ where: { orderId: order.id, artisanId: workshopId }, data: { paymentStatus: "PAID" } });
        await prisma.retailFulfillment.updateMany({ where: { orderId: order.id, artisanId: otherWorkshop.id }, data: { status: "CANCELLED" } });
        result(await create(second.token, productBody), 409, "CONFLICT");
        result(await create(first.token, { ...productBody, artisanId: otherWorkshop.id, productId: cancelledItem.id }), 409, "CONFLICT");
        result(await create(first.token, { ...artisanBody, artisanId: otherWorkshop.id }), 409, "CONFLICT");
        result(await create(first.token, { ...productBody, productId: batchItem.id }), 409, "CONFLICT");

        await reviewLimit.resetKey(first.id);
        const photo = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#973d2f" } }).webp().toBuffer();
        const files = new FormData();
        files.append("images", new Blob([photo], { type: "image/webp" }), "review.webp");
        const { urls } = result(await call("/media/images", { token: first.token, body: files }), 201);
        uploaded.push(...urls);
        assert.match(urls[0], /^\/uploads\/[a-f0-9-]{36}\.webp$/);
        const createWithPhoto = () => create(first.token, { ...productBody, mediaUrls: urls });
        const concurrent = await Promise.all([createWithPhoto(), createWithPhoto()]);
        assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
        assert.deepEqual(saved(concurrent.find(response => response.status === 201)).mediaUrls, urls);
        duplicate(concurrent.find(response => response.status === 409));
        duplicate(await createWithPhoto());
        saved(await create(first.token, artisanBody));
        duplicate(await create(first.token, artisanBody));

        const otherOrder = await retail(second.id, [item], "DELIVERED", "PAID");
        saved(await create(second.token, { ...productBody, retailOrderId: otherOrder.id, rating: 3, comment: "Lụa mềm, đúng mẫu." }));

        await reviewLimit.resetKey(first.id);
        const quote = await prisma.quotationRequest.create({ data: {
            buyerId: first.id, title: tag, specifications: "Lụa đặt sỉ", targetQuantity: 1, status: "IN_PRODUCTION",
            deadline: new Date(Date.now() + 86400000),
        } });
        quoteId = quote.id;
        const bid = await prisma.bid.create({ data: {
            quotationRequestId: quote.id, artisanId: workshopId, proposedPrice: "120000", proposedCompletionDays: 3, status: "ACCEPTED",
        } });
        const assignment = await prisma.orderAssignment.create({ data: {
            quotationRequestId: quote.id, artisanId: workshopId, bidId: bid.id, allocatedQuantity: 1, agreedPrice: "120000",
        } });
        const batch = await prisma.productBatch.create({ data: {
            productId: batchItem.id, orderAssignmentId: assignment.id, batchCode: tag, totalQuantity: 1, qrCodeUrl: "/trace/" + tag,
        } });
        const wholesaleArtisan = { targetType: "ARTISAN", artisanId: workshopId, quotationRequestId: quote.id, rating: 2, comment: "Đánh giá xưởng đặt sỉ." };
        const wholesaleProduct = { ...wholesaleArtisan, targetType: "PRODUCT", productId: batchItem.id, rating: 1 };
        result(await create(first.token, wholesaleArtisan), 409, "CONFLICT");
        await prisma.quotationRequest.update({ where: { id: quote.id }, data: { status: "DELIVERED" } });
        result(await create(first.token, wholesaleArtisan), 409, "CONFLICT");
        await prisma.orderAssignment.update({ where: { id: assignment.id }, data: { status: "COMPLETED" } });
        result(await create(first.token, wholesaleProduct), 409, "CONFLICT");
        await prisma.productBatch.update({ where: { id: batch.id }, data: { status: "COMPLETED", completedAt: batch.startedAt } });
        saved(await create(first.token, wholesaleProduct));
        saved(await create(first.token, wholesaleArtisan));
        duplicate(await create(first.token, wholesaleProduct));
        duplicate(await create(first.token, wholesaleArtisan));

        const productPage = "/reviews/products/" + item.slug;
        const workshopPage = "/reviews/artisans/" + workshopId;
        const expected = { averageRating: 4, totalReviews: 2 };
        const distribution = { 5: 1, 4: 0, 3: 1, 2: 0, 1: 0 };
        for (const suffix of ["", "?rating=5", "?rating=5&limit=1", "?rating=1"]) {
            const response = await call(productPage + suffix);
            result(response, 200);
            assert.deepEqual(response.json.summary, expected);
            assert.deepEqual(response.json.distribution, distribution);
            assert.deepEqual(response.json.data.map(review => review.rating).sort(), suffix.includes("rating=5") ? [5] : suffix ? [] : [3, 5]);
            assert.equal(response.json.pagination.hasNext, false);
            if (suffix.includes("rating=5")) {
                assert.equal(response.json.data[0].comment, comment);
                assert.deepEqual(response.json.data[0].mediaUrls, urls);
                assert.equal(response.json.data[0].isVerifiedPurchase, true);
            }
        }
        assert.equal((await call(productPage + "?limit=1")).json.pagination.hasNext, true);
        for (const value of ["0", "6", "abc", "4.5", "05", "+5", " 5 "]) {
            const encoded = encodeURIComponent(value);
            result(await call(productPage + "?rating=" + encoded), 400, "VALIDATION_ERROR");
            result(await call(workshopPage + "?rating=" + encoded), 400, "VALIDATION_ERROR");
        }
        const workshopReviews = await call(workshopPage + "?rating=4&limit=1");
        result(workshopReviews, 200);
        assert.deepEqual(workshopReviews.json.data.map(review => [review.rating, review.targetType]), [[4, "ARTISAN"]]);
        assert.deepEqual(workshopReviews.json.summary, { averageRating: 3, totalReviews: 5 });
        assert.deepEqual(workshopReviews.json.distribution, { 5: 1, 4: 1, 3: 1, 2: 1, 1: 1 });
        assert.equal(workshopReviews.json.pagination.hasNext, false);
        const rollups = { averageRating: true, totalReviews: true };
        const productRollup = await prisma.product.findUniqueOrThrow({ where: { id: item.id }, select: rollups });
        const workshopRollup = await prisma.artisanProfile.findUniqueOrThrow({ where: { id: workshopId }, select: rollups });
        assert.deepEqual([Number(productRollup.averageRating), productRollup.totalReviews], [4, 2]);
        assert.deepEqual([Number(workshopRollup.averageRating), workshopRollup.totalReviews], [3, 5]);
        for (const isPublished of [false, true]) {
            await prisma.product.update({ where: { id: item.id }, data: { isPublished } });
            const { summary } = (await call(workshopPage)).json;
            const profile = result(await call("/artisans/" + workshopId), 200);
            assert.equal(profile.totalReviews, isPublished ? 5 : 3);
            assert.equal(profile.totalReviews, summary.totalReviews);
            assert.equal(Number(profile.averageRating), Number(summary.averageRating.toFixed(2)));
        }
    } finally {
        await Promise.allSettled(tokens.map(token => call("/auth/logout", { token, method: "POST" })));
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            await prisma.$transaction(async tx => {
                if (workshopId) await tx.review.deleteMany({ where: { artisanId: workshopId } });
                if (quoteId) {
                    await tx.productBatch.deleteMany({ where: { orderAssignment: { quotationRequestId: quoteId } } });
                    await tx.orderAssignment.deleteMany({ where: { quotationRequestId: quoteId } });
                    await tx.quotationRequest.delete({ where: { id: quoteId } });
                }
                await tx.retailOrder.deleteMany({ where: { id: { in: orderIds } } });
                await tx.product.deleteMany({ where: { id: { in: productIds } } });
                if (workshopId) await tx.artisanProfile.delete({ where: { id: workshopId } });
                await tx.user.deleteMany({ where: { id: { in: userIds } } });
            });
        } finally {
            await Promise.all([prisma.$disconnect(), ...uploaded.map(url => rm(join(uploadDirectory, basename(url)), { force: true }))]);
        }
    }
});
