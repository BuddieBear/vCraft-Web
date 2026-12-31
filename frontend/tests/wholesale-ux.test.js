import assert from "node:assert/strict";
import test from "node:test";
import { allocationPreview, mountPageList, progressStatus, quoteProgress } from "../src/pages/wholesale/view.js";
import { bidTermDefaults } from "../src/pages/wholesale/artisan.js";
import { vietnamToday } from "../src/data/input-values.js";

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

  const bidding = quoteProgress("ARTISANS_BIDDING");
  assert.equal(bidding.dataset.stepCount, "6");
  assert.equal(bidding.children[0].dataset.stepSymbol, "✓");
  assert.equal(bidding.children[0].dataset.nextLine, "done");
  assert.equal(bidding.children[1].dataset.stepSymbol, "✓");
  assert.equal(bidding.children[1].dataset.nextLine, "done");
  assert.equal(bidding.children[2].dataset.stepSymbol, "3");
  assert.equal(bidding.children[2]["aria-current"], "step");
  assert.equal(bidding.children[2].dataset.nextLine, undefined);
  assert.equal(bidding.children[5].dataset.stepSymbol, "6");

  const delivered = quoteProgress("DELIVERED");
  assert.ok(delivered.children.every(item => item.dataset.stepSymbol === "✓" && item.dataset.completed === ""));
  assert.equal(delivered.children[5]["aria-current"], "step");

  const cancelled = quoteProgress("CANCELLED");
  assert.equal(cancelled.className, "retail-order-stepper is-cancelled");
  assert.equal(cancelled.children[1].children[0].textContent, "Yêu cầu đặt sỉ đã hủy");

  const expired = quoteProgress("EXPIRED");
  assert.equal(expired.className, "retail-order-stepper is-cancelled is-expired");
  assert.equal(expired.children[1].children[0].textContent, "Yêu cầu đặt sỉ đã quá hạn");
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

test("allocation preview enforces workshop maxQuantity individually and in combination", () => {
  const output = {};
  const quote = { targetQuantity: 5000, maxBudget: null };
  const bids = [
    { id: "a", proposedPrice: "200000000", maxQuantity: 3000, artisan: { workshopName: "Hộ A" } },
    { id: "b", proposedPrice: "210000000", maxQuantity: 2500, artisan: { workshopName: "Hộ B" } },
  ];
  assert.equal(allocationPreview(output, quote, bids, [{ bidId: "a", quantity: 5000 }]), false);
  assert.match(output.textContent, /Hộ A.*tối đa 3\.000/);

  assert.equal(allocationPreview(output, quote, bids, [
    { bidId: "a", quantity: 3500 },
    { bidId: "b", quantity: 1500 },
  ]), false);
  assert.match(output.textContent, /Hộ A.*tối đa 3\.000/);

  assert.equal(allocationPreview(output, quote, bids, [
    { bidId: "a", quantity: 3000 },
    { bidId: "b", quantity: 2000 },
  ]), true);
  assert.match(output.textContent, /204\.000\.000/);
});

test("a new bid is prefilled with the requested quantity from today; a stored bid keeps its own terms", () => {
  const quote = { targetQuantity: 40 };
  assert.deepEqual(bidTermDefaults(quote, undefined), { maxQuantity: 40, earliestStartDate: vietnamToday() });
  assert.deepEqual(bidTermDefaults(quote, { maxQuantity: 25, earliestStartDate: "2099-01-05T00:00:00.000Z" }),
    { maxQuantity: 25, earliestStartDate: "2099-01-05" });
  assert.deepEqual(bidTermDefaults(quote, { maxQuantity: null, earliestStartDate: null }),
    { maxQuantity: "", earliestStartDate: "" });
});
