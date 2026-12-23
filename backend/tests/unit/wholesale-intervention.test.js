import test from "node:test";
import assert from "node:assert/strict";
import { interventionFor } from "../../src/repositories/wholesale-intervention.js";

test("only unavailable winners with outstanding work need intervention", () => {
    const bid = { artisanId: "A", status: "ACCEPTED", available: false };
    const quote = { status: "BUYER_ACCEPTED", bids: [bid], assignments: [] };
    assert.equal(interventionFor(quote), "PROPOSE");
    assert.equal(interventionFor({ ...quote, closureProposal: { reason: "x" } }), null);
    for (const changes of [{ available: true }, { status: "REJECTED" }]) {
        assert.equal(interventionFor({ ...quote, bids: [{ ...bid, ...changes }] }), null);
    }
    quote.status = "IN_PRODUCTION";
    quote.assignments.push({ artisanId: "A", status: "IN_PRODUCTION" });
    assert.equal(interventionFor(quote), "FOLLOW_UP");
    quote.assignments[0].status = "COMPLETED";
    assert.equal(interventionFor(quote), null);
    assert.equal(interventionFor({ ...quote, status: "PENDING_DISPATCH" }), "CLOSE");
    assert.equal(interventionFor({ ...quote, status: "CANCELLED" }), null);
});
