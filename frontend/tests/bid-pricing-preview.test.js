import assert from "node:assert/strict";
import test from "node:test";
import { describeBidPricing } from "../src/pages/wholesale/artisan.js";

test("describeBidPricing returns empty string for invalid price or quantity", () => {
  assert.equal(describeBidPricing({ proposedPrice: "", targetQuantity: 5000 }), "");
  assert.equal(describeBidPricing({ proposedPrice: "-100", targetQuantity: 5000 }), "");
  assert.equal(describeBidPricing({ proposedPrice: "100000", targetQuantity: 0 }), "");
});

test("describeBidPricing formats unit rate and partial maxCapacity payout", () => {
  const full = describeBidPricing({ proposedPrice: "200000000", targetQuantity: 5000 });
  assert.match(full, /40\.000/);
  assert.doesNotMatch(full, /năng lực tối đa/);

  const partial = describeBidPricing({ proposedPrice: "200000000", targetQuantity: 5000, maxCapacity: "2000" });
  assert.match(partial, /40\.000/);
  assert.match(partial, /2\.000/);
  assert.match(partial, /80\.000\.000/);

  const over = describeBidPricing({ proposedPrice: "200000000", targetQuantity: 5000, maxCapacity: "6000" });
  assert.match(over, /40\.000/);
  assert.match(over, /Năng lực vượt số lượng đơn/);
  assert.match(over, /5\.000/);
});
