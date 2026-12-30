import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { assertIsolatedTestDatabase } from "../test-env.js";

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
const bidBody = { proposedPrice: "250000", proposedCompletionDays: 12, note: "Handwoven sample available" };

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
        ...(quantity !== undefined && { allocations: [{ bidId: bid.id, quantity }] }),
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
        await request(buyer, "POST", cancelPath(id), { expectedVersion: approved.revision }, 409);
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

test("allocations cannot exceed workshop maxCapacity in buyer accept or admin assignment", async t => {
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
        proposedPrice: "200000000", proposedCompletionDays: 20, maxCapacity: 3000,
    }, 201);
    const bidB = await request(artisanB, "POST", `${quotePath(quote.id)}/bids`, {
        proposedPrice: "210000000", proposedCompletionDays: 25, maxCapacity: 2500,
    }, 201);
    assert.equal(bidA.maxCapacity, 3000);
    assert.equal(bidB.maxCapacity, 2500);

    // 1) Buyer accepting only A (capacity 3000 < 5000) is blocked.
    const singleAccept = await send(buyer, "POST", `${quotePath(quote.id)}/accept`, {
        bidIds: [bidA.id],
        bidVersions: { [bidA.id]: bidA.revision },
    });
    assert.equal(singleAccept.status, 409);
    assert.equal(singleAccept.payload?.error?.code, "BID_CAPACITY_EXCEEDED");

    // 2) Buyer allocating 3500 to A (> 3000) is blocked with zero assignments created.
    const overAccept = await send(buyer, "POST", `${quotePath(quote.id)}/accept`, {
        bidIds: [bidA.id, bidB.id],
        bidVersions: { [bidA.id]: bidA.revision, [bidB.id]: bidB.revision },
        allocations: [{ bidId: bidA.id, quantity: 3500 }, { bidId: bidB.id, quantity: 1500 }],
    });
    assert.equal(overAccept.status, 409);
    assert.equal(overAccept.payload?.error?.code, "BID_CAPACITY_EXCEEDED");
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
    assert.equal(overAssign.payload?.error?.code, "BID_CAPACITY_EXCEEDED");

    // 5) Admin assigning 3000 + 2000 succeeds and creates 2 OrderAssignments.
    const assigned = await request(admin, "POST", `${quotePath(quote.id)}/assignments`, {
        allocations: [{ bidId: bidA.id, quantity: 3000 }, { bidId: bidB.id, quantity: 2000 }],
    }, 201);
    assert.equal(assigned.length, 2);
    const byBid = new Map(assigned.map(row => [row.bidId, row.allocatedQuantity]));
    assert.equal(byBid.get(bidA.id), 3000);
    assert.equal(byBid.get(bidB.id), 2000);
});
