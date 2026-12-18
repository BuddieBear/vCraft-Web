import assert from "node:assert/strict";
import test from "node:test";
import { parseNonNegativePrice } from "../../src/controllers/products.controller.js";

test("parseNonNegativePrice accepts only canonical non-negative Decimal(12,2) strings", () => {
    assert.equal(parseNonNegativePrice(undefined), undefined);
    assert.equal(parseNonNegativePrice("0"), "0");
    assert.equal(parseNonNegativePrice("9999999999.99"), "9999999999.99");
    assert.equal(parseNonNegativePrice("100.5"), "100.5");
    for (const value of ["", "-1", "abc", "NaN", "Infinity", "1e5", "100.123", "10000000000", [], ["1"]]) {
        assert.equal(parseNonNegativePrice(value), null, `expected ${JSON.stringify(value)} to be rejected`);
    }
});
