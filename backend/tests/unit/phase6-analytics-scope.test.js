import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { workshopReferences } from "../../src/data/workshop-references.js";
import { getAdminAnalyticsSnapshot } from "../../src/repositories/admin-analytics.repository.js";

test("analytics workshop counts preserve legacy keys and expose storefrontVisible and referenceCount", async () => {
    const approvedIds = [
        { id: "ws-public-1" },
        { id: "ws-public-2" },
        { id: "ws-demo-1" },
    ];
    let countCall = 0;
    const countResults = [3, 1, 0, 1, 0, 2, 0, 4, 2, 1, 0, 0, 0, 0];
    const tx = {
        artisanProfile: {
            async count() {
                return countResults[countCall++] ?? 0;
            },
            async findMany({ where, select }) {
                if (where.user?.email) {
                    return approvedIds.filter(row => !row.id.startsWith("ws-demo-"));
                }
                if (where.id?.in) {
                    return where.id.in.map(id => ({ id, workshopName: `Xưởng ${id}`, address: "Nha Xá" }));
                }
                if (select?.id) return approvedIds;
                return [];
            },
        },
        retailOrder: {
            async groupBy() { return []; },
        },
        quotationRequest: {
            async groupBy() { return []; },
            async count() { return 0; },
        },
        bid: {
            async count() { return 0; },
        },
        orderAssignment: {
            async aggregate() { return { _count: { _all: 0 }, _sum: { agreedPrice: null } }; },
            async groupBy() { return []; },
        },
        user: {
            async count() { return 4; },
        },
        product: {
            async count() { return 2; },
        },
        productBatch: {
            async count() { return 1; },
        },
        communityNews: {
            async count() { return 0; },
        },
        $queryRaw: async () => [],
    };
    const mockClient = {
        async $transaction(fn) {
            return fn(tx);
        },
    };

    const snapshot = await getAdminAnalyticsSnapshot({ days: 7 }, mockClient);
    assert.deepEqual(snapshot.workshops, {
        approved: 3,
        pending: 1,
        identityReview: 0,
        suspended: 1,
        rejected: 0,
        openForVisitors: 2,
        storefrontVisible: 2,
        referenceCount: workshopReferences.length,
        total: 5,
    });
    assert.equal(snapshot.platform.actionRequired.pendingWorkshops, 1);
    assert.equal(snapshot.platform.actionRequired.identityReviews, 0);
});

test("admin-analytics repository keeps architecture boundaries clean", () => {
    const source = readFileSync(new URL("../../src/repositories/admin-analytics.repository.js", import.meta.url), "utf8");
    assert.doesNotMatch(source, /\$(?:queryRaw|executeRaw)/);
    assert.doesNotMatch(source, /(?:from\s+|import\(\s*)["'][^"']*(routes|controllers|services)\//);
    assert.doesNotMatch(source, /\bconsole\.(log|debug)\s*\(/);
});
