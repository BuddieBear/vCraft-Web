import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setToken } from "../src/api/http.js";
import { clearGuestCart } from "../src/data/guest-cart.js";
import { mountCart } from "../src/pages/cart.page.js";
import { renderOrderCard as renderRetailOrderCard } from "../src/pages/retail/order-card.js";

class FakeElement {
  children = [];
  dataset = {};
  className = "";
  hidden = false;
  disabled = false;
  tabIndex = 0;
  #text = "";
  attributes = new Map();

  constructor(tag) {
    this.tagName = tag.toUpperCase();
  }

  get childNodes() {
    return this.#text ? [this.#text, ...this.children] : [...this.children];
  }

  get textContent() {
    return this.#text + this.children.map(child => (typeof child === "string" ? child : child.textContent)).join("");
  }

  set textContent(value) {
    this.#text = String(value ?? "");
    this.children = [];
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.#text = "";
    this.children = [...nodes];
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  focus() {}
  scrollIntoView() {}
  remove() {}

  findAll(predicate, results = []) {
    if (predicate(this)) results.push(this);
    for (const child of this.children) {
      if (child instanceof FakeElement) child.findAll(predicate, results);
    }
    return results;
  }
}

function setupDom(t) {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: tag => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
  };
  t.after(() => {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  });
}

function readSource(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

test("my-workshop groups product actions, avoids duplicate CONTACT label, and adds Vietnamese file hints", () => {
  const source = readSource("../src/pages/my-workshop.page.js");
  assert.match(source, /className\s*=\s*"trade-toolbar product-manage-actions"/);
  assert.match(source, /actions\.append\(link,\s*tools\.button\("Ẩn sản phẩm"/);
  assert.match(source, /const isContact = product\.pricingMode === "CONTACT";/);
  assert.match(source, /!isContact && productPrice\(product\.price, product\.saleUnit\)/);
  assert.match(source, /isContact && "Báo giá liên hệ"/);
  assert.doesNotMatch(source, /product\.pricingMode === "CONTACT" && "Liên hệ"/);

  const fileInputLabels = source.match(/type="file"[\s\S]{0,120}<\/label>/g) ?? [];
  assert.equal(fileInputLabels.length, 4);
  for (const snippet of fileInputLabels) {
    assert.match(snippet, /Chọn ảnh từ máy \(JPG, PNG, WebP\)/);
  }
});

test("phase4-workspaces aligns checkboxes in trade-list-section, centers quote-detail, and styles product actions", () => {
  const css = readSource("../src/styles/phase4-workspaces.css");
  assert.match(css, /\.trade-list-section\s+\.trade-choice\s*\{[\s\S]*?align-items:\s*center;[\s\S]*?min-height:\s*44px;/);
  assert.match(css, /\.quote-detail\s*\{\s*width:\s*min\(100%,\s*62rem\);\s*margin-inline:\s*auto;\s*\}/);
  assert.match(css, /\.product-manage-actions\s*\{/);
  assert.match(css, /\.product-manage-actions\s*>\s*\.text-link\s*\{[\s\S]*?min-height:\s*44px;/);
});

test("phase3-cart anchors toast stack at top so checkout note and submit button stay unobstructed", () => {
  const css = readSource("../src/styles/phase3-cart.css");
  assert.match(css, /#cart-dialog\s+\.toast-stack\s*\{[\s\S]*?inset:\s*16px\s+16px\s+auto\s+auto;/);
  assert.equal((css.match(/:not\(\.cart-header,\s*\.toast-stack\)/g) ?? []).length, 3);
});

test("retail-orders displays visible Vietnamese sort label and comfortable alignment styles", () => {
  const pageSrc = readSource("../src/pages/retail-orders.page.js");
  assert.match(pageSrc, /<span class="retail-filter-label">Sắp xếp<\/span><select id="retail-order-sort">/);
  const css = readSource("../src/styles/account-orders.css");
  assert.match(css, /#don-ban-le\s+\.retail-filter-bar\s*\{[\s\S]*?padding-block:\s*4px;/);
  assert.match(css, /#don-ban-le\s+\.retail-filter-label\s*\{/);
  assert.match(css, /#don-ban-le\s+\.retail-sort-field\s+select\s*\{[\s\S]*?padding:\s*8px/);
});

test("retail/order-card minimizes buyer data by omitting email for both seller and admin views", t => {
  setupDom(t);
  const order = {
    id: "ord-privacy",
    orderCode: "ORD-PRIV-1",
    status: "CONFIRMED",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-20T09:00:00.000Z",
    totalAmount: "300000",
    recipientName: "Trần Thị Minh",
    recipientPhone: "0912345678",
    shippingAddress: "Xã Nha Xá, Duy Tân, Ninh Bình",
    shippingNote: "Giao giờ hành chính",
    buyerEmail: "buyer-secret@example.com",
    buyer: { id: "u-1", fullName: "Buyer Account", email: "buyer-secret@example.com" },
    fulfillments: [
      {
        artisanId: "a-1",
        status: "CONFIRMED",
        paymentStatus: "UNPAID",
        artisan: { workshopName: "Xưởng Nha Xá" },
      },
    ],
    items: [
      {
        artisanId: "a-1",
        quantity: 1,
        unitPrice: "300000",
        subtotal: "300000",
        saleUnitAtPurchase: "PIECE",
        productNameAtPurchase: "Khăn lụa vân",
        product: { name: "Khăn lụa vân", slug: "khan-lua-van" },
        lots: [],
      },
    ],
  };

  for (const seller of [true, false]) {
    const card = renderRetailOrderCard(order, { seller, appendAction() {} });
    const text = card.textContent;
    assert.match(text, /Trần Thị Minh/);
    assert.match(text, /0912345678/);
    assert.match(text, /Xã Nha Xá, Duy Tân, Ninh Bình/);
    assert.match(text, /Giao giờ hành chính/);
    assert.doesNotMatch(text, /buyer-secret@example\.com/);
    assert.doesNotMatch(text, /Email/i);
  }
});

test("cart.add forwards normalized quantity to guest cart helper and buyer API with stock validation", async t => {
  const source = readSource("../src/pages/cart.page.js");
  assert.match(source, /addGuestCartItem\(product,\s*undefined,\s*amount\)/);

  const prevLocal = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => undefined });
  clearGuestCart();
  t.after(() => {
    clearGuestCart();
    setToken(null);
    if (prevLocal) Object.defineProperty(globalThis, "localStorage", prevLocal);
    else delete globalThis.localStorage;
  });

  const product = { id: "p-qty", slug: "lua-qty", name: "Lụa Vân", price: "250000", stockQuantity: 5, pricingMode: "FIXED" };
  let serverQty = 0;
  const puts = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    if (options.method === "PUT") {
      const body = JSON.parse(options.body);
      puts.push(body.quantity);
      serverQty = body.quantity;
      return Response.json({ data: [{ product, quantity: serverQty }] });
    }
    return Response.json({ data: serverQty ? [{ product, quantity: serverQty }] : [] });
  });

  const dialog = Object.assign(new EventTarget(), { open: false, replaceChildren() {} });
  setToken("buyer-token");
  const buyerProfile = { id: "b1", role: "BUYER" };
  const cart = mountCart(dialog, () => {}, () => {}, {
    profile: buyerProfile,
    resolveProfile: async () => buyerProfile,
    onChange() {},
  }, null);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(await cart.add(product), true);
  assert.equal(await cart.add(product, 2.9), true);
  assert.equal(await cart.add(product, 0), true);
  assert.deepEqual(puts, [1, 3, 4]);
  await assert.rejects(() => cart.add(product, 2), /chỉ còn 5 trong kho/);
});

test("cart orders toggle syncs aria-expanded and toggles panel visibility", async t => {
  setupDom(t);
  const toggleBtn = new FakeElement("button");
  toggleBtn.dataset.action = "orders";
  toggleBtn.setAttribute("data-orders-toggle", "");
  toggleBtn.setAttribute("aria-expanded", "false");
  toggleBtn.setAttribute("aria-controls", "cart-orders-panel");
  toggleBtn.textContent = "Xem đơn hàng";
  toggleBtn.closest = selector => (selector === "[data-action]" ? toggleBtn : null);

  const panel = new FakeElement("div");
  panel.className = "cart-orders";
  panel.hidden = true;
  panel.isConnected = true;

  const statusEl = new FakeElement("p");
  statusEl.className = "cart-footnote";
  const listEl = new FakeElement("div");
  const totalEl = new FakeElement("div");
  const totalStrong = new FakeElement("strong");
  totalEl.append(totalStrong);
  const fullHistoryLink = new FakeElement("a");

  const dialog = Object.assign(new EventTarget(), {
    open: true,
    innerHTML: "",
    close() { this.open = false; this.dispatchEvent(new Event("close")); },
    showModal() { this.open = true; },
    replaceChildren() {},
    querySelector(selector) {
      if (selector === ".cart-workshops") return listEl;
      if (selector === '[data-action="orders"]' || selector === "[data-orders-toggle]") return toggleBtn;
      if (selector === ".cart-full-history-link") return fullHistoryLink;
      if (selector === ".cart-orders") return panel;
      if (selector === "[data-orders-status]") return statusEl;
      if (selector === ".cart-total") return totalEl;
      if (selector === ".checkout-form") return null;
      return null;
    },
    querySelectorAll() { return []; },
  });

  t.mock.method(globalThis, "fetch", async url => {
    if (String(url).includes("/retail/orders")) {
      return Response.json({ data: [], pagination: { hasNext: false } });
    }
    return Response.json({ data: [] });
  });

  setToken("buyer-token");
  t.after(() => setToken(null));
  const errors = [];
  const buyerProfile = { id: "b2", role: "BUYER" };
  const cart = mountCart(dialog, () => {}, (msg, tone) => { if (tone === "error") errors.push(msg); }, {
    profile: buyerProfile,
    resolveProfile: async () => buyerProfile,
    onChange() {},
  }, null);
  await new Promise(resolve => setImmediate(resolve));

  await cart.open(undefined, { showHistory: true });
  assert.deepEqual(errors, []);
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");
  assert.equal(toggleBtn.textContent, "Ẩn đơn hàng");
  assert.equal(panel.hidden, false);

  const makeClick = target => {
    const event = new Event("click");
    Object.defineProperty(event, "target", { value: target });
    return event;
  };
  dialog.dispatchEvent(makeClick(toggleBtn));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "false");
  assert.equal(toggleBtn.textContent, "Xem đơn hàng");
  assert.equal(panel.hidden, true);

  dialog.dispatchEvent(makeClick(toggleBtn));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(toggleBtn.getAttribute("aria-expanded"), "true");
  assert.equal(toggleBtn.textContent, "Ẩn đơn hàng");
  assert.equal(panel.hidden, false);
});
