import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

class FakeEventTarget {
  #listeners = new Map();

  addEventListener(type, listener, options = {}) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, []);
    this.#listeners.get(type).push({ listener, once: Boolean(options.once) });
  }

  removeEventListener(type, listener) {
    const entries = this.#listeners.get(type);
    if (!entries) return;
    this.#listeners.set(type, entries.filter(entry => entry.listener !== listener));
  }

  dispatchEvent(event) {
    event.target ??= this;
    const entries = [...(this.#listeners.get(event.type) ?? [])];
    for (const entry of entries) {
      if (entry.once) this.removeEventListener(event.type, entry.listener);
      entry.listener(event);
    }
    return !event.defaultPrevented;
  }
}

class FakeElement extends FakeEventTarget {
  children = [];
  parentNode = null;
  dataset = {};
  className = "";
  attributes = new Map();
  hidden = false;
  disabled = false;
  open = false;
  value = "";
  type = "";
  name = "";
  willValidate = true;
  style = {};
  scrollCalls = [];
  #text = "";

  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
  }

  get isConnected() {
    return true;
  }

  get childElementCount() {
    return this.children.filter(child => child instanceof FakeElement).length;
  }

  get textContent() {
    return this.#text + this.children.map(child => (typeof child === "string" ? child : child.textContent)).join("");
  }

  set textContent(value) {
    this.#text = String(value ?? "");
    this.children = [];
  }

  get innerHTML() {
    return this.#text;
  }

  set innerHTML(html) {
    this.#text = "";
    this.children = [];
    this._parsedHtml = String(html);
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node instanceof FakeElement) node.parentNode = this;
      this.children.push(node);
    }
  }

  replaceChildren(...nodes) {
    this.#text = "";
    this.children = [];
    this.append(...nodes);
  }

  after(node) {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx === -1) return;
    if (node instanceof FakeElement) node.parentNode = this.parentNode;
    this.parentNode.children.splice(idx + 1, 0, node);
  }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(child => child !== this);
    this.parentNode = null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "class") this.className = String(value);
    if (name === "name") this.name = String(value);
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  closest(selector) {
    if (selector === "label") {
      let current = this;
      while (current) {
        if (current.tagName === "LABEL") return current;
        current = current.parentNode;
      }
    }
    return null;
  }

  scrollIntoView(options) {
    this.scrollCalls.push(options);
  }

  focus() {}

  findAll(predicate, results = []) {
    if (predicate(this)) results.push(this);
    for (const child of this.children) {
      if (child instanceof FakeElement) child.findAll(predicate, results);
    }
    return results;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector) {
    return this.findAll(el => matches(el, selector));
  }
}

function matches(el, selector) {
  if (selector.startsWith(".")) return el.className.split(/\s+/).includes(selector.slice(1));
  if (selector.startsWith("#")) return el.id === selector.slice(1);
  if (selector === "[role=status]") return el.getAttribute("role") === "status";
  if (selector === '[aria-pressed="true"]') return el.getAttribute("aria-pressed") === "true";
  const dataAttr = /^\[data-([a-z-]+)\]$/.exec(selector);
  if (dataAttr) return el.hasOwnProperty("data-" + dataAttr[1]) || el.attributes.has("data-" + dataAttr[1]);
  return el.tagName === selector.toUpperCase();
}

function makeReviewFormDom() {
  const form = new FakeElement("form");
  const targetLabel = new FakeElement("label");
  const targetSelect = new FakeElement("select");
  targetSelect.name = "target";
  targetSelect.options = [];
  targetSelect.add = option => {
    targetSelect.options.push(option);
    if (targetSelect.options.length === 1) targetSelect.selectedOptions = [option];
  };
  targetSelect.selectedOptions = [];
  targetLabel.append(targetSelect);

  const ratingLabel = new FakeElement("label");
  const ratingSelect = new FakeElement("select");
  ratingSelect.name = "rating";
  ratingSelect.value = "5";
  ratingLabel.append(ratingSelect);

  const commentLabel = new FakeElement("label");
  const commentField = new FakeElement("textarea");
  commentField.name = "comment";
  commentField.value = "";
  commentLabel.append(commentField);

  const countHint = new FakeElement("p");
  countHint.id = "review-comment-count-1";
  countHint.className = "field-hint";

  const imageLabel = new FakeElement("label");
  const imageField = new FakeElement("input");
  imageField.type = "file";
  imageField.name = "images";
  imageField.files = [];
  imageLabel.append(imageField);

  const status = new FakeElement("p");
  status.setAttribute("role", "status");

  const submit = new FakeElement("button");
  submit.type = "submit";
  submit.textContent = "Gửi đánh giá";

  form.append(targetLabel, ratingLabel, commentLabel, countHint, imageLabel, status, submit);
  const controls = { target: targetSelect, rating: ratingSelect, comment: commentField, images: imageField };
  form.elements = Object.assign([targetSelect, ratingSelect, commentField, imageField], {
    namedItem: name => controls[name] ?? null,
  });

  const summary = new FakeElement("summary");
  summary.textContent = "Viết đánh giá";

  return { form, summary, countHint, status, submit, targetSelect, ratingSelect, commentField, imageField };
}

function makePublicReviewsDom(section) {
  const overview = new FakeElement("div");
  overview.className = "public-review-overview";
  overview.hidden = true;
  const score = new FakeElement("strong");
  score.setAttribute("data-review-score", "");
  const total = new FakeElement("p");
  total.setAttribute("data-review-total", "");
  const stars = new FakeElement("span");
  const distribution = new FakeElement("ul");
  distribution.className = "public-review-distribution";
  overview.append(score, stars, total, distribution);

  const filters = new FakeElement("div");
  filters.className = "public-review-filters";
  filters.hidden = true;
  const list = new FakeElement("ul");
  list.className = "public-review-list";
  const status = new FakeElement("p");
  status.setAttribute("role", "status");
  const reset = new FakeElement("button");
  reset.setAttribute("data-review-all", "");
  reset.hidden = true;
  const more = new FakeElement("button");
  more.setAttribute("data-review-more", "");
  more.hidden = true;

  section.querySelector = selector => {
    if (selector === ".public-review-overview") return overview;
    if (selector === "[data-review-score]") return score;
    if (selector === "[data-review-total]") return total;
    if (selector === ".public-review-stars span") return stars;
    if (selector === ".public-review-distribution") return distribution;
    if (selector === ".public-review-filters") return filters;
    if (selector === ".public-review-list") return list;
    if (selector === "[role=status]") return status;
    if (selector === "[data-review-all]") return reset;
    if (selector === "[data-review-more]") return more;
    if (selector === '[aria-pressed="true"]') return filters.children.find(btn => btn.getAttribute("aria-pressed") === "true") ?? null;
    return null;
  };
  section.append(overview, filters, list, status, reset, more);
  return { overview, score, total, stars, distribution, filters, list, status, reset, more };
}

function setupDom(t, { mode = "orders" } = {}) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevOption = globalThis.Option;
  const prevFetch = globalThis.fetch;
  const prevStorage = globalThis.sessionStorage;

  const storage = new Map();
  globalThis.sessionStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };

  class FakeOption {
    constructor(text, value) {
      this.text = text;
      this.value = value;
    }
    remove() {}
  }

  globalThis.Option = FakeOption;
  const windowTarget = new FakeEventTarget();
  globalThis.window = windowTarget;

  globalThis.document = {
    activeElement: null,
    body: new FakeElement("body"),
    querySelector: () => null,
    createElement: tag => {
      const el = new FakeElement(tag);
      if (tag === "details" && mode === "reviews") {
        const parts = makeReviewFormDom();
        el.querySelector = selector => {
          if (selector === "form") return parts.form;
          if (selector === "summary") return parts.summary;
          return null;
        };
        parts.form.querySelector = selector => {
          if (selector.startsWith("#review-comment-count-")) return parts.countHint;
          if (selector === "[role=status]") return parts.status;
          if (selector === "button") return parts.submit;
          if (selector === ".field-error") return parts.form.findAll(node => node.className === "field-error")[0] ?? null;
          return null;
        };
        el._parts = parts;
        el.append(parts.summary, parts.form);
      } else if (tag === "section" && mode === "public-reviews") {
        let initialized = false;
        const origSetAttr = el.setAttribute.bind(el);
        el.setAttribute = (name, value) => {
          origSetAttr(name, value);
          if (!initialized && name === "aria-labelledby") {
            initialized = true;
            el._parts = makePublicReviewsDom(el);
          }
        };
      } else if (tag === "select" && mode === "orders") {
        el.options = [];
        el.add = option => {
          el.options.push(option);
        };
      } else if (tag === "details" && mode === "orders") {
        const form = new FakeElement("form");
        const select = new FakeElement("select");
        select.name = "target";
        select.options = [];
        select.add = option => select.options.push(option);
        const comment = new FakeElement("textarea");
        comment.name = "comment";
        const rating = new FakeElement("select");
        rating.name = "rating";
        const images = new FakeElement("input");
        images.name = "images";
        const count = new FakeElement("p");
        const status = new FakeElement("p");
        const submit = new FakeElement("button");
        form.append(select, rating, comment, count, images, status, submit);
        form.elements = Object.assign([select, rating, comment, images], {
          namedItem: name => ({ target: select, rating, comment, images })[name] ?? null,
        });
        form.querySelector = selector => {
          if (selector.startsWith("#review-comment-count-")) return count;
          if (selector === "[role=status]") return status;
          if (selector === "button") return submit;
          return null;
        };
        el.querySelector = selector => selector === "form" ? form : selector === "summary" ? new FakeElement("summary") : null;
        el._select = select;
      }
      return el;
    },
  };

  t.after(() => {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevOption === undefined) delete globalThis.Option; else globalThis.Option = prevOption;
    if (prevFetch === undefined) delete globalThis.fetch; else globalThis.fetch = prevFetch;
    if (prevStorage === undefined) delete globalThis.sessionStorage; else globalThis.sessionStorage = prevStorage;
  });

  return { storage };
}

test("B-M02: review form rejects empty and whitespace-only comments with visible Vietnamese error and scrollIntoView", async t => {
  setupDom(t, { mode: "reviews" });
  const { reviewForm } = await import("../src/pages/reviews.page.js");

  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount++;
    throw new Error("Should not call API for blank comment");
  };

  const details = reviewForm(
    { id: "ord-1", reviews: [] },
    "retailOrderId",
    [{ productId: "p1", productName: "Lụa Vân", artisanId: "a1", workshopName: "Xưởng A" }],
  );
  assert.ok(details);
  const { form, commentField } = details._parts;

  for (const blank of ["", "   \n\t  "]) {
    commentField.value = blank;
    form.dispatchEvent({ type: "submit", preventDefault() {} });
    const errorEl = form.findAll(el => el.className === "field-error")[0];
    assert.ok(errorEl, `Expected .field-error for comment=${JSON.stringify(blank)}`);
    assert.equal(errorEl.getAttribute("role"), "alert");
    assert.equal(errorEl.textContent, "Nhập nhận xét trước khi gửi.");
    assert.deepEqual(errorEl.scrollCalls, [{ block: "nearest" }]);
  }
  assert.equal(fetchCount, 0);

  const cssPath = fileURLToPath(new URL("../src/styles/phase3-cart.css", import.meta.url));
  const css = readFileSync(cssPath, "utf8");
  assert.match(css, /\.order-review\s+\.field-error/);
  assert.match(css, /scroll-margin-block:\s*106px\s+28px/);
  assert.match(css, /scroll-padding-block:\s*106px\s+28px/);
});

test("B#10: cart/orders renders review CTA only for fulfillments that are both DELIVERED and PAID", async t => {
  setupDom(t, { mode: "orders" });
  const { renderOrderCard } = await import("../src/pages/cart/orders.js");

  const multiCard = renderOrderCard({
    id: "ord-multi",
    orderCode: "ORD-M1",
    status: "SHIPPING",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-10T08:00:00.000Z",
    totalAmount: "450000",
    reviews: [],
    fulfillments: [
      { artisanId: "a1", status: "DELIVERED", paymentStatus: "PAID", artisan: { workshopName: "Xưởng Đã Giao" } },
      { artisanId: "a2", status: "SHIPPING", paymentStatus: "UNPAID", artisan: { workshopName: "Xưởng Đang Giao" } },
      { artisanId: "a3", status: "DELIVERED", paymentStatus: "UNPAID", artisan: { workshopName: "Xưởng Chưa Thanh Toán" } },
    ],
    items: [
      { artisanId: "a1", productId: "p1", quantity: 1, subtotal: "150000", product: { name: "Lụa A", slug: "lua-a" }, artisan: { workshopName: "Xưởng Đã Giao" } },
      { artisanId: "a2", productId: "p2", quantity: 1, subtotal: "150000", product: { name: "Lụa B", slug: "lua-b" }, artisan: { workshopName: "Xưởng Đang Giao" } },
      { artisanId: "a3", productId: "p3", quantity: 1, subtotal: "150000", product: { name: "Lụa C", slug: "lua-c" }, artisan: { workshopName: "Xưởng Chưa Thanh Toán" } },
    ],
  }, { page: 1 });

  const reviewDetails = multiCard.findAll(el => el.className === "order-review");
  assert.equal(reviewDetails.length, 1);
  const options = reviewDetails[0]._select.options.map(opt => opt.value);
  assert.deepEqual(options, ["PRODUCT:p1", "ARTISAN:a1"]);

  const unpaidCard = renderOrderCard({
    id: "ord-unpaid",
    orderCode: "ORD-M2",
    status: "DELIVERED",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-10T08:00:00.000Z",
    totalAmount: "150000",
    reviews: [],
    fulfillments: [
      { artisanId: "a1", status: "DELIVERED", paymentStatus: "UNPAID", artisan: { workshopName: "Xưởng Chưa Thanh Toán" } },
    ],
    items: [
      { artisanId: "a1", productId: "p1", quantity: 1, subtotal: "150000", product: { name: "Lụa A", slug: "lua-a" }, artisan: { workshopName: "Xưởng Chưa Thanh Toán" } },
    ],
  }, { page: 1 });
  assert.equal(unpaidCard.findAll(el => el.className === "order-review").length, 0);
});

test("B#9 & B#11: mountPublicReviews supports mine mode with auth and keeps public product/workshop behavior", async t => {
  setupDom(t, { mode: "public-reviews" });
  const { setToken } = await import("../src/api/http.js");
  const { mountPublicReviews } = await import("../src/components/public-reviews.js");

  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, headers: options.headers ?? {}, method: options.method ?? "GET" });
    if (url.startsWith("/api/reviews/mine")) {
      const isFiltered = url.includes("rating=5");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: isFiltered
            ? [{ id: "r1", targetType: "PRODUCT", rating: 5, comment: "Lụa rất đẹp", mediaUrls: [], isVerifiedPurchase: true, createdAt: "2026-12-01T00:00:00.000Z", buyer: { fullName: "Nguyễn A" }, product: { id: "p1", name: "Lụa Vân Nha Xá", slug: "lua-van" } }]
            : [
                { id: "r1", targetType: "PRODUCT", rating: 5, comment: "Lụa rất đẹp", mediaUrls: [], isVerifiedPurchase: true, createdAt: "2026-12-01T00:00:00.000Z", buyer: { fullName: "Nguyễn A" }, product: { id: "p1", name: "Lụa Vân Nha Xá", slug: "lua-van" } },
                { id: "r2", targetType: "ARTISAN", rating: 4, comment: "Giao đúng hẹn", mediaUrls: [], isVerifiedPurchase: true, createdAt: "2026-12-02T00:00:00.000Z", buyer: { fullName: "Trần B" }, product: null },
              ],
          summary: { averageRating: 4.5, totalReviews: 2 },
          distribution: { 5: 1, 4: 1, 3: 0, 2: 0, 1: 0 },
          pagination: { page: 1, limit: 6, hasNext: false },
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ id: "r3", targetType: "PRODUCT", rating: 5, comment: "Khách khen", mediaUrls: [], isVerifiedPurchase: true, createdAt: "2026-12-03T00:00:00.000Z", buyer: { fullName: "Lê C" } }],
        summary: { averageRating: 5, totalReviews: 1 },
        distribution: { 5: 1, 4: 0, 3: 0, 2: 0, 1: 0 },
        pagination: { page: 1, limit: 6, hasNext: false },
      }),
    };
  };

  setToken("artisan-token-test");
  const mineParent = new FakeElement("div");
  mountPublicReviews(mineParent, { mine: true });
  await new Promise(resolve => setTimeout(resolve, 20));

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/reviews/mine?page=1&limit=6");
  assert.equal(calls[0].headers.Authorization, "Bearer artisan-token-test");

  const mineSection = mineParent.children[0];
  assert.match(mineSection._parsedHtml, /Đánh giá về xưởng của tôi/);
  assert.equal(mineSection._parts.overview.hidden, false);
  assert.equal(mineSection._parts.list.children.length, 2);
  assert.match(mineSection._parts.list.children[0].textContent, /Về sản phẩm: Lụa Vân Nha Xá/);
  assert.match(mineSection._parts.list.children[1].textContent, /Về xưởng/);
  assert.equal(mineSection._parts.list.findAll(el => el.dataset.reviewDelete).length, 0);

  // Filter by 5 stars calls /reviews/mine with auth
  const fiveStarBtn = mineSection._parts.filters.children[1];
  fiveStarBtn.dispatchEvent({ type: "click" });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(calls[1].url, "/api/reviews/mine?page=1&limit=6&rating=5");
  assert.equal(calls[1].headers.Authorization, "Bearer artisan-token-test");
  assert.equal(mineSection._parts.list.children.length, 1);

  // Guest public product view does NOT call /auth/me or show delete button
  setToken(null);
  calls.length = 0;
  const publicParent = new FakeElement("div");
  mountPublicReviews(publicParent, { productSlug: "lua-van" });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/reviews/products/lua-van?page=1&limit=6");
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(publicParent.children[0]._parts.list.findAll(el => el.dataset.reviewDelete).length, 0);
});
