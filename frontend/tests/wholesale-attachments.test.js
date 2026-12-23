import assert from "node:assert/strict";
import test from "node:test";
import { setToken } from "../src/api/http.js";

const image = "/api/media/wholesale/12345678-abcd-4321-9876-123456789abc.webp";
const legacy = "/api/media/wholesale/legacy/12345678-abcd-4321-9876-123456789abc.webp";

test("draft attachment updates use the saved revision and accept a 204 response", async t => {
  setToken("buyer");
  t.after(() => setToken(null));
  const calls = [];
  t.mock.method(globalThis, "fetch", async (path, options) => {
    const body = JSON.parse(options.body);
    calls.push([options.method, path, body]);
    if (calls.length === 1) {
      return Response.json({ error: { message: "Lưu ảnh thất bại." } }, { status: 500 });
    }
    return new Response(null, { status: 204 });
  });
  const { saveDraftAttachments } = await import("../src/pages/wholesale/images.js");
  await assert.rejects(saveDraftAttachments("quote-id", 7, [image]), /Lưu ảnh thất bại/);
  await saveDraftAttachments("quote-id", 7, []);
  assert.deepEqual(calls, [
    ["PATCH", "/api/wholesale/quotes/quote-id/attachments", { attachmentUrls: [image], expectedVersion: 7 }],
    ["PATCH", "/api/wholesale/quotes/quote-id/attachments", { attachmentUrls: [], expectedVersion: 7 }],
  ]);
});

test("retry reconciles a lost PATCH response only if version and ordered images match", async t => {
  setToken("buyer");
  t.after(() => setToken(null));
  const current = { status: "DRAFT", revision: 8, attachmentUrls: [legacy, image] };
  t.mock.method(globalThis, "fetch", async (_path, options) => options.method === "PATCH"
    ? Response.json({ error: { code: "DRAFT_CHANGED", message: "Conflict" } }, { status: 409 })
    : Response.json({ data: current }));
  const { saveDraftAttachments } = await import("../src/pages/wholesale/images.js");
  await saveDraftAttachments("quote-id", 7, [legacy, image]);
  await assert.rejects(saveDraftAttachments("quote-id", 7, [image, legacy]), { code: "DRAFT_CHANGED" });
  await assert.rejects(saveDraftAttachments("quote-id", 6, [legacy, image]), { code: "DRAFT_CHANGED" });
});

class Element extends EventTarget {
  children = [];
  dataset = {};
  hidden = false;
  constructor(tag) { super(); this.tag = tag; }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children = children; }
  removeAttribute(name) { delete this[name]; }
  setAttribute(name, value) { this[name] = value; }
  get childElementCount() { return this.children.length; }
}

const descendants = node => node instanceof Element ? [node, ...node.children.flatMap(descendants)] : [];

function documentFixture(t) {
  globalThis.document = { createElement: tag => new Element(tag), createTextNode: value => value };
  t.after(() => { delete globalThis.document; });
}

test("private galleries fetch with bearer, show public links directly and revoke private previews", async t => {
  documentFixture(t);
  setToken("buyer");
  t.after(() => setToken(null));
  const calls = [];
  const revoked = [];
  t.mock.method(URL, "createObjectURL", () => "blob:preview");
  t.mock.method(URL, "revokeObjectURL", url => revoked.push(url));
  t.mock.method(globalThis, "fetch", async (path, options) => {
    calls.push(path);
    assert.equal(options.headers.Authorization, "Bearer buyer");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    return new Response("image", { headers: { "Content-Type": "image/webp" } });
  });
  const { imageGallery } = await import("../src/pages/wholesale/images.js");
  const controller = new AbortController();
  const external = "https://example.com/sample.webp";
  globalThis.location = { origin: "https://vcraft.example" };
  t.after(() => { delete globalThis.location; });
  const gallery = imageGallery([image, legacy, external, globalThis.location.origin + image],
    "Ảnh yêu cầu", "Chỉ người tạo bản nháp", controller.signal);
  const links = () => descendants(gallery).filter(node => node.tag === "a").map(node => node.href);
  assert.deepEqual(links().filter(Boolean), [external]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [image, legacy]);
  assert.deepEqual(links(), ["blob:preview", "blob:preview", external]);
  setToken(null);
  assert.deepEqual(revoked, ["blob:preview", "blob:preview"]);
  assert.deepEqual(links().filter(Boolean), [external]);
  controller.abort();
  assert.equal(revoked.length, 2);
});

test("private preview retry ignores a response that arrives after navigation", async t => {
  documentFixture(t);
  setToken("buyer");
  t.after(() => setToken(null));
  const response = Promise.withResolvers();
  let attempt = 0;
  const create = t.mock.method(URL, "createObjectURL", () => "blob:late");
  t.mock.method(globalThis, "fetch", () => ++attempt === 1
    ? Promise.resolve(new Response("error page", { headers: { "Content-Type": "text/html" } }))
    : response.promise);
  const { imageGallery } = await import("../src/pages/wholesale/images.js");
  const controller = new AbortController();
  const gallery = imageGallery([image], "Ảnh yêu cầu", "Chỉ người tạo bản nháp", controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  const retry = descendants(gallery).find(node => node.tag === "button");
  assert.equal(retry.hidden, false);
  retry.dispatchEvent(new Event("click"));
  assert.equal(attempt, 2);
  controller.abort();
  response.resolve(new Response("image", { headers: { "Content-Type": "image/webp" } }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(create.mock.callCount(), 0);
  assert.ok(descendants(gallery).every(node => !node.href && !node.src));
});

test("a draft retains the saved gallery and blocks both send actions until the attachment change is saved", async t => {
  documentFixture(t);
  setToken("buyer");
  t.after(() => setToken(null));
  const { buyerQuoteView } = await import("../src/pages/wholesale/buyer.js");
  const oldImage = "https://example.com/old.webp";
  const newImage = "https://example.com/new.webp";
  const quote = { id: "quote-id", status: "DRAFT", revision: 7, deadline: "2099-01-01",
    title: "Khăn lụa", specifications: "Màu xanh", targetQuantity: 8,
    recipients: [], bids: [], assignments: [], attachmentUrls: [oldImage] };
  const calls = [];
  let fail = true;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (options.method === "GET") return Response.json({ data: quote });
    calls.push([path, JSON.parse(options.body)]);
    if (options.method === "PATCH" && fail) {
      return Response.json({ error: { message: "Lưu ảnh thất bại." } }, { status: 500 });
    }
    return new Response(null, { status: 204 });
  });
  const element = globalThis.document.createElement;
  globalThis.document.createElement = tag => {
    const node = element(tag);
    node.classList = { add() {} };
    node.querySelector = selector => node.children.find(child => child.tag === selector.replace(":scope > ", ""));
    return node;
  };
  const root = new Element("main");
  const files = new Element("input");
  files.name = "attachments";
  files.files = [];
  const external = new Element("input");
  external.name = "attachmentUrl";
  const slot = new Element("div");
  let submit;
  const actions = [];
  await buyerQuoteView(root, {
    quoteId: quote.id, signal: new AbortController().signal,
    button(label, action) {
      const button = new Element("button");
      if (label !== "Hủy yêu cầu") actions.push({ button, action });
      return button;
    },
    form(_markup, _label, callback) {
      submit = callback;
      const node = new Element("form");
      node.elements = { namedItem: name => name === "attachments" ? files : external };
      node.querySelector = () => slot;
      return node;
    },
    expand(_panel, options) {
      if (options.key === "attachments-quote-id") options.mount(new Element("details"));
    },
  });
  const values = new FormData();
  values.set("attachmentUrl", newImage);
  external.value = newImage;
  external.dispatchEvent(new Event("input"));
  assert.ok(actions.every(({ button }) => button.disabled));
  for (const { action } of actions) assert.equal(action(), false);
  assert.deepEqual(calls, []);
  const previews = () => descendants(root).filter(node => node.tag === "img").map(node => node.src);
  await assert.rejects(submit(values), /Lưu ảnh thất bại/);
  assert.deepEqual(previews(), [oldImage]);
  assert.equal(external.value, newImage);
  assert.ok(actions.every(({ button }) => button.disabled));
  fail = false;
  await submit(values);
  assert.deepEqual(previews(), [oldImage, newImage]);
  assert.equal(external.value, "");
  assert.ok(actions.every(({ button }) => !button.disabled));
  for (const { action } of actions) await action();
  assert.deepEqual(calls.slice(-2), [
    ["/api/wholesale/quotes/quote-id/send", { expectedVersion: 8 }],
    ["/api/wholesale/quotes/quote-id/request-dispatch", { expectedVersion: 8 }],
  ]);
});

test("sample selection can remove individual images, enforce the shared limit and clear all", async t => {
  documentFixture(t);
  const { mountImageSelection } = await import("../src/pages/wholesale/images.js");
  const field = new Element("input");
  field.name = "sampleImages";
  field.files = [];
  const slot = new Element("div");
  const selection = mountImageSelection(slot, field, { urls: [image, legacy] });
  const buttons = () => descendants(slot).filter(node => node.tag === "button");
  buttons()[0].dispatchEvent(new Event("click"));
  assert.deepEqual(await selection.collect(new FormData()), [legacy]);
  const incoming = new FormData();
  for (let i = 0; i < 4; i++) incoming.append("sampleImages", new File(["image"], i + ".png"));
  await assert.rejects(selection.collect(incoming), error => error.fields[0].name === "sampleImages");
  setToken("artisan");
  t.after(() => setToken(null));
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: { urls: [image] } }));
  const newFiles = new FormData();
  newFiles.append("sampleImages", new File([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], "new.png"));
  assert.deepEqual(await selection.collect(newFiles), [legacy, image]);
  buttons()[1].dispatchEvent(new Event("click"));
  assert.deepEqual(await selection.collect(new FormData()), []);
  const old = Array.from({ length: 6 }, (_, i) => "https://example.test/" + i);
  selection.reset(old);
  assert.deepEqual(await selection.collect(new FormData()), old);
  buttons()[0].dispatchEvent(new Event("click"));
  assert.deepEqual(await selection.collect(new FormData()), old.slice(1));
  await assert.rejects(selection.collect(newFiles), error => error.fields[0].name === "sampleImages");
});
