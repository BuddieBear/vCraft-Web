import assert from "node:assert/strict";
import test from "node:test";
import { setToken } from "../src/api/http.js";
import { productForm } from "../src/pages/my-workshop.page.js";
import { renderBatch } from "../src/pages/wholesale/artisan.js";
import { renderTimeline } from "../src/pages/traceability.page.js";
import { mountWholesale } from "../src/pages/wholesale.page.js";

class MockElement extends EventTarget {
  children = [];
  dataset = {};
  attrs = {};
  className = "";
  hidden = false;
  disabled = false;
  checked = false;
  defaultChecked = false;
  value = "";
  defaultValue = "";
  placeholder = "";
  max = "";
  min = "";
  type = "";
  name = "";
  options = [];
  validity = { valid: true, badInput: false };
  isConnected = true;
  parent = null;
  #text = "";
  #innerHTML = "";

  constructor(tag = "div") {
    super();
    this.tag = tag.toLowerCase();
    this.classList = {
      add: (...names) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const name of names) if (name) set.add(name);
        this.className = [...set].join(" ");
      },
      contains: name => this.className.split(/\s+/).filter(Boolean).includes(name),
    };
  }

  get textContent() {
    return this.#text + this.children.map(child => (typeof child === "string" ? child : child.textContent ?? "")).join("");
  }
  set textContent(value) {
    this.#text = String(value ?? "");
    this.children = [];
  }
  get innerHTML() { return this.#innerHTML; }
  set innerHTML(value) {
    this.#innerHTML = String(value ?? "");
    if (this.tag === "details" && this.#innerHTML.includes("<summary>")) {
      const summary = new MockElement("summary");
      const image = new MockElement("img");
      const button = new MockElement("button");
      const status = new MockElement("p");
      status.setAttribute("role", "status");
      this.replaceChildren(summary, image, button, status);
    }
  }
  get childElementCount() { return this.children.filter(child => typeof child !== "string").length; }
  get firstElementChild() { return this.children.find(child => typeof child !== "string") ?? null; }
  get parentElement() { return this.parent; }

  append(...nodes) {
    for (const node of nodes) {
      if (node && typeof node === "object" && node.tag === "fragment") {
        this.append(...node.children);
        node.children = [];
      } else {
        this.children.push(node);
        if (node && typeof node === "object") node.parent = this;
      }
    }
  }
  prepend(...nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (node && typeof node === "object" && node.tag === "fragment") {
        this.prepend(...node.children);
        node.children = [];
      } else {
        this.children.unshift(node);
        if (node && typeof node === "object") node.parent = this;
      }
    }
  }
  after(...nodes) {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index < 0) return;
    for (const node of nodes) {
      if (node && typeof node === "object") node.parent = this.parent;
    }
    this.parent.children.splice(index + 1, 0, ...nodes);
  }
  before(...nodes) {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index < 0) return;
    for (const node of nodes) {
      if (node && typeof node === "object") node.parent = this.parent;
    }
    this.parent.children.splice(index, 0, ...nodes);
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.#text = "";
    this.append(...nodes);
  }
  remove() {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index >= 0) this.parent.children.splice(index, 1);
    this.parent = null;
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
    if (name === "class") this.className = String(value);
    if (name === "hidden") this.hidden = true;
    if (name === "href") this.href = String(value);
  }
  getAttribute(name) {
    if (name === "class") return this.className || null;
    if (name === "href") return this.href ?? this.attrs.href ?? null;
    return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null;
  }
  removeAttribute(name) {
    delete this.attrs[name];
    if (name === "hidden") this.hidden = false;
  }
  add(option) {
    this.options.push(option);
    if (this.options.length === 1 && !this.value) this.value = option.value;
  }
  closest(selector) {
    let current = this;
    while (current) {
      if (current.matches?.(selector)) return current;
      current = current.parent;
    }
    return null;
  }
  matches(selector) {
    if (!selector) return false;
    const tagMatch = /^[a-z]+/i.exec(selector);
    if (tagMatch && this.tag !== tagMatch[0].toLowerCase()) return false;
    for (const classMatch of selector.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
      if (!this.classList.contains(classMatch[1])) return false;
    }
    for (const attrMatch of selector.matchAll(/\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|([^\]]+)))?\]/g)) {
      const [, attr, quoted, unquoted] = attrMatch;
      const expected = quoted ?? unquoted;
      const actual = this.getAttribute(attr);
      if (actual === null) return false;
      if (expected !== undefined && actual !== expected) return false;
    }
    return true;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  querySelectorAll(selector) {
    const results = [];
    const visit = node => {
      for (const child of node.children) {
        if (!child || typeof child !== "object") continue;
        if (child.matches(selector)) results.push(child);
        visit(child);
      }
    };
    visit(this);
    return results;
  }
  reset() {
    this.dispatchEvent(new Event("reset"));
  }
  focus() {
    if (globalThis.document) globalThis.document.activeElement = this;
  }
}

function setupDom(t) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousOption = globalThis.Option;
  const previousHTMLElement = globalThis.HTMLElement;
  const previousLocation = globalThis.location;

  const body = new MockElement("body");
  const windowTarget = new EventTarget();
  windowTarget.scrollY = 0;
  windowTarget.scrollTo = () => {};

  const doc = {
    body,
    title: "vCraft",
    activeElement: body,
    createElement: tag => new MockElement(tag),
    createElementNS: (_ns, tag) => new MockElement(tag),
    createDocumentFragment: () => new MockElement("fragment"),
    querySelector: selector => body.querySelector(selector),
  };

  globalThis.document = doc;
  globalThis.window = windowTarget;
  globalThis.HTMLElement = MockElement;
  globalThis.location = { href: "http://localhost/nhat-ky-lo", pathname: "/nhat-ky-lo", hash: "", assign() {} };
  globalThis.Option = class {
    constructor(text, value) {
      this.text = text;
      this.value = value;
      this.selected = false;
      this.defaultSelected = false;
    }
  };

  t.after(() => {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
    globalThis.Option = previousOption;
    globalThis.HTMLElement = previousHTMLElement;
    globalThis.location = previousLocation;
  });

  return { doc, body, windowTarget };
}

function createFormFactory(captured) {
  return (markup, label, submit, options = {}) => {
    const node = new MockElement("form");
    node.innerHTML = markup;
    const fields = new Map();
    for (const match of markup.matchAll(/<(input|select|textarea)\b[^>]*name="([^"]+)"[^>]*>/gi)) {
      const [, tag, name] = match;
      const field = new MockElement(tag);
      field.name = name;
      field.form = node;
      field.files = [];
      const minMatch = /min="([^"]+)"/.exec(match[0]);
      const maxMatch = /max="([^"]+)"/.exec(match[0]);
      const typeMatch = /type="([^"]+)"/.exec(match[0]);
      if (minMatch) field.min = minMatch[1];
      if (maxMatch) field.max = maxMatch[1];
      if (typeMatch) field.type = typeMatch[1];
      const fieldLabel = new MockElement("label");
      fieldLabel.append(field);
      node.append(fieldLabel);
      fields.set(name, field);
    }
    const uniqueHint = /data-unique-stock-hint/.test(markup) ? Object.assign(new MockElement("p"), { hidden: true }) : null;
    if (uniqueHint) {
      uniqueHint.setAttribute("data-unique-stock-hint", "");
      node.append(uniqueHint);
    }
    const slugPreview = /data-slug-preview/.test(markup) ? new MockElement("p") : null;
    if (slugPreview) {
      slugPreview.setAttribute("data-slug-preview", "");
      node.append(slugPreview);
    }
    const stepCount = /data-step-count/.test(markup) ? new MockElement("span") : null;
    if (stepCount) {
      stepCount.setAttribute("data-step-count", "");
      node.append(stepCount);
    }
    const resetSteps = /data-reset-steps/.test(markup) ? new MockElement("button") : null;
    if (resetSteps) {
      resetSteps.setAttribute("data-reset-steps", "");
      node.append(resetSteps);
    }
    node.elements = {
      namedItem: name => fields.get(name) ?? null,
      [Symbol.iterator]: () => fields.values(),
    };
    captured.push({ label, node, fields, submit, options });
    return node;
  };
}

function makeJournalContainer({ myOrdersHref = null } = {}) {
  const container = new MockElement("section");
  const lookupInput = new MockElement("input");
  const lookupForm = new MockElement("form");
  const lookupBtn = new MockElement("button");
  const journalOrderLinks = new MockElement("div");
  const retailHistory = new MockElement("button");
  const myOrdersLink = myOrdersHref ? new MockElement("a") : null;
  const toolbar = new MockElement("div");
  const refreshBtn = new MockElement("button");
  const statusEl = new MockElement("p");
  const errorSlot = new MockElement("div");
  const content = new MockElement("div");
  const heading = new MockElement("h1");
  const area = new MockElement("b");

  const slots = new Map([
    ["[data-lookup-lot]", lookupForm],
    ["[data-journal-order-links]", journalOrderLinks],
    ["[data-retail-history]", retailHistory],
    ["[data-my-orders-link]", myOrdersLink],
    ["[data-wholesale-toolbar]", toolbar],
    ["[data-refresh]", refreshBtn],
    ["[role=status]", statusEl],
    ["[data-wholesale-error]", errorSlot],
    [".trade-content", content],
    ["h1", heading],
    ["[data-area]", area],
  ]);

  // Wire markup parser on container.innerHTML so mountWholesale builds real child references.
  Object.defineProperty(container, "innerHTML", {
    get() { return this._html ?? ""; },
    set(html) {
      this._html = html;
      const placeholderMatch = /<input[^>]*name="code"[^>]*placeholder="([^"]*)"/.exec(html);
      lookupInput.name = "code";
      lookupInput.placeholder = placeholderMatch?.[1] ?? "";
      lookupForm.className = "trade-toolbar";
      lookupForm.setAttribute("data-lookup-lot", "");
      lookupForm.elements = { namedItem: name => (name === "code" ? lookupInput : null) };
      lookupForm.replaceChildren(lookupInput, lookupBtn);

      journalOrderLinks.className = "trade-toolbar";
      journalOrderLinks.setAttribute("data-journal-order-links", "");
      journalOrderLinks.hidden = /data-journal-order-links[^>]*hidden/.test(html);
      retailHistory.setAttribute("data-retail-history", "");
      retailHistory.hidden = true;
      const orderChildren = [retailHistory];
      const myOrdersMatch = /<a[^>]*href="([^"]*)"[^>]*data-my-orders-link/.exec(html);
      if (myOrdersMatch) {
        const link = myOrdersLink ?? new MockElement("a");
        link.href = myOrdersMatch[1];
        link.setAttribute("data-my-orders-link", "");
        link.hidden = true;
        slots.set("[data-my-orders-link]", link);
        orderChildren.push(link);
      }
      journalOrderLinks.replaceChildren(...orderChildren);

      const intro = new MockElement("div");
      intro.className = "village-intro journal-intro";
      intro.replaceChildren(area, heading, lookupForm, journalOrderLinks);

      toolbar.className = "trade-toolbar";
      toolbar.setAttribute("data-wholesale-toolbar", "");
      toolbar.hidden = /data-wholesale-toolbar[^>]*hidden/.test(html);
      refreshBtn.setAttribute("data-refresh", "");
      statusEl.setAttribute("role", "status");
      toolbar.replaceChildren(refreshBtn, statusEl);

      errorSlot.setAttribute("data-wholesale-error", "");
      errorSlot.hidden = /data-wholesale-error[^>]*hidden/.test(html);
      content.className = "trade-content";

      container.replaceChildren(intro, toolbar, errorSlot, content);
    },
  });

  const baseQuery = container.querySelector.bind(container);
  container.querySelector = selector => slots.get(selector) ?? baseQuery(selector);

  return {
    container,
    lookupForm,
    lookupInput,
    journalOrderLinks,
    retailHistory,
    toolbar,
    refreshBtn,
    statusEl,
    errorSlot,
    content,
  };
}

function flush() {
  return new Promise(resolve => setTimeout(resolve, 15));
}

test("unique piece stock guard syncs input max/hint and rejects stockQuantity > 1", async t => {
  setupDom(t);
  const captured = [];
  const formFactory = createFormFactory(captured);

  const editor = productForm(formFactory, [{ id: "cat-1", name: "Khăn lụa" }]);
  assert.equal(captured.length, 1);
  const { fields, submit } = captured[0];
  const stockInput = fields.get("stockQuantity");
  const uniqueCheckbox = fields.get("isUniquePiece");
  const hint = editor.querySelector("[data-unique-stock-hint]");

  assert.equal(stockInput.max, "2147483647");
  assert.equal(hint.hidden, true);

  uniqueCheckbox.checked = true;
  uniqueCheckbox.dispatchEvent(new Event("change"));
  assert.equal(stockInput.max, "1");
  assert.equal(hint.hidden, false);
  assert.equal(hint.textContent, "Sản phẩm độc bản có tồn kho tối đa 1.");

  // Submit with stockQuantity = 2 while isUniquePiece is checked must fail.
  fields.get("price").value = "500000";
  const values = new FormData();
  values.set("name", "Khăn độc bản");
  values.set("slug", "khan-doc-ban");
  values.set("categoryId", "cat-1");
  values.set("weaveType", "LUA_VAN");
  values.set("rawMaterial", "Tơ tằm");
  values.set("description", "Mô tả");
  values.set("culturalStory", "Câu chuyện");
  values.set("productionSteps", "Ươm tơ\nDệt lụa");
  values.set("pricingMode", "FIXED");
  values.set("price", "500000");
  values.set("saleUnit", "PIECE");
  values.set("stockQuantity", "2");
  values.set("isUniquePiece", "on");

  await assert.rejects(
    submit(values),
    error => {
      assert.equal(error.message, "Sản phẩm độc bản chỉ có tồn kho tối đa là 1.");
      assert.deepEqual(error.fields, [{ name: "stockQuantity", message: "Sản phẩm độc bản chỉ có tồn kho tối đa là 1." }]);
      return true;
    },
  );

  // Unchecking restores max and hides hint.
  uniqueCheckbox.checked = false;
  uniqueCheckbox.dispatchEvent(new Event("change"));
  assert.equal(stockInput.max, "2147483647");
  assert.equal(hint.hidden, true);

  // Reset restores defaultChecked state (false).
  uniqueCheckbox.checked = true;
  uniqueCheckbox.dispatchEvent(new Event("change"));
  assert.equal(stockInput.max, "1");
  uniqueCheckbox.checked = false;
  editor.reset();
  await Promise.resolve();
  assert.equal(stockInput.max, "2147483647");
  assert.equal(hint.hidden, true);
});

test("standalone renderBatch shows allocated count, blocks cancel when allocated, and enforces audit reasons", async t => {
  const { body } = setupDom(t);
  setToken("artisan");
  t.after(() => setToken(null));

  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    calls.push({
      url,
      method: options.method ?? "GET",
      body: options.body ? JSON.parse(options.body) : undefined,
    });
    return Response.json({ data: { ok: true } });
  });

  const makeTools = () => {
    const forms = [];
    const buttons = [];
    const tools = {
      button(label, action, _type, options = {}) {
        const control = new MockElement("button");
        control.textContent = label;
        buttons.push({ label, control, action, options });
        return control;
      },
      form: createFormFactory(forms),
    };
    return { tools, forms, buttons };
  };

  // 1) Allocated standalone batch: shows allocated count, blocks cancel, min=allocated on edit.
  {
    const target = new MockElement("div");
    const { tools, forms, buttons } = makeTools();
    renderBatch(target, {
      id: "b-alloc",
      batchCode: "NX-101",
      totalQuantity: 10,
      allocatedQuantity: 3,
      orderAssignmentId: null,
      status: "IN_PROGRESS",
      productionSteps: ["Ươm tơ", "Dệt lụa"],
      logs: [{ id: "l1", stageTitle: "Ươm tơ", description: "Xong", loggedAt: "2026-01-01T00:00:00.000Z", evidenceImageUrls: [], revision: 1 }],
    }, tools, { canCancel: true, canEditQuantity: true });

    assert.match(target.textContent, /Đã phân bổ bán lẻ: 3\/10/);
    assert.match(target.textContent, /Lô đã phân bổ cho đơn bán lẻ, không thể hủy\./);
    assert.equal(buttons.some(item => item.label === "Hủy lô" || item.label === "Hủy lô nhập sai"), false);

    const editForm = forms.find(item => item.label === "Lưu số lượng");
    assert.ok(editForm);
    assert.equal(editForm.fields.get("totalQuantity").min, "3");

    const lowValues = new FormData();
    lowValues.set("totalQuantity", "2");
    await assert.rejects(editForm.submit(lowValues), /không thấp hơn số đã phân bổ/);

    const validValues = new FormData();
    validValues.set("totalQuantity", "12");
    await editForm.submit(validValues);
    assert.deepEqual(calls.at(-1), {
      url: "/api/traceability/batches/b-alloc",
      method: "PATCH",
      body: { totalQuantity: 12 },
    });
  }

  // 2) IN_PROGRESS unallocated standalone batch: uses ConfirmModal options for cancel.
  {
    const target = new MockElement("div");
    const { tools, buttons } = makeTools();
    renderBatch(target, {
      id: "b-prog",
      batchCode: "NX-102",
      totalQuantity: 5,
      allocatedQuantity: 0,
      orderAssignmentId: null,
      status: "IN_PROGRESS",
      productionSteps: ["Ươm tơ"],
      logs: [],
    }, tools, { canCancel: true, canEditQuantity: true });

    const cancelBtn = buttons.find(item => item.label === "Hủy lô");
    assert.ok(cancelBtn);
    assert.ok(cancelBtn.options?.confirm?.title);
    await cancelBtn.action();
    assert.deepEqual(calls.at(-1), {
      url: "/api/traceability/batches/b-prog/cancel",
      method: "POST",
      body: undefined,
    });
  }

  // 3) COMPLETED unallocated standalone batch: requires reason >= 5 chars for edit & cancel.
  {
    const target = new MockElement("div");
    const { tools, forms } = makeTools();
    renderBatch(target, {
      id: "b-done",
      batchCode: "NX-103",
      totalQuantity: 8,
      allocatedQuantity: 0,
      orderAssignmentId: null,
      status: "COMPLETED",
      productionSteps: ["Ươm tơ"],
      logs: [{ id: "l1", stageTitle: "Ươm tơ", description: "Hoàn tất", loggedAt: "2026-01-01T00:00:00.000Z", evidenceImageUrls: [], revision: 1 }],
    }, tools, { canCancel: true, canEditQuantity: true });

    const editForm = forms.find(item => item.label === "Lưu số lượng");
    assert.ok(editForm.fields.has("reason"));
    // A finished lot can only shrink (#69): the field says so and a raise sends nothing.
    assert.equal(editForm.fields.get("totalQuantity").max, "8");
    assert.match(editForm.node.innerHTML, /Lô đã hoàn thành chỉ giảm được số lượng, tối đa 8\./);
    const sent = calls.length;
    const raise = new FormData();
    raise.set("totalQuantity", "9");
    raise.set("reason", "Đính chính số lượng kiểm đếm thực tế");
    await assert.rejects(editForm.submit(raise), /không tăng được số lượng/);
    assert.equal(calls.length, sent);

    const shortReason = new FormData();
    shortReason.set("totalQuantity", "7");
    shortReason.set("reason", "ngắn");
    await assert.rejects(editForm.submit(shortReason), /5 đến 500 ký tự/);

    const goodEdit = new FormData();
    goodEdit.set("totalQuantity", "7");
    goodEdit.set("reason", "Đính chính số lượng kiểm đếm thực tế");
    await editForm.submit(goodEdit);
    assert.deepEqual(calls.at(-1), {
      url: "/api/traceability/batches/b-done",
      method: "PATCH",
      body: { totalQuantity: 7, reason: "Đính chính số lượng kiểm đếm thực tế" },
    });

    const cancelForm = forms.find(item => item.label === "Hủy lô");
    assert.ok(cancelForm);
    const badCancel = new FormData();
    badCancel.set("reason", "sai");
    await assert.rejects(cancelForm.options.prepare(badCancel, new MockElement("button")), /5 đến 500 ký tự/);

    // Mock modal confirmation acceptance by overriding dialog.showModal.
    const goodCancel = new FormData();
    goodCancel.set("reason", "Hủy lô do nhập trùng dữ liệu kiểm thử");
    const origAppend = body.append.bind(body);
    body.append = node => {
      origAppend(node);
      if (node.tag === "dialog") {
        node.showModal = () => { node.open = true; };
        node.close = () => { node.open = false; };
        queueMicrotask(() => {
          const confirmBtn = node.querySelector(".button-warning");
          confirmBtn?.dispatchEvent(new Event("click"));
        });
      }
    };
    const payload = await cancelForm.options.prepare(goodCancel, new MockElement("button"));
    body.append = origAppend;
    assert.deepEqual(payload, { reason: "Hủy lô do nhập trùng dữ liệu kiểm thử" });
    await cancelForm.submit(payload);
    assert.deepEqual(calls.at(-1), {
      url: "/api/traceability/batches/b-done/cancel",
      method: "POST",
      body: { reason: "Hủy lô do nhập trùng dữ liệu kiểm thử" },
    });
  }

  // 4) Wholesale assignment batch keeps legacy inline cancel buttons unchanged.
  {
    const target = new MockElement("div");
    const { tools, forms, buttons } = makeTools();
    renderBatch(target, {
      id: "b-ws",
      batchCode: "WS-201",
      totalQuantity: 20,
      allocatedQuantity: 5,
      orderAssignmentId: "assign-1",
      status: "IN_PROGRESS",
      productionSteps: ["Ươm tơ"],
      logs: [],
    }, tools, true);

    assert.doesNotMatch(target.textContent, /Đã phân bổ bán lẻ/);
    assert.equal(forms.some(item => item.label === "Lưu số lượng"), false);
    assert.equal(buttons.some(item => item.label === "Hủy lô nhập sai"), true);
    assert.equal(buttons.some(item => item.label === "Xác nhận hủy lô"), true);
  }
});

test("completing a lot asks first and states the quantity; going back sends nothing (#69)", async t => {
  const { body } = setupDom(t);
  let answer, message;
  const append = body.append.bind(body);
  body.append = node => {
    append(node);
    node.showModal = () => { node.open = true; };
    node.close = () => { node.open = false; };
    message = node.querySelector(".confirm-dialog-message").textContent;
    queueMicrotask(() => node.querySelector(answer).dispatchEvent(new Event("click")));
  };
  for (const orderAssignmentId of [null, "assign-1"]) {
    const forms = [];
    renderBatch(new MockElement("div"), {
      id: "b", batchCode: "NX-7", totalQuantity: 4, orderAssignmentId, status: "IN_PROGRESS", productionSteps: ["Dệt lụa"],
      logs: [{ id: "l1", stageTitle: "Dệt lụa", description: "Xong", loggedAt: "2026-01-01T00:00:00.000Z", evidenceImageUrls: [], revision: 1 }],
    }, { button: () => new MockElement("button"), form: createFormFactory(forms) }, false);
    const complete = forms.find(item => item.label === "Hoàn thành lô");
    const trigger = new MockElement("button");
    answer = ".button-outline";
    // The form sends only what prepare accepts.
    assert.equal(await complete.options.prepare(new FormData(), trigger), false);
    assert.equal(message, "Số lượng 4 sẽ không tăng được sau khi hoàn thành.");
    assert.equal(document.activeElement, trigger);
    answer = ".button-warning";
    assert.equal(await complete.options.prepare(new FormData(), trigger), true);
  }
});

test("a start date later than a stage is hidden and the workshop is told to fix it (#71)", t => {
  setupDom(t);
  const render = loggedAt => {
    const target = new MockElement("div");
    renderBatch(target, {
      id: "b", batchCode: "NX-9", totalQuantity: 2, orderAssignmentId: null, status: "IN_PROGRESS",
      startedAt: "2031-12-20T00:00:00.000Z", createdAt: "2031-12-22T03:00:00.000Z", productionSteps: ["Ươm tơ", "Dệt lụa"],
      logs: [{ id: "l1", stageTitle: "Ươm tơ", description: "Xong", loggedAt, evidenceImageUrls: [], revision: 1 }],
    }, { button: () => new MockElement("button"), form: createFormFactory([]) }, false);
    return target.textContent;
  };
  // 17:00 UTC on the 19th is already the 20th in Vietnam: same day as the start.
  const consistent = render("2031-12-19T17:00:00.000Z");
  assert.match(consistent, /Bắt đầu sản xuất · 20 thg 12, 2031 · Lập lô · /);
  assert.doesNotMatch(consistent, /trước ngày bắt đầu sản xuất/);
  const contradictory = render("2031-12-19T16:59:00.000Z");
  assert.doesNotMatch(contradictory, /Bắt đầu sản xuất ·/);
  assert.match(contradictory, /Lập lô · /);
  assert.match(contradictory, /Có công đoạn ghi trước ngày bắt đầu sản xuất/);
});

test("renderBatch hides QR and public link when batch is moderated (isHidden: true)", t => {
  setupDom(t);
  const target = new MockElement("div");
  renderBatch(target, {
    id: "b-hidden",
    batchCode: "NX-HIDDEN-1",
    totalQuantity: 10,
    orderAssignmentId: null,
    status: "COMPLETED",
    isHidden: true,
    hiddenReason: "Ảnh minh chứng không hợp lệ",
    productionSteps: ["Ươm tơ"],
    logs: [],
  }, { button: () => new MockElement("button"), form: createFormFactory([]) }, false);

  assert.match(target.textContent, /Lô này đang bị Ban quản lý tạm ẩn/);
  assert.match(target.textContent, /Ảnh minh chứng không hợp lệ/);
  assert.doesNotMatch(target.textContent, /Xem nhật ký lô/);
  assert.doesNotMatch(target.textContent, /Mã QR lô/);
});

test("renderBatch offers only the appending controls on a hidden lot", t => {
  setupDom(t);
  const controls = (isHidden, status, orderAssignmentId = null) => {
    const forms = [], buttons = [];
    const target = new MockElement("div");
    renderBatch(target, {
      id: "b", batchCode: "NX-H", totalQuantity: 5, orderAssignmentId, status, isHidden,
      startedAt: "2026-12-20T00:00:00.000Z", createdAt: "2026-12-20T03:00:00.000Z", productionSteps: ["Ươm tơ", "Dệt lụa"],
      logs: [{ id: "l1", stageTitle: "Ươm tơ", description: "Xong", loggedAt: "2026-12-21T03:00:00.000Z", evidenceImageUrls: [], revision: 1 }],
    }, {
      button: label => (buttons.push(label), new MockElement("button")),
      form: createFormFactory(forms),
    }, { canCancel: true, canEditQuantity: true });
    return [...forms.map(form => form.label), ...buttons];
  };
  assert.deepEqual(controls(true, "IN_PROGRESS"), ["Ghi công đoạn Dệt lụa"]);
  assert.deepEqual(controls(true, "COMPLETED"), []);
  assert.deepEqual(controls(true, "IN_PROGRESS", "assignment"), ["Ghi công đoạn Dệt lụa"]);
  assert.ok(controls(false, "IN_PROGRESS").includes("Lưu công đoạn"));
  assert.ok(controls(false, "IN_PROGRESS").includes("Hủy lô"));
  assert.ok(controls(false, "COMPLETED").includes("Lưu số lượng"));
});

test("renderBatch hides edit, log, and complete controls when readOnly is true (suspended workshop)", t => {
  setupDom(t);
  const forms = [];
  const target = new MockElement("div");
  renderBatch(target, {
    id: "b-suspended",
    batchCode: "NX-SUSP-1",
    totalQuantity: 5,
    orderAssignmentId: null,
    status: "IN_PROGRESS",
    startedAt: "2026-12-20T00:00:00.000Z",
    createdAt: "2026-12-20T03:00:00.000Z",
    productionSteps: ["Ươm tơ"],
    logs: [],
  }, { button: () => new MockElement("button"), form: createFormFactory(forms) }, {
    canCancel: false,
    canEditQuantity: false,
    readOnly: true,
  });

  assert.match(target.textContent, /Xưởng đang tạm đình chỉ/);
  assert.equal(forms.length, 0);
});

test("the wholesale journal shows each entry date and says when it was entered afterwards (#71)", t => {
  const { doc } = setupDom(t);
  // The mock does not parse stage.innerHTML, so give each stage something to fill in.
  const create = doc.createElement;
  doc.createElement = tag => {
    const node = create(tag);
    if (tag === "details") node.querySelector = () => create("span");
    return node;
  };
  const render = createdAt => {
    const target = new MockElement("div");
    renderTimeline(target, {
      batchCode: "WS-1", status: "COMPLETED", productionSteps: ["Dệt lụa"],
      product: { name: "Khăn", artisan: { workshopName: "Xưởng" } },
      logs: [{ stageTitle: "Dệt lụa", description: "x", stepOrder: 1, loggedAt: "2031-12-20T03:00:00.000Z", createdAt, evidenceImageUrls: [] }],
    });
    return target.textContent;
  };
  assert.match(render("2031-12-20T09:00:00.000Z"), /Ghi vào nhật ký ngày/);
  assert.doesNotMatch(render("2031-12-20T09:00:00.000Z"), /khai bổ sung/);
  assert.match(render("2031-12-22T09:00:00.000Z"), /công đoạn được khai bổ sung sau ngày làm/);
  assert.match(render("2031-12-22T09:00:00.000Z"), /Ghi vào nhật ký ngày .* · khai bổ sung sau ngày làm/);
});

test("journal page hides empty toolbar/error containers and renders quick chips only with real lots", async t => {
  setupDom(t);

  // Case 1: Empty recent lots + Guest -> neutral placeholder, zero chips, hidden toolbar & error.
  {
    t.mock.method(globalThis, "fetch", async url => {
      assert.equal(url, "/api/traceability/public/recent");
      return Response.json({ data: [] });
    });
    const dom = makeJournalContainer();
    mountWholesale(dom.container, {
      profile: null,
      resolveProfile: async () => null,
      requireSignIn() {},
      onChange() {},
    }, { journal: true });
    await flush();

    assert.equal(dom.lookupInput.placeholder, "Nhập mã lô trên sản phẩm");
    assert.equal(dom.container.querySelector(".lot-quick-chips"), null);
    assert.equal(dom.toolbar.hidden, true);
    assert.equal(dom.errorSlot.hidden, true);
    assert.equal(dom.journalOrderLinks.hidden, true);
  }

  // Case 2: Real recent lots + Artisan -> chips rendered, placeholder updated, hidden toolbar & error.
  {
    t.mock.method(globalThis, "fetch", async () => Response.json({
      data: [
        { batchCode: "LO-2026-01", status: "COMPLETED", product: { name: "Khăn lụa hoa sen" }, logCount: 5 },
        { batchCode: "LO-2026-02", status: "IN_PROGRESS", product: { name: "Áo dài tơ tằm" }, logCount: 2 },
      ],
    }));
    const dom = makeJournalContainer();
    mountWholesale(dom.container, {
      profile: { role: "ARTISAN" },
      resolveProfile: async () => ({ role: "ARTISAN" }),
      onChange() {},
    }, { journal: true });
    await flush();

    assert.equal(dom.lookupInput.placeholder, "Ví dụ LO-2026-01");
    const chips = dom.container.querySelector(".lot-quick-chips");
    assert.ok(chips);
    const links = chips.querySelectorAll(".lot-chip");
    assert.equal(links.length, 2);
    assert.equal(links[0].href, "/trace/batch/LO-2026-01");
    assert.equal(links[0].textContent, "LO-2026-01 · Khăn lụa hoa sen");
    assert.equal(links[1].href, "/trace/batch/LO-2026-02");
    assert.equal(dom.refreshBtn.hidden, true);
    assert.equal(dom.statusEl.textContent, "");
    assert.equal(dom.toolbar.hidden, true);
    assert.equal(dom.errorSlot.hidden, true);
    assert.equal(dom.journalOrderLinks.hidden, true);
  }

  // Case 3: Network error fallback + Admin -> silent fallback for public chips, mounts Admin batch console toolbar.
  {
    t.mock.method(globalThis, "fetch", async () => {
      throw new TypeError("Offline");
    });
    const dom = makeJournalContainer();
    mountWholesale(dom.container, {
      profile: { role: "ADMIN" },
      resolveProfile: async () => ({ role: "ADMIN" }),
      onChange() {},
    }, { journal: true });
    await flush();

    assert.equal(dom.lookupInput.placeholder, "Nhập mã lô trên sản phẩm");
    assert.equal(dom.container.querySelector(".lot-quick-chips"), null);
    assert.equal(dom.toolbar.hidden, false);
    assert.equal(dom.errorSlot.hidden, true);
    assert.equal(dom.journalOrderLinks.hidden, true);
  }

  // Case 4: Buyer with openRetailHistory keeps data-retail-history visible.
  {
    t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
    const dom = makeJournalContainer();
    let opened = false;
    mountWholesale(dom.container, {
      profile: { role: "BUYER" },
      resolveProfile: async () => ({ role: "BUYER" }),
      onChange() {},
    }, { journal: true, openRetailHistory: () => { opened = true; } });
    await flush();

    assert.equal(dom.retailHistory.hidden, false);
    assert.equal(dom.journalOrderLinks.hidden, false);
    dom.retailHistory.dispatchEvent(new Event("click"));
    assert.equal(opened, true);
  }
});

test("journal page handles ?lo= query parameter with safe validation and navigation", async t => {
  setupDom(t);

  // Case 1: Valid lot code -> fills input and navigates to /trace/batch/<code >.
  {
    const navigated = [];
    const fetches = [];
    t.mock.method(globalThis, "fetch", async url => {
      fetches.push(url);
      return Response.json({ data: [] });
    });
    const dom = makeJournalContainer();
    mountWholesale(dom.container, {
      profile: null,
      resolveProfile: async () => null,
      requireSignIn() {},
      onChange() {},
    }, {
      journal: true,
      query: new URLSearchParams("lo=LO-2026-01"),
      navigate: url => navigated.push(url),
    });
    await flush();

    assert.equal(dom.lookupInput.value, "LO-2026-01");
    assert.deepEqual(navigated, ["/trace/batch/LO-2026-01"]);
    assert.equal(dom.lookupForm.querySelector(".field-error"), null);
    assert.deepEqual(fetches, []);
  }

  // Case 2: Invalid lot code -> fills input, does not navigate, displays Vietnamese validation error.
  {
    const navigated = [];
    t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
    const dom = makeJournalContainer();
    mountWholesale(dom.container, {
      profile: null,
      resolveProfile: async () => null,
      requireSignIn() {},
      onChange() {},
    }, {
      journal: true,
      query: new URLSearchParams("lo=<bad!>"),
      navigate: url => navigated.push(url),
    });
    await flush();

    assert.equal(dom.lookupInput.value, "<bad!>");
    assert.deepEqual(navigated, []);
    const errorNote = dom.lookupForm.querySelector(".field-error");
    assert.ok(errorNote);
    assert.equal(errorNote.getAttribute("role"), "alert");
    assert.match(errorNote.textContent, /Mã lô tối đa 50 ký tự/);
    assert.equal(dom.lookupInput.getAttribute("aria-invalid"), "true");
    assert.equal(dom.lookupInput.placeholder, "Nhập mã lô trên sản phẩm");
    assert.equal(dom.container.querySelector(".lot-quick-chips"), null);
  }
});
