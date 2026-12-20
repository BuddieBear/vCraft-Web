import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

const buyerQuotes = "/quotes";
const adminQuotes = "/admin/quotes";
const artisanQuotes = "/open-quotes";
const assignments = "/assignments";

test("wholesale search, weave filters, expiry and counters remain scoped to each role", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const marker = "qa17" + randomBytes(4).toString("hex");
    const today = Date.parse(vietnamToday() + "T00:00:00Z");
    const quoteIds = [];
    let otherBuyer;
    let restoreArtisan;

    async function get(path, token, query = {}) {
        const url = new URL(base + "/wholesale" + path);
        for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
        const response = await fetch(url, { headers: token ? { Authorization: "Bearer " + token } : {} });
        return { status: response.status, headers: response.headers, json: await response.json() };
    }

    async function login(identifier) {
        const response = await fetch(base + "/auth/login", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ identifier, password: process.env.SEED_DEMO_PASSWORD }),
        });
        const result = await response.json();
        assert.equal(response.status, 200, JSON.stringify(result));
        return result.data.accessToken;
    }

    try {
        const [buyer, workshopA, workshopB] = await Promise.all([
            prisma.user.findUniqueOrThrow({ where: { email: "buyer@nhaxa.example" } }),
            ...["luom-to", "moc-sac"].map(name => prisma.artisanProfile.findFirstOrThrow({
                where: { user: { email: name + "@nhaxa.example" } },
            })),
        ]);
        otherBuyer = await prisma.user.create({ data: {
            email: marker + "@example.test", fullName: "Wholesale QA buyer",
            passwordHash: buyer.passwordHash, role: "BUYER",
        } });
        const [buyerToken, admin, artisan, otherArtisan] = await Promise.all(
            ["buyer", "admin", "luom-to", "moc-sac"].map(name => login(name + "@nhaxa.example")),
        );

        async function quote(status, days, preferredWeaveType, title, extra = {}) {
            const row = await prisma.quotationRequest.create({
                data: {
                    buyerId: buyer.id, status, preferredWeaveType, title: title + " " + marker,
                    specifications: "Viền thêu hoa sen " + marker, targetQuantity: 100,
                    deadline: new Date(today + days * 86_400_000), createdAt: new Date(today + quoteIds.length),
                    ...extra,
                },
            });
            quoteIds.push(row.id);
            return row;
        }
        const snapshot = async () => {
            const response = await fetch(base + "/admin/analytics?days=7", { headers: { Authorization: "Bearer " + admin } });
            assert.equal(response.status, 200);
            return (await response.json()).data;
        };
        const before = await snapshot();
        const draft = await quote("DRAFT", 5, "LUA_VAN", "Mẫu riêng");
        const draftExpired = await quote("DRAFT", -5, "LUA_VAN", "Mẫu riêng cũ");
        const urgent = await quote("PENDING_DISPATCH", 0, "LUA_GAM", "Khăn lụa");
        const pending = await quote("PENDING_DISPATCH", 5, "LUA_GAM", "Khăn lụa có viền");
        const expired = await quote("PENDING_DISPATCH", -2, "LUA_SATIN", "Khăn satin");
        const invited = await quote("SENT_TO_ARTISANS", 1, "LUA_TWILL", "Mời riêng xưởng", {
            recipients: { create: { artisanId: workshopA.id } },
        });
        const bidQuote = await quote("ARTISANS_BIDDING", 3, "LUA_TO_TAM_THO", "Mời báo giá");
        const expiredBidQuote = await quote("ARTISANS_BIDDING", -1, "LUA_TO_TAM_THO", "Báo giá cũ");
        const accepted = await quote("BUYER_ACCEPTED", 0, "PHU_KIEN_LUA", "Phụ kiện đã chốt");
        await quote("DELIVERED", -3, "LUA_GAM", "Đơn đã giao");
        await quote("CANCELLED", -4, "LUA_GAM", "Đơn đã hủy");
        const otherQuote = await quote("SENT_TO_ARTISANS", 2, "LUA_VAN", "Đơn của khách khác", { buyerId: otherBuyer.id });
        const bids = [];
        for (const [quotationRequestId, artisanId, status] of [
            [bidQuote.id, workshopA.id, "SUBMITTED"],
            [bidQuote.id, workshopB.id, "SUBMITTED"],
            [expiredBidQuote.id, workshopA.id, "SUBMITTED"],
            [accepted.id, workshopA.id, "ACCEPTED"],
        ]) {
            bids.push(await prisma.bid.create({ data: { quotationRequestId, artisanId, status, proposedPrice: 100000, proposedCompletionDays: 5 } }));
        }
        const assignment = await prisma.orderAssignment.create({ data: {
            quotationRequestId: accepted.id, artisanId: workshopA.id, bidId: bids[3].id,
            allocatedQuantity: 100, agreedPrice: 100000, status: "ASSIGNED",
        } });

        const after = await snapshot();
        assert.equal(after.platform.draftCount - before.platform.draftCount, 2);
        assert.equal(after.platform.actionRequired.awaitingAllocation, before.platform.actionRequired.awaitingAllocation);
        assert.equal(after.wholesale.activePipeline - before.wholesale.activePipeline, 6);

        const endpoints = [[buyerQuotes, buyerToken], [adminQuotes, admin], [artisanQuotes, artisan], [assignments, artisan]];
        for (const [path, token] of endpoints) {
            assert.equal((await get(path)).status, 401);
            for (const unauthorized of [buyerToken, admin, artisan].filter(value => value !== token)) {
                assert.equal((await get(path, unauthorized)).status, 403);
            }
            for (const query of [{ status: "HACK" }, { weaveType: "HACK" }, { q: "  " }, { q: "\0" }, { q: "a".repeat(101) }, { foo: "1" }]) {
                assert.equal((await get(path, token, query)).status, 400, path + " " + JSON.stringify(query));
            }
        }

        async function list(path, token, query = { q: marker }) {
            const result = await get(path, token, query);
            assert.equal(result.status, 200, JSON.stringify(result.json));
            assert.equal(result.headers.get("cache-control"), "private, no-store");
            return result.json;
        }
        const ids = response => response.data.map(({ id }) => id);
        const buyerList = query => list(buyerQuotes, buyerToken, query);
        const adminList = query => list(adminQuotes, admin, query);
        const mine = query => list(artisanQuotes, artisan, { view: "mine", q: marker, ...query });
        for (const q of [
            urgent.id.slice(0, 8), urgent.id.slice(0, 8).toUpperCase(),
            "#" + urgent.id.slice(0, 8), "#" + urgent.id.slice(0, 8).toUpperCase(),
            "khan lua " + marker, "KHĂN LỤA ".normalize("NFD") + marker,
        ]) {
            assert.ok(ids(await buyerList({ q })).includes(urgent.id), q);
        }
        assert.equal((await buyerList({ q: "vien theu hoa sen " + marker })).counts.ALL, 11);
        for (const q of ["lua gam", "LUA_GAM", "LỤA GẤM".normalize("NFD")]) {
            const data = await buyerList({ q, limit: 100 });
            assert.ok(ids(data).includes(urgent.id), q);
            assert.ok(data.data.every(row => row.preferredWeaveType === "LUA_GAM"));
        }
        assert.ok(ids(await buyerList({ q: "lụa tơ tằm thô" })).includes(bidQuote.id));

        const summary = { ALL: 11, DRAFT: 2, PENDING_DISPATCH: 3, SENT_TO_ARTISANS: 1, ARTISANS_BIDDING: 2,
            BUYER_ACCEPTED: 1, IN_PRODUCTION: 0, DELIVERED: 1, CANCELLED: 1, EXPIRED: 3 };
        assert.deepEqual((await buyerList()).counts, summary);
        const expiredOnly = await buyerList({ q: marker, status: "EXPIRED" });
        assert.deepEqual(ids(expiredOnly), [expiredBidQuote.id, expired.id, draftExpired.id]);
        assert.deepEqual(expiredOnly.counts, summary);
        assert.deepEqual(ids(await adminList()), [accepted.id]);
        const allAdmin = await adminList({ q: marker, status: "ALL" });
        assert.equal(allAdmin.counts.ALL, 10);
        assert.equal(allAdmin.counts.DRAFT, 0);
        assert.equal(allAdmin.counts.BUYER_ACCEPTED, 1);
        assert.equal(allAdmin.counts.AWAITING_ALLOCATION, 0);
        assert.ok(!ids(allAdmin).includes(draft.id) && !ids(allAdmin).includes(draftExpired.id));
        assert.deepEqual(ids(await adminList({ q: marker, status: "EXPIRED" })), [expiredBidQuote.id, expired.id]);
        assert.deepEqual(ids(await adminList({ q: marker, status: "DRAFT" })), []);
        const outside = await buyerList({ q: otherQuote.id });
        assert.deepEqual(outside.data, []);
        assert.ok(Object.values(outside.counts).every(value => value === 0));

        const inOpen = await list(artisanQuotes, artisan, { q: invited.id });
        assert.deepEqual(ids(inOpen), [invited.id]);
        const wrongWorkshop = await list(artisanQuotes, otherArtisan, { q: invited.title });
        assert.deepEqual(wrongWorkshop.data, []);
        assert.equal(wrongWorkshop.counts.ALL, 0);
        const open = await list(artisanQuotes, artisan);
        assert.ok(!ids(open).includes(expiredBidQuote.id));
        assert.equal(open.counts.EXPIRED, 0);
        const bidHistory = await mine();
        assert.deepEqual(ids(bidHistory), [accepted.id, expiredBidQuote.id, bidQuote.id]);
        assert.deepEqual(bidHistory.data.find(row => row.id === bidQuote.id).bids.map(({ id }) => id), [bids[0].id]);
        assert.deepEqual(ids(await mine({ status: "EXPIRED" })), [expiredBidQuote.id]);
        assert.equal(bidHistory.counts.EXPIRED, 1);
        const ownAssignments = await list(assignments, artisan, { q: accepted.id.slice(0, 8), status: "ASSIGNED", weaveType: "PHU_KIEN_LUA" });
        assert.deepEqual(ids(ownAssignments), [assignment.id]);
        assert.deepEqual(ownAssignments.counts, { ALL: 1, ASSIGNED: 1, IN_PRODUCTION: 0, READY_FOR_DELIVERY: 0, COMPLETED: 0, CANCELLED: 0 });
        assert.deepEqual(ids(await list(assignments, artisan, { q: accepted.id, status: "COMPLETED" })), []);
        assert.equal((await list(assignments, otherArtisan, { q: accepted.id })).counts.ALL, 0);
        assert.equal((await list(artisanQuotes, artisan, { q: otherQuote.id })).counts.ALL, 1);
        await prisma.quotationRequest.update({ where: { id: otherQuote.id }, data: { targetArtisanId: workshopB.id } });
        assert.equal((await list(artisanQuotes, artisan, { q: otherQuote.id })).counts.ALL, 0);
        assert.equal((await list(artisanQuotes, otherArtisan, { q: otherQuote.id })).counts.ALL, 1);
        await prisma.quoteRecipient.create({ data: { quotationRequestId: otherQuote.id, artisanId: workshopA.id } });
        assert.equal((await list(artisanQuotes, artisan, { q: otherQuote.id })).counts.ALL, 0);
        assert.equal((await list(artisanQuotes, otherArtisan, { q: otherQuote.id })).counts.ALL, 0);
        await prisma.quoteRecipient.deleteMany({ where: { quotationRequestId: otherQuote.id } });
        await prisma.user.update({ where: { id: otherBuyer.id }, data: { isActive: false } });
        assert.equal((await list(artisanQuotes, otherArtisan, { q: otherQuote.id })).counts.ALL, 0);
        await prisma.artisanProfile.update({ where: { id: workshopA.id }, data: { isSuspended: true } });
        restoreArtisan = { id: workshopA.id, isSuspended: workshopA.isSuspended };
        const suspended = await list(artisanQuotes, artisan);
        assert.deepEqual(suspended.data, []);
        assert.ok(Object.values(suspended.counts).every(value => value === 0));
        assert.deepEqual(ids(await mine()), ids(bidHistory));
        assert.deepEqual(ids(await list(assignments, artisan, { q: accepted.id })), [assignment.id]);

        for (const [page, expected] of [[1, pending], [2, urgent]]) {
            const result = await buyerList({ q: marker, status: "PENDING_DISPATCH", weaveType: "LUA_GAM", page, limit: 1 });
            assert.deepEqual(ids(result), [expected.id]);
            assert.equal(result.counts.PENDING_DISPATCH, 2);
            assert.deepEqual(result.pagination, { page, limit: 1, hasNext: page === 1 });
        }

        for (const q of ["#", "%", "_", marker + "_", "'", '"', "<script>alert(1)</script>", "\u0301"]) {
            const result = await buyerList({ q, limit: 100 });
            if (q === "_") {
                assert.ok(ids(result).includes(urgent.id), "A literal underscore matches weave enum codes");
                continue;
            }
            assert.ok(!ids(result).some(id => quoteIds.includes(id)), q);
            if (q === "#" || q === "\u0301" || q.startsWith("<")) {
                assert.deepEqual(result.data, []);
                assert.equal(result.counts.ALL, 0);
            }
        }
    } finally {
        try {
            if (restoreArtisan) {
                const { id, isSuspended } = restoreArtisan;
                await prisma.artisanProfile.update({ where: { id }, data: { isSuspended } });
            }
            if (quoteIds.length) {
                await prisma.orderAssignment.deleteMany({ where: { quotationRequestId: { in: quoteIds } } });
                await prisma.quotationRequest.deleteMany({ where: { id: { in: quoteIds } } });
            }
            if (otherBuyer) await prisma.user.delete({ where: { id: otherBuyer.id } });
        } finally {
            await new Promise(resolve => server.close(resolve));
            await prisma.$disconnect();
        }
    }
});
