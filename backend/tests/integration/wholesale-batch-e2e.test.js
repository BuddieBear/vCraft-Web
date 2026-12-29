import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { closeAllNotificationStreams } from "../../src/services/notification-stream.js";
import { batchImageParts } from "../../../frontend/src/data/batch-media.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { evidenceImage } from "../lot-fixtures.js";
import { rename } from "node:fs/promises";
import { privateBatchDirectory } from "../../src/config/media-storage.js";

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
                const separator = line.indexOf(":");
                const field = separator === -1 ? line : line.slice(0, separator);
                const value = separator === -1
                    ? ""
                    : line.slice(separator + 1).replace(/^ /, "");

                if (field === "event") event = value || "message";
                if (field === "data") data.push(value);
            }

            if (!data.length) continue;

            const raw = data.join("\n");
            let parsed = raw;
            try {
                parsed = JSON.parse(raw);
            } catch {
                // SSE payload may be plain text.
            }

            queue.push({ event, data: parsed });
        }
    }

    async function nextEvent(timeoutMs = 10_000) {
        if (queue.length) return queue.shift();

        const deadline = Date.now() + timeoutMs;

        while (!queue.length) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error("Timed out waiting for SSE event");

            let timer;
            const result = await Promise.race([
                reader.read(),
                new Promise((_, reject) => {
                    timer = setTimeout(
                        () => reject(new Error("Timed out reading SSE stream")),
                        remaining,
                    );
                }),
            ]).finally(() => clearTimeout(timer));

            if (result.done) return null;

            buffer += decoder.decode(result.value, { stream: true }).replace(/\r\n/g, "\n");
            parse();
        }

        return queue.shift();
    }

    return {
        nextEvent,
        async waitFor(predicate, timeoutMs = 10_000) {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
                const event = await nextEvent(Math.max(1, deadline - Date.now()));
                if (predicate(event)) return event;
            }
            throw new Error("Timed out waiting for matching SSE event");
        },
        close() {
            controller.abort();
            reader.cancel().catch(() => {});
        },
    };
}

test("wholesale draft, dispatch, bidding, traceability, QR authorization, and verified review", {
    timeout: 180_000,
}, async () => {
    assertIsolatedTestDatabase();

    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));

    const base = `http://127.0.0.1:${server.address().port}`;
    const sseClients = [];

    async function request(path, {
        method = "GET",
        body,
        token,
        headers = {},
        raw = false,
    } = {}) {
        const requestHeaders = { ...headers };
        if (token) requestHeaders.Authorization = `Bearer ${token}`;
        if (body !== undefined) requestHeaders["Content-Type"] = "application/json";

        const response = await fetch(`${base}/api${path}`, {
            method,
            headers: requestHeaders,
            body: body === undefined ? undefined : JSON.stringify(body),
        });

        const contentType = response.headers.get("content-type") || "";
        let payload = null;

        if (response.status !== 204) {
            if (raw) {
                payload = Buffer.from(await response.arrayBuffer());
            } else if (contentType.includes("application/json")) {
                payload = await response.json();
            } else {
                payload = await response.text();
            }
        }

        return {
            status: response.status,
            headers: response.headers,
            body: payload,
        };
    }

    async function login(identifier, password = process.env.SEED_DEMO_PASSWORD) {
        const result = await request("/auth/login", {
            method: "POST",
            body: { identifier, password },
        });
        assert.equal(result.status, 200, JSON.stringify(result.body));
        return result.body.data.accessToken;
    }

    async function uploadImages(token, count = 1, query = "?scope=wholesale") {
        const image = await sharp({
            create: {
                width: 12,
                height: 12,
                channels: 3,
                background: { r: 180, g: 30, b: 30 },
            },
        }).png().toBuffer();

        const form = new FormData();
        for (let index = 0; index < count; index += 1) {
            form.append(
                "images",
                new Blob([image], { type: "image/png" }),
                `e2e-${index + 1}.png`,
            );
        }

        const response = await fetch(`${base}/api/media/images${query}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: form,
        });

        const body = await response.json();
        assert.equal(response.status, 201, JSON.stringify(body));
        assert.equal(body.data.urls.length, count);
        return body.data.urls;
    }

    async function assertStatus(path, expected, options = {}) {
        const result = await request(path, options);
        assert.equal(result.status, expected, JSON.stringify(result.body));
        return result;
    }

    try {
        const buyerToken = await login("buyer@nhaxa.example");
        const adminToken = await login("admin@nhaxa.example");

        const artisans = await prisma.artisanProfile.findMany({
            where: {
                verificationStatus: "APPROVED",
                isSuspended: false,
                user: {
                    role: "ARTISAN",
                    isActive: true,
                    email: {
                        endsWith: "@nhaxa.example",
                    },
                },
            },
            include: { user: true },
            orderBy: { id: "asc" },
            take: 3,
        });

        assert.equal(artisans.length, 3);
        const [artisan1, artisan2, artisan3] = artisans;
        const artisan1Token = await login(artisan1.user.email);
        const artisan2Token = await login(artisan2.user.email);
        const artisan3Token = await login(artisan3.user.email);

        const attachments = await uploadImages(buyerToken, 2);
        const deadline = new Date(Date.now() + 7 * 86_400_000)
            .toISOString()
            .slice(0, 10);

        // 1.4.1 Scenario A: DRAFT -> edit workshops -> SEND.
        const draft = await assertStatus("/wholesale/quotes", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                title: "E2E draft quote",
                specifications: "Draft silk workshop request",
                targetQuantity: 50,
                deadline,
                maxBudget: "50000000.00",
                attachmentUrls: attachments,
                preferredWeaveType: "LUA_VAN",
                submitMode: "DRAFT",
            },
        });

        const draftId = draft.body.data.id;

        await assertStatus(`/wholesale/quotes/${draftId}/workshops`, 204, {
            method: "PATCH",
            token: buyerToken,
            body: { expectedVersion: 0, artisanIds: [artisan1.id, artisan2.id] },
        });

        await assertStatus(`/wholesale/quotes/${draftId}/send`, 409, {
            method: "POST", token: buyerToken, body: { expectedVersion: 0 },
        });
        const sentDraft = await assertStatus(`/wholesale/quotes/${draftId}/send`, 200, {
            body: { expectedVersion: 1 },
            method: "POST",
            token: buyerToken,
        });
        assert.equal(sentDraft.body.data.status, "SENT_TO_ARTISANS");

        // 1.4.1 Scenario B: PENDING_DISPATCH -> admin SSE -> dispatch.
        const adminSse = await openSseStream(base, adminToken);
        sseClients.push(adminSse);
        await adminSse.waitFor(event => event.event === "connected");

        const quoteB = await assertStatus("/wholesale/quotes", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                title: "E2E dispatch quote",
                specifications: "Dispatchable silk production request",
                targetQuantity: 100,
                deadline,
                maxBudget: "25000000.00",
                attachmentUrls: attachments,
                preferredWeaveType: "LUA_SATIN",
                submitMode: "DISPATCH",
            },
        });

        const quoteBId = quoteB.body.data.id;
        assert.equal(quoteB.body.data.status, "PENDING_DISPATCH");

        await adminSse.waitFor(event =>
            event.event === "notification" &&
            event.data?.message === quoteB.body.data.title,
        );

        const dispatched = await assertStatus(`/wholesale/quotes/${quoteBId}/dispatch`, 200, {
            method: "POST",
            token: adminToken,
            body: { artisanIds: [artisan1.id, artisan2.id] },
        });
        assert.equal(dispatched.body.data.status, "SENT_TO_ARTISANS");
        const dispatchAuditCount = await prisma.auditLog.count({
            where: {
                action: "QUOTE_DISPATCHED",
                targetTable: "quotation_requests",
                targetRecordId: quoteBId
            }
        });
        assert.equal(dispatchAuditCount, 1);
        const duplicateDispatch = await assertStatus(`/wholesale/quotes/${quoteBId}/dispatch`, 409, {
            method: "POST",
            token: adminToken,
            body: { artisanIds: [artisan1.id, artisan2.id] },
        });

        assert.equal(duplicateDispatch.body.error.code, "CONFLICT");

        const finalAuditCount = await prisma.auditLog.count({
            where: {
                action: "QUOTE_DISPATCHED",
                targetTable: "quotation_requests",
                targetRecordId: quoteBId
            }
        });
        assert.equal(finalAuditCount, 1);

        const currentQuote = await assertStatus(`/wholesale/quotes/${quoteBId}`, 200, {
            method: "GET",
            token: buyerToken,
        });
        assert.equal(currentQuote.body.data.status, "SENT_TO_ARTISANS");

        // 1.4.2 Bidding, buyer SSE, revision checks, and 60/40 acceptance.
        const buyerSse = await openSseStream(base, buyerToken);
        sseClients.push(buyerSse);
        await buyerSse.waitFor(event => event.event === "connected");

        for (const token of [artisan1Token, artisan2Token]) {
            const openQuote = await assertStatus(`/wholesale/open-quotes/${quoteBId}`, 200, {
                token,
            });
            assert.equal(openQuote.body.data.attachmentUrls.length, 2);
        }

        const [sample1] = await uploadImages(artisan1Token);
        const bid1Response = await assertStatus(`/wholesale/quotes/${quoteBId}/bids`, 201, {
            method: "POST",
            token: artisan1Token,
            body: {
                proposedPrice: "30000000.00",
                proposedCompletionDays: 5, maxQuantity: 100, earliestStartDate: vietnamToday(),
                sampleImages: [sample1],
            },
        });

        const bid1 = bid1Response.body.data;

        await buyerSse.waitFor(event =>
            event.event === "notification" &&
            event.data?.type === "BID_RECEIVED",
        );

        const artisan1Quote = await assertStatus(`/wholesale/open-quotes/${quoteBId}`, 200, {
            token: artisan1Token,
        });
        assert.deepEqual(artisan1Quote.body.data.bids[0].sampleImages, [sample1]);

        const bid1EditedResponse = await assertStatus(`/wholesale/quotes/${quoteBId}/bids`, 200, {
            method: "PATCH",
            token: artisan1Token,
            body: {
                proposedPrice: "20000000.00",
                proposedCompletionDays: 5, maxQuantity: 100, earliestStartDate: vietnamToday(),
                sampleImages: [sample1],
                expectedRevision: bid1.revision,
            },
        });

        const bid1Edited = bid1EditedResponse.body.data;
        assert.equal(bid1Edited.revision, bid1.revision + 1);

        const bid2Response = await assertStatus(`/wholesale/quotes/${quoteBId}/bids`, 201, {
            method: "POST",
            token: artisan2Token,
            body: {
                proposedPrice: "24000000.00",
                proposedCompletionDays: 6, maxQuantity: 100, earliestStartDate: vietnamToday(),
            },
        });

        const bid2 = bid2Response.body.data;

        const withdrawn = await assertStatus(
            `/wholesale/quotes/${quoteBId}/bids/withdraw`,
            200,
            {
                method: "POST",
                token: artisan2Token,
                body: { expectedRevision: bid2.revision },
            },
        );
        assert.equal(withdrawn.body.data.status, "WITHDRAWN");

        const [sample2] = await uploadImages(artisan2Token);
        const rebidResponse = await assertStatus(`/wholesale/quotes/${quoteBId}/bids`, 201, {
            method: "POST",
            token: artisan2Token,
            body: {
                proposedPrice: "22000000.00",
                proposedCompletionDays: 6, maxQuantity: 100, earliestStartDate: vietnamToday(),
                sampleImages: [sample2],
            },
        });

        const bid2Rebid = rebidResponse.body.data;
        assert.equal(bid2Rebid.id, bid2.id);
        assert.ok(bid2Rebid.revision > bid2.revision);

        const stale = await request(`/wholesale/quotes/${quoteBId}/accept`, {
            method: "POST",
            token: buyerToken,
            body: {
                bidIds: [bid1.id, bid2.id],
                deliveryEstimateDate: vietnamToday(),
                allocations: [
                    { bidId: bid1.id, quantity: 60 },
                    { bidId: bid2.id, quantity: 40 },
                ],
                bidVersions: {
                    [bid1.id]: bid1.revision,
                    [bid2.id]: bid2Rebid.revision,
                },
            },
        });
        assert.equal(stale.status, 409);
        assert.equal(stale.body.error.code, "BID_STATE_CHANGED");

        const accepted = await assertStatus(`/wholesale/quotes/${quoteBId}/accept`, 200, {
            method: "POST",
            token: buyerToken,
            body: {
                bidIds: [bid1.id, bid2.id],
                deliveryEstimateDate: vietnamToday(),
                allocations: [
                    { bidId: bid1.id, quantity: 60 },
                    { bidId: bid2.id, quantity: 40 },
                ],
                bidVersions: {
                    [bid1.id]: bid1Edited.revision,
                    [bid2.id]: bid2Rebid.revision,
                },
            },
        });
        assert.equal(accepted.body.data.status, "BUYER_ACCEPTED");

        const buyerQuote = await assertStatus(`/wholesale/quotes/${quoteBId}`, 200, {
            token: buyerToken,
        });

        assert.equal(buyerQuote.body.data.assignments.length, 2);

        const assignment1 = buyerQuote.body.data.assignments.find(
            assignment => assignment.artisanId === artisan1.id,
        );
        const assignment2 = buyerQuote.body.data.assignments.find(
            assignment => assignment.artisanId === artisan2.id,
        );

        assert.equal(assignment1.allocatedQuantity, 60);
        assert.equal(Number(assignment1.agreedPrice), 12000000);
        assert.equal(assignment2.allocatedQuantity, 40);
        assert.equal(Number(assignment2.agreedPrice), 8800000);

        // 1.4.3 Products and assignments.
        const product1 = await prisma.product.findFirstOrThrow({
            where: { artisanId: artisan1.id, isPublished: true },
            select: { id: true },
        });
        const product2 = await prisma.product.findFirstOrThrow({
            where: { artisanId: artisan2.id, isPublished: true },
            select: { id: true },
        });

        await assertStatus(`/wholesale/assignments/${assignment1.id}`, 200, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "IN_PRODUCTION" },
        });

        async function createBatch(token, productId, assignmentId, batchCode, totalQuantity) {
            const result = await assertStatus("/traceability/batches", 201, {
                method: "POST",
                token,
                body: {
                    productId,
                    orderAssignmentId: assignmentId,
                    batchCode,
                    totalQuantity,
                },
            });
            return result.body.data;
        }

        const batch40 = await createBatch(
            artisan1Token,
            product1.id,
            assignment1.id,
            "E2E-W1-40",
            40,
        );
        const batch20 = await createBatch(
            artisan1Token,
            product1.id,
            assignment1.id,
            "E2E-W1-20",
            20,
        );

        const privateImage = (await uploadImages(
            artisan1Token,
            1,
            `?batchId=${batch40.id}`,
        ))[0];

        const stages = ["UOM_TO", "MAC_CUI", "DET_LUA", "NHUOM_MAU", "CAN_LANG"];
        const logs = [];

        for (let index = 0; index < stages.length; index += 1) {
            const result = await assertStatus(`/traceability/batches/${batch40.id}/logs`, 201, {
                method: "POST",
                token: artisan1Token,
                body: {
                    stage: stages[index],
                    stepOrder: index + 1,
                    stageTitle: `Stage ${index + 1}`,
                    description: `E2E-W1-40 stage ${index + 1}`,
                    loggedOn: vietnamToday(),
                    evidenceImageUrls: index === 0 ? [privateImage] : [],
                },
            });
            logs.push(result.body.data);
        }

        const editedDescription = "Edited private step 1 description.";
        await assertStatus(
            `/traceability/batches/${batch40.id}/logs/${logs[0].id}`,
            200,
            {
                method: "PUT",
                token: artisan1Token,
                body: {
                    expectedRevision: 0, stageTitle: "Edited stage 1",
                    description: editedDescription,
                    loggedOn: vietnamToday(),
                    evidenceImageUrls: [privateImage],
                },
            },
        );

        await assertStatus(`/traceability/batches/${batch40.id}/complete`, 200, {
            method: "POST",
            token: artisan1Token,
        });

        await assertStatus(`/traceability/batches/${batch20.id}/cancel`, 200, {
            method: "POST",
            token: artisan1Token,
        });

        const replacement = await createBatch(
            artisan1Token,
            product1.id,
            assignment1.id,
            "E2E-W1-20R",
            20,
        );

        for (let index = 0; index < stages.length; index += 1) {
            await assertStatus(`/traceability/batches/${replacement.id}/logs`, 201, {
                method: "POST",
                token: artisan1Token,
                body: {
                    stage: stages[index],
                    stepOrder: index + 1,
                    stageTitle: `Replacement stage ${index + 1}`,
                    description: `E2E-W1-20R stage ${index + 1}`,
                    loggedOn: vietnamToday(),
                    evidenceImageUrls: index === 0 ? [await evidenceImage(replacement.id)] : [],
                },
            });
        }

        await assertStatus(`/traceability/batches/${replacement.id}/complete`, 200, {
            method: "POST",
            token: artisan1Token,
        });

        await assertStatus(`/wholesale/assignments/${assignment1.id}`, 200, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "READY_FOR_DELIVERY" },
        });
        await assertStatus(`/wholesale/assignments/${assignment1.id}`, 200, {
            method: "PATCH",
            token: artisan1Token,
            body: { status: "COMPLETED" },
        });

        await assertStatus(`/wholesale/assignments/${assignment2.id}`, 200, {
            method: "PATCH",
            token: artisan2Token,
            body: { status: "IN_PRODUCTION" },
        });

        const batch2 = await createBatch(
            artisan2Token,
            product2.id,
            assignment2.id,
            "E2E-W2-40",
            40,
        );

        for (let index = 0; index < stages.length; index += 1) {
            await assertStatus(`/traceability/batches/${batch2.id}/logs`, 201, {
                method: "POST",
                token: artisan2Token,
                body: {
                    stage: stages[index],
                    stepOrder: index + 1,
                    stageTitle: `Workshop 2 stage ${index + 1}`,
                    description: `E2E-W2-40 stage ${index + 1}`,
                    loggedOn: vietnamToday(),
                    evidenceImageUrls: index === 0 ? [await evidenceImage(batch2.id)] : [],
                },
            });
        }

        // A wholesale lot also needs its evidence image on disk (#70).
        await rename(privateBatchDirectory(batch2.id), privateBatchDirectory(batch2.id) + ".away");
        const noImage = await assertStatus(`/traceability/batches/${batch2.id}/complete`, 409, { method: "POST", token: artisan2Token });
        assert.equal(noImage.body.error.code, "EVIDENCE_IMAGE_REQUIRED");
        await rename(privateBatchDirectory(batch2.id) + ".away", privateBatchDirectory(batch2.id));
        await assertStatus(`/traceability/batches/${batch2.id}/complete`, 200, {
            method: "POST",
            token: artisan2Token,
        });

        await assertStatus(`/wholesale/assignments/${assignment2.id}`, 200, {
            method: "PATCH",
            token: artisan2Token,
            body: { status: "READY_FOR_DELIVERY" },
        });
        await assertStatus(`/wholesale/assignments/${assignment2.id}`, 200, {
            method: "PATCH",
            token: artisan2Token,
            body: { status: "COMPLETED" },
        });

        const delivered = await prisma.quotationRequest.findUniqueOrThrow({
            where: { id: quoteBId },
            select: { status: true },
        });
        assert.equal(delivered.status, "DELIVERED");

        // Public QR and attached evidence.
        const imageParts = batchImageParts(privateImage);
        assert.ok(imageParts);
        const privateImagePath = `/media/batches/${batch40.id}/${imageParts.filename}`;

        for (const path of [
            "/traceability/private/E2E-W1-40/timeline",
            "/traceability/private/E2E-W1-40/qr",
        ]) {
            await assertStatus(path, 200, { raw: path.endsWith("/qr") });
        }
        await assertStatus(privateImagePath, 200, { raw: true });

        const otherBuyerCredentials = {
            email: `e2e-other-buyer-${Date.now()}@example.test`,
            username: `e2eother${Date.now()}`.slice(0, 32),
            password: "E2E-other-buyer-password",
            fullName: "E2E Other Buyer",
        };

        await assertStatus("/auth/register", 201, {
            method: "POST",
            body: otherBuyerCredentials,
        });

        const otherBuyerToken = await login(
            otherBuyerCredentials.email,
            otherBuyerCredentials.password,
        );

        for (const token of [otherBuyerToken, artisan3Token]) {
            await assertStatus("/traceability/private/E2E-W1-40/timeline", 200, { token });
            await assertStatus("/traceability/private/E2E-W1-40/qr", 200, { token, raw: true });
            await assertStatus(privateImagePath, 200, { token, raw: true });
        }

        const timeline = await assertStatus(
            "/traceability/private/E2E-W1-40/timeline",
            200,
            { token: buyerToken },
        );
        assert.equal(timeline.body.data.logs[0].description, editedDescription);

        const qr = await assertStatus(
            "/traceability/private/E2E-W1-40/qr",
            200,
            { token: buyerToken, raw: true },
        );
        assert.match(qr.headers.get("content-type") || "", /^image\/png/);
        assert.ok(qr.body.length > 0);

        const privateMedia = await assertStatus(privateImagePath, 200, {
            token: buyerToken,
            raw: true,
        });
        assert.match(privateMedia.headers.get("content-type") || "", /^image\/webp/);
        assert.equal(privateMedia.headers.get("cache-control"), "private, no-store");

        const review = await assertStatus("/reviews", 201, {
            method: "POST",
            token: buyerToken,
            body: {
                targetType: "ARTISAN",
                artisanId: artisan1.id,
                quotationRequestId: quoteBId,
                rating: 5,
                comment: "Giao hàng đúng hẹn, nhật ký rõ ràng.",
            },
        });
        assert.equal(review.body.data.isVerifiedPurchase, true);
    } finally {
        for (const client of sseClients) client.close();
        closeAllNotificationStreams();
        server.closeAllConnections?.();
        await new Promise(resolve => server.close(resolve));
    }
});
