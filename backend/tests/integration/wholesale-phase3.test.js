import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";

assertIsolatedTestDatabase();

const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/database/prisma.js");

const wholesale = "/wholesale";
const quotes = `${wholesale}/quotes`;
const quotePath = id => `${quotes}/${id}`;
const cancelPath = id => `${quotePath(id)}/cancel`;
const interventionPath = id => `${wholesale}/admin/quotes/${id}/intervention`;
const closurePath = id => `${quotePath(id)}/closure-response`;
const futureDate = days => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const bidBody = { proposedPrice: "250000", proposedCompletionDays: 12, maxQuantity: 20, earliestStartDate: vietnamToday(), note: "Handwoven sample available" };

let server;
before(async () => {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
});
after(async () => {
    try {
        if (server?.listening) {
            await new Promise((resolve, reject) => {
                server.close(error => error ? reject(error) : resolve());
                server.closeAllConnections();
            });
        }
    } finally {
        await prisma.$disconnect();
    }
});

async function send(actor, method, path, body) {
    const headers = { Authorization: `Bearer ${actor.token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
        method, headers, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(12_000),
    });
    const payload = response.headers.get("Content-Type")?.includes("application/json")
        ? await response.json() : await response.text();
    return { status: response.status, payload, method, path };
}

async function request(actor, method, path, body, expected = 200) {
    const { status, payload } = await send(actor, method, path, body);
    assert.equal(status, expected, `${method} ${path} returned ${status}: ${JSON.stringify(payload)}`);
    if (expected === 400) assert.equal(payload.error?.code, "VALIDATION_ERROR");
    if (expected === 404) assert.ok(payload.error?.code, `${path} should return the API error envelope`);
    return payload.data;
}

function assertRace(results, statuses) {
    assert.deepEqual(results.map(({ status }) => status).sort(), statuses, JSON.stringify(results));
}

const quoteDetail = (buyer, id) => request(buyer, "GET", quotePath(id));
const adminQuotes = (admin, id, status = "ALL") => request(admin, "GET", `${wholesale}/admin/quotes?status=${status}&q=${id}`);
const notificationCount = actor => prisma.notification.count({ where: { userId: actor.id } });
const quoteHistory = (actor, id) => prisma.auditLog.findMany({ where: { userId: actor.id, targetRecordId: id } });

async function fixture(t) {
    const tag = `phase3-${randomUUID()}`;
    const userIds = [];
    const quoteTitles = [];
    t.after(async () => {
        const userId = { in: userIds };
        const artisan = { userId };
        const buyerId = { in: userIds };
        await prisma.$transaction([
            // Dispatch and closure responses also create notifications for the seeded admins.
            prisma.notification.deleteMany({ where: {
                type: { in: ["QUOTE_REQUEST", "ORDER_STATUS"] }, message: { in: quoteTitles },
            } }),
            prisma.auditLog.deleteMany({ where: { userId } }),
            prisma.productBatch.deleteMany({ where: { product: { artisan } } }),
            prisma.product.deleteMany({ where: { artisan } }),
            prisma.orderAssignment.deleteMany({ where: { quotationRequest: { buyerId } } }),
            prisma.quotationRequest.deleteMany({ where: { buyerId } }),
            prisma.user.deleteMany({ where: { id: userId } }),
        ]);
    });

    async function account(role, name = role) {
        const { id, fullName } = await prisma.user.create({ data: {
            email: `${randomUUID()}@example.test`, role, fullName: `${name} ${tag}`, passwordHash: "disabled",
        } });
        userIds.push(id);
        const jti = randomUUID();
        await prisma.authSession.create({ data: { userId: id, jti, expiresAt: new Date(Date.now() + 3_600_000) } });
        const token = jwt.sign({}, process.env.JWT_SECRET, {
            algorithm: "HS256", subject: id, jwtid: jti, issuer: "vcraft", audience: "vcraft-api", expiresIn: "1h",
        });
        return { id, fullName, token };
    }

    async function workshop(name) {
        const owner = await account("ARTISAN", name);
        const profile = await prisma.artisanProfile.create({ data: {
            userId: owner.id, workshopName: `${name} workshop ${tag}`, verificationStatus: "APPROVED",
            address: "Nha Xa, Ninh Binh", latitude: "20.6", longitude: "105.9",
        } });
        return { ...owner, profile };
    }

    const buyer = await account("BUYER");
    function createQuote(name, overrides = {}) {
        const title = `${name} ${tag}`;
        quoteTitles.push(title);
        return request(buyer, "POST", quotes, {
            title, specifications: "Silk to match the sample", targetQuantity: 20, deadline: futureDate(15), ...overrides,
        }, 201);
    }

    return { buyer, account, workshop, createQuote };
}

function startBidding(id, artisan) {
    return request(artisan, "POST", `${quotePath(id)}/bids`, bidBody, 201);
}

function acceptBody(bid, quantity) {
    return {
        bidIds: [bid.id], bidVersions: { [bid.id]: bid.revision },
        ...(quantity !== undefined && { allocations: [{ bidId: bid.id, quantity }], deliveryEstimateDate: vietnamToday() }),
    };
}

async function suspend(admin, artisan) {
    const { id, reviewVersion } = await request(admin, "GET", `/admin/artisans/${artisan.profile.id}`);
    await request(admin, "PATCH", `/admin/artisans/${id}/suspension`, { isSuspended: true, expectedVersion: reviewVersion }, 204);
    const proof = await request(admin, "GET", `/admin/artisans/${id}`);
    assert.equal(proof.isSuspended, true);
}

test("buyer edits a draft with the current revision and can clear optional fields", async t => {
    const { buyer, account, workshop, createQuote } = await fixture(t);
    const otherBuyer = await account("BUYER", "Other buyer");
    const artisan = await workshop("Draft recipient");
    const { id } = await createQuote("Editable draft", { artisanIds: [artisan.profile.id] });
    const original = await quoteDetail(buyer, id);
    const body = {
        title: `${original.title} revised`, specifications: "Weave to the updated pattern", deadline: futureDate(25),
        targetQuantity: 30, maxBudget: "300000", preferredWeaveType: "LUA_GAM", expectedVersion: original.revision,
    };
    for (const invalid of [
        { expectedVersion: undefined }, { expectedVersion: -1 }, { title: "  " }, { specifications: "  " },
        { deadline: "2000-01-01" }, { targetQuantity: 0 }, { maxBudget: "-100" }, { preferredWeaveType: "OTHER" },
    ]) {
        await request(buyer, "PATCH", quotePath(id), { ...body, ...invalid }, 400);
    }
    await request(otherBuyer, "PATCH", quotePath(id), body, 404);

    const updated = await request(buyer, "PATCH", quotePath(id), body);
    const current = await quoteDetail(buyer, id);
    for (const quote of [updated, current]) {
        assert.equal(quote.id, id);
        assert.equal(quote.status, "DRAFT");
        assert.equal(quote.revision, original.revision + 1);
        assert.equal(quote.title, body.title);
        assert.equal(quote.specifications, body.specifications);
        assert.equal(quote.deadline.slice(0, 10), body.deadline);
        assert.equal(quote.targetQuantity, body.targetQuantity);
        assert.equal(String(quote.maxBudget), body.maxBudget);
        assert.equal(quote.preferredWeaveType, body.preferredWeaveType);
    }
    assert.deepEqual(current.recipients.map(({ artisanId }) => artisanId), [artisan.profile.id]);
    await request(buyer, "PATCH", quotePath(id), { ...body, title: "Stale edit" }, 409);

    const cleared = await request(buyer, "PATCH", quotePath(id), {
        ...body, maxBudget: null, preferredWeaveType: null, expectedVersion: current.revision,
    });
    assert.equal(cleared.revision, current.revision + 1);
    assert.equal(cleared.maxBudget, null);
    assert.equal(cleared.preferredWeaveType, null);

    const draft = await quoteDetail(buyer, id);
    await request(buyer, "POST", `${quotePath(id)}/send`, { expectedVersion: draft.revision });
    const sent = await quoteDetail(buyer, id);
    assert.equal(sent.status, "SENT_TO_ARTISANS");
    assert.equal(sent.revision, draft.revision + 1);
    await request(buyer, "PATCH", quotePath(id), { ...body, expectedVersion: sent.revision }, 409);
    const cancelled = await request(buyer, "POST", cancelPath(id), { expectedVersion: sent.revision });
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.revision, sent.revision + 1);
});

test("buyer cancellation preserves draft privacy and permits pending dispatch cancellation", async t => {
    const { buyer, account, createQuote } = await fixture(t);
    const otherBuyer = await account("BUYER", "Other buyer");
    const admin = await account("ADMIN");
    const { id } = await createQuote("Private draft");
    const draft = await quoteDetail(buyer, id);
    const body = { expectedVersion: draft.revision };
    await request(buyer, "POST", cancelPath(id), {}, 400);
    await request(buyer, "POST", cancelPath(id), { expectedVersion: "0" }, 400);
    await request(otherBuyer, "POST", cancelPath(id), body, 404);
    await request(admin, "POST", cancelPath(id), body, 403);
    assert.deepEqual(await adminQuotes(admin, id), []);

    const cancelled = await request(buyer, "POST", cancelPath(id), body);
    assert.equal(cancelled.id, id);
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.revision, draft.revision + 1);
    assert.equal((await quoteDetail(buyer, id)).status, "CANCELLED");
    assert.deepEqual(await adminQuotes(admin, id), []);
    assert.deepEqual(await adminQuotes(admin, id, "CANCELLED"), []);
    await request(admin, "POST", interventionPath(id), {
        action: "CLOSE", expectedVersion: cancelled.revision, reason: "Attempt to close a private draft",
    }, 404);

    const pending = await createQuote("Awaiting dispatch", { submitMode: "DISPATCH" });
    const current = await quoteDetail(buyer, pending.id);
    assert.equal(current.status, "PENDING_DISPATCH");
    const pendingCancelled = await request(buyer, "POST", cancelPath(pending.id), { expectedVersion: current.revision });
    assert.equal(pendingCancelled.status, "CANCELLED");
    assert.equal(pendingCancelled.revision, current.revision + 1);
    assert.deepEqual((await adminQuotes(admin, pending.id, "CANCELLED")).map(row => row.id), [pending.id]);
});

test("admin sees broadcast recipients and cancellation uses the original audience", async t => {
    const { buyer, account, workshop, createQuote } = await fixture(t);
    const admin = await account("ADMIN");
    const invited = await workshop("Invited");
    const quote = await createQuote("Broadcast", { submitMode: "SEND" });
    const late = await workshop("After send");
    const [listed] = await adminQuotes(admin, quote.id);
    const names = listed.recipients.map(row => row.artisan.workshopName);
    assert.ok(names.includes(invited.profile.workshopName));
    assert.ok(!names.includes(late.profile.workshopName));
    const before = await notificationCount(invited);
    await request(buyer, "POST", cancelPath(quote.id), { expectedVersion: quote.revision });
    assert.equal(await notificationCount(invited), before + 1);
    assert.equal(await notificationCount(late), 0);
});

test("duplicate cancellations reject submitted bids once and preserve bid history", async t => {
    const { buyer, workshop, createQuote } = await fixture(t);
    const bidder = await workshop("Bidder");
    const secondBidder = await workshop("Second bidder");
    const withdrawing = await workshop("Withdrawing bidder");
    const invited = await workshop("Invited without a bid");
    const workshops = [bidder, secondBidder, withdrawing, invited];
    const { id } = await createQuote("Duplicate cancellation", {
        submitMode: "SEND", artisanIds: workshops.map(({ profile }) => profile.id),
    });
    const sent = await quoteDetail(buyer, id);
    const bid = await startBidding(id, bidder);
    const bidding = await quoteDetail(buyer, id);
    assert.equal(bidding.revision, sent.revision + 1);
    await request(buyer, "POST", cancelPath(id), { expectedVersion: sent.revision }, 409);
    const editedNote = "Updated weaving sample";
    await request(bidder, "PATCH", `${quotePath(id)}/bids`, {
        ...bidBody, note: editedNote, expectedRevision: bid.revision,
    });
    const afterEdit = await quoteDetail(buyer, id);
    assert.equal(afterEdit.status, "ARTISANS_BIDDING");
    assert.equal(afterEdit.revision, bidding.revision + 1);
    await request(buyer, "POST", cancelPath(id), { expectedVersion: bidding.revision }, 409);
    const secondBid = await startBidding(id, secondBidder);
    const toWithdraw = await startBidding(id, withdrawing);
    const allBids = await quoteDetail(buyer, id);
    assert.equal(allBids.revision, afterEdit.revision + 2);
    await request(withdrawing, "POST", `${quotePath(id)}/bids/withdraw`, { expectedRevision: toWithdraw.revision });
    const current = await quoteDetail(buyer, id);
    assert.equal(current.revision, allBids.revision + 1);

    const before = await Promise.all(workshops.map(notificationCount));
    const body = { expectedVersion: current.revision };
    const results = await Promise.all([
        send(buyer, "POST", cancelPath(id), body),
        send(buyer, "POST", cancelPath(id), body),
    ]);
    assertRace(results, [200, 409]);
    const { payload: { data: result } } = results.find(({ status }) => status === 200);
    assert.equal(result.status, "CANCELLED");
    assert.equal(result.revision, current.revision + 1);
    const cancelled = await quoteDetail(buyer, id);
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.revision, current.revision + 1);
    assert.deepEqual(cancelled.assignments, []);
    assert.deepEqual(new Map(cancelled.bids.map(({ id, status, note }) => [id, { status, note }])), new Map([
        [bid.id, { status: "REJECTED", note: editedNote }],
        [secondBid.id, { status: "REJECTED", note: bidBody.note }],
        [toWithdraw.id, { status: "WITHDRAWN", note: bidBody.note }],
    ]));
    assert.deepEqual(new Set(cancelled.recipients.map(({ artisanId }) => artisanId)), new Set(workshops.map(({ profile }) => profile.id)));
    await request(buyer, "POST", cancelPath(id), { expectedVersion: cancelled.revision }, 409);
    assert.deepEqual(await Promise.all(workshops.map(notificationCount)), before.map(count => count + 1));
    assert.equal((await quoteHistory(buyer, id)).length, 1);
});

test("bid and cancel race commits one transition and one set of notifications", async t => {
    const { buyer, workshop, createQuote } = await fixture(t);
    const artisan = await workshop("Racing bidder");
    const { id } = await createQuote("Bid cancellation race", { submitMode: "SEND", artisanIds: [artisan.profile.id] });
    const current = await quoteDetail(buyer, id);
    const [buyerCount, artisanCount] = await Promise.all([notificationCount(buyer), notificationCount(artisan)]);

    const results = await Promise.all([
        send(artisan, "POST", `${quotePath(id)}/bids`, bidBody),
        send(buyer, "POST", cancelPath(id), { expectedVersion: current.revision }),
    ]);
    const [bid, cancel] = results;
    const bidWon = bid.status === 201;
    assert.deepEqual([bid.status, cancel.status], bidWon ? [201, 409] : [409, 200], JSON.stringify(results));

    const stored = await quoteDetail(buyer, id);
    assert.equal(stored.revision, current.revision + 1);
    assert.equal(stored.status, bidWon ? "ARTISANS_BIDDING" : "CANCELLED");
    assert.deepEqual(stored.bids.map(({ id, status }) => ({ id, status })), bidWon
        ? [{ id: bid.payload.data.id, status: "SUBMITTED" }] : []);
    assert.equal(await notificationCount(buyer), buyerCount + Number(bidWon));
    assert.equal(await notificationCount(artisan), artisanCount + Number(!bidWon));
});

test("accept and cancel race commits either the allocation or the cancellation", async t => {
    const { buyer, workshop, createQuote } = await fixture(t);
    const artisan = await workshop("Racing workshop");
    const { id, targetQuantity } = await createQuote("Acceptance cancellation race", {
        submitMode: "SEND", artisanIds: [artisan.profile.id],
    });
    const bid = await startBidding(id, artisan);
    const current = await quoteDetail(buyer, id);
    const before = await notificationCount(artisan);
    const results = await Promise.all([
        send(buyer, "POST", `${quotePath(id)}/accept`, acceptBody(bid, targetQuantity)),
        send(buyer, "POST", cancelPath(id), { expectedVersion: current.revision }),
    ]);
    assertRace(results, [200, 409]);
    const accepted = results[0].status === 200;
    const stored = await quoteDetail(buyer, id);
    assert.equal(stored.revision, current.revision + 1);
    assert.equal(stored.status, accepted ? "BUYER_ACCEPTED" : "CANCELLED");
    assert.deepEqual(stored.bids.map(({ id, status }) => ({ id, status })), [
        { id: bid.id, status: accepted ? "ACCEPTED" : "REJECTED" },
    ]);
    assert.deepEqual(stored.assignments.map(({ bidId, allocatedQuantity }) => ({ bidId, allocatedQuantity })),
        accepted ? [{ bidId: bid.id, allocatedQuantity: targetQuantity }] : []);
    await request(buyer, "POST", cancelPath(id), { expectedVersion: stored.revision }, 409);
    assert.equal(await notificationCount(artisan), before + 1);
});

test("admin can close a pending dispatch with a current revision and a validated reason", async t => {
    const { buyer, account, createQuote } = await fixture(t);
    const admin = await account("ADMIN");
    const { id } = await createQuote("Close pending dispatch");
    const draft = await quoteDetail(buyer, id);
    await request(buyer, "POST", `${quotePath(id)}/request-dispatch`, { expectedVersion: draft.revision });
    const current = await quoteDetail(buyer, id);
    assert.equal(current.status, "PENDING_DISPATCH");
    assert.equal(current.revision, draft.revision + 1);
    const [listed] = await adminQuotes(admin, id, "PENDING_DISPATCH");
    assert.equal(listed.id, id);
    assert.equal(listed.revision, current.revision);
    assert.equal(listed.buyer.fullName, buyer.fullName);

    const reason = "No matching workshop is available";
    const body = { action: "CLOSE", expectedVersion: listed.revision, reason: `  ${reason}  ` };
    for (const invalid of [{ action: "OTHER" }, { expectedVersion: undefined }, { reason: "   " }, { reason: "a".repeat(501) }]) {
        await request(admin, "POST", interventionPath(id), { ...body, ...invalid }, 400);
    }
    await request(buyer, "POST", interventionPath(id), body, 403);
    await request(admin, "POST", interventionPath(id), { ...body, expectedVersion: draft.revision }, 409);
    await request(admin, "POST", interventionPath(id), { ...body, action: "PROPOSE" }, 409);
    const before = await notificationCount(buyer);
    await request(admin, "POST", interventionPath(id), body);
    const closed = await quoteDetail(buyer, id);
    assert.equal(closed.status, "CANCELLED");
    assert.equal(closed.revision, current.revision + 1);
    await request(admin, "POST", interventionPath(id), { ...body, expectedVersion: closed.revision }, 409);
    assert.equal(await notificationCount(buyer), before + 1);
    const history = await quoteHistory(admin, id);
    assert.equal(history.length, 1);
    assert.equal(history[0].metadata?.reason, reason);
});

test("suspension permits a closure proposal that the buyer can approve or reject", async t => {
    const { buyer, account, workshop, createQuote } = await fixture(t);
    const admin = await account("ADMIN");
    const otherBuyer = await account("BUYER", "Other buyer");
    const artisan = await workshop("Accepted workshop");
    const items = [];
    for (const approve of [false, true]) {
        const { id } = await createQuote(`Closure response ${approve}`, { submitMode: "SEND", artisanIds: [artisan.profile.id] });
        const bid = await startBidding(id, artisan);
        const bidding = await quoteDetail(buyer, id);
        await request(buyer, "POST", `${quotePath(id)}/accept`, acceptBody(bid));
        const approved = await quoteDetail(buyer, id);
        assert.equal(approved.status, "BUYER_ACCEPTED");
        assert.equal(approved.revision, bidding.revision + 1);
        assert.equal(approved.closureProposal, null);
        assert.deepEqual(approved.assignments, []);
        await request(buyer, "POST", cancelPath(id), { expectedVersion: bidding.revision }, 409);
        await request(admin, "POST", interventionPath(id), {
            action: "PROPOSE", expectedVersion: approved.revision, reason: "Availability changed",
        }, 409);
        items.push({ id, bid, approve });
    }

    await suspend(admin, artisan);
    const reason = "Accepted workshop has been suspended";
    for (const { id, bid, approve } of items) {
        const current = await quoteDetail(buyer, id);
        assert.equal(current.bids.find(({ id }) => id === bid.id).available, false);
        const body = { action: "PROPOSE", reason: `  ${reason}  `, expectedVersion: current.revision };
        await request(admin, "POST", interventionPath(id), { ...body, action: "CLOSE" }, 409);
        await request(admin, "POST", interventionPath(id), { ...body, action: "FOLLOW_UP" }, 409);
        await request(buyer, "POST", closurePath(id), { expectedVersion: current.revision, approve }, 409);
        const before = await notificationCount(buyer);
        await request(admin, "POST", interventionPath(id), body);
        const proposed = await quoteDetail(buyer, id);
        assert.equal(proposed.status, "BUYER_ACCEPTED");
        assert.equal(proposed.revision, current.revision + 1);
        assert.equal(proposed.closureProposal?.reason, reason);
        assert.equal(await notificationCount(buyer), before + 1);

        const response = { expectedVersion: proposed.revision, approve };
        await request(otherBuyer, "POST", closurePath(id), response, 404);
        await request(buyer, "POST", closurePath(id), { ...response, approve: "false" }, 400);
        await request(buyer, "POST", closurePath(id), { ...response, expectedVersion: current.revision }, 409);
        const adminNotices = await notificationCount(admin);
        await request(buyer, "POST", closurePath(id), response);
        const resolved = await quoteDetail(buyer, id);
        assert.equal(resolved.status, approve ? "CANCELLED" : "BUYER_ACCEPTED");
        assert.equal(resolved.revision, proposed.revision + 1);
        assert.equal(resolved.closureProposal, null);
        assert.deepEqual(resolved.assignments, []);
        const own = await request(artisan, "GET", `${wholesale}/open-quotes/${id}`);
        assert.equal(own.status, resolved.status);
        assert.deepEqual(own.assignments, []);
        assert.equal(resolved.bids.find(({ id }) => id === bid.id).note, bidBody.note);
        await request(buyer, "POST", closurePath(id), { expectedVersion: resolved.revision, approve }, 409);
        assert.equal(await notificationCount(admin), adminNotices + 1);
    }
});

test("admin sees batch progress and can log follow-up for a suspended assigned workshop", async t => {
    const { buyer, account, workshop, createQuote } = await fixture(t);
    const admin = await account("ADMIN");
    const artisan = await workshop("Assigned workshop");
    const { id, targetQuantity } = await createQuote("Assigned workshop follow-up", {
        submitMode: "SEND", artisanIds: [artisan.profile.id],
    });
    const bid = await startBidding(id, artisan);
    await request(buyer, "POST", `${quotePath(id)}/accept`, acceptBody(bid, targetQuantity));
    const allocated = await quoteDetail(buyer, id);
    assert.equal(allocated.assignments.length, 1);
    const [assignment] = allocated.assignments;
    const own = await request(artisan, "GET", `${wholesale}/open-quotes/${id}`);
    assert.deepEqual(own.assignments, [{ id: assignment.id }]);
    await request(artisan, "PATCH", `${wholesale}/assignments/${assignment.id}`, { status: "IN_PRODUCTION" });
    const { id: productId } = await prisma.product.create({ data: {
        artisanId: artisan.profile.id, name: "Phase 3 silk", slug: `p3-${randomUUID()}`,
        price: "12000", pricingMode: "FIXED", isPublished: false,
    } });
    const batch = await prisma.productBatch.create({ data: {
        productId, orderAssignmentId: assignment.id, batchCode: `P3-${randomUUID()}`, qrCodeUrl: "/nhat-ky-lo",
        status: "IN_PROGRESS", totalQuantity: 5, productionSteps: ["Weaving"],
        logs: { create: { stage: "DET_LUA", stageTitle: "Weaving", description: "Loom setup complete", stepOrder: 1 } },
    } });

    const reason = "Check production progress with the suspended workshop";
    const current = await quoteDetail(buyer, id);
    assert.equal(current.revision, allocated.revision + 1);
    await request(admin, "POST", interventionPath(id), { action: "FOLLOW_UP", reason, expectedVersion: current.revision }, 409);
    await suspend(admin, artisan);
    const [detail] = await adminQuotes(admin, id, "IN_PRODUCTION");
    assert.equal(detail.id, id);
    assert.equal(detail.buyer.fullName, buyer.fullName);
    assert.equal(detail.specifications, current.specifications);
    assert.equal(detail.deadline, current.deadline);
    assert.equal(detail.recipients.find(({ artisanId }) => artisanId === artisan.profile.id).artisan.workshopName, artisan.profile.workshopName);
    assert.equal(detail.bids.find(({ id }) => id === bid.id).note, bidBody.note);
    const assigned = detail.assignments.find(({ id }) => id === assignment.id);
    assert.equal(assigned.allocatedQuantity, targetQuantity);
    assert.equal(assigned.status, "IN_PRODUCTION");
    assert.deepEqual(assigned.batches.map(({ batchCode, status, totalQuantity, _count }) => ({
        batchCode, status, totalQuantity, logs: _count?.logs,
    })), [{ batchCode: batch.batchCode, status: "IN_PROGRESS", totalQuantity: 5, logs: 1 }]);

    // Hiding a lot is a publication decision: what the workshop produced still counts.
    await prisma.productBatch.update({ where: { id: batch.id }, data: { status: "COMPLETED", isHidden: true } });
    const [progress] = await request(artisan, "GET", `${wholesale}/assignments`);
    assert.deepEqual([progress.batchedQuantity, progress.completedQuantity], [5, 5]);
    await prisma.productBatch.update({ where: { id: batch.id }, data: { status: "IN_PROGRESS", isHidden: false } });

    const body = { action: "FOLLOW_UP", reason: `  ${reason}  `, expectedVersion: detail.revision };
    await request(admin, "POST", interventionPath(id), { ...body, action: "PROPOSE" }, 409);
    const before = await Promise.all([notificationCount(buyer), notificationCount(artisan)]);
    await request(admin, "POST", interventionPath(id), body);
    const followedUp = await quoteDetail(buyer, id);
    assert.equal(followedUp.revision, detail.revision + 1);
    assert.equal(followedUp.status, "IN_PRODUCTION");
    assert.equal(followedUp.closureProposal, null);
    const [after] = await adminQuotes(admin, id, "IN_PRODUCTION");
    assert.deepEqual(after.assignments, detail.assignments);
    await request(admin, "POST", interventionPath(id), body, 409);
    assert.deepEqual(await Promise.all([notificationCount(buyer), notificationCount(artisan)]), before.map(count => count + 1));
    const history = await quoteHistory(admin, id);
    assert.equal(history.length, 1);
    assert.equal(history[0].metadata?.reason, reason);
});

test("allocations cannot exceed a workshop's declared capacity in buyer accept or admin assignment", async t => {
    const { buyer, account, workshop, createQuote } = await fixture(t);
    const admin = await account("ADMIN");
    const artisanA = await workshop("Capacity A");
    const artisanB = await workshop("Capacity B");

    const quote = await createQuote("Capacity quote", {
        targetQuantity: 5000,
        artisanIds: [artisanA.profile.id, artisanB.profile.id],
        submitMode: "SEND",
    });
    const bidA = await request(artisanA, "POST", `${quotePath(quote.id)}/bids`, {
        ...bidBody, proposedPrice: "200000000", proposedCompletionDays: 20, maxQuantity: 3000,
    }, 201);
    const bidB = await request(artisanB, "POST", `${quotePath(quote.id)}/bids`, {
        ...bidBody, proposedPrice: "210000000", proposedCompletionDays: 25, maxQuantity: 2500,
    }, 201);
    assert.equal(bidA.maxQuantity, 3000);
    assert.equal(bidB.maxQuantity, 2500);

    // 1) Buyer accepting only A (capacity 3000 < 5000) is blocked.
    const singleAccept = await send(buyer, "POST", `${quotePath(quote.id)}/accept`, {
        bidIds: [bidA.id],
        bidVersions: { [bidA.id]: bidA.revision },
    });
    assert.equal(singleAccept.status, 409);
    assert.equal(singleAccept.payload?.error?.code, "CAPACITY_EXCEEDED");

    // 2) Buyer allocating 3500 to A (> 3000) is blocked with zero assignments created.
    const overAccept = await send(buyer, "POST", `${quotePath(quote.id)}/accept`, {
        bidIds: [bidA.id, bidB.id],
        bidVersions: { [bidA.id]: bidA.revision, [bidB.id]: bidB.revision },
        allocations: [{ bidId: bidA.id, quantity: 3500 }, { bidId: bidB.id, quantity: 1500 }],
        deliveryEstimateDate: vietnamToday(),
    });
    assert.equal(overAccept.status, 409);
    assert.equal(overAccept.payload?.error?.code, "CAPACITY_EXCEEDED");
    assert.equal(await prisma.orderAssignment.count({ where: { quotationRequestId: quote.id } }), 0);

    // 3) Buyer accepts A+B without allocations (combined capacity 5500 >= 5000) -> 200 BUYER_ACCEPTED.
    const accepted = await request(buyer, "POST", `${quotePath(quote.id)}/accept`, {
        bidIds: [bidA.id, bidB.id],
        bidVersions: { [bidA.id]: bidA.revision, [bidB.id]: bidB.revision },
    });
    assert.equal(accepted.status, "BUYER_ACCEPTED");

    // 4) Admin assigning 3500 to A (> 3000) is blocked.
    const overAssign = await send(admin, "POST", `${quotePath(quote.id)}/assignments`, {
        allocations: [{ bidId: bidA.id, quantity: 3500 }, { bidId: bidB.id, quantity: 1500 }],
    });
    assert.equal(overAssign.status, 409);
    assert.equal(overAssign.payload?.error?.code, "CAPACITY_EXCEEDED");

    // 5) Admin proposing 3000 + 2000 succeeds; the buyer's confirmation creates 2 OrderAssignments.
    await request(admin, "POST", `${quotePath(quote.id)}/assignments`, {
        allocations: [{ bidId: bidA.id, quantity: 3000 }, { bidId: bidB.id, quantity: 2000 }],
    }, 201);
    const { revision, deliveryEstimateDate } = await quoteDetail(buyer, quote.id);
    await request(buyer, "POST", `${quotePath(quote.id)}/allocation-response`, {
        expectedVersion: revision, approve: true, deliveryEstimateDate, acknowledgeLateDelivery: true,
    });
    const assigned = (await quoteDetail(buyer, quote.id)).assignments;
    assert.deepEqual(assigned.map(row => row.allocatedQuantity).sort((a, b) => b - a), [3000, 2000]);
});

// Issues #68, #72 and #73: proposed splits, bid cutoff and delivery dates, declared capacity.
const vnDate = days => vietnamToday(new Date(Date.now() + days * 86_400_000));
const bidsPath = id => `${quotePath(id)}/bids`;
const acceptPath = id => `${quotePath(id)}/accept`;
const proposePath = id => `${quotePath(id)}/assignments`;
const answerPath = id => `${quotePath(id)}/allocation-response`;
const assignmentCount = id => prisma.orderAssignment.count({ where: { quotationRequestId: id } });

async function failure(actor, method, path, body, status, code) {
    const result = await send(actor, method, path, body);
    assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(result.payload)}`);
    assert.equal(result.payload.error.code, code, JSON.stringify(result.payload));
    return result.payload.error;
}

/** Two workshops bid on a 20-item order; the buyer asks BQL to propose the split. */
async function askForSplit(t, { quote: overrides = {}, bids = [{}, { proposedPrice: "400000" }] } = {}) {
    const context = await fixture(t);
    const { buyer, account, workshop, createQuote } = context;
    const admin = await account("ADMIN");
    const workshops = [await workshop("First split"), await workshop("Second split")];
    const { id } = await createQuote("Proposed split", {
        submitMode: "SEND", artisanIds: workshops.map(row => row.profile.id), maxBudget: "300000", ...overrides,
    });
    const placed = [];
    for (const [index, artisan] of workshops.entries()) {
        placed.push(await request(artisan, "POST", bidsPath(id), { ...bidBody, ...bids[index] }, 201));
    }
    const body = { bidIds: placed.map(bid => bid.id), bidVersions: Object.fromEntries(placed.map(bid => [bid.id, bid.revision])) };
    const split = (first, second) => ({ allocations: [{ bidId: placed[0].id, quantity: first }, { bidId: placed[1].id, quantity: second }] });
    const answer = async (extra) => {
        const { revision } = await quoteDetail(buyer, id);
        return { expectedVersion: revision, approve: true, deliveryEstimateDate: vietnamToday(), ...extra };
    };
    return { ...context, admin, workshops, id, bids: placed, acceptRequest: body, split, answer };
}

test("buyer declines a proposed split with a reason and confirms the next one exactly once", async t => {
    const { buyer, account, admin, workshops, id, acceptRequest, split, answer } = await askForSplit(t);
    const otherBuyer = await account("BUYER", "Other buyer");

    await prisma.quotationRequest.update({ where: { id }, data: { maxBudget: "250000" } });
    await failure(buyer, "POST", acceptPath(id), acceptRequest, 409, "QUOTE_BUDGET_EXCEEDED");
    assert.equal((await quoteDetail(buyer, id)).status, "ARTISANS_BIDDING");
    await prisma.quotationRequest.update({ where: { id }, data: { maxBudget: "300000" } });
    const asked = await request(buyer, "POST", acceptPath(id), acceptRequest);
    assert.equal(asked.status, "BUYER_ACCEPTED");
    assert.equal(await assignmentCount(id), 0);

    await failure(admin, "POST", proposePath(id), split(10, 9), 409, "CONFLICT");
    await failure(admin, "POST", proposePath(id), split(10, 10), 409, "QUOTE_BUDGET_EXCEEDED");
    await request(buyer, "POST", proposePath(id), split(15, 5), 403);
    assert.equal((await quoteDetail(buyer, id)).allocationProposal, null);

    const proposal = await request(admin, "POST", proposePath(id), split(15, 5), 201);
    assert.equal(proposal.total, "287500.00");
    const pending = await quoteDetail(buyer, id);
    assert.equal(pending.status, "BUYER_ACCEPTED");
    assert.deepEqual(pending.assignments, []);
    assert.deepEqual(pending.allocationProposal.items.map(({ workshopName, quantity, price, expectedDeliveryDate }) => ({ workshopName, quantity, price, expectedDeliveryDate })), [
        { workshopName: workshops[0].profile.workshopName, quantity: 15, price: "187500.00", expectedDeliveryDate: vnDate(12) },
        { workshopName: workshops[1].profile.workshopName, quantity: 5, price: "100000.00", expectedDeliveryDate: vnDate(12) },
    ]);
    await failure(admin, "POST", proposePath(id), split(15, 5), 409, "QUOTE_CHANGED");

    // A workshop sees its own bid only: no proposal, no other price.
    const own = await request(workshops[0], "GET", `${wholesale}/open-quotes/${id}`);
    assert.equal(own.allocationProposal, undefined);
    assert.equal(own.bids.length, 1);
    assert.equal(JSON.stringify(own).includes("400000"), false);

    const declined = await answer({ approve: false, reason: "Prefer an even split" });
    await request(buyer, "POST", answerPath(id), { ...declined, reason: "  " }, 400);
    await request(otherBuyer, "POST", answerPath(id), declined, 404);
    await request(admin, "POST", answerPath(id), declined, 403);
    await request(workshops[0], "POST", answerPath(id), declined, 403);
    await failure(buyer, "POST", answerPath(id), { ...declined, expectedVersion: declined.expectedVersion - 1 }, 409, "QUOTE_CHANGED");
    const notices = await notificationCount(admin);
    await request(buyer, "POST", answerPath(id), declined);
    assert.equal((await quoteDetail(buyer, id)).allocationProposal, null);
    assert.equal(await notificationCount(admin), notices + 1);
    assert.deepEqual((await quoteHistory(buyer, id)).map(row => row.action).filter(action => action.startsWith("ALLOCATION")), ["ALLOCATION_DECLINED"]);
    await failure(buyer, "POST", answerPath(id), await answer(), 409, "QUOTE_CHANGED");

    await request(admin, "POST", proposePath(id), split(16, 4), 201);
    const confirm = await answer();
    const before = await notificationCount(workshops[0]);
    const results = await Promise.all([send(buyer, "POST", answerPath(id), confirm), send(buyer, "POST", answerPath(id), confirm)]);
    assertRace(results, [200, 409]);
    const confirmed = await quoteDetail(buyer, id);
    assert.equal(confirmed.allocationProposal, null);
    assert.deepEqual(confirmed.assignments.map(row => [row.allocatedQuantity, Number(row.agreedPrice), row.expectedDeliveryDate.slice(0, 10)]).sort((a, b) => b[0] - a[0]),
        [[16, 200000, vnDate(12)], [4, 80000, vnDate(12)]]);
    assert.equal(await notificationCount(workshops[0]), before + 1);
    await failure(admin, "POST", proposePath(id), split(16, 4), 409, "ALREADY_ASSIGNED");
});

test("confirming re-checks bid revision, price, total and workshop eligibility", async t => {
    const { buyer, admin, workshops, id, bids, acceptRequest, split, answer } = await askForSplit(t);
    await request(buyer, "POST", acceptPath(id), acceptRequest);
    await request(admin, "POST", proposePath(id), split(15, 5), 201);
    const change = data => prisma.bid.update({ where: { id: bids[0].id }, data });
    const rejected = async code => {
        await failure(buyer, "POST", answerPath(id), await answer(), 409, code);
        assert.equal(await assignmentCount(id), 0);
        assert.ok((await quoteDetail(buyer, id)).allocationProposal);
    };

    await change({ revision: bids[0].revision + 1 });
    await rejected("BID_STATE_CHANGED");
    await change({ revision: bids[0].revision, proposedPrice: "251000" });
    await rejected("BID_STATE_CHANGED");
    await change({ proposedPrice: "250000" });

    const { allocationProposal } = await quoteDetail(buyer, id);
    await prisma.quotationRequest.update({ where: { id }, data: { allocationProposal: { ...allocationProposal, total: "1.00" } } });
    await rejected("BID_STATE_CHANGED");
    await prisma.quotationRequest.update({ where: { id }, data: { allocationProposal } });

    await suspend(admin, workshops[1]);
    await rejected("ARTISAN_UNAVAILABLE");

    // BQL's closure proposal replaces the pending split.
    const current = await quoteDetail(buyer, id);
    await request(admin, "POST", interventionPath(id), { action: "PROPOSE", reason: "Workshop suspended", expectedVersion: current.revision });
    const closing = await quoteDetail(buyer, id);
    assert.equal(closing.allocationProposal, null);
    await failure(buyer, "POST", answerPath(id), await answer(), 409, "QUOTE_CHANGED");
    await failure(admin, "POST", proposePath(id), split(15, 5), 409, "QUOTE_CHANGED");
    await request(buyer, "POST", closurePath(id), { expectedVersion: closing.revision, approve: true });
    assert.equal((await quoteDetail(buyer, id)).status, "CANCELLED");
});

test("delivery after the needed-by date requires an explicit acknowledgement", async t => {
    const { buyer, workshop, createQuote } = await fixture(t);
    const artisan = await workshop("Delivery dates");
    async function bidFor(days, data) {
        const { id } = await createQuote(`Needed in 30 days, ${days} ${data ? "adjusted" : "plain"}`, {
            submitMode: "SEND", artisanIds: [artisan.profile.id], deadline: vnDate(30),
        });
        const bid = await request(artisan, "POST", bidsPath(id), { ...bidBody, proposedCompletionDays: days }, 201);
        if (data) await prisma.bid.update({ where: { id: bid.id }, data });
        return { id, body: acceptBody(bid, 20) };
    }
    const agreed = async id => (await quoteDetail(buyer, id)).assignments[0].expectedDeliveryDate.slice(0, 10);

    for (const days of [29, 30]) {
        const { id, body } = await bidFor(days);
        await request(buyer, "POST", acceptPath(id), body);
        assert.equal(await agreed(id), vnDate(days));
    }
    const late = await bidFor(31);
    const error = await failure(buyer, "POST", acceptPath(late.id), late.body, 409, "LATE_DELIVERY_CONFIRMATION_REQUIRED");
    assert.equal(error.details.neededBy, vnDate(30));
    assert.deepEqual(error.details.parts.map(({ workshopName, expectedDeliveryDate, daysLate }) => ({ workshopName, expectedDeliveryDate, daysLate })),
        [{ workshopName: artisan.profile.workshopName, expectedDeliveryDate: vnDate(31), daysLate: 1 }]);
    assert.equal((await quoteDetail(buyer, late.id)).status, "ARTISANS_BIDDING");
    await request(buyer, "POST", acceptPath(late.id), { ...late.body, acknowledgeLateDelivery: true });
    assert.equal(await agreed(late.id), vnDate(31));
    const mine = await request(artisan, "GET", `${wholesale}/assignments?limit=50`);
    assert.equal(mine.find(row => row.quotationRequestId === late.id).expectedDeliveryDate.slice(0, 10), vnDate(31));

    // Counted from the acceptance date, not from the day the bid was placed; a later start date wins.
    for (const [start, expected] of [[-5, 10], [7, 17]]) {
        const { id, body } = await bidFor(10, { earliestStartDate: new Date(vnDate(start)), createdAt: new Date(Date.now() - 5 * 86_400_000) });
        await request(buyer, "POST", acceptPath(id), body);
        assert.equal(await agreed(id), vnDate(expected));
    }
});

test("a late proposed split is acknowledged when it is confirmed, not when it is requested", async t => {
    const late = { proposedCompletionDays: 31 };
    const { buyer, admin, id, acceptRequest, split, answer } = await askForSplit(t, {
        quote: { deadline: vnDate(30) }, bids: [late, {}],
    });
    await request(buyer, "POST", acceptPath(id), acceptRequest);
    await request(admin, "POST", proposePath(id), split(15, 5), 201);
    const error = await failure(buyer, "POST", answerPath(id), await answer(), 409, "LATE_DELIVERY_CONFIRMATION_REQUIRED");
    assert.deepEqual(error.details.parts.map(row => row.daysLate), [1]);
    assert.equal(await assignmentCount(id), 0);
    await request(buyer, "POST", answerPath(id), await answer({ acknowledgeLateDelivery: true }));
    assert.equal(await assignmentCount(id), 2);
});

test("bids close on the cutoff, which falls back to the needed-by date", async t => {
    const { buyer, account, workshop, createQuote } = await fixture(t);
    const admin = await account("ADMIN");
    const artisan = await workshop("Cutoff");
    const late = await workshop("Too late");
    const routed = { submitMode: "SEND", artisanIds: [artisan.profile.id, late.profile.id] };
    const yesterday = new Date(vnDate(-1));
    const listed = async id => (await request(late, "GET", `${wholesale}/open-quotes?q=${id}`)).map(row => row.id);

    for (const bidDeadline of [vnDate(-1), vnDate(16)]) {
        const error = await failure(buyer, "POST", quotes, {
            title: "Bad cutoff", specifications: "Silk", targetQuantity: 20, deadline: vnDate(15), bidDeadline,
        }, 400, "VALIDATION_ERROR");
        assert.equal(error.fields[0].name, "bidDeadline");
    }

    const { id } = await createQuote("Cutoff today", { ...routed, bidDeadline: vnDate(0) });
    const bid = await request(artisan, "POST", bidsPath(id), bidBody, 201);
    await prisma.quotationRequest.update({ where: { id }, data: { bidDeadline: yesterday } });
    await failure(late, "POST", bidsPath(id), bidBody, 409, "QUOTE_EXPIRED");
    await failure(artisan, "PATCH", bidsPath(id), { ...bidBody, expectedRevision: bid.revision }, 409, "QUOTE_EXPIRED");
    assert.deepEqual(await listed(id), []);
    // The buyer can still accept until the needed-by date passes.
    await request(buyer, "POST", acceptPath(id), acceptBody(bid, 20));

    const old = await createQuote("No cutoff", routed);
    assert.equal((await quoteDetail(buyer, old.id)).bidDeadline, null);
    assert.deepEqual(await listed(old.id), [old.id]);
    await request(late, "POST", bidsPath(old.id), bidBody, 201);
    await prisma.quotationRequest.update({ where: { id: old.id }, data: { deadline: yesterday } });
    await failure(artisan, "POST", bidsPath(old.id), bidBody, 409, "QUOTE_EXPIRED");

    const draft = await createQuote("Draft cutoff", { bidDeadline: vnDate(3) });
    const edit = {
        title: draft.title, specifications: draft.specifications, targetQuantity: 20, deadline: vnDate(15),
        maxBudget: null, preferredWeaveType: null,
    };
    const kept = await request(buyer, "PATCH", quotePath(draft.id), { ...edit, expectedVersion: 0 });
    assert.equal(kept.bidDeadline.slice(0, 10), vnDate(3));
    await request(buyer, "PATCH", quotePath(draft.id), { ...edit, deadline: vnDate(2), expectedVersion: 1 }, 400);
    const removed = await request(buyer, "PATCH", quotePath(draft.id), { ...edit, bidDeadline: null, expectedVersion: 1 });
    assert.equal(removed.bidDeadline, null);

    const pending = await createQuote("Dispatch after cutoff", { submitMode: "DISPATCH", bidDeadline: vnDate(0) });
    await prisma.quotationRequest.update({ where: { id: pending.id }, data: { bidDeadline: yesterday } });
    await failure(admin, "POST", `${quotePath(pending.id)}/dispatch`, { artisanIds: [artisan.profile.id] }, 409, "QUOTE_EXPIRED");
    assert.equal((await request(admin, "POST", `${quotePath(pending.id)}/close-dispatch`)).status, "CANCELLED");
});

test("declared capacity limits each split while undeclared capacity is not blocked", async t => {
    const { buyer, admin, workshops, id, bids, acceptRequest, split } = await askForSplit(t, {
        bids: [{ maxQuantity: 12 }, { maxQuantity: 7 }], quote: { maxBudget: undefined },
    });
    assert.deepEqual((await quoteDetail(buyer, id)).bids.map(row => [row.maxQuantity, row.earliestStartDate.slice(0, 10)]).sort((a, b) => b[0] - a[0]),
        [[12, vnDate(0)], [7, vnDate(0)]]);
    const edit = (data) => ({ ...bidBody, maxQuantity: 8, ...data, expectedRevision: bids[1].revision });
    for (const [field, value] of [["maxQuantity", undefined], ["maxQuantity", 0], ["maxQuantity", 1.5], ["maxQuantity", 21],
        ["earliestStartDate", undefined], ["earliestStartDate", vnDate(-1)], ["earliestStartDate", "2026-02-31"]]) {
        const error = await failure(workshops[1], "PATCH", bidsPath(id), edit({ [field]: value }), 400, "VALIDATION_ERROR");
        assert.equal(error.fields[0].name, field, JSON.stringify(value));
    }

    // 12 + 7 cannot cover 20.
    await failure(buyer, "POST", acceptPath(id), acceptRequest, 409, "CAPACITY_EXCEEDED");
    const edited = await request(workshops[1], "PATCH", bidsPath(id), edit());
    const bidVersions = { ...acceptRequest.bidVersions, [edited.id]: edited.revision };
    await failure(buyer, "POST", acceptPath(id), { ...acceptRequest, bidVersions, ...split(13, 7), deliveryEstimateDate: vietnamToday() }, 409, "CAPACITY_EXCEEDED");
    await request(buyer, "POST", acceptPath(id), { ...acceptRequest, bidVersions });
    await failure(admin, "POST", proposePath(id), split(11, 9), 409, "CAPACITY_EXCEEDED");

    // A bid saved before capacity was collected says "not declared" and does not block the split.
    await prisma.bid.update({ where: { id: bids[0].id }, data: { maxQuantity: null, earliestStartDate: null } });
    assert.equal((await quoteDetail(buyer, id)).bids.find(row => row.id === bids[0].id).maxQuantity, null);
    await request(admin, "POST", proposePath(id), split(19, 1), 201);
});

test("match reasons are explained and uninvited workshops stay out", async t => {
    const { buyer, workshop, createQuote } = await fixture(t);
    const matching = await workshop("Gam weaver");
    const other = await workshop("Satin weaver");
    const uninvited = await workshop("Uninvited");
    await prisma.product.create({ data: {
        artisanId: matching.profile.id, name: "Gam", slug: `match-${randomUUID()}`, price: "1000", pricingMode: "FIXED", weaveType: "LUA_GAM",
    } });
    const { id } = await createQuote("Hand-picked outside the weave type", {
        submitMode: "SEND", preferredWeaveType: "LUA_GAM", artisanIds: [matching.profile.id, other.profile.id],
    });
    const reasons = (await quoteDetail(buyer, id)).recipients.map(row => [row.artisanId, row.matchReason]);
    assert.deepEqual(Object.fromEntries(reasons), {
        [matching.profile.id]: "Có sản phẩm Lụa gấm đang đăng bán.",
        [other.profile.id]: "Chưa có sản phẩm Lụa gấm đang đăng bán.",
    });
    await request(uninvited, "GET", `${wholesale}/open-quotes/${id}`, undefined, 404);
    await failure(uninvited, "POST", bidsPath(id), bidBody, 409, "CONFLICT");
    const bid = await request(other, "POST", bidsPath(id), bidBody, 201);
    await request(other, "POST", `${bidsPath(id)}/withdraw`, { expectedRevision: bid.revision });
});

// Cancelling after workshops are chosen, agreed delivery dates and the feasibility margin.
const statusOf = async id => (await prisma.quotationRequest.findUniqueOrThrow({ where: { id } })).status;
const actions = async (actor, id) => (await quoteHistory(actor, id)).map(row => row.action);

test("a buyer can cancel after declining a split, or while one is pending, until workshops are assigned", async t => {
    for (const pending of [false, true]) {
        const { buyer, admin, workshops, id, acceptRequest, split, answer } = await askForSplit(t);
        await request(buyer, "POST", acceptPath(id), acceptRequest);
        await request(admin, "POST", proposePath(id), split(15, 5), 201);
        if (!pending) await request(buyer, "POST", answerPath(id), await answer({ approve: false, reason: "Too slow" }));
        const current = await quoteDetail(buyer, id);
        assert.equal(Boolean(current.allocationProposal), pending);
        const counts = () => Promise.all([admin, ...workshops].map(notificationCount));
        const before = await counts();

        await request(buyer, "POST", cancelPath(id), { expectedVersion: current.revision - 1 }, 409);
        await request(buyer, "POST", cancelPath(id), { expectedVersion: current.revision });

        const cancelled = await quoteDetail(buyer, id);
        assert.equal(cancelled.status, "CANCELLED");
        assert.equal(cancelled.allocationProposal, null);
        assert.equal(cancelled.closureProposal, null);
        assert.deepEqual(cancelled.bids.map(bid => bid.status), ["REJECTED", "REJECTED"]);
        assert.deepEqual(cancelled.assignments, []);
        assert.deepEqual(await counts(), before.map(count => count + 1));
        assert.equal((await actions(buyer, id)).filter(action => action === "QUOTE_CANCELLED").length, 1);
        await failure(admin, "POST", proposePath(id), split(15, 5), 409, "CONFLICT");
        assert.equal(await statusOf(id), "CANCELLED");
    }
});

test("cancelling and confirming a split have exactly one winner", async t => {
    const { buyer, admin, id, acceptRequest, split, answer } = await askForSplit(t);
    await request(buyer, "POST", acceptPath(id), acceptRequest);
    await request(admin, "POST", proposePath(id), split(15, 5), 201);
    const confirm = await answer();
    const results = await Promise.all([
        send(buyer, "POST", answerPath(id), confirm),
        send(buyer, "POST", cancelPath(id), { expectedVersion: confirm.expectedVersion }),
    ]);
    assertRace(results, [200, 409]);
    const confirmed = results[0].status === 200;
    assert.equal(await statusOf(id), confirmed ? "BUYER_ACCEPTED" : "CANCELLED");
    assert.equal(await assignmentCount(id), confirmed ? 2 : 0);

    // Once workshops are assigned the buyer can no longer cancel.
    const next = await askForSplit(t);
    await request(next.buyer, "POST", acceptPath(next.id), next.acceptRequest);
    await request(next.admin, "POST", proposePath(next.id), next.split(15, 5), 201);
    await request(next.buyer, "POST", answerPath(next.id), await next.answer());
    const assigned = await quoteDetail(next.buyer, next.id);
    await failure(next.buyer, "POST", cancelPath(next.id), { expectedVersion: assigned.revision }, 409, "QUOTE_CHANGED");
    assert.equal(await statusOf(next.id), "BUYER_ACCEPTED");
    assert.equal(await assignmentCount(next.id), 2);
});

test("confirming a split and BQL proposing closure have exactly one winner", async t => {
    const { buyer, admin, workshops, id, acceptRequest, split, answer } = await askForSplit(t);
    await request(buyer, "POST", acceptPath(id), acceptRequest);
    await request(admin, "POST", proposePath(id), split(15, 5), 201);
    await suspend(admin, workshops[1]);
    const confirm = await answer();
    const results = await Promise.all([
        send(buyer, "POST", answerPath(id), confirm),
        send(admin, "POST", interventionPath(id), { action: "PROPOSE", reason: "Workshop suspended", expectedVersion: confirm.expectedVersion }),
    ]);
    // A suspended workshop cannot be assigned, so only the closure proposal can win.
    assert.deepEqual(results.map(row => row.status), [409, 200], JSON.stringify(results));
    const current = await quoteDetail(buyer, id);
    assert.equal(current.allocationProposal, null);
    assert.equal(current.closureProposal.reason, "Workshop suspended");
    assert.equal(await assignmentCount(id), 0);

    await request(buyer, "POST", cancelPath(id), { expectedVersion: current.revision });
    const cancelled = await quoteDetail(buyer, id);
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.closureProposal, null);
});

test("delivery dates seen on an earlier day are refused and nothing is assigned", async t => {
    const late = { proposedCompletionDays: 31 };
    const { buyer, admin, id, bids, acceptRequest, split, answer } = await askForSplit(t, {
        quote: { deadline: vnDate(30) }, bids: [late, {}],
    });
    const selfSplit = { ...acceptRequest, ...split(15, 5), acknowledgeLateDelivery: true };
    await failure(buyer, "POST", acceptPath(id), selfSplit, 400, "VALIDATION_ERROR");
    await failure(buyer, "POST", acceptPath(id), { ...selfSplit, deliveryEstimateDate: "2026-02-31" }, 400, "VALIDATION_ERROR");
    await failure(buyer, "POST", acceptPath(id), { ...selfSplit, deliveryEstimateDate: vnDate(-1) }, 409, "QUOTE_CHANGED");
    assert.equal(await statusOf(id), "ARTISANS_BIDDING");
    assert.equal(await assignmentCount(id), 0);

    assert.equal((await quoteDetail(buyer, id)).deliveryEstimateDate, vietnamToday());
    await request(buyer, "POST", acceptPath(id), acceptRequest);
    await request(admin, "POST", proposePath(id), split(15, 5), 201);
    const confirm = await answer({ acknowledgeLateDelivery: true });
    await failure(buyer, "POST", answerPath(id), { ...confirm, deliveryEstimateDate: undefined }, 400, "VALIDATION_ERROR");
    await failure(buyer, "POST", answerPath(id), { ...confirm, deliveryEstimateDate: vnDate(-1) }, 409, "QUOTE_CHANGED");
    assert.equal(await assignmentCount(id), 0);
    assert.ok((await quoteDetail(buyer, id)).allocationProposal);
    await request(buyer, "POST", answerPath(id), confirm);
    assert.equal(await assignmentCount(id), bids.length);
});

test("rounding of the cheapest split does not refuse bids another split can cover", async t => {
    const { buyer, account, workshop, createQuote } = await fixture(t);
    const admin = await account("ADMIN");
    const workshops = [await workshop("Round one"), await workshop("Round two"), await workshop("Round three")];
    const { id } = await createQuote("Rounded thirds", {
        submitMode: "SEND", artisanIds: workshops.map(row => row.profile.id), targetQuantity: 6, maxBudget: "10000000",
    });
    const placed = [];
    for (const artisan of workshops) {
        placed.push(await request(artisan, "POST", bidsPath(id), { ...bidBody, proposedPrice: "10000000", maxQuantity: 6 }, 201));
    }
    const body = { bidIds: placed.map(bid => bid.id), bidVersions: Object.fromEntries(placed.map(bid => [bid.id, bid.revision])) };
    const split = (...quantities) => ({ allocations: placed.map((bid, index) => ({ bidId: bid.id, quantity: quantities[index] })) });

    await prisma.quotationRequest.update({ where: { id }, data: { maxBudget: "9999999.98" } });
    await failure(buyer, "POST", acceptPath(id), body, 409, "QUOTE_BUDGET_EXCEEDED");
    await prisma.quotationRequest.update({ where: { id }, data: { maxBudget: "10000000" } });
    await request(buyer, "POST", acceptPath(id), body);
    // The exact budget check still applies to the split itself.
    await failure(admin, "POST", proposePath(id), split(4, 1, 1), 409, "QUOTE_BUDGET_EXCEEDED");
    assert.equal((await request(admin, "POST", proposePath(id), split(2, 2, 2), 201)).total, "9999999.99");
});
