import assert from "node:assert/strict";
import test from "node:test";
import { getAdminAnalyticsSnapshot } from "../../src/repositories/admin-analytics.repository.js";
import { app } from "../../src/app.js";
import { createDatabaseAdapter, db } from "../../src/database/adapter.js";
import { prisma } from "../../src/database/prisma.js";
import { closeAllNotificationStreams } from "../../src/services/notification-stream.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { biddingPagePath, quotePagePath, sitePaths } from "../../../frontend/src/site-paths.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { coveredLot } from "../lot-fixtures.js";

async function openSseClient(base, token, query = "") {
    const controller = new AbortController();
    const response = await fetch(base + "/api/notifications/stream" + query, {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
        signal: controller.signal,
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /^text\/event-stream/);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    assert.match(response.headers.get("cache-control"), /\bno-transform\b/);
    assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(response.headers.get("content-encoding"), null);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const queue = [];

    function parseAvailableFrames() {
        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf("\n\n");
            if (!frame.trim()) continue;
            let eventName = "message";
            const dataLines = [];
            for (const line of frame.split("\n")) {
                if (!line || line.startsWith(":")) continue;
                const colon = line.indexOf(":");
                const field = colon === -1 ? line : line.slice(0, colon);
                const raw = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
                if (field === "event") eventName = raw || "message";
                else if (field === "data") dataLines.push(raw);
            }
            if (!dataLines.length) continue;
            const rawData = dataLines.join("\n");
            let data = rawData;
            try { data = JSON.parse(rawData); } catch { /* Keep string */ }
            queue.push({ event: eventName, data });
        }
    }

    async function nextEvent(timeoutMs = 5000) {
        if (queue.length) return queue.shift();
        const deadline = Date.now() + timeoutMs;
        while (!queue.length) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error("Timed out waiting for SSE event");
            let timer;
            const chunk = await Promise.race([
                reader.read(),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error("Timed out reading SSE stream")), remaining);
                }),
            ]).finally(() => clearTimeout(timer));
            if (chunk.done) return null;
            buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
            parseAvailableFrames();
        }
        return queue.shift();
    }

    return {
        nextEvent,
        close() {
            controller.abort();
            reader.cancel().catch(() => {});
        },
    };
}

test("retail analytics respects Vietnam midnight, decimal totals and per-workshop cancellations", async t => {
    assertIsolatedTestDatabase();
    // Use a separate reporting week so orders from other suites cannot affect the totals.
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2050-01-07T12:00:00+07:00") });
    const buyer = await prisma.user.findFirstOrThrow({ where: { role: "BUYER" }, select: { id: true } });
    const products = await prisma.product.findMany({
        where: { artisan: { verificationStatus: "APPROVED", isSuspended: false, user: { email: { endsWith: "@nhaxa.example" } } } },
        distinct: ["artisanId"], select: { id: true, artisanId: true }, take: 2,
    });
    assert.equal(products.length, 2);
    const [active, cancelled] = products;
    const order = (code, createdAt, status, totalAmount) => ({
        orderCode: code, buyerId: buyer.id, createdAt: new Date(createdAt), status, totalAmount,
        recipientName: "QA", recipientPhone: "0900000000", shippingAddress: "QA Nha Xá",
    });
    const orders = [
        order("QA91-BEFORE", "2049-12-31T16:59:59.999Z", "DELIVERED", "99.99"),
        order("QA91-START", "2049-12-31T17:00:00.000Z", "DELIVERED", "20.50"),
        order("QA91-CANCEL", "2050-01-01T05:00:00.000Z", "CANCELLED", "200.75"),
        order("QA91-PENDING", "2050-01-02T17:00:00.000Z", "PENDING", "10.25"),
    ];
    try {
        await prisma.retailOrder.create({ data: {
            ...orders[0],
            fulfillments: { create: { artisanId: active.artisanId, status: "DELIVERED" } },
            items: { create: { productId: active.id, artisanId: active.artisanId, quantity: 1, unitPrice: "99.99", subtotal: "99.99" } },
        } });
        await prisma.retailOrder.create({ data: {
            ...orders[1],
            fulfillments: { create: [
                { artisanId: active.artisanId, status: "DELIVERED" },
                { artisanId: cancelled.artisanId, status: "CANCELLED" },
            ] },
            items: { create: [
                { productId: active.id, artisanId: active.artisanId, quantity: 2, unitPrice: "10.25", subtotal: "20.50" },
                { productId: cancelled.id, artisanId: cancelled.artisanId, quantity: 1, unitPrice: "12.75", subtotal: "12.75" },
            ] },
        } });
        await prisma.retailOrder.createMany({ data: orders.slice(2) });
        const portable = createDatabaseAdapter({ dialect: "portable" });
        const start = new Date(orders[1].createdAt);
        for (const operation of ["listDailyRetailTotals", "listRetailTotalsByWorkshop"]) {
            const expected = await db.analytics[operation](prisma, start);
            const actual = await portable.analytics[operation](prisma, start);
            assert.deepEqual(actual, expected);
        }
        const { retail, topWorkshops } = await getAdminAnalyticsSnapshot({ days: 7 });
        assert.deepEqual(retail.dailySeries.slice(0, 3), [
            { date: "2050-01-01", orderCount: 1, deliveredCount: 1, revenue: "20.50" },
            { date: "2050-01-02", orderCount: 0, deliveredCount: 0, revenue: "0.00" },
            { date: "2050-01-03", orderCount: 1, deliveredCount: 0, revenue: "10.25" },
        ]);
        assert.equal(retail.totalOrders, 3);
        assert.equal(retail.grossRevenue, "30.75");
        assert.equal(retail.deliveredRevenue, "20.50");
        assert.deepEqual(
            topWorkshops.map(w => [w.id, w.retailRevenue, w.retailItemCount, w.isStorefrontVisible]),
            [[active.artisanId, "20.50", 1, false]],
        );

        // Commit a suspension after totals have been read but before resolving the ranking.
        const concurrent = prisma.$extends({ query: { artisanProfile: {
            async findMany({ args, query }) {
                await prisma.artisanProfile.update({ where: { id: active.artisanId }, data: { isSuspended: true } });
                return query(args);
            },
        } } });
        try {
            const during = await getAdminAnalyticsSnapshot({ days: 7 }, concurrent);
            assert.deepEqual(during.topWorkshops, topWorkshops);
            const after = await getAdminAnalyticsSnapshot({ days: 7 });
            assert.deepEqual(after.topWorkshops, []);
        } finally {
            await prisma.artisanProfile.update({ where: { id: active.artisanId }, data: { isSuspended: false } });
        }
    } finally {
        await prisma.retailOrder.deleteMany({ where: { orderCode: { in: orders.map(o => o.orderCode) } } });
    }
});

test("admin analytics dashboard, CSV/JSON export, and real-time SSE notifications", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const sseClients = [];

    async function request(path, { method = "GET", body, token } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + "/api" + path, {
            method,
            headers,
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

    const login = async (identifier, password = process.env.SEED_DEMO_PASSWORD) => {
        const result = await request("/auth/login", { method: "POST", body: { identifier, password } });
        assert.equal(result.status, 200);
        return result.body.data.accessToken;
    };

    try {
        const adminToken = await login("admin@nhaxa.example");
        const buyerToken = await login("buyer@nhaxa.example");
        const artisanUser = await prisma.artisanProfile.findFirstOrThrow({
            where: { verificationStatus: "APPROVED", isSuspended: false, user: { isActive: true, role: "ARTISAN" } },
            include: { user: true },
        });
        const artisanToken = await login(artisanUser.user.email);

        // 1. Authorization & validation guards on analytics and notifications endpoints
        assert.equal((await request("/admin/analytics")).status, 401);
        assert.equal((await request("/admin/analytics", { token: buyerToken })).status, 403);
        assert.equal((await request("/admin/analytics", { token: artisanToken })).status, 403);
        assert.equal((await request("/admin/analytics/export?format=csv", { token: buyerToken })).status, 403);
        assert.equal((await request("/admin/analytics?days=15", { token: adminToken })).status, 400);
        assert.equal((await request("/admin/analytics/export?format=xml", { token: adminToken })).status, 400);

        assert.equal((await request("/notifications/unread-count")).status, 401);
        assert.equal((await request("/notifications/read-all", { method: "PATCH" })).status, 401);
        assert.equal((await fetch(base + "/api/notifications/stream")).status, 401);

        // 2. Dashboard page route & CSP
        const dashboardPage = await fetch(base + sitePaths.dashboard);
        assert.equal(dashboardPage.status, 200);
        assert.match(dashboardPage.headers.get("content-security-policy") || "", /script-src 'self'/);

        // 3. Open SSE streams for Artisan, Buyer, and Admin
        const artisanStream = await openSseClient(base, artisanToken);
        const buyerStream = await openSseClient(base, buyerToken);
        const adminStream = await openSseClient(base, adminToken);
        sseClients.push(artisanStream, buyerStream, adminStream);

        const artisanConnected = await artisanStream.nextEvent();
        assert.equal(artisanConnected.event, "connected");
        assert.equal(typeof artisanConnected.data.unreadCount, "number");

        const buyerConnected = await buyerStream.nextEvent();
        assert.equal(buyerConnected.event, "connected");

        const adminConnected = await adminStream.nextEvent();
        assert.equal(adminConnected.event, "connected");

        // 4. Create a custom workshop with formula-like name to test analytics + CSV injection protection
        const formulaWorkshopRes = await request("/admin/artisans", {
            method: "POST",
            token: adminToken,
            body: {
                email: "formula-workshop@example.test",
                username: "formula_workshop",
                password: process.env.SEED_DEMO_PASSWORD,
                fullName: "Chủ xưởng Formula",
                workshopName: "=SUM(1,2) Xưởng Tơ",
                address: "Nha Xá, Duy Tân",
                latitude: 20.661,
                longitude: 106.024,
            },
        });
        assert.equal(formulaWorkshopRes.status, 201);
        const formulaArtisanId = formulaWorkshopRes.body.data.artisanProfile.id;

        const reviewInfo = await request(`/admin/artisans/${formulaArtisanId}`, { token: adminToken });
        assert.equal(reviewInfo.status, 200);
        const approveRes = await request(`/admin/artisans/${formulaArtisanId}/verification`, {
            method: "PATCH",
            token: adminToken,
            body: { status: "APPROVED", expectedVersion: reviewInfo.body.data.reviewVersion, basis: "Checked the test workshop" },
        });
        assert.equal(approveRes.status, 204);

        const formulaToken = await login("formula-workshop@example.test");
        const formulaStream = await openSseClient(base, formulaToken);
        sseClients.push(formulaStream);
        const formulaConnected = await formulaStream.nextEvent();
        assert.equal(formulaConnected.event, "connected");
        assert.ok(formulaConnected.data.unreadCount >= 1);

        const formulaProductRes = await request("/products", {
            method: "POST",
            token: formulaToken,
            body: {
                name: "Khăn lụa kiểm thử Analytics",
                slug: "khan-lua-kiem-thu-analytics",
                weaveType: "LUA_VAN",
                rawMaterial: "Tơ tằm",
                pricingMode: "FIXED",
                price: "1500000.00",
                saleUnit: "PIECE",
                stockQuantity: 10,
                mediaUrls: ["https://example.test/silk.webp"],
                isPublished: true,
            },
        });
        assert.equal(formulaProductRes.status, 201);
        const formulaProduct = formulaProductRes.body.data;
        await coveredLot(prisma, formulaProduct.id, 10);

        // 5. Buyer adds to cart and checks out -> Artisan receives live SSE notification without polling
        const retailAdmin = await openSseClient(base, adminToken, "?retail=1");
        sseClients.push(retailAdmin);
        assert.equal((await retailAdmin.nextEvent()).event, "connected");
        const addCart = await request(`/retail/cart/${formulaProduct.id}`, {
            method: "PUT",
            token: buyerToken,
            body: { quantity: 2 },
        });
        assert.equal(addCart.status, 200);

        const checkout = await request("/retail/checkout", {
            method: "POST",
            token: buyerToken,
            body: {
                recipientName: "Nguyễn Văn An",
                recipientPhone: "0912345678",
                shippingAddress: "Số 10 Hàng Đào, Hoàn Kiếm, Hà Nội",
                paymentMethod: "COD",
                confirmedItems: [{ productId: formulaProduct.id, saleUnit: formulaProduct.saleUnit, unitPrice: "1500000.00", quantity: 2 }],
            },
        });
        assert.equal(checkout.status, 201);
        const order = checkout.body.data;

        const change = await retailAdmin.nextEvent();
        assert.equal(change.event, "retail-change");
        assert.deepEqual(change.data, {});
        const artisanLiveNote = await formulaStream.nextEvent();
        assert.equal(artisanLiveNote.event, "notification");
        assert.equal(artisanLiveNote.data.title, "Đơn bán lẻ mới");
        assert.equal(artisanLiveNote.data.linkUrl, sitePaths.retailOrders);
        assert.match(artisanLiveNote.data.message, new RegExp(order.orderCode));

        const formulaUnread = await request("/notifications/unread-count", { token: formulaToken });
        assert.equal(formulaUnread.status, 200);
        assert.ok(formulaUnread.body.data.unreadCount >= 2);

        // 6. Wholesale DISPATCH quote -> Admin receives live SSE notification; Artisan bid -> Buyer receives live SSE notification
        const futureDeadline = vietnamToday(new Date(Date.now() + 5 * 86_400_000));
        const dispatchQuoteRes = await request("/wholesale/quotes", {
            method: "POST",
            token: buyerToken,
            body: {
                title: "Đặt 200 khăn lụa sự kiện SSE",
                specifications: "Dệt vân hoa sen, viền thủ công.",
                targetQuantity: 200,
                deadline: futureDeadline,
                maxBudget: "8000000.00",
                submitMode: "DISPATCH",
            },
        });
        assert.equal(dispatchQuoteRes.status, 201);
        const dispatchQuoteId = dispatchQuoteRes.body.data.id;

        const adminLiveNote = await adminStream.nextEvent();
        assert.equal(adminLiveNote.event, "notification");
        assert.equal(adminLiveNote.data.title, "Yêu cầu điều phối đặt sỉ mới");
        assert.equal(adminLiveNote.data.linkUrl, sitePaths.wholesale);

        // Send direct quote to primary artisan, artisan bids -> Buyer receives live SSE notification
        const directQuoteRes = await request("/wholesale/quotes", {
            method: "POST",
            token: buyerToken,
            body: {
                title: "Đơn đặt sỉ kiểm thử SSE Bidding",
                specifications: "Lụa satin trơn cao cấp.",
                targetQuantity: 100,
                deadline: futureDeadline,
                targetArtisanId: artisanUser.id,
                submitMode: "SEND",
            },
        });
        assert.equal(directQuoteRes.status, 201);
        const directQuoteId = directQuoteRes.body.data.id;

        const artisanQuoteEvent = await artisanStream.nextEvent();
        assert.equal(artisanQuoteEvent.event, "notification");
        assert.equal(artisanQuoteEvent.data.type, "QUOTE_REQUEST");
        assert.equal(artisanQuoteEvent.data.linkUrl, biddingPagePath(directQuoteId));

        const bidRes = await request(`/wholesale/quotes/${directQuoteId}/bids`, {
            method: "POST",
            token: artisanToken,
            body: { proposedPrice: "4500000.00", proposedCompletionDays: 3, maxQuantity: 100, earliestStartDate: vietnamToday(), note: "Đảm bảo tiến độ" },
        });
        assert.equal(bidRes.status, 201);

        const buyerLiveNote = await buyerStream.nextEvent();
        assert.equal(buyerLiveNote.event, "notification");
        assert.equal(buyerLiveNote.data.type, "BID_RECEIVED");
        assert.equal(buyerLiveNote.data.linkUrl, quotePagePath(directQuoteId));

        // 7. Mark single read & Mark all read emit unread-count updates over SSE
        const markOne = await request(`/notifications/${buyerLiveNote.data.id}/read`, { method: "PATCH", token: buyerToken });
        assert.equal(markOne.status, 200);
        assert.equal(markOne.body.data.updated, true);
        const buyerCountAfterOne = await buyerStream.nextEvent();
        assert.equal(buyerCountAfterOne.event, "unread-count");

        const markAll = await request("/notifications/read-all", { method: "PATCH", token: formulaToken });
        assert.equal(markAll.status, 200);
        assert.ok(markAll.body.data.updatedCount >= 2);
        const formulaZeroEvent = await formulaStream.nextEvent();
        assert.equal(formulaZeroEvent.event, "unread-count");
        assert.equal(formulaZeroEvent.data.unreadCount, 0);
        assert.equal((await request("/notifications/unread-count", { token: formulaToken })).body.data.unreadCount, 0);

        // 8. Logout revokes active SSE stream immediately
        const logoutRes = await request("/auth/logout", { method: "POST", token: formulaToken });
        assert.equal(logoutRes.status, 200);
        const revokedEvent = await formulaStream.nextEvent();
        assert.equal(revokedEvent.event, "revoked");
        assert.equal(revokedEvent.data.reason, "session_revoked");

        // 9. Verify Admin Analytics aggregation & CSV/JSON export
        const analyticsRes = await request("/admin/analytics?days=30", { token: adminToken });
        assert.equal(analyticsRes.status, 200);
        const analytics = analyticsRes.body.data;
        assert.equal(analytics.rangeDays, 30);
        assert.equal(analytics.retail.dailySeries.length, 30);
        assert.ok(analytics.workshops.approved >= 1);
        assert.ok(Number(analytics.retail.grossRevenue) >= 3000000);
        assert.ok(analytics.wholesale.byStatus.PENDING_DISPATCH >= 1);
        assert.ok(analytics.wholesale.byStatus.ARTISANS_BIDDING >= 1);
        const featuredWorkshop = analytics.topWorkshops.find(w => w.id === formulaArtisanId);
        assert.equal(featuredWorkshop?.retailRevenue, "3000000.00");
        assert.equal(featuredWorkshop.isStorefrontVisible, true);
        assert.ok(analytics.topWorkshops.every(w => !("user" in w) && !("email" in w)));
        assert.equal((await request(`/artisans/${formulaArtisanId}?storefront=true`)).status, 200);
        assert.ok(analytics.platform.actionRequired.pendingDispatch >= 1);

        const csvResponse = await fetch(base + "/api/admin/analytics/export?format=csv&days=7", {
            headers: { Authorization: `Bearer ${adminToken}` },
        });
        assert.equal(csvResponse.status, 200);
        assert.match(csvResponse.headers.get("content-type") || "", /^text\/csv/);
        assert.match(csvResponse.headers.get("content-disposition") || "", /attachment; filename="vcraft-bao-cao-\d{4}-\d{2}-\d{2}\.csv"/);
        const csvBytes = new Uint8Array(await csvResponse.arrayBuffer());
        assert.deepEqual([...csvBytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "CSV export must start with UTF-8 BOM");
        const csvText = new TextDecoder("utf-8", { ignoreBOM: false }).decode(csvBytes);
        assert.ok(csvText.includes("Bao_cao_Ban_quan_ly_vCraft"));
        assert.ok(csvText.includes("'=SUM(1,2) Xưởng Tơ"), "CSV formula injection must be neutralized");

        const jsonExport = await request("/admin/analytics/export?format=json&days=7", { token: adminToken });
        assert.equal(jsonExport.status, 200);
        assert.match(jsonExport.headers.get("content-type") || "", /^application\/json/);
        assert.match(jsonExport.headers.get("content-disposition") || "", /attachment; filename="vcraft-bao-cao-\d{4}-\d{2}-\d{2}\.json"/);
        const parsedJson = jsonExport.body;
        assert.equal(parsedJson.rangeDays, 7);
        assert.equal(parsedJson.retail.dailySeries.length, 7);
        for (const days of [7, 30, 90, 365]) {
            const auth = { token: adminToken };
            const dashboard = await request("/admin/analytics?days=" + days, auth);
            const json = days === 7 ? jsonExport : await request("/admin/analytics/export?format=json&days=" + days, auth);
            const csv = days === 7 ? csvResponse : await request("/admin/analytics/export?format=csv&days=" + days, auth);
            for (const response of [dashboard, json, csv]) {
                assert.equal(response.status, 200);
                assert.equal(response.headers.get("cache-control"), "private, no-store");
            }
            const { retail, topWorkshops } = dashboard.body.data;
            assert.equal(retail.dailySeries.length, days);
            assert.deepEqual(json.body.retail, retail);
            assert.deepEqual(json.body.topWorkshops, topWorkshops);
            const csvLines = new Set((days === 7 ? csvText : csv.body).split("\r\n"));
            assert.ok(csvLines.has("Khoang_thoi_gian_ngay," + days));
            for (const row of retail.dailySeries) {
                assert.ok(csvLines.has([row.date, row.orderCount, row.deliveredCount, row.revenue].join(",")));
            }
        }
        const formulaOwnerId = formulaWorkshopRes.body.data.id;
        await prisma.user.update({ where: { id: formulaOwnerId }, data: { isActive: false } });
        try {
            const unavailable = await request("/admin/analytics?days=30", { token: adminToken });
            assert.equal(unavailable.status, 200);
            const ranked = unavailable.body.data.topWorkshops.find(w => w.id === formulaArtisanId);
            assert.equal(ranked?.retailRevenue, "3000000.00");
            assert.equal(ranked.isStorefrontVisible, false);
            assert.equal((await request(`/artisans/${formulaArtisanId}?storefront=true`)).status, 404);
        } finally {
            await prisma.user.update({ where: { id: formulaOwnerId }, data: { isActive: true } });
        }
    } finally {
        for (const client of sseClients) client.close();
        closeAllNotificationStreams();
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
        await prisma.$disconnect();
    }
});
