import assert from "node:assert/strict";
import test from "node:test";
import { setToken } from "../src/api/http.js";
import { mountCart } from "../src/pages/cart.page.js";

const tick = () => new Promise(resolve => setImmediate(resolve));

// Accepts whatever the cart renders; only the checkout form below is inspected.
class Node extends EventTarget {
  children = [];
  dataset = {};
  value = "";
  textContent = "";
  isConnected = true;
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute() {}
  querySelector() { return new Node(); }
  querySelectorAll() { return []; }
  before() {}
  after() {}
  replaceWith() {}
  contains() { return true; }
  focus() {}
  remove() {}
}

test("checkout offers bank transfer and VNPay only when enabled, and falls back to COD on reload", async t => {
  let method = "COD";
  const radios = Object.fromEntries(["COD", "BANK_TRANSFER", "VNPAY"].map(value => {
    const label = { hidden: false };
    return [value, {
      disabled: false,
      closest: () => label,
      get checked() { return method === value; },
      set checked(on) { if (on) method = value; },
    }];
  }));
  const note = new Node();
  const submit = new Node();
  const form = new Node();
  const fields = Object.fromEntries(["recipientName", "recipientPhone", "shippingAddress"].map(name => [name, new Node()]));
  form.elements = { namedItem: name => name === "paymentMethod" ? { value: method } : fields[name] };
  form.querySelector = selector => {
    const radio = selector.match(/input\[value="(\w+)"\]/);
    if (radio) return radios[radio[1]];
    if (selector === ".checkout-payment-note") return note;
    return selector === ".cart-checkout" || selector === '[type="submit"]' ? submit : null;
  };

  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => new Node(), createElementNS: () => new Node() };
  t.after(() => { globalThis.document = previousDocument; setToken(null); });

  const parts = { ".checkout-form": form };
  const dialog = Object.assign(new Node(), {
    open: false,
    showModal() { this.open = true; },
    querySelector: selector => parts[selector] ??= new Node(),
  });

  let capabilities = { bankTransfer: { enabled: false }, vnpay: { enabled: false } };
  const product = { id: "p", slug: "p", name: "Lụa", price: "1000", stockQuantity: 5, pricingMode: "FIXED", isAvailable: true,
    artisan: { id: "w", workshopName: "Xưởng" } };
  t.mock.method(globalThis, "fetch", async url => Response.json({
    data: String(url).includes("/capabilities") ? capabilities : [{ product, quantity: 1 }],
  }));

  setToken("buyer-token");
  const profile = { id: "buyer", role: "BUYER" };
  const cart = mountCart(dialog, () => {}, () => {}, { profile, resolveProfile: async () => profile, onChange() {} }, null);
  await tick();
  const offered = () => Object.keys(radios).filter(value => !radios[value].closest().hidden && !radios[value].disabled);

  await cart.open();
  assert.deepEqual(offered(), ["COD"]);
  assert.equal(method, "COD");

  capabilities = { bankTransfer: { enabled: true }, vnpay: { enabled: true } };
  await cart.open();
  assert.deepEqual(offered(), ["COD", "BANK_TRANSFER", "VNPAY"]);
  assert.equal(method, "COD");

  for (const chosen of ["BANK_TRANSFER", "VNPAY"]) {
    capabilities = { bankTransfer: { enabled: true }, vnpay: { enabled: true } };
    await cart.open();
    method = chosen;
    await cart.open();
    assert.equal(method, chosen, "a still-offered method stays selected");
    capabilities = { bankTransfer: { enabled: false }, vnpay: { enabled: false } };
    await cart.open();
    assert.equal(method, "COD");
    assert.equal(note.hidden, true);
    assert.match(submit.textContent, /Thanh toán khi nhận hàng/);
  }
});
