import assert from "node:assert/strict";
import test from "node:test";
import { setToken } from "../src/api/http.js";
import {
  buildNewsPayload,
  formatDateTimeLocal,
  mountNews,
  newsSavedMessage,
} from "../src/pages/news.page.js";

test("formatDateTimeLocal formats valid timestamps and clears empty/invalid inputs", () => {
  assert.equal(formatDateTimeLocal(null), "");
  assert.equal(formatDateTimeLocal(undefined), "");
  assert.equal(formatDateTimeLocal(""), "");
  assert.equal(formatDateTimeLocal("not-a-date"), "");

  const iso = "2026-11-15T08:30:45.678Z";
  const expectedDate = new Date(Date.parse(iso));
  expectedDate.setMinutes(expectedDate.getMinutes() - expectedDate.getTimezoneOffset());
  assert.equal(formatDateTimeLocal(iso), expectedDate.toISOString().slice(0, 16));
});

test("buildNewsPayload handles draft vs publish vs preserving publishedAt on edit", () => {
  const fixedNow = new Date("2026-12-24T03:00:00.123Z");
  const baseValues = {
    title: "  Thông báo lễ hội Nha Xá  ",
    slug: "",
    category: "FESTIVAL_EVENT",
    content: "  Nội dung chi tiết sự kiện  ",
    thumbnailUrl: "  /uploads/banner.webp  ",
    isPinned: true,
    publishedAt: "",
  };

  // 1) Creating a draft always sends publishedAt: null even if a date was entered.
  const newDraft = buildNewsPayload({
    values: { ...baseValues, publishedAt: "2027-01-15T09:00" },
    mode: "draft",
    now: () => fixedNow,
  });
  assert.deepEqual(newDraft.fieldErrors, []);
  assert.equal(newDraft.body.publishedAt, null);
  assert.equal(newDraft.body.title, "Thông báo lễ hội Nha Xá");
  assert.equal(newDraft.body.slug, "thong-bao-le-hoi-nha-xa");
  assert.equal(newDraft.body.thumbnailUrl, "/uploads/banner.webp");
  assert.equal(newDraft.body.isPinned, true);
  assert.equal(Object.hasOwn(newDraft.body, "expectedVersion"), false);

  // 2) Creating and publishing with empty date defaults to current ISO timestamp (never null).
  const publishNow = buildNewsPayload({
    values: baseValues,
    mode: "publish",
    now: () => fixedNow,
  });
  assert.deepEqual(publishNow.fieldErrors, []);
  assert.equal(publishNow.body.publishedAt, fixedNow.toISOString());

  // 3) Creating and publishing with selected schedule uses that datetime.
  const scheduleInput = "2027-02-01T10:30";
  const scheduled = buildNewsPayload({
    values: { ...baseValues, publishedAt: scheduleInput },
    mode: "publish",
    now: () => fixedNow,
  });
  assert.deepEqual(scheduled.fieldErrors, []);
  assert.equal(scheduled.body.publishedAt, new Date(scheduleInput).toISOString());

  // 4) Publishing an existing draft with empty date publishes immediately.
  const draftEditing = { id: "n-draft", revision: 2, slug: "bai-nhap", publishedAt: null };
  const publishDraft = buildNewsPayload({
    values: baseValues,
    mode: "publish",
    editing: draftEditing,
    initialPublishedAt: "",
    now: () => fixedNow,
  });
  assert.deepEqual(publishDraft.fieldErrors, []);
  assert.equal(publishDraft.body.expectedVersion, 2);
  assert.equal(publishDraft.body.publishedAt, fixedNow.toISOString());

  // 5) Editing a published article WITHOUT changing datetime-local omits publishedAt (preserves exact seconds/ms).
  const publishedIso = "2026-11-15T08:30:45.678Z";
  const initialLocal = formatDateTimeLocal(publishedIso);
  const publishedEditing = { id: "n-pub", revision: 4, slug: "bai-da-dang", publishedAt: publishedIso };
  const editUnchangedDate = buildNewsPayload({
    values: { ...baseValues, publishedAt: initialLocal },
    mode: "publish",
    editing: publishedEditing,
    initialPublishedAt: initialLocal,
    now: () => fixedNow,
  });
  assert.deepEqual(editUnchangedDate.fieldErrors, []);
  assert.equal(editUnchangedDate.body.expectedVersion, 4);
  assert.equal(Object.hasOwn(editUnchangedDate.body, "publishedAt"), false);

  // 6) Editing a published article WITH a changed datetime-local sends the new ISO timestamp.
  const newSchedule = "2026-12-30T14:15";
  const editChangedDate = buildNewsPayload({
    values: { ...baseValues, publishedAt: newSchedule },
    mode: "publish",
    editing: publishedEditing,
    initialPublishedAt: initialLocal,
    now: () => fixedNow,
  });
  assert.deepEqual(editChangedDate.fieldErrors, []);
  assert.equal(editChangedDate.body.publishedAt, new Date(newSchedule).toISOString());

  // 7) Clicking "Lưu nháp" on an already-published article sends publishedAt: null.
  const revertToDraft = buildNewsPayload({
    values: { ...baseValues, publishedAt: initialLocal },
    mode: "draft",
    editing: publishedEditing,
    initialPublishedAt: initialLocal,
    now: () => fixedNow,
  });
  assert.deepEqual(revertToDraft.fieldErrors, []);
  assert.equal(revertToDraft.body.publishedAt, null);

  // 8) Clearing date while clicking "Đăng bài" on a published article never accidentally drafts it.
  const clearedDatePublish = buildNewsPayload({
    values: { ...baseValues, publishedAt: "" },
    mode: "publish",
    editing: publishedEditing,
    initialPublishedAt: initialLocal,
    now: () => fixedNow,
  });
  assert.deepEqual(clearedDatePublish.fieldErrors, []);
  assert.equal(clearedDatePublish.body.publishedAt, fixedNow.toISOString());

  // 9) Blank title/content and invalid datetime report Vietnamese field errors.
  const invalid = buildNewsPayload({
    values: { ...baseValues, title: "   ", content: "", publishedAt: "invalid-date" },
    mode: "publish",
    now: () => fixedNow,
  });
  assert.deepEqual(
    invalid.fieldErrors.map(item => item.name),
    ["title", "content", "publishedAt"],
  );
});

test("newsSavedMessage distinguishes draft, new publish, and published article update", () => {
  assert.equal(newsSavedMessage({ mode: "draft" }), "Đã lưu bản nháp.");
  assert.equal(newsSavedMessage({ mode: "draft", editing: { publishedAt: null } }), "Đã lưu bản nháp.");
  assert.equal(newsSavedMessage({ mode: "draft", editing: { publishedAt: "2026-11-15T08:30:45.678Z" } }), "Đã lưu bản nháp.");
  assert.equal(newsSavedMessage({ mode: "publish" }), "Đã đăng bài viết.");
  assert.equal(newsSavedMessage({ mode: "publish", editing: { publishedAt: null } }), "Đã đăng bài viết.");
  assert.equal(newsSavedMessage({ mode: "publish", editing: { publishedAt: "2026-11-15T08:30:45.678Z" } }), "Đã cập nhật bài viết.");
});

// Lightweight DOM mock matching phase4 test style to verify mountNews wiring and submit-guard.
class MockElement extends EventTarget {
  children = [];
  dataset = {};
  attrs = {};
  className = "";
  hidden = false;
  disabled = false;
  checked = false;
  open = false;
  inert = false;
  value = "";
  textContentValue = "";
  isConnected = true;
  parent = null;

  constructor(tag = "div") {
    super();
    this.tag = tag.toLowerCase();
    this.classList = {
      add: (...names) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const name of names) if (name) set.add(name);
        this.className = [...set].join(" ");
      },
      remove: (...names) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const name of names) set.delete(name);
        this.className = [...set].join(" ");
      },
      contains: name => this.className.split(/\s+/).filter(Boolean).includes(name),
    };
  }

  get childNodes() { return this.children.length ? [...this.children] : (this.textContentValue ? [this.textContentValue] : []); }
  get childElementCount() { return this.children.filter(child => typeof child !== "string").length; }
  get textContent() {
    return this.textContentValue + this.children.map(child => (typeof child === "string" ? child : child.textContent ?? "")).join("");
  }
  set textContent(value) {
    this.textContentValue = String(value ?? "");
    this.children = [];
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node && typeof node === "object") node.parent = this;
      this.children.push(node);
    }
  }
  prepend(...nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (node && typeof node === "object") node.parent = this;
      this.children.unshift(node);
    }
  }
  after(...nodes) {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index < 0) return;
    for (const node of nodes) if (node && typeof node === "object") node.parent = this.parent;
    this.parent.children.splice(index + 1, 0, ...nodes);
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.textContentValue = "";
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
    if (name === "type") this.type = String(value);
    if (name.startsWith("data-")) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[key] = String(value);
    }
  }
  getAttribute(name) {
    if (name === "class") return this.className || null;
    if (name === "type") return this.type ?? this.attrs.type ?? null;
    return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null;
  }
  removeAttribute(name) {
    delete this.attrs[name];
    if (name === "hidden") this.hidden = false;
  }
  setCustomValidity() {}
  focus() {
    if (globalThis.document) globalThis.document.activeElement = this;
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
    for (const idMatch of selector.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
      if (this.id !== idMatch[1]) return false;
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
}

function flush() {
  return new Promise(resolve => setTimeout(resolve, 20));
}

function setupNewsDom(t) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLoc = globalThis.location;
  const prevHist = globalThis.history;
  const prevFormData = globalThis.FormData;
  const prevCSS = globalThis.CSS;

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

  class MockFormData {
    constructor(form) {
      this.entries = [];
      for (const field of form.fields?.values() ?? []) {
        if (field.type === "checkbox") {
          if (field.checked) this.entries.push([field.name, "on"]);
        } else if (field.type === "file") {
          this.entries.push([field.name, field.files?.[0] ?? ""]);
        } else {
          this.entries.push([field.name, field.value ?? ""]);
        }
      }
    }
    [Symbol.iterator]() { return this.entries[Symbol.iterator](); }
  }

  globalThis.document = doc;
  globalThis.window = windowTarget;
  globalThis.location = { href: "http://localhost/tin-tuc", search: "", pathname: "/tin-tuc" };
  globalThis.history = { state: null, replaceState() {} };
  globalThis.FormData = MockFormData;
  globalThis.CSS = { escape: value => String(value) };

  t.after(() => {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.location = prevLoc;
    globalThis.history = prevHist;
    globalThis.FormData = prevFormData;
    globalThis.CSS = prevCSS;
  });

  const section = new MockElement("section");
  const search = new MockElement("input");
  search.id = "news-search";
  const stateFilterLabel = new MockElement("label");
  const stateFilter = new MockElement("select");
  stateFilter.setAttribute("data-news-state", "");
  stateFilter.value = "ALL";
  stateFilterLabel.hidden = true;
  stateFilterLabel.append(stateFilter);
  const clear = new MockElement("button");
  clear.setAttribute("data-clear-filters", "");
  clear.hidden = true;
  const categoryTabs = new MockElement("div");
  categoryTabs.className = "news-filter-tabs";

  const editor = new MockElement("details");
  editor.className = "news-editor";
  editor.hidden = true;
  const summary = new MockElement("summary");
  summary.textContent = "Quản lý tin";
  const form = new MockElement("form");
  const fields = new Map();
  for (const [name, type] of [
    ["title", "text"],
    ["slug", "text"],
    ["category", "select"],
    ["content", "textarea"],
    ["thumbnailUrl", "text"],
    ["thumbnailFile", "file"],
    ["publishedAt", "datetime-local"],
    ["isPinned", "checkbox"],
  ]) {
    const field = new MockElement(type === "select" ? "select" : type === "textarea" ? "textarea" : "input");
    field.name = name;
    field.type = type;
    field.form = form;
    field.files = [];
    if (name === "category") field.value = "FESTIVAL_EVENT";
    fields.set(name, field);
    form.append(field);
  }
  form.fields = fields;
  form.elements = {
    namedItem: name => fields.get(name) ?? null,
    [Symbol.iterator]: () => fields.values(),
  };

  const formStatus = new MockElement("p");
  formStatus.setAttribute("data-form-status", "");
  const publishBtn = new MockElement("button");
  publishBtn.setAttribute("type", "submit");
  publishBtn.setAttribute("data-mode", "publish");
  publishBtn.textContent = "Đăng bài";
  const draftBtn = new MockElement("button");
  draftBtn.setAttribute("type", "submit");
  draftBtn.setAttribute("data-mode", "draft");
  draftBtn.textContent = "Lưu nháp";
  form.append(formStatus, publishBtn, draftBtn);
  editor.append(summary, form);

  const listStatus = new MockElement("p");
  listStatus.setAttribute("data-list-status", "");
  const explore = new MockElement("nav");
  explore.className = "news-explore";
  explore.hidden = true;
  const list = new MockElement("div");
  list.className = "trade-content";
  const more = new MockElement("button");
  more.setAttribute("data-more", "");
  more.hidden = true;

  Object.defineProperty(section, "innerHTML", {
    get() { return this._html ?? ""; },
    set(html) {
      this._html = html;
      assert.match(html, /data-mode="publish"[^>]*>Đăng bài</);
      assert.match(html, /data-mode="draft"[^>]*>Lưu nháp</);
      assert.doesNotMatch(html, /style\s*=/i);
      assert.doesNotMatch(html, /<script/i);
      section.replaceChildren(search, stateFilterLabel, clear, categoryTabs, editor, listStatus, explore, list, more);
    },
  });

  return { section, editor, form, fields, formStatus, publishBtn, draftBtn, listStatus, list };
}

test("mountNews wires Lưu nháp / Đăng bài buttons, preserves publishedAt on edit, and guards double submit", async t => {
  const dom = setupNewsDom(t);
  setToken("admin-token");
  t.after(() => setToken(null));

  const publishedIso = "2026-11-15T08:30:45.678Z";
  let articles = [
    {
      id: "news-1",
      slug: "bai-da-dang",
      title: "Bài đã đăng ban đầu",
      category: "FESTIVAL_EVENT",
      content: "Nội dung cũ",
      thumbnailUrl: null,
      isPinned: false,
      publishedAt: publishedIso,
      revision: 3,
    },
  ];
  const writes = [];
  let releaseWrite;

  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const method = options.method ?? "GET";
    if (method === "GET" && String(url).startsWith("/api/news/admin/list")) {
      return Response.json({ data: articles, pagination: { page: 1, limit: 24, hasNext: false } });
    }
    const body = options.body ? JSON.parse(options.body) : undefined;
    writes.push({ url: String(url), method, body });
    if (releaseWrite) await releaseWrite;
    if (method === "POST") {
      return Response.json({ data: { ...body, id: "news-new", revision: 0 } }, { status: 201 });
    }
    return Response.json({ data: { ...body, id: "news-1", revision: 4 } });
  });

  mountNews(dom.section, {
    profile: { role: "ADMIN" },
    resolveProfile: async () => ({ role: "ADMIN" }),
    onChange() {},
  });
  await flush();

  // 1) Click "Lưu nháp" on new article -> sends publishedAt: null and guards concurrent submit.
  dom.fields.get("title").value = "Tin nháp mới";
  dom.fields.get("slug").value = "tin-nhap-moi";
  dom.fields.get("content").value = "Nội dung nháp";
  dom.fields.get("publishedAt").value = "2027-01-20T09:00";

  const gate = Promise.withResolvers();
  releaseWrite = gate.promise;
  const submitDraft = new Event("submit", { cancelable: true });
  submitDraft.submitter = dom.draftBtn;
  dom.form.dispatchEvent(submitDraft);

  // While pending, both submit buttons are disabled and a second submit is ignored.
  assert.equal(dom.draftBtn.disabled, true);
  assert.equal(dom.publishBtn.disabled, true);
  const duplicatePublish = new Event("submit", { cancelable: true });
  duplicatePublish.submitter = dom.publishBtn;
  dom.form.dispatchEvent(duplicatePublish);

  gate.resolve();
  releaseWrite = undefined;
  await flush();

  assert.equal(writes.length, 1);
  assert.equal(writes[0].method, "POST");
  assert.equal(writes[0].body.publishedAt, null);
  assert.equal(dom.listStatus.textContent, "Đã lưu bản nháp.");
  assert.equal(dom.draftBtn.disabled, false);
  assert.equal(dom.publishBtn.disabled, false);

  // 2) Click "Đăng bài" with empty date -> sends non-null ISO timestamp and shows publish message.
  dom.fields.get("title").value = "Tin đăng ngay";
  dom.fields.get("slug").value = "tin-dang-ngay";
  dom.fields.get("content").value = "Nội dung đăng";
  dom.fields.get("publishedAt").value = "";
  const submitPublish = new Event("submit", { cancelable: true });
  submitPublish.submitter = dom.publishBtn;
  dom.form.dispatchEvent(submitPublish);
  await flush();

  assert.equal(writes.length, 2);
  assert.equal(writes[1].method, "POST");
  assert.ok(typeof writes[1].body.publishedAt === "string" && !Number.isNaN(Date.parse(writes[1].body.publishedAt)));
  assert.equal(dom.listStatus.textContent, "Đã đăng bài viết.");

  // 3) Edit existing published article without touching date -> omits publishedAt & shows update message.
  const editBtn = dom.list.querySelectorAll("button").find(btn => btn.textContent === "Sửa bài");
  assert.ok(editBtn);
  editBtn.dispatchEvent(new Event("click"));
  assert.equal(dom.publishBtn.textContent, "Cập nhật bài viết");
  assert.equal(dom.draftBtn.textContent, "Lưu nháp");
  assert.equal(dom.fields.get("publishedAt").value, formatDateTimeLocal(publishedIso));

  dom.fields.get("title").value = "Bài đã cập nhật tiêu đề";
  const submitUpdate = new Event("submit", { cancelable: true });
  submitUpdate.submitter = dom.publishBtn;
  dom.form.dispatchEvent(submitUpdate);
  await flush();

  assert.equal(writes.length, 3);
  assert.equal(writes[2].method, "PUT");
  assert.equal(writes[2].url, "/api/news/news-1");
  assert.equal(writes[2].body.expectedVersion, 3);
  assert.equal(Object.hasOwn(writes[2].body, "publishedAt"), false);
  assert.equal(dom.listStatus.textContent, "Đã cập nhật bài viết.");
  assert.equal(dom.publishBtn.textContent, "Đăng bài");

  // 4) Edit existing published article and click "Lưu nháp" -> sends publishedAt: null.
  editBtn.dispatchEvent(new Event("click"));
  const revertDraft = new Event("submit", { cancelable: true });
  revertDraft.submitter = dom.draftBtn;
  dom.form.dispatchEvent(revertDraft);
  await flush();

  assert.equal(writes.length, 4);
  assert.equal(writes[3].method, "PUT");
  assert.equal(writes[3].body.publishedAt, null);
  assert.equal(dom.listStatus.textContent, "Đã lưu bản nháp.");
});
