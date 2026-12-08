import assert from "node:assert/strict";
import test from "node:test";
import { isTransientGuestCartMergeError } from "../src/data/guest-cart.js";

test("guest cart is retained when merge fails for session, permission, transport, or unknown client errors", () => {
  for (const error of [
    Object.assign(new Error("expired"), { status: 401 }),
    Object.assign(new Error("forbidden"), { status: 403 }),
    new Error("network failure"),
    Object.assign(new Error("bad request"), { status: 400 }),
  ]) {
    assert.equal(isTransientGuestCartMergeError(error), true);
  }
});

test("guest cart merge treats known inventory conflicts as adjusted items", () => {
  assert.equal(isTransientGuestCartMergeError(Object.assign(new Error("out of stock"), {
    status: 409,
    code: "INSUFFICIENT_STOCK",
  })), false);
});
