import assert from "node:assert/strict";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import test from "node:test";
import sharp from "sharp";

import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { closeAllNotificationStreams } from "../../src/services/notification-stream.js";
import { validateImageFiles } from "../../../frontend/src/data/upload-validation.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { coveredLot, evidenceImage } from "../lot-fixtures.js";

async function openSseStream(base, token) {
    const controller = new AbortController();
    const response = await fetch(`${base}/api/notifications/stream`, {
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: "text/event-stream",
        },
        signal: controller.signal,
    });

    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /^text\/event-stream/);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const queue = [];
    let buffer = "";
    let ended = false;

    function parse() {
        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf("\n\n");

            let event = "message";
            const data = [];
            for (const line of frame.split("\n")) {
                if (!line || line.startsWith(":")) continue;
                const sep = line.indexOf(":");
                const field = sep === -1 ? line : line.slice(0, sep);
                const val = sep === -1 ? "" : line.slice(sep + 1).replace(/^ /, "");
                if (field === "event") event = val || "message";
                if (field === "data") data.push(val);
            }
            if (!data.length) continue;
            const raw = data.join("\n");
            let parsed = raw;
            try { parsed = JSON.parse(raw); } catch { /* plain text */ }
            queue.push({ event, data: parsed });
        }
    }

    async function nextEvent(timeoutMs = 10_000) {
        if (queue.length) return queue.shift();
        if (ended) return null;

        const deadline = Date.now() + timeoutMs;
        while (!queue.length) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error("Timed out waiting for SSE event");
            let timer;
            const chunk = await Promise.race([
                reader.read(),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error("Timed out waiting for SSE chunk")), remaining);
                }),
            ]).finally(() => clearTimeout(timer));
            if (chunk.done) {
                ended = true;
                parse();
                return queue.length ? queue.shift() : null;
            }
            buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, "\n");
            parse();
        }
        return queue.shift();
    }

    function close() {
        controller.abort();
        reader.cancel().catch(() => {});
    }

    return { nextEvent, close };
}

test("section 1.5 edge cases: optimistic locking, expired deadlines, batch mismatch, duplicate assignment, upload validation, and SSE revocation", async () => {
    assertIsolatedTestDatabase();

    const server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const sseClients = [];

    async function request(path, { method = "GET", token, body } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        let payload;
        if (body instanceof FormData) {
            payload = body;
        } else if (body !== undefined) {
            headers["Content-Type"] = "application/json";
            payload = JSON.stringify(body);
        }
        const response = await fetch(`${base}/api${path}`, { method, headers, body: payload });
        const text = await response.text();
        let parsed = null;
        if (text) {
            try { parsed = JSON.parse(text); } catch { parsed = text; }
        }
        return { status: response.status, body: parsed, headers: response.headers };
    }

    async function assertStatus(path, expected, options = {}) {
        const res = await request(path, options);
        assert.equal(res.status, expected, `${options.method || "GET"} ${path}: ${JSON.stringify(res.body)}`);
        return res;
    }

    async function login(identifier, password = process.env.SEED_DEMO_PASSWORD) {
        const res = await assertStatus("/auth/login", 200, {
            method: "POST",
            body: { identifier, password },
        });
        return res.body.data.accessToken;
    }

    try {
        const adminToken = await login("admin@nhaxa.example");
        const buyerToken = await login("buyer@nhaxa.example");
        const buyerUser = await prisma.user.findUniqueOrThrow({ where: { email: "buyer@nhaxa.example" } });

        const artisans = await prisma.artisanProfile.findMany({
            where: {
                verificationStatus: "APPROVED",
                isSuspended: false,
                user: { role: "ARTISAN", isActive: true, email: { endsWith: "@nhaxa.example" } },
            },
            include: { user: true },
            orderBy: { id: "asc" },
            take: 2,
        });
        assert.equal(artisans.length, 2);
        const [artisan1, artisan2] = artisans;
        const artisan1Token = await login(artisan1.user.email);
        const artisan2Token = await login(artisan2.user.email);

        const futureDeadline = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
        const pastDeadline = new Date(Date.now() - 48 * 3600_000);

        // =========================================================================
        // EC1A: Admin 2-tab workshop approval & suspension (expectedVersion)
        // =========================================================================
        const uniqueSuffix = Date.now().toString(36);
        const issuedEmail = `ec15-artisan-${uniqueSuffix}@example.com`;
        await assertStatus("/admin/artisans", 201, {
            method: "POST",
            token: adminToken,
            body: {
                email: issuedEmail,
                username: `ec15_${uniqueSuffix}`,
                password: "TempWorkshopPassword123!",
                fullName: "Nghệ nhân EC15",
                workshopName: `Xưởng EC15 ${uniqueSuffix}`,
                address: "Làng lụa Nha Xá, Duy Tiên, Hà Nam",
                latitude: 20.6295,
                longitude: 105.9845,
            },
        });
        const pendingList = await assertStatus("/admin/artisans?status=PENDING&limit=50", 200, { token: adminToken });
        const pendingItem = pendingList.body.data.find((w) => w.user.email === issuedEmail);
        assert.ok(pendingItem, "Issued PENDING workshop must appear in admin list");
        assert.equal(typeof pendingItem.reviewVersion, "number");

        const reviewDetail = await assertStatus(`/admin/artisans/${pendingItem.id}`, 200, { token: adminToken });
        const initialVersion = reviewDetail.body.data.reviewVersion;
        assert.equal(typeof initialVersion, "number");

        // Tab 1 approves -> 204
        await assertStatus(`/admin/artisans/${pendingItem.id}/verification`, 204, {
            method: "PATCH",
            token: adminToken,
            body: { status: "APPROVED", expectedVersion: initialVersion, basis: "Checked the test workshop" },
        });
        // Tab 2 tries stale expectedVersion -> 409
        const staleVerify = await assertStatus(`/admin/artisans/${pendingItem.id}/verification`, 409, {
            method: "PATCH",
            token: adminToken,
            body: { status: "APPROVED", expectedVersion: initialVersion, basis: "Checked the test workshop" },
        });
        assert.match(staleVerify.body.error.message, /thay đổi|xử lý/i);

        // Approved list exposes reviewVersion for suspension optimistic locking
        const approvedList = await assertStatus("/admin/artisans?status=APPROVED&limit=50", 200, { token: adminToken });
        const approvedItem = approvedList.body.data.find((w) => w.id === pendingItem.id);
        assert.ok(approvedItem);
        assert.equal(approvedItem.reviewVersion, initialVersion + 1);

        // Tab 1 suspends with expectedVersion -> 204
        await assertStatus(`/admin/artisans/${pendingItem.id}/suspension`, 204, {
            method: "PATCH",
            token: adminToken,
            body: { isSuspended: true, expectedVersion: approvedItem.reviewVersion },
        });
        // Tab 2 tries suspending/unsuspending with STALE expectedVersion -> 409
        const staleSuspend = await assertStatus(`/admin/artisans/${pendingItem.id}/suspension`, 409, {
            method: "PATCH",
            token: adminToken,
            body: { isSuspended: false, expectedVersion: approvedItem.reviewVersion },
        });
        assert.match(staleSuspend.body.error.message, /thay đổi/i);

        // Unsuspend with fresh expectedVersion -> 204
        await assertStatus(`/admin/artisans/${pendingItem.id}/suspension`, 204, {
            method: "PATCH",
            token: adminToken,
            body: { isSuspended: false, expectedVersion: approvedItem.reviewVersion + 1 },
        });

        // =========================================================================
        // EC1B: Buyer accepts when Artisan just edited price (BID_STATE_CHANGED)
        // =========================================================================
        const q1b = await assertStatus("/wholesale/quotes", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                title: "EC15 Stale Bid Test",
                specifications: "Kiểm thử BID_STATE_CHANGED khi nghệ nhân vừa sửa giá.",
                targetQuantity: 30,
                deadline: futureDeadline,
                targetArtisanId: artisan1.id,
                submitMode: "SEND",
            },
        });
        const q1bId = q1b.body.data.id;
        const bid1b = await assertStatus(`/wholesale/quotes/${q1bId}/bids`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { proposedPrice: "6000000", proposedCompletionDays: 10, maxQuantity: 30, earliestStartDate: vietnamToday(), note: "Giá ban đầu" },
        });
        const bid1bId = bid1b.body.data.id;
        assert.equal(bid1b.body.data.revision, 0);

        // Artisan edits price (revision 0 -> 1)
        const bid1bEdited = await assertStatus(`/wholesale/quotes/${q1bId}/bids`, 200, {
            method: "PATCH",
            token: artisan1Token,
            body: { proposedPrice: "6500000", proposedCompletionDays: 10, maxQuantity: 30, earliestStartDate: vietnamToday(), note: "Giá cập nhật", expectedRevision: 0 },
        });
        assert.equal(bid1bEdited.body.data.revision, 1);

        // Buyer accepts with stale revision 0 -> 409 BID_STATE_CHANGED
        const staleAccept = await assertStatus(`/wholesale/quotes/${q1bId}/accept`, 409, {
            method: "POST",
            token: buyerToken,
            body: { bidIds: [bid1bId], bidVersions: { [bid1bId]: 0 } },
        });
        assert.equal(staleAccept.body.error.code, "BID_STATE_CHANGED");
        assert.match(staleAccept.body.error.message, /báo giá vừa thay đổi/i);

        // =========================================================================
        // EC1C: Artisan edits product when stock was just decremented (STALE_STOCK / STALE_PRODUCT)
        // =========================================================================
        const productBase = {
            name: `Lụa EC15 ${uniqueSuffix}`,
            slug: `lua-ec15-${uniqueSuffix}`,
            weaveType: "LUA_VAN",
            rawMaterial: "100% tơ tằm Nha Xá",
            description: "Sản phẩm kiểm thử optimistic lock tồn kho.",
            pricingMode: "FIXED",
            price: "500000",
            saleUnit: "PIECE",
            stockQuantity: 10,
            mediaUrls: [],
            isPublished: true,
            productionSteps: ["Dệt lụa", "Hoàn thiện"],
        };
        const createdProduct = await assertStatus("/products", 201, {
            method: "POST",
            token: artisan1Token,
            body: productBase,
        });
        const productId = createdProduct.body.data.id;
        await coveredLot(prisma, productId, productBase.stockQuantity);

        // Buyer orders 2 units -> stock decrements from 10 to 8
        await assertStatus(`/retail/cart/${productId}`, 200, {
            method: "PUT",
            token: buyerToken,
            body: { quantity: 2 },
        });
        const cartRes = await assertStatus("/retail/cart", 200, { token: buyerToken });
        const cartItems = Array.isArray(cartRes.body.data) ? cartRes.body.data : cartRes.body.data.items;
        const confirmedItems = cartItems.map((item) => ({
            productId: item.productId ?? item.product.id, saleUnit: item.product.saleUnit,
            quantity: item.quantity,
            unitPrice: String(item.product.price),
        }));
        await assertStatus("/retail/checkout", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                recipientName: "Khách kiểm thử EC15",
                recipientPhone: "0912345678",
                shippingAddress: "Thôn Nha Xá, xã Mộc Nam, thị xã Duy Tiên, Hà Nam",
                paymentMethod: "COD",
                confirmedItems,
            },
        });

        // Artisan edits with stale expectedStockQuantity: 10 -> 409 STALE_STOCK
        const staleStockRes = await assertStatus(`/products/${productId}`, 409, {
            method: "PUT",
            token: artisan1Token,
            body: { ...productBase, stockQuantity: 12, expectedStockQuantity: 10, expectedRevision: 0 },
        });
        assert.equal(staleStockRes.body.error.code, "STALE_STOCK");
        assert.match(staleStockRes.body.error.message, /Tồn kho đã thay đổi/i);

        // Artisan updates with fresh expectedStockQuantity: 8, expectedRevision: 0 -> 200 (revision -> 1)
        const updatedProduct = await assertStatus(`/products/${productId}`, 200, {
            method: "PUT",
            token: artisan1Token,
            body: { ...productBase, stockQuantity: 8, price: "520000", expectedStockQuantity: 8, expectedRevision: 0 },
        });
        assert.equal(updatedProduct.body.data.revision, 1);

        // Stale expectedRevision: 0 -> 409 STALE_PRODUCT
        const staleRevRes = await assertStatus(`/products/${productId}`, 409, {
            method: "PUT",
            token: artisan1Token,
            body: { ...productBase, stockQuantity: 8, price: "530000", expectedStockQuantity: 8, expectedRevision: 0 },
        });
        assert.equal(staleRevRes.body.error.code, "STALE_PRODUCT");
        assert.match(staleRevRes.body.error.message, /Sản phẩm đã thay đổi/i);

        // =========================================================================
        // EC2: Expired deadline blocks bidding/accepting/dispatch; Admin close-dispatch closes it
        // =========================================================================
        const q2a = await assertStatus("/wholesale/quotes", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                title: "EC15 Expired Bidding Quote",
                specifications: "Kiểm thử quá hạn chào giá và chốt đơn.",
                targetQuantity: 40,
                deadline: futureDeadline,
                artisanIds: [artisan1.id, artisan2.id],
                submitMode: "SEND",
            },
        });
        const q2aId = q2a.body.data.id;
        const bid2a = await assertStatus(`/wholesale/quotes/${q2aId}/bids`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { proposedPrice: "8000000", proposedCompletionDays: 12, maxQuantity: 40, earliestStartDate: vietnamToday() },
        });
        await prisma.quotationRequest.update({ where: { id: q2aId }, data: { deadline: pastDeadline } });

        const expNewBid = await assertStatus(`/wholesale/quotes/${q2aId}/bids`, 409, {
            method: "POST",
            token: artisan2Token,
            body: { proposedPrice: "7900000", proposedCompletionDays: 11, maxQuantity: 40, earliestStartDate: vietnamToday() },
        });
        assert.equal(expNewBid.body.error.code, "QUOTE_EXPIRED");

        const expEditBid = await assertStatus(`/wholesale/quotes/${q2aId}/bids`, 409, {
            method: "PATCH",
            token: artisan1Token,
            body: { proposedPrice: "8100000", proposedCompletionDays: 12, maxQuantity: 40, earliestStartDate: vietnamToday(), expectedRevision: 0 },
        });
        assert.equal(expEditBid.body.error.code, "QUOTE_EXPIRED");

        const expAccept = await assertStatus(`/wholesale/quotes/${q2aId}/accept`, 409, {
            method: "POST",
            token: buyerToken,
            body: { bidIds: [bid2a.body.data.id], bidVersions: { [bid2a.body.data.id]: 0 } },
        });
        assert.equal(expAccept.body.error.code, "QUOTE_EXPIRED");

        // Expired PENDING_DISPATCH -> dispatch blocked, close-dispatch succeeds -> CANCELLED
        const q2b = await assertStatus("/wholesale/quotes", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                title: "EC15 Expired Dispatch Quote",
                specifications: "Kiểm thử close-dispatch của Ban quản lý.",
                targetQuantity: 25,
                deadline: futureDeadline,
                submitMode: "DISPATCH",
            },
        });
        const q2bId = q2b.body.data.id;
        await prisma.quotationRequest.update({ where: { id: q2bId }, data: { deadline: pastDeadline } });

        const expDispatch = await assertStatus(`/wholesale/quotes/${q2bId}/dispatch`, 409, {
            method: "POST",
            token: adminToken,
            body: { artisanIds: [artisan1.id] },
        });
        assert.equal(expDispatch.body.error.code, "QUOTE_EXPIRED");

        const closedDispatch = await assertStatus(`/wholesale/quotes/${q2bId}/close-dispatch`, 200, {
            method: "POST",
            token: adminToken,
        });
        assert.equal(closedDispatch.body.data.status, "CANCELLED");

        // =========================================================================
        // EC3: Batch quantity mismatch & unfinished batches block READY_FOR_DELIVERY
        // =========================================================================
        const q3 = await assertStatus("/wholesale/quotes", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                title: "EC15 Batch Mismatch Quote",
                specifications: "Kiểm thử chặn READY_FOR_DELIVERY khi thiếu lô hoặc lô chưa hoàn thành.",
                targetQuantity: 50,
                deadline: futureDeadline,
                targetArtisanId: artisan1.id,
                submitMode: "SEND",
            },
        });
        const q3Id = q3.body.data.id;
        const bid3 = await assertStatus(`/wholesale/quotes/${q3Id}/bids`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { proposedPrice: "10000000", proposedCompletionDays: 10, maxQuantity: 50, earliestStartDate: vietnamToday() },
        });
        const bid3Id = bid3.body.data.id;
        await assertStatus(`/wholesale/quotes/${q3Id}/accept`, 200, {
            method: "POST",
            token: buyerToken,
            body: {
                bidIds: [bid3Id],
                allocations: [{ bidId: bid3Id, quantity: 50 }],
                deliveryEstimateDate: vietnamToday(),
                bidVersions: { [bid3Id]: 0 },
            },
        });

        const assignmentsRes = await assertStatus("/wholesale/assignments?limit=50", 200, { token: artisan1Token });
        const assignment3 = assignmentsRes.body.data.find((a) => a.quotationRequestId === q3Id);
        assert.ok(assignment3, "Assignment for EC3 must exist");

        await assertStatus(`/wholesale/assignments/${assignment3.id}`, 200, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "IN_PRODUCTION" },
        });

        // 0 batches -> 409 BATCH_QUANTITY_MISMATCH
        const zeroBatches = await assertStatus(`/wholesale/assignments/${assignment3.id}`, 409, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "READY_FOR_DELIVERY" },
        });
        assert.equal(zeroBatches.body.error.code, "BATCH_QUANTITY_MISMATCH");
        assert.match(zeroBatches.body.error.message, /chưa khớp/i);

        // Create Batch 1 (30) unfinished -> 409 BATCHES_INCOMPLETE
        const batch1 = await assertStatus("/traceability/batches", 201, {
            method: "POST",
            token: artisan1Token,
            body: {
                productId,
                orderAssignmentId: assignment3.id,
                batchCode: `EC15-B1-${uniqueSuffix}`,
                totalQuantity: 30,
            },
        });
        const batch1Id = batch1.body.data.id;
        const unfinishedRes = await assertStatus(`/wholesale/assignments/${assignment3.id}`, 409, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "READY_FOR_DELIVERY" },
        });
        assert.equal(unfinishedRes.body.error.code, "BATCHES_INCOMPLETE");
        assert.match(unfinishedRes.body.error.message, /chưa hoàn thành/i);

        // Complete Batch 1 (30 < 50) -> 409 BATCH_QUANTITY_MISMATCH
        await assertStatus(`/traceability/batches/${batch1Id}/logs`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { stepOrder: 1, stageTitle: "Dệt lụa", description: "Hoàn thành dệt 30 cái", evidenceImageUrls: [await evidenceImage(batch1Id)] },
        });
        await assertStatus(`/traceability/batches/${batch1Id}/logs`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { stepOrder: 2, stageTitle: "Hoàn thiện", description: "Kiểm tra xong 30 cái" },
        });
        await assertStatus(`/traceability/batches/${batch1Id}/complete`, 200, {
            method: "POST",
            token: artisan1Token,
        });

        const underQtyRes = await assertStatus(`/wholesale/assignments/${assignment3.id}`, 409, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "READY_FOR_DELIVERY" },
        });
        assert.equal(underQtyRes.body.error.code, "BATCH_QUANTITY_MISMATCH");
        assert.match(underQtyRes.body.error.message, /chưa khớp/i);

        // Complete Batch 2 (20 -> total 50 === 50) -> READY_FOR_DELIVERY 200
        const batch2 = await assertStatus("/traceability/batches", 201, {
            method: "POST",
            token: artisan1Token,
            body: {
                productId,
                orderAssignmentId: assignment3.id,
                batchCode: `EC15-B2-${uniqueSuffix}`,
                totalQuantity: 20,
            },
        });
        const batch2Id = batch2.body.data.id;
        await assertStatus(`/traceability/batches/${batch2Id}/logs`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { stepOrder: 1, stageTitle: "Dệt lụa", description: "Hoàn thành dệt 20 cái", evidenceImageUrls: [await evidenceImage(batch2Id)] },
        });
        await assertStatus(`/traceability/batches/${batch2Id}/logs`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { stepOrder: 2, stageTitle: "Hoàn thiện", description: "Kiểm tra xong 20 cái" },
        });
        await assertStatus(`/traceability/batches/${batch2Id}/complete`, 200, {
            method: "POST",
            token: artisan1Token,
        });

        const readyOk = await assertStatus(`/wholesale/assignments/${assignment3.id}`, 200, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "READY_FOR_DELIVERY" },
        });
        assert.equal(readyOk.body.data.status, "READY_FOR_DELIVERY");

        // =========================================================================
        // EC4: Duplicate admin assignment -> 409 ALREADY_ASSIGNED
        // =========================================================================
        const q4 = await assertStatus("/wholesale/quotes", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                title: "EC15 Duplicate Assignment Quote",
                specifications: "Kiểm thử phân công lặp 409 ALREADY_ASSIGNED.",
                targetQuantity: 20,
                deadline: futureDeadline,
                targetArtisanId: artisan1.id,
                submitMode: "SEND",
            },
        });
        const q4Id = q4.body.data.id;
        const bid4 = await assertStatus(`/wholesale/quotes/${q4Id}/bids`, 201, {
            method: "POST",
            token: artisan1Token,
            body: { proposedPrice: "4000000", proposedCompletionDays: 8, maxQuantity: 20, earliestStartDate: vietnamToday() },
        });
        const bid4Id = bid4.body.data.id;
        await assertStatus(`/wholesale/quotes/${q4Id}/accept`, 200, {
            method: "POST",
            token: buyerToken,
            body: { bidIds: [bid4Id], bidVersions: { [bid4Id]: 0 } },
        });

        await assertStatus(`/wholesale/quotes/${q4Id}/assignments`, 201, {
            method: "POST",
            token: adminToken,
            body: { allocations: [{ bidId: bid4Id, quantity: 20 }] },
        });
        const proposed = await assertStatus(`/wholesale/quotes/${q4Id}`, 200, { token: buyerToken });
        assert.deepEqual(proposed.body.data.assignments, []);
        await assertStatus(`/wholesale/quotes/${q4Id}/allocation-response`, 200, {
            method: "POST",
            token: buyerToken,
            body: { expectedVersion: proposed.body.data.revision, approve: true, deliveryEstimateDate: vietnamToday() },
        });
        const dupAssign = await assertStatus(`/wholesale/quotes/${q4Id}/assignments`, 409, {
            method: "POST",
            token: adminToken,
            body: { allocations: [{ bidId: bid4Id, quantity: 20 }] },
        });
        assert.equal(dupAssign.body.error.code, "ALREADY_ASSIGNED");
        assert.match(dupAssign.body.error.message, /đã được phân công/i);

        // =========================================================================
        // EC5: Invalid file uploads (BOTH Backend API & Frontend validateImageFiles)
        // =========================================================================
        const validPng = await sharp({
            create: { width: 8, height: 8, channels: 3, background: { r: 120, g: 40, b: 40 } },
        }).png().toBuffer();
        const oversizeJpg = Buffer.alloc(5 * 1024 * 1024 + 64, 0);
        oversizeJpg[0] = 0xff; oversizeJpg[1] = 0xd8; oversizeJpg[2] = 0xff; oversizeJpg[3] = 0xe0;
        const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>');
        const exePayload = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00]);
        const emptyPayload = Buffer.alloc(0);

        // Backend: > 5 MB -> 413 FILE_TOO_LARGE
        const fdBig = new FormData();
        fdBig.append("images", new Blob([oversizeJpg], { type: "image/jpeg" }), "oversize.jpg");
        const bigRes = await assertStatus("/media/images", 413, { method: "POST", token: buyerToken, body: fdBig });
        assert.equal(bigRes.body.error.code, "FILE_TOO_LARGE");
        assert.match(bigRes.body.error.message, /5 MB/);

        // Backend: 5 files (> 4) -> 400 TOO_MANY_FILES
        const fdFive = new FormData();
        for (let i = 1; i <= 5; i += 1) {
            fdFive.append("images", new Blob([validPng], { type: "image/png" }), `img${i}.png`);
        }
        const fiveRes = await assertStatus("/media/images", 400, { method: "POST", token: buyerToken, body: fdFive });
        assert.equal(fiveRes.body.error.code, "TOO_MANY_FILES");
        assert.match(fiveRes.body.error.message, /tối đa 4 ảnh/i);

        // Backend: SVG renamed .jpg -> 400 INVALID_IMAGE
        const fdSvg = new FormData();
        fdSvg.append("images", new Blob([svgPayload], { type: "image/jpeg" }), "evil.jpg");
        const svgRes = await assertStatus("/media/images", 400, { method: "POST", token: buyerToken, body: fdSvg });
        assert.equal(svgRes.body.error.code, "INVALID_IMAGE");

        // Backend: EXE renamed .jpg -> 400 INVALID_IMAGE
        const fdExe = new FormData();
        fdExe.append("images", new Blob([exePayload], { type: "image/jpeg" }), "malware.jpg");
        const exeRes = await assertStatus("/media/images", 400, { method: "POST", token: buyerToken, body: fdExe });
        assert.equal(exeRes.body.error.code, "INVALID_IMAGE");

        // Backend: 0-byte file -> 400 EMPTY_FILE
        const fdEmpty = new FormData();
        fdEmpty.append("images", new Blob([emptyPayload], { type: "image/jpeg" }), "empty.jpg");
        const emptyRes = await assertStatus("/media/images", 400, { method: "POST", token: buyerToken, body: fdEmpty });
        assert.equal(emptyRes.body.error.code, "EMPTY_FILE");
        assert.match(emptyRes.body.error.message, /0 byte/i);

        // Frontend validateImageFiles checks (magic bytes + size + count + empty)
        await assert.rejects(
            () => validateImageFiles([new File([oversizeJpg], "oversize.jpg", { type: "image/jpeg" })]),
            /5 MB/,
        );
        await assert.rejects(
            () => validateImageFiles(Array.from({ length: 5 }, (_, i) => new File([validPng], `p${i}.png`, { type: "image/png" }))),
            /tối đa 4 ảnh/i,
        );
        await assert.rejects(
            () => validateImageFiles([new File([svgPayload], "evil.jpg", { type: "image/jpeg" })]),
            /không phải ảnh JPEG, PNG hoặc WebP hợp lệ/i,
        );
        await assert.rejects(
            () => validateImageFiles([new File([exePayload], "malware.jpg", { type: "image/jpeg" })]),
            /không phải ảnh JPEG, PNG hoặc WebP hợp lệ/i,
        );
        await assert.rejects(
            () => validateImageFiles([new File([emptyPayload], "empty.jpg", { type: "image/jpeg" })]),
            /0 byte/i,
        );
        const validFiles = await validateImageFiles([new File([validPng], "ok.png", { type: "image/png" })]);
        assert.equal(validFiles.length, 1);

        // =========================================================================
        // EC6: SSE Logout revocation (`revoked`) & flaky-network repeated mark-read
        // =========================================================================
        const freshBuyerToken = await login("buyer@nhaxa.example");
        const sse = await openSseStream(base, freshBuyerToken);
        sseClients.push(sse);

        const connected = await sse.nextEvent();
        assert.equal(connected.event, "connected");
        assert.equal(typeof connected.data.unreadCount, "number");

        // Seed 2 unread notifications for deterministic repeated mark-read check
        const createdNotifs = await prisma.notification.createManyAndReturn({
            data: [
                { userId: buyerUser.id, title: "EC15 Notif 1", message: "Kiểm thử đánh dấu đã đọc 1", type: "ORDER_STATUS", linkUrl: "/thong-bao", isRead: false },
                { userId: buyerUser.id, title: "EC15 Notif 2", message: "Kiểm thử đánh dấu đã đọc 2", type: "ORDER_STATUS", linkUrl: "/thong-bao", isRead: false },
            ],
            select: { id: true },
        });
        const beforeCount = (await assertStatus("/notifications/unread-count", 200, { token: freshBuyerToken })).body.data.unreadCount;
        assert.ok(beforeCount >= 2);

        // Mark same notification read TWICE (flaky-network duplicate retry)
        const firstRead = await assertStatus(`/notifications/${createdNotifs[0].id}/read`, 200, {
            method: "PATCH",
            token: freshBuyerToken,
        });
        assert.equal(firstRead.body.data.updated, true);
        assert.equal(firstRead.body.data.unreadCount, beforeCount - 1);

        const retryRead = await assertStatus(`/notifications/${createdNotifs[0].id}/read`, 200, {
            method: "PATCH",
            token: freshBuyerToken,
        });
        assert.equal(retryRead.body.data.updated, false);
        assert.equal(retryRead.body.data.unreadCount, firstRead.body.data.unreadCount);

        const afterCount = (await assertStatus("/notifications/unread-count", 200, { token: freshBuyerToken })).body.data.unreadCount;
        assert.equal(afterCount, firstRead.body.data.unreadCount);

        // Logout in Tab 1 -> SSE in Tab 2 receives `revoked` event and closes cleanly (EOF)
        await assertStatus("/auth/logout", 200, { method: "POST", token: freshBuyerToken });
        let revokedEvt = await sse.nextEvent();
        while (revokedEvt && revokedEvt.event !== "revoked") {
            revokedEvt = await sse.nextEvent();
        }
        assert.ok(revokedEvt, "Expected revoked SSE event on logout");
        assert.equal(revokedEvt.event, "revoked");
        assert.equal(revokedEvt.data.reason, "session_revoked");

        const eof = await sse.nextEvent();
        assert.equal(eof, null, "SSE stream must terminate cleanly after revoked event");

        // Reconnecting with revoked token is rejected with 401
        const reconnectRes = await fetch(`${base}/api/notifications/stream`, {
            headers: { Authorization: `Bearer ${freshBuyerToken}`, Accept: "text/event-stream" },
        });
        assert.equal(reconnectRes.status, 401);
    } finally {
        for (const client of sseClients) client.close();
        closeAllNotificationStreams();
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
    }
});
