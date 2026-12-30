import assert from "node:assert/strict";
import test from "node:test";
import { setToken } from "../src/api/http.js";
import { buyerQuoteView } from "../src/pages/wholesale/buyer.js";
import { reloadedMessage } from "../src/pages/wholesale.page.js";
import { findReferenceProduct, workshopReferences } from "../../backend/src/data/workshop-references.js";

class Element extends EventTarget {
  children = [];
  dataset = {};
  classList = { add() {} };
  hidden = false;
  disabled = false;
  value = "";
  #text = "";

  constructor(tag) {
    super();
    this.tag = tag;
  }

  get textContent() { return this.#text + this.children.map(child => child.textContent ?? child).join(""); }
  set textContent(value) { this.#text = value; this.children = []; }
  get childElementCount() { return this.children.length; }
  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; this.#text = ""; }
  setAttribute(name, value) { this[name] = value; }
  getAttribute(name) { return this[name] ?? null; }
  removeAttribute(name) { delete this[name]; }
  closest() { return this; }
  after() {}
  before(...nodes) { (this.previous ??= []).push(...nodes); }
  querySelectorAll(selector) {
    return selector === 'input[type="checkbox"]'
      ? this.children.flatMap(child => child.children.filter(node => node.type === "checkbox"))
      : [];
  }
  querySelector(selector) {
    const tag = selector.replace(":scope > ", "");
    return this.children.find(child => child.tag === tag);
  }
}

const draft = {
  id: "buyer-quote", status: "DRAFT", revision: 7, deadline: "2099-06-12T00:00:00.000Z",
  title: "Khăn lụa", specifications: "Màu xanh", targetQuantity: 8, maxBudget: "40000.25",
  preferredWeaveType: "LUA_SATIN", recipients: [], bids: [], assignments: [], attachmentUrls: [],
};

async function mountQuote(t, quote, mutate = () => Response.json({ data: quote })) {
  globalThis.document = { createElement: tag => new Element(tag), createTextNode: value => value };
  t.after(() => { delete globalThis.document; });
  setToken("buyer");
  t.after(() => setToken(null));
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path.startsWith("/api/media/wholesale/")) return new Response("image", {
      headers: { "content-type": "image/webp" },
    });
    if (options.method === "GET") return Response.json({ data: quote });
    const call = { path, method: options.method, body: JSON.parse(options.body) };
    calls.push(call);
    return mutate(call);
  });
  const root = new Element("main");
  const forms = new Map();
  const sections = new Map();
  const actions = [];
  await buyerQuoteView(root, {
    quoteId: quote.id, signal: new AbortController().signal,
    button(label, action, _type, options) {
      const control = new Element("button");
      control.textContent = label;
      actions.push({ control, action, options });
      return control;
    },
    form(markup, label, submit) {
      const node = new Element("form");
      const fields = new Map(Array.from(markup.matchAll(/name="([^"]+)"/g), ([, name]) => {
        const field = new Element("input");
        field.name = name;
        field.form = node;
        field.files = [];
        field.validity = { valid: true, badInput: false };
        return [name, field];
      }));
      node.elements = { namedItem: name => fields.get(name) };
      const slots = new Map([
        ["[data-image-selection]", new Element("div")],
        ["[data-workshop-selection]", new Element("p")],
        [".quote-selected-workshops", new Element("ul")],
        ["[data-workshop-options]", new Element("div")],
        ['button[type="submit"]', new Element("button")],
      ]);
      const querySelector = node.querySelector.bind(node);
      node.querySelector = selector => slots.get(selector) || querySelector(selector);
      forms.set(label, {
        fields, node,
        async save() {
          const values = new FormData();
          for (const [name, field] of fields) values.set(name, field.value);
          return submit(values);
        },
        edit(name, value) {
          const field = fields.get(name);
          field.value = value;
          field.dispatchEvent(new Event("input"));
          node.dispatchEvent(new Event("input", { bubbles: true }));
        },
      });
      return node;
    },
    list(target, options) {
      options.render([{ id: "xuong-1", workshopName: "Xưởng Nha Xá" }], target);
    },
    expand(panel, { key, mount }) {
      sections.set(key, () => {
        const details = new Element("details");
        panel.append(details);
        mount(details);
      });
    },
  });
  return { root, calls, forms, sections, actions,
    action: label => actions.find(({ control }) => control.textContent === label) };
}

test("saving draft details sends the required fields and uses the revision returned by PATCH", async t => {
  const quote = await mountQuote(t, draft, ({ body }) => Response.json({
    data: { ...draft, ...body, revision: 12 },
  }));
  quote.sections.get("details-buyer-quote")?.();
  const editor = quote.forms.get("Lưu thông tin yêu cầu");
  assert.ok(editor, "the draft has a details editor");
  assert.equal(editor.fields.get("maxBudget").closest().open, true, "a saved budget opens the optional panel");
  assert.deepEqual([...editor.fields.values()].map(field => field.value).sort(),
    ["2099-06-12", "", "40000.25", "8", "Khăn lụa", "LUA_SATIN", "Màu xanh"].sort());
  editor.edit("specifications", "  Viền đỏ  ");
  editor.edit("maxBudget", "");
  editor.edit("preferredWeaveType", "");
  const matching = quote.action("Gửi xưởng có sản phẩm cùng loại lụa");
  const dispatch = quote.action("Gửi Ban quản lý điều phối");
  assert.ok(matching.options.confirm);
  assert.equal(matching.control.disabled, true);
  assert.equal(dispatch.control.disabled, true);
  assert.equal(matching.action(), false);
  assert.equal(dispatch.action(), false);
  assert.deepEqual(quote.calls, []);
  await editor.save();
  const broadcast = quote.action("Gửi rộng tới các xưởng");
  assert.ok(broadcast.options.confirm);
  assert.equal(dispatch.control.disabled, false);
  assert.match(quote.root.textContent, /Viền đỏ/);
  assert.doesNotMatch(quote.root.textContent, /Ngân sách tối đa ·/);
  await dispatch.action();
  assert.deepEqual(quote.calls, [
    { path: "/api/wholesale/quotes/buyer-quote", method: "PATCH", body: {
      title: "Khăn lụa", specifications: "Viền đỏ", deadline: "2099-06-12", bidDeadline: null,
      targetQuantity: 8, maxBudget: null, preferredWeaveType: null, expectedVersion: 7,
    } },
    { path: "/api/wholesale/quotes/buyer-quote/request-dispatch", method: "POST", body: { expectedVersion: 12 } },
  ]);
});

test("a draft without optional values keeps the optional panel closed", async t => {
  const quote = await mountQuote(t, { ...draft, maxBudget: null });
  quote.sections.get("details-buyer-quote")?.();
  const editor = quote.forms.get("Lưu thông tin yêu cầu");
  assert.equal(editor.fields.get("maxBudget").closest().open, undefined);
});

test("an edit conflict preserves the input and keeps both send actions blocked", async t => {
  const quote = await mountQuote(t, draft, () => Response.json({
    error: { code: "DRAFT_CHANGED", message: "Bản nháp đã đổi." },
  }, { status: 409 }));
  quote.sections.get("details-buyer-quote")?.();
  const editor = quote.forms.get("Lưu thông tin yêu cầu");
  assert.ok(editor, "the draft has a details editor");
  editor.edit("title", "Khăn mới");
  await assert.rejects(editor.save(), /tải lại/i);
  assert.equal(editor.fields.get("title").value, "Khăn mới");
  assert.doesNotMatch(quote.root.textContent, /Khăn mới/);
  assert.equal(quote.action("Gửi xưởng có sản phẩm cùng loại lụa").action(), false);
  assert.equal(quote.action("Gửi Ban quản lý điều phối").action(), false);
  assert.equal(quote.calls.length, 1);
});

test("a QUOTE_CHANGED refusal is not followed by a request to reload the reloaded page", async t => {
  const message = "Ngày giao dự kiến đã thay đổi. Hãy kiểm tra ngày giao mới rồi xác nhận lại.";
  const quote = await mountQuote(t, draft, () => Response.json({
    error: { code: "QUOTE_CHANGED", message },
  }, { status: 409 }));
  await assert.rejects(quote.action("Gửi Ban quản lý điều phối").action(), error => error.message === message);
});

test("after an automatic reload the buyer is told to check, not to reload again (#72)", () => {
  const stale = { code: "QUOTE_CHANGED", message: "Yêu cầu đã thay đổi. Hãy tải lại để kiểm tra trước khi tiếp tục." };
  assert.equal(reloadedMessage(stale), "Yêu cầu đã thay đổi. Hãy kiểm tra thông tin mới cập nhật trước khi tiếp tục.");
  const dated = "Ngày giao dự kiến đã thay đổi. Hãy kiểm tra ngày giao mới rồi xác nhận lại.";
  assert.equal(reloadedMessage({ code: "QUOTE_CHANGED", message: dated }), dated);
});

test("a saved details edit leaves unsaved attachments blocking both send actions", async t => {
  const quote = await mountQuote(t, draft, ({ path, body }) => path.endsWith("/attachments")
    ? new Response(null, { status: 204 })
    : Response.json({ data: { ...draft, ...body, revision: 12 } }));
  quote.sections.get("attachments-buyer-quote")();
  quote.sections.get("details-buyer-quote")?.();
  const details = quote.forms.get("Lưu thông tin yêu cầu");
  assert.ok(details, "the draft has a details editor");
  const attachments = quote.forms.get("Lưu ảnh đính kèm");
  details.edit("specifications", "Viền đỏ");
  attachments.edit("attachmentUrl", "https://example.com/mau.webp");
  assert.deepEqual(await details.save(), { stay: true });
  assert.equal(attachments.fields.get("attachmentUrl").value, "https://example.com/mau.webp");
  assert.equal(quote.action("Gửi xưởng có sản phẩm cùng loại lụa").control.disabled, true);
  assert.equal(quote.action("Gửi Ban quản lý điều phối").control.disabled, true);
  await attachments.save();
  await quote.action("Gửi xưởng có sản phẩm cùng loại lụa").action();
  assert.deepEqual(quote.calls.map(({ body }) => body.expectedVersion), [7, 12, 13]);
});

test("a workshop change remains unsaved across a details save and controls the saved send route", async t => {
  const quote = await mountQuote(t, draft, ({ path, body }) => path.endsWith("/workshops")
    ? new Response(null, { status: 204 })
    : Response.json({ data: { ...draft, ...body, revision: 12 } }));
  quote.sections.get("details-buyer-quote")();
  quote.sections.get("workshops-buyer-quote")();
  const details = quote.forms.get("Lưu thông tin yêu cầu");
  const workshops = quote.forms.get("Lưu danh sách xưởng");
  const picker = workshops.node.querySelector("[data-workshop-options]");
  const [workshop] = picker.querySelectorAll('input[type="checkbox"]');
  workshop.checked = true;
  workshop.dispatchEvent(new Event("change"));
  details.edit("specifications", "Viền đỏ");
  assert.deepEqual(await details.save(), { stay: true });
  const dispatch = quote.action("Gửi Ban quản lý điều phối");
  assert.equal(dispatch.control.disabled, true);
  assert.equal(quote.action("Gửi xưởng có sản phẩm cùng loại lụa").control.disabled, true);
  await workshops.save();
  assert.match(quote.root.textContent, /Xưởng nhận yêu cầu · Xưởng Nha Xá/);
  assert.equal(dispatch.control.hidden, true);
  await quote.action("Gửi xưởng đã chọn").action();
  assert.deepEqual(quote.calls.slice(1), [
    { path: "/api/wholesale/quotes/buyer-quote/workshops", method: "PATCH", body: {
      expectedVersion: 12, artisanIds: ["xuong-1"],
    } },
    { path: "/api/wholesale/quotes/buyer-quote/send", method: "POST", body: { expectedVersion: 13 } },
  ]);
});

test("buyer cancellation is confirmed and versioned across the four cancellable states", async t => {
  for (const status of ["DRAFT", "PENDING_DISPATCH", "SENT_TO_ARTISANS", "ARTISANS_BIDDING"]) {
    await t.test(status, async t => {
      const quote = await mountQuote(t, { ...draft, deadline: "2000-01-01", status });
      const cancel = quote.action("Hủy yêu cầu");
      assert.ok(cancel?.options.confirm);
      if (status === "DRAFT") assert.ok(cancel.options.preserveOnConflict);
      assert.deepEqual(quote.calls, []);
      await cancel.action();
      assert.deepEqual(quote.calls, [{
        path: "/api/wholesale/quotes/buyer-quote/cancel", method: "POST", body: { expectedVersion: 7 },
      }]);
    });
  }
});

test("buyers can respond to an accepted quote's closure proposal before assignment", async t => {
  const reason = "Xưởng đã ngừng nhận đơn.";
  const quote = await mountQuote(t, { ...draft, status: "BUYER_ACCEPTED", closureProposal: { reason } });
  assert.match(quote.root.textContent, /Xưởng đã ngừng nhận đơn/);
  assert.equal(quote.action("Hủy yêu cầu"), undefined);
  await quote.action("Từ chối đóng yêu cầu").action();
  await quote.action("Xác nhận đóng yêu cầu").action();
  assert.deepEqual(quote.calls, [false, true].map(approve => ({
    path: "/api/wholesale/quotes/buyer-quote/closure-response", method: "POST", body: { expectedVersion: 7, approve },
  })));
});

test("buyers can cancel chosen workshops until they are assigned", async t => {
  const proposal = { total: "40000.00", items: [{ bidId: "bid-1", workshopName: "Xưởng Nha Xá",
    quantity: 8, price: "40000.00", expectedDeliveryDate: "2099-01-06" }] };
  for (const [name, allocationProposal] of [["waiting or declined", null], ["pending proposal", proposal]]) {
    await t.test(name, async t => {
      const quote = await mountQuote(t, { ...draft, status: "BUYER_ACCEPTED", allocationProposal });
      const cancel = quote.action("Hủy yêu cầu");
      assert.match(cancel.options.confirm.message, /tạo yêu cầu mới/);
      await cancel.action();
      assert.deepEqual(quote.calls, [{
        path: "/api/wholesale/quotes/buyer-quote/cancel", method: "POST", body: { expectedVersion: 7 },
      }]);
    });
  }
  await t.test("assigned", async t => {
    const quote = await mountQuote(t, { ...draft, status: "BUYER_ACCEPTED",
      assignments: [{ artisan: { workshopName: "Xưởng Nha Xá" }, allocatedQuantity: 8, agreedPrice: "50000" }] });
    assert.equal(quote.action("Hủy yêu cầu"), undefined);
  });
});

test("delivery estimates are counted from the server date, not the browser clock", async t => {
  const quote = await mountQuote(t, { ...draft, status: "ARTISANS_BIDDING", deliveryEstimateDate: "2099-01-01",
    bids: [{ id: "bid-1", status: "SUBMITTED", revision: 0, proposedPrice: "40000", proposedCompletionDays: 5,
      artisan: { workshopName: "Xưởng Nha Xá" } }] });
  const preview = quote.forms.get("Chốt báo giá").node.querySelector('button[type="submit"]').previous
    .find(node => node.className === "quote-allocation-preview");
  assert.match(preview.previous[0].textContent, /Giao dự kiến nếu chốt hôm nay · 6 thg 1, 2099/);
});

test("an accepted quote with an assignment does not offer a closure response", async t => {
  const quote = await mountQuote(t, {
    ...draft, status: "BUYER_ACCEPTED", closureProposal: { reason: "Xưởng đã ngừng nhận đơn." },
    assignments: [{ artisan: { workshopName: "Xưởng Nha Xá" }, allocatedQuantity: 8, agreedPrice: "50000" }],
  });
  assert.equal(quote.action("Xác nhận đóng yêu cầu"), undefined);
  assert.equal(quote.action("Từ chối đóng yêu cầu"), undefined);
});

test("a cancelled quote shows its closure reason", async t => {
  const quote = await mountQuote(t, { ...draft, status: "CANCELLED", closureReason: "Xưởng đã ngừng nhận đơn." });
  assert.match(quote.root.textContent, /Xưởng đã ngừng nhận đơn/);
  assert.equal(quote.action("Hủy yêu cầu"), undefined);
});

test("a cancelled private draft still describes its uploaded images as private", async t => {
  const quote = await mountQuote(t, {
    ...draft, status: "CANCELLED", cancelledFromDraft: true,
    attachmentUrls: ["/api/media/wholesale/12345678-abcd-4321-9876-123456789abc.webp"],
  });
  assert.match(quote.root.textContent, /Chỉ người tạo bản nháp xem được ảnh tải lên/);
});

test("only reference samples identified as satin carry the satin weave enum", () => {
  const satin = ["lua-satin-son-thuy", "vai-lua-satin-st38-07", "vai-lua-satin-st41"];
  for (const slug of satin) assert.equal(findReferenceProduct(slug).weaveType, "LUA_SATIN");
  const typed = workshopReferences.flatMap(workshop => workshop.products)
    .filter(product => product.weaveType).map(product => product.slug).sort();
  assert.deepEqual(typed, satin);
});
