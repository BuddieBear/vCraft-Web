import assert from "node:assert/strict";
import test from "node:test";
import { addGuestCartItem, isTransientGuestCartMergeError, readGuestCart, setGuestCartItemQuantity, writeGuestCart } from "../src/data/guest-cart.js";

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

test("guest cart preserves workshop names and legacy items through quantity updates", () => {
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key),
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
  const legacy = { id: "legacy", name: "Lụa vân", price: "1.25", stockQuantity: 3 };
  const newer = { id: "current", name: "Lụa gấm", price: "2.99", stockQuantity: 2, artisan: {
    id: "workshop", workshopName: "Xưởng gấm", internalField: "not stored",
  } };
  writeGuestCart([{ product: legacy, quantity: 1 }], storage);
  addGuestCartItem(newer, storage);
  const cart = setGuestCartItemQuantity(newer.id, 2, storage);
  assert.equal(cart[0].product.artisan, undefined);
  assert.deepEqual(cart[1].product.artisan, { id: "workshop", workshopName: "Xưởng gấm" });
  assert.equal(readGuestCart(storage)[1].quantity, 2);
  assert.throws(() => setGuestCartItemQuantity(newer.id, 3, storage), /chỉ còn 2/);
  assert.deepEqual(setGuestCartItemQuantity(legacy.id, 0, storage).map(({ product }) => product.id), ["current"]);
});
