import assert from "node:assert/strict";
import test from "node:test";
import { allocationPreview, mountPageList, progressStatus, quoteProgress } from "../src/pages/wholesale/view.js";

test("keyboard paging keeps focus on a pager button that still works", async t => {
  const document = { body: {}, activeElement: null };
  class Element extends EventTarget {
    children = []; dataset = {}; textContent = ""; disabled = false; isConnected = true;
    constructor(tag) { super(); this.tag = tag; this.tabIndex = tag === "button" ? 0 : -1; }
    get childElementCount() { return this.children.length; }
    get firstElementChild() { return this.children[0]; }
    set innerHTML(_value) { this.children = ["button", "span", "button"].map(tag => new Element(tag)); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes.flatMap(node => node.tag === "fragment" ? node.children : node); }
    setAttribute() {}
    matches(selector) { return selector.includes("[data-empty-state]") && this.dataset.emptyState === "true"; }
    remove() {}
    focus() { if (!this.disabled) document.activeElement = this; }
  }
  document.createElement = tag => new Element(tag);
  document.createElementNS = (_namespace, tag) => new Element(tag);
  document.createDocumentFragment = () => new Element("fragment");
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  Object.assign(globalThis, { document, window: { scrollY: 0 } });
  let pages = 3, rows = [{}];
  t.mock.method(globalThis, "fetch", async url => {
    const page = Number(new URL(url, "http://x").searchParams.get("page"));
    return Response.json({ data: rows, pagination: { page, hasNext: page < pages } });
  });
  const target = new Element("div");
  const list = mountPageList(target, {
    key: "k", path: "/x", label: "x", render() {}, state: new Map(), signal: new AbortController().signal, auth: false,
    empty: "Chưa có mục nào.", emptyAction: { label: "Tạo mới", onClick() {} },
  });
  await list.ready;
  const [previous, , next] = target.children.at(-1).children[1].children;
  const idle = () => new Promise(resolve => setTimeout(resolve, 10));
  const press = async button => { button.focus(); button.dispatchEvent(new Event("click")); await idle(); return document.activeElement; };
  assert.equal(await press(next), next, "middle page");
  assert.equal(await press(next), previous, "last page");
  assert.equal(await press(previous), previous, "middle page going back");
  assert.equal(await press(previous), next, "first page");
  assert.equal(next.tabIndex, 0);
  const elsewhere = new Element("button");
  next.dispatchEvent(new Event("click"));
  elsewhere.focus();
  await idle();
  assert.equal(document.activeElement, elsewhere, "focus moved by the user stays put");

  // The list shrinks to one page, so the pager disappears.
  const [, items, toolbar] = target.children;
  const status = toolbar.children[0];
  const onSecondPage = async () => { pages = 3; rows = [{}]; await list(1); await press(next); pages = 1; };
  pages = 1;
  assert.equal(await press(previous), status, "hidden pager");
  assert.equal(status.textContent, "Trang 1");
  await onSecondPage();
  previous.focus();
  previous.dispatchEvent(new Event("click"));
  elsewhere.focus();
  await idle();
  assert.equal(document.activeElement, elsewhere);
  assert.equal(status.textContent, "", "no filler text when focus was not lost");
  await onSecondPage();
  rows = [];
  assert.equal(await press(previous), items.firstElementChild, "empty state");
  assert.equal(items.firstElementChild.dataset.emptyState, "true");
  assert.equal(status.textContent, "", "no page number under an empty state");
});

test("buyer progress distinguishes dispatch, private drafts and expired requests", t => {
  t.after(() => { delete globalThis.document; });
  globalThis.document = { createElement: () => ({
    children: [], dataset: {}, append(child) { this.children.push(child); },
    setAttribute(key, value) { this[key] = value; },
  }) };
  const current = status => quoteProgress(status).children.filter(item => item["aria-current"] === "step").map(item => item.textContent);
  assert.deepEqual(current("PENDING_DISPATCH"), ["Chờ Ban quản lý điều phối"]);
  assert.deepEqual(current("DRAFT"), ["Bản nháp riêng"]);
  assert.deepEqual(current("EXPIRED"), []);
});

test("allocation preview distinguishes missing choices, incomplete, excess and valid quantities", () => {
  const bids = [{ id: "a", proposedPrice: "1000" }, { id: "b", proposedPrice: "2000" }];
  const output = {};
  function preview(...quantities) {
    allocationPreview(output, { targetQuantity: 50, maxBudget: "1499" }, bids,
      quantities.map((quantity, i) => ({ bidId: bids[i].id, quantity })));
    return output.textContent;
  }
  assert.match(preview(), /Chọn/);
  assert.match(preview(0, 50), /nguyên dương/);
  assert.match(preview(20, 25), /thiếu 5/);
  assert.match(preview(25, 30), /thừa 5/);
  assert.match(preview(25, 25), /1.500.*Vượt ngân sách/);
  assert.doesNotMatch(preview(50), /Vượt ngân sách/);
});

test("only unfinished quote steps expire after the deadline", () => {
  const deadline = "2001-01-01";
  for (const status of ["DRAFT", "PENDING_DISPATCH", "SENT_TO_ARTISANS", "ARTISANS_BIDDING"]) {
    assert.equal(progressStatus({ status, deadline }), "EXPIRED");
  }
  for (const status of ["BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED", "CANCELLED"]) {
    assert.equal(progressStatus({ status, deadline }), status);
  }
});

test("allocation preview blocks invalid rounded prices and totals above the limit", () => {
  const output = {};
  const quote = { targetQuantity: 3, maxBudget: "2.00" };
  const bids = [{ id: "a", proposedPrice: "0.01" }, { id: "b", proposedPrice: "3.00" }];
  const parts = [{ bidId: "a", quantity: 1 }, { bidId: "b", quantity: 2 }];
  assert.equal(allocationPreview(output, quote, bids, parts), false);
  assert.match(output.textContent, /0,01/);
  bids[0].proposedPrice = "0.03";
  assert.equal(allocationPreview(output, quote, bids, parts), false);
  assert.match(output.textContent, /Vượt ngân sách/);
  quote.maxBudget = "2.01";
  assert.equal(allocationPreview(output, quote, bids, parts), true);
});

test("routing never falls back to a broader audience by accident", async () => {
  const { quoteRouting } = await import("../src/pages/wholesale/buyer.js");
  const selected = new Map([["x", "Xưởng X"]]);
  assert.throws(() => quoteRouting("direct", false, new Map(), ""), /chọn ít nhất/);
  assert.throws(() => quoteRouting("matching", false, selected, ""), /loại lụa/);
  assert.throws(() => quoteRouting("broadcast", false, selected, "SILK"), /loại lụa/);
  assert.deepEqual(quoteRouting("direct", false, selected, "SILK"), { submitMode: "SEND", artisanIds: ["x"] });
  assert.deepEqual(quoteRouting("matching", false, selected, "SILK"), { submitMode: "SEND" });
  assert.deepEqual(quoteRouting("dispatch", false, selected, ""), { submitMode: "DISPATCH" });
  assert.deepEqual(quoteRouting("broadcast", false, selected, ""), { submitMode: "SEND" });
  for (const mode of ["direct", "matching", "broadcast", "dispatch"]) {
    assert.deepEqual(quoteRouting(mode, true, new Map(), ""), { submitMode: "DRAFT" });
  }
});
