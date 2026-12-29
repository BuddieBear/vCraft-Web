import assert from "node:assert/strict";
import test from "node:test";
import { adminView } from "../src/pages/wholesale/admin.js";
import * as wholesalePage from "../src/pages/wholesale.page.js";

function setupDocument(t) {
  const document = {};
  const window = new EventTarget();
  class Element extends EventTarget {
    constructor(tag) {
      super();
      this.tag = tag;
      this.children = [];
      this.dataset = {};
      this.attributes = {};
      this.classList = { add() {} };
      this.open = false;
    }
    get isConnected() { return this === document.body || Boolean(this.parentNode?.isConnected); }
    get textContent() { return this.children.map(child => child.textContent ?? child).join(""); }
    set textContent(value) { this.replaceChildren(String(value)); }
    setAttribute(name, value) { this.attributes[name] = value; }
    append(...children) {
      for (const child of children) {
        if (child instanceof Element) {
          child.remove();
          child.parentNode = this;
        }
      }
      this.children.push(...children);
    }
    prepend(...children) { this.children.unshift(...children); }
    replaceChildren(...children) {
      for (const child of [...this.children]) if (child instanceof Element) child.remove();
      this.children = [];
      this.append(...children);
    }
    contains(node) { return this === node || this.children.some(child => child.contains?.(node)); }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter(child => child !== this);
      this.parentNode = null;
    }
    querySelector(selector) {
      const tag = { ":scope > p": "p", 'button[type="submit"]': "button" }[selector];
      assert.ok(tag, `unsupported selector ${selector}`);
      return this.children.find(child => child.tag === tag);
    }
    before() {}
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event("close")); }
    focus() { document.activeElement = this; }
  }
  document.createElement = tag => new Element(tag);
  document.createElementNS = (_namespace, tag) => new Element(tag);
  document.body = new Element("body");
  document.querySelector = () => document.body.children.find(child => child.tag === "dialog" && child.open);
  Object.assign(globalThis, { document, window, HTMLElement: Element });
  t.after(() => {
    window.dispatchEvent(new Event("pagehide"));
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.HTMLElement;
  });
  return document;
}

function mountAdmin(t, rows) {
  const document = setupDocument(t);
  const root = document.createElement("main");
  document.body.append(root);
  const controls = new Map();
  const forms = [];
  const buttons = [];
  const signal = new AbortController().signal;
  adminView(root, {
    list(target, options) {
      assert.equal(options.path, "/wholesale/admin/quotes");
      options.render(rows, target, signal);
    },
    expand(target, options) {
      const details = document.createElement("details");
      controls.set(options.key, { ...options, details });
      target.append(details);
    },
    form(markup, label, submit, options) {
      const element = document.createElement("form");
      const trigger = document.createElement("button");
      element.append(trigger);
      element.elements = { namedItem: name => element.children.flatMap(child => child.children ?? []).find(child => child.name === name) };
      forms.push({ markup, label, submit, trigger, ...options });
      return element;
    },
    button(label, action) {
      buttons.push({ label, action });
      return document.createElement("button");
    },
  });
  return { document, controls, forms, buttons };
}

function quote(id, status, fields = {}) {
  return {
    id, status, title: "Yêu cầu " + id, targetQuantity: 45, specifications: "Lụa nhuộm chàm",
    deadline: "2035-12-10", maxBudget: "5000000.00", revision: 4, buyer: { fullName: "Người mua thử" },
    recipients: [], bids: [], assignments: [], attachmentUrls: [], intervention: null,
    closureProposal: null, closureReason: null, followUpReason: null, ...fields,
  };
}

const acceptedBid = {
  id: "bid-1", artisanId: "artisan-1", artisan: { workshopName: "Xưởng báo giá" }, proposedPrice: "3000000",
  proposedCompletionDays: 8, status: "ACCEPTED", available: true, revision: 3, note: "Dệt tay <b>theo mẫu</b>",
};

test("each admin card opens details with fulfillment history and no bid images", t => {
  const id = "in-production";
  const statuses = ["PENDING_DISPATCH", "SENT_TO_ARTISANS", "ARTISANS_BIDDING", "BUYER_ACCEPTED", "DELIVERED", "CANCELLED"];
  const { controls } = mountAdmin(t, [
    ...statuses.map(status => quote(status, status, status === "BUYER_ACCEPTED" ? { bids: [{ ...acceptedBid, available: false }] } : {})),
    quote(id, "IN_PRODUCTION", {
      recipients: [{ artisan: { workshopName: "Xưởng được mời" } }],
      bids: [{ ...acceptedBid, sampleImages: ["private-sample.png"] }],
      assignments: [{ id: "assignment-1", artisan: { workshopName: "Xưởng nhận việc" }, allocatedQuantity: 30, agreedPrice: "2000000",
        status: "READY_FOR_DELIVERY", batches: [{ id: "batch-1", batchCode: "CHAM-12", status: "COMPLETED", totalQuantity: 25,
          startedAt: "2035-12-01T00:00:00.000Z", completedAt: "2035-12-04T00:00:00.000Z", _count: { logs: 2 } }] }],
      closureProposal: { reason: "Đề xuất do xưởng ngừng nhận đơn" }, closureReason: "Lý do đã đóng", followUpReason: "Liên hệ để xác nhận tiến độ",
    }),
  ]);
  for (const key of [...statuses, id]) assert.ok(controls.has("admin-detail-" + key), `missing detail control for ${key}`);

  const { details, mount } = controls.get("admin-detail-" + id);
  mount(details);
  for (const content of [
    "Người mua thử", "Lụa nhuộm chàm", "10 thg 12, 2035", "5.000.000", "Xưởng được mời", "Xưởng báo giá", "8 ngày", "Lần sửa 3",
    "Dệt tay <b>theo mẫu</b>", "Xưởng nhận việc", "30 sản phẩm", "2.000.000", "Sẵn sàng giao", "CHAM-12", "Đã hoàn thành",
    "25 sản phẩm", "1 thg 12, 2035", "4 thg 12, 2035", "2 mục nhật ký", "Đề xuất do xưởng ngừng nhận đơn", "Lý do đã đóng", "Liên hệ để xác nhận tiến độ",
  ]) assert.ok(details.textContent.includes(content), `missing ${content}`);
  const containsImage = node => node.tag === "img" || (node.children ?? []).some(containsImage);
  assert.equal(containsImage(details), false);
});

test("the board does not see a start date later than the lot's own stages (#71)", t => {
  const batch = (batchCode, loggedAt) => ({ id: batchCode, batchCode, status: "IN_PROGRESS", totalQuantity: 3,
    startedAt: "2035-12-05T00:00:00.000Z", completedAt: null, _count: { logs: 1 }, logs: [{ loggedAt }] });
  const { controls } = mountAdmin(t, [quote("q", "IN_PRODUCTION", { assignments: [{ id: "a", artisan: { workshopName: "Xưởng" },
    allocatedQuantity: 3, agreedPrice: "1000", status: "IN_PRODUCTION", batches: [batch("OLD", "2035-12-01T03:00:00.000Z")] }] })]);
  const { details, mount } = controls.get("admin-detail-q");
  mount(details);
  assert.match(details.textContent, /OLD/);
  assert.doesNotMatch(details.textContent, /Bắt đầu /);
});

test("allocation stays blocked while a closure proposal awaits the buyer", t => {
  const { forms } = mountAdmin(t, [quote("pending-buyer", "BUYER_ACCEPTED", {
    bids: [acceptedBid], closureProposal: { reason: "Xưởng từng bị đình chỉ" },
  })]);
  assert.equal(forms.length, 0);
});

test("only offered interventions send a trimmed, versioned reason after confirmation", async t => {
  const { document, controls, forms, buttons } = mountAdmin(t, [
    quote("close", "PENDING_DISPATCH", { intervention: "CLOSE", deadline: "2020-01-01" }),
    quote("propose", "BUYER_ACCEPTED", { intervention: "PROPOSE", bids: [{ ...acceptedBid, available: false }] }),
    quote("follow", "IN_PRODUCTION", { intervention: "FOLLOW_UP" }),
    quote("finished", "DELIVERED"),
  ]);
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (path, { method, body }) => {
    requests.push({ path, method, body: body && JSON.parse(body) });
    return Response.json({ data: {} });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  for (const key of ["close", "propose", "follow", "finished"]) {
    const detail = controls.get("admin-detail-" + key);
    assert.ok(detail, `missing detail control for ${key}`);
    detail.mount(detail.details);
  }
  assert.equal(forms.length, 3);
  for (const form of forms) assert.match(form.markup, /name="reason"/);

  const values = reason => new URLSearchParams({ reason });
  for (const reason of ["   ", "a".repeat(501)]) {
    await assert.rejects(forms[0].prepare(values(reason), forms[0].trigger), { fields: [{ name: "reason", message: "Nhập lý do từ 1 đến 500 ký tự." }] });
    assert.equal(document.querySelector(), undefined);
  }
  const getActions = () => document.querySelector()?.children[0].children.at(-1).children;
  const cancelled = forms[0].prepare(values("Lý do để kiểm tra"), forms[0].trigger);
  assert.ok(document.querySelector().textContent.includes("Lý do để kiểm tra"));
  getActions()[0].dispatchEvent(new Event("click"));
  assert.equal(await cancelled, false);
  assert.deepEqual(requests, []);

  for (const [index, id, action] of [[0, "close", "CLOSE"], [1, "propose", "PROPOSE"], [2, "follow", "FOLLOW_UP"]]) {
    const reason = action === "FOLLOW_UP" ? "x".repeat(500) : "Lý do đã xác nhận";
    const pending = forms[index].prepare(values(`  ${reason}  `), forms[index].trigger);
    assert.equal(requests.length, index);
    getActions()[1].dispatchEvent(new Event("click"));
    assert.deepEqual((await forms[index].submit(await pending)).refresh, ["admin-quotes"]);
    assert.deepEqual(requests.at(-1), {
      path: `/api/wholesale/admin/quotes/${id}/intervention`, method: "POST", body: { expectedVersion: 4, action, reason },
    });
  }
  const expired = buttons.find(button => button.label === "Đóng yêu cầu đã hết hạn");
  assert.ok(expired);
  await expired.action();
  assert.equal(requests.at(-1).path, "/api/wholesale/quotes/close/close-dispatch");
});

test("a save toast remains visible when the trade view is replaced", t => {
  const document = setupDocument(t);
  const page = document.createElement("main");
  const content = document.createElement("div");
  const form = document.createElement("form");
  content.append(form);
  page.append(content);
  document.body.append(page);

  const feedback = wholesalePage.mountWholesaleSaveFeedback?.(page);
  assert.ok(feedback, "missing save feedback outside the trade view");
  feedback.success("Đã lưu.");
  content.replaceChildren(document.createElement("form"));

  assert.equal(form.isConnected, false);
  assert.equal(page.textContent, "Đã lưu.");
  const stack = page.children.find(child => child.className === "toast-stack");
  assert.equal(stack.children[0].dataset.tone, "success");
  assert.equal(stack.children[0].attributes.role, "status");
});
