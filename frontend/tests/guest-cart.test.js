import assert from "node:assert/strict";
import test from "node:test";
import { mountCart } from "../src/pages/cart.page.js";
import { setToken } from "../src/api/http.js";
import { addGuestCartItem, clearGuestCart, isTransientGuestCartMergeError, readGuestCart, setGuestCartItemQuantity, writeGuestCart } from "../src/data/guest-cart.js";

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

function mockCartStorage(t, get) {
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get });
  t.after(() => {
    clearGuestCart();
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete globalThis.localStorage;
  });
}

test("guest cart works in memory even when storage access throws", t => {
  mockCartStorage(t, () => { throw new DOMException("blocked", "SecurityError"); });
  assert.deepEqual(readGuestCart(), []);
  addGuestCartItem({ id: "guest", price: "1", stockQuantity: 2 });
  assert.equal(readGuestCart()[0].quantity, 1);
  setGuestCartItemQuantity("guest", 2);
  assert.equal(readGuestCart()[0].quantity, 2);
  clearGuestCart();
  assert.deepEqual(readGuestCart(), []);
});

test("a previous buyer's pending merge cannot update the next buyer or erase a new guest cart", async t => {
  const entries = new Map();
  const store = {
    getItem: key => entries.get(key),
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
  mockCartStorage(t, () => store);
  const product = { id: "item", price: "1", stockQuantity: 10 };
  addGuestCartItem(product);
  const slow = Promise.withResolvers();
  const writes = [];
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    if (options.method === "PUT") {
      writes.push([options.headers.Authorization, JSON.parse(options.body).quantity]);
      return Response.json({});
    }
    if (++reads === 1) return slow.promise;
    return Response.json({ data: [{ product, quantity: 2 }] });
  });
  const dialog = Object.assign(new EventTarget(), { replaceChildren() {} });
  const account = { profile: { id: "a", role: "BUYER" }, onChange(fn) { this.change = fn; } };
  setToken("a");
  t.after(() => setToken(null));
  mountCart(dialog, () => {}, () => {}, account, null);
  assert.equal(reads, 1);
  setToken("b");
  account.profile = { id: "b", role: "BUYER" };
  account.change();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [["Bearer b", 3]]);
  assert.deepEqual(readGuestCart(), []);
  setToken(null);
  account.profile = null;
  account.change();
  addGuestCartItem({ ...product, id: "new" });
  slow.resolve(Response.json({ data: [{ product, quantity: 6 }] }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [["Bearer b", 3]]);
  assert.equal(readGuestCart()[0].product.id, "new");
});
