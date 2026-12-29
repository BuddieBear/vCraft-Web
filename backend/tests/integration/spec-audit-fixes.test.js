import assert from "node:assert/strict";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { closeAllNotificationStreams } from "../../src/services/notification-stream.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { coveredLot } from "../lot-fixtures.js";

const ONE_BY_ONE_PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
);

test("audit fixes: assignments, media, analytics periods, workshop references, and notification counts", async () => {
    assertIsolatedTestDatabase();

    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    async function request(path, { method = "GET", body, token, headers = {} } = {}) {
        const requestHeaders = { ...headers };
        if (token) requestHeaders.Authorization = `Bearer ${token}`;
        if (body !== undefined) requestHeaders["Content-Type"] = "application/json";

        const response = await fetch(base + "/api" + path, {
            method,
            headers: requestHeaders,
            body: body === undefined ? undefined : JSON.stringify(body),
        });

        const contentType = response.headers.get("content-type") || "";
        const payload = response.status === 204
            ? null
            : contentType.includes("application/json")
                ? await response.json()
                : await response.text();

        return { status: response.status, headers: response.headers, body: payload };
    }

    async function uploadImage(token, query = "") {
        const form = new FormData();
        form.append("images", new Blob([ONE_BY_ONE_PNG], { type: "image/png" }), "one-by-one.png");

        const response = await fetch(base + "/api/media/images" + query, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: form,
        });

        const contentType = response.headers.get("content-type") || "";
        return {
            status: response.status,
            body: contentType.includes("application/json") ? await response.json() : await response.text(),
        };
    }

    const login = async (identifier, password = process.env.SEED_DEMO_PASSWORD) => {
        const result = await request("/auth/login", {
            method: "POST",
            body: { identifier, password },
        });
        assert.equal(result.status, 200);
        return result.body.data.accessToken;
    };

    try {
        const adminToken = await login("admin@nhaxa.example");
        const buyerToken = await login("buyer@nhaxa.example");

        // NEWS-DRAFT-001: null publishedAt creates an unpublished admin draft.
        const draft = await request("/news", {
            method: "POST",
            token: adminToken,
            body: {
                title: "Draft regression article",
                slug: "draft-regression-article",
                category: "PRICE_ANNOUNCEMENT",
                content: "Draft content",
                publishedAt: null,
            },
        });
        assert.equal(draft.status, 201);
        assert.equal(draft.body.data.publishedAt, null);

        const draftId = draft.body.data.id;
        try {
            const publicDraft = await request("/news/draft-regression-article");
            assert.equal(publicDraft.status, 404);

            const publicNews = await request("/news");
            assert.equal(publicNews.status, 200);
            assert.equal(
                publicNews.body.data.some((article) => article.slug === "draft-regression-article"),
                false,
            );

            const adminNews = await request("/news/admin/list", { token: adminToken });
            assert.equal(adminNews.status, 200);
            const adminDraft = adminNews.body.data.find(
                (article) => article.slug === "draft-regression-article",
            );
            assert.ok(adminDraft);
            assert.equal(adminDraft.publishedAt, null);
        } finally {
            const deletedDraft = await request(`/news/${draftId}`, {
                body: { expectedVersion: 0 },
                method: "DELETE",
                token: adminToken,
            });
            assert.equal(deletedDraft.status, 204);
        }

        const artisanProfile = await prisma.artisanProfile.findFirstOrThrow({
            where: {
                verificationStatus: "APPROVED",
                isSuspended: false,
                user: { role: "ARTISAN", isActive: true },
            },
            include: { user: true },
        });
        const artisanToken = await login(artisanProfile.user.email);

        const futureDeadline = new Date(Date.now() + 5 * 86_400_000)
            .toISOString()
            .slice(0, 10);

        // W-03: ordinary uploads remain public and wholesale attachments use private media.
        const publicUpload = await uploadImage(buyerToken);
        assert.equal(publicUpload.status, 201);
        assert.ok(Array.isArray(publicUpload.body.data.urls));
        assert.equal(publicUpload.body.data.urls.length, 1);
        const [publicUrl] = publicUpload.body.data.urls;
        assert.match(publicUrl, /^\/uploads\/.+\.webp$/);
        const publicImage = await fetch(base + publicUrl);
        assert.equal(publicImage.status, 200);
        assert.match(publicImage.headers.get("content-type") || "", /^image\/webp/);
        await publicImage.arrayBuffer();

        const upload = await uploadImage(buyerToken, "?scope=wholesale");
        assert.equal(upload.status, 201);
        assert.equal(upload.body.data.urls.length, 1);
        assert.match(upload.body.data.urls[0], /^\/api\/media\/wholesale\/[0-9a-f-]{36}\.webp$/);

        const attachmentQuote = await request("/wholesale/quotes", {
            method: "POST",
            token: buyerToken,
            body: {
                title: "Quote with uploaded attachment",
                specifications: "Private attachment regression test",
                targetQuantity: 10,
                deadline: futureDeadline,
                targetArtisanId: artisanProfile.id,
                attachmentUrls: upload.body.data.urls,
                submitMode: "DRAFT",
            },
        });
        assert.equal(attachmentQuote.status, 201);
        assert.deepEqual(attachmentQuote.body.data.attachmentUrls, upload.body.data.urls);

        const batchId = (await prisma.productBatch.findFirst({ select: { id: true } }))?.id ?? "00000000-0000-0000-0000-000000000000";
        const privateAttempt = await uploadImage(buyerToken, `?batchId=${batchId}`);
        assert.equal(privateAttempt.status, 404);

        // W-06: accepting a bid leaves allocation to the admin, and allocation is idempotently guarded.
        const quote = await request("/wholesale/quotes", {
            method: "POST",
            token: buyerToken,
            body: {
                title: "Assignment idempotency regression test",
                specifications: "Accept one artisan bid and assign it once",
                targetQuantity: 10,
                deadline: futureDeadline,
                targetArtisanId: artisanProfile.id,
                submitMode: "SEND",
            },
        });
        assert.equal(quote.status, 201);
        const quoteId = quote.body.data.id;

        const bid = await request(`/wholesale/quotes/${quoteId}/bids`, {
            method: "POST",
            token: artisanToken,
            body: {
                proposedPrice: "1000000.00",
                proposedCompletionDays: 3, maxQuantity: 10, earliestStartDate: vietnamToday(),
                note: "Regression bid",
            },
        });
        assert.equal(bid.status, 201);
        const bidId = bid.body.data.id;

        const accepted = await request(`/wholesale/quotes/${quoteId}/accept`, {
            method: "POST",
            token: buyerToken,
            body: { bidIds: [bidId] },
        });
        assert.equal(accepted.status, 200);

        const allocation = {
            allocations: [{ bidId, quantity: 10 }],
        };
        const firstAssignment = await request(`/wholesale/quotes/${quoteId}/assignments`, {
            method: "POST",
            token: adminToken,
            body: allocation,
        });
        assert.equal(firstAssignment.status, 201);

        const proposed = await request(`/wholesale/quotes/${quoteId}`, { token: buyerToken });
        const confirmed = await request(`/wholesale/quotes/${quoteId}/allocation-response`, {
            method: "POST",
            token: buyerToken,
            body: { expectedVersion: proposed.body.data.revision, approve: true, deliveryEstimateDate: vietnamToday() },
        });
        assert.equal(confirmed.status, 200);

        const secondAssignment = await request(`/wholesale/quotes/${quoteId}/assignments`, {
            method: "POST",
            token: adminToken,
            body: allocation,
        });
        assert.equal(secondAssignment.status, 409);
        assert.equal(secondAssignment.body.error.code, "ALREADY_ASSIGNED");

        // A-01: period-scoped metrics differ, while actionRequired is a live snapshot.
        const product = await prisma.product.findFirstOrThrow({
            where: { isPublished: true, stockQuantity: { gt: 1 } },
            select: { id: true, price: true, saleUnit: true },
        });

        await coveredLot(prisma, product.id, 2);

        async function createRetailOrder() {
            const cart = await request(`/retail/cart/${product.id}`, {
                method: "PUT",
                token: buyerToken,
                body: { quantity: 1 },
            });
            assert.equal(cart.status, 200);

            const checkout = await request("/retail/checkout", {
                method: "POST",
                token: buyerToken,
                body: {
                    recipientName: "Nguyễn Văn An",
                    recipientPhone: "0912345678",
                    shippingAddress: "Số 10 Hàng Đào, Hoàn Kiếm, Hà Nội",
                    paymentMethod: "COD",
                    confirmedItems: [{
                        productId: product.id,
                        saleUnit: product.saleUnit, unitPrice: String(product.price),
                        quantity: 1,
                    }],
                },
            });
            assert.equal(checkout.status, 201);
            return checkout.body.data.id;
        }

        const recentOrderId = await createRetailOrder();
        const oldOrderId = await createRetailOrder();
        assert.ok(recentOrderId);

        const baselinePendingDispatch = await prisma.quotationRequest.count({
            where: { status: "PENDING_DISPATCH" },
        });

        const dispatchQuoteBodies = [
            {
                title: "Current pending dispatch quote",
                specifications: "Current analytics period",
                targetQuantity: 5,
                deadline: futureDeadline,
                submitMode: "DISPATCH",
            },
            {
                title: "Old pending dispatch quote",
                specifications: "Outside seven-day analytics period",
                targetQuantity: 5,
                deadline: futureDeadline,
                submitMode: "DISPATCH",
            },
        ];

        const dispatchQuotes = [];
        for (const body of dispatchQuoteBodies) {
            const result = await request("/wholesale/quotes", {
                method: "POST",
                token: buyerToken,
                body,
            });
            assert.equal(result.status, 201);
            dispatchQuotes.push(result.body.data.id);
        }

        const oldDate = new Date(Date.now() - 20 * 86_400_000);
        await prisma.retailOrder.update({
            where: { id: oldOrderId },
            data: { createdAt: oldDate },
        });
        await prisma.quotationRequest.update({
            where: { id: dispatchQuotes[1] },
            data: { createdAt: oldDate },
        });

        const analytics7 = await request("/admin/analytics?days=7", { token: adminToken });
        const analytics30 = await request("/admin/analytics?days=30", { token: adminToken });
        assert.equal(analytics7.status, 200);
        assert.equal(analytics30.status, 200);

        const shortPeriod = analytics7.body.data;
        const longPeriod = analytics30.body.data;

        assert.notEqual(shortPeriod.retail.totalOrders, longPeriod.retail.totalOrders);
        assert.notEqual(shortPeriod.retail.grossRevenue, longPeriod.retail.grossRevenue);
        assert.notEqual(shortPeriod.wholesale.totalRequests, longPeriod.wholesale.totalRequests);
        assert.notEqual(shortPeriod.periodStart, longPeriod.periodStart);
        assert.equal(shortPeriod.periodEnd, longPeriod.periodEnd);
        const expectedPendingDispatch = baselinePendingDispatch + 2;
        assert.equal(shortPeriod.platform.actionRequired.pendingDispatch, expectedPendingDispatch);
        assert.equal(longPeriod.platform.actionRequired.pendingDispatch, expectedPendingDispatch);

        // M-01: every reference workshop exposes a boolean visitor-opening flag.
        const references = await request("/artisans/reference");
        assert.equal(references.status, 200);
        const referenceBySlug = new Map(references.body.data.map((workshop) => [workshop.slug, workshop]));
        for (const workshop of references.body.data) {
            assert.equal(typeof workshop.isOpenForVisitors, "boolean");
        }
        assert.equal(referenceBySlug.get("vu-viet-silk").isOpenForVisitors, true);
        assert.equal(referenceBySlug.get("htx-hong-tien").isOpenForVisitors, true);
        assert.equal(referenceBySlug.get("nhaxasilk").isOpenForVisitors, false);

        // R-02/R-03: read operations return transactionally computed unread counts.
        const buyer = await prisma.user.findUniqueOrThrow({
            where: { email: "buyer@nhaxa.example" },
        });
        const baselineUnread = await prisma.notification.count({ where: { userId: buyer.id, isRead: false } });
        const notifications = await prisma.notification.createManyAndReturn({
            data: [
                {
                    userId: buyer.id,
                    title: "Regression notification 1",
                    message: "Unread notification",
                    type: "ORDER_STATUS",
                },
                {
                    userId: buyer.id,
                    title: "Regression notification 2",
                    message: "Unread notification",
                    type: "ORDER_STATUS",
                },
            ],
            select: { id: true },
        });

        const readOne = await request(`/notifications/${notifications[0].id}/read`, {
            method: "PATCH",
            token: buyerToken,
        });
        assert.equal(readOne.status, 200);
        assert.deepEqual(readOne.body.data, { updated: true, unreadCount: baselineUnread + 1 });

        const readAll = await request("/notifications/read-all", {
            method: "PATCH",
            token: buyerToken,
        });
        assert.equal(readAll.status, 200);
        assert.deepEqual(readAll.body.data, { updatedCount: baselineUnread + 1, unreadCount: 0 });
    } finally {
        closeAllNotificationStreams();
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
    }
});
