import assert from "node:assert/strict";
import test from "node:test";
import { createToastStack } from "../src/components/toast.js";

function mockDocument() {
  const document = {};
  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this.opened = false;
      this.showCount = 0;
      this.hideCount = 0;
    }
    get lastElementChild() { return this.children.at(-1); }
    get isConnected() { return this === document.body || Boolean(this.parentNode?.isConnected); }
    set innerHTML(_value) { throw new Error("Toast text must not be parsed as HTML"); }
    setAttribute(name, value) { this.attributes[name] = value; }
    append(...nodes) {
      for (const node of nodes) {
        node.remove();
        node.parentNode = this;
        this.children.push(node);
      }
    }
    remove() {
      if (!this.parentNode) return;
      if (this.contains(document.activeElement)) document.activeElement = document.body;
      this.parentNode.children = this.parentNode.children.filter(child => child !== this);
      this.parentNode = null;
    }
    contains(target) {
      for (let node = target; node; node = node.parentNode) if (node === this) return true;
      return false;
    }
    focus() { document.activeElement = this; }
    matches(selector) { return selector === ":popover-open" && this.opened; }
    showPopover() { this.showCount++; this.opened = true; }
    hidePopover() { this.hideCount++; this.opened = false; }
  }
  document.createElement = tag => new Element(tag);
  document.createElementNS = (_namespace, tag) => new Element(tag);
  document.body = new Element("body");
  document.activeElement = document.body;
  return { document, window: new EventTarget() };
}

function event(node, type, relatedTarget, extra = {}) {
  const dispatched = new Event(type);
  Object.defineProperty(dispatched, "relatedTarget", { value: relatedTarget });
  Object.assign(dispatched, extra);
  node.dispatchEvent(dispatched);
  return dispatched;
}

test("toast stacks safely announce severity, manage capacity, and track timed dismissal", t => {
  const { document, window } = mockDocument();
  Object.assign(globalThis, { document, window });
  t.after(() => {
    window.dispatchEvent(new Event("pagehide"));
    delete globalThis.document;
    delete globalThis.window;
  });
  const timers = t.mock.timers;
  timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const container = document.createElement("div");
  document.body.append(container);
  const notify = createToastStack(container);
  const messages = () => container.children.map(item => item.children[1].textContent);
  const markup = '<img alt="Ảnh thử"><em>Văn bản thử</em>';

  assert.equal(notify("   "), null);
  assert.equal(notify(""), null);
  assert.equal(container.showCount, 0);
  for (const [type, duration] of [["success", 3500], ["info", 4000], ["warning", 4500], ["error", 5000]]) {
    const initialShows = container.showCount;
    const initialHides = container.hideCount;
    notify[type]("  " + markup + "  ");
    const [item] = container.children;
    const [icon, message, close] = item.children;
    const [svg] = icon.children;
    assert.equal(item.dataset.tone, type);
    assert.equal(item.attributes.role, type === "error" ? "alert" : "status");
    assert.equal(item.attributes["aria-live"], type === "error" ? "assertive" : "polite");
    assert.equal(item.attributes["aria-atomic"], "true");
    assert.equal(svg.tagName, "svg");
    assert.equal(svg.attributes.width, "20");
    assert.equal(svg.attributes.height, "20");
    assert.equal(svg.attributes["aria-hidden"], "true");
    assert.equal(message.textContent, markup);
    assert.deepEqual(message.children, []);
    assert.equal(close.attributes["aria-label"], "Đóng thông báo");
    assert.equal(container.showCount, initialShows + 1);
    assert.equal(container.opened, true);
    timers.tick(duration - 1);
    assert.equal(container.children[0], item);
    timers.tick(1);
    assert.equal(container.children.length, 0);
    assert.equal(container.opened, false);
    assert.equal(container.hideCount, initialHides + 1);
  }

  notify.error("Lỗi cần đọc");
  notify("Thông báo cũ");
  notify("Thông báo mới hơn", "info");
  notify("Thông báo mới nhất", { type: "constructor", duration: Infinity });
  assert.deepEqual(messages(), ["Lỗi cần đọc", "Thông báo mới hơn", "Thông báo mới nhất"]);
  assert.equal(container.lastElementChild.dataset.tone, "info");
  notify.clear();

  notify.warning("Đầu tiên");
  notify.error("Thứ hai");
  notify.warning("Thứ ba");
  notify.error("Thứ tư");
  assert.deepEqual(messages(), ["Thứ hai", "Thứ ba", "Thứ tư"]);
  notify.clear();

  const duplicate = notify.info("  Đồng bộ  ", 2000);
  const original = container.children[0];
  notify.success("Đã lưu");
  timers.tick(1600);
  assert.equal(notify("Đồng bộ", { type: "info", duration: 1000 }), duplicate);
  assert.equal(container.lastElementChild, original);
  assert.deepEqual(messages(), ["Đã lưu", "Đồng bộ"]);
  timers.tick(500);
  assert.equal(container.lastElementChild, original);
  timers.tick(500);
  assert.deepEqual(messages(), ["Đã lưu"]);
  notify.clear();

  notify.warning("Tạm dừng", 1500);
  const [paused] = container.children;
  const close = paused.children[2];
  timers.tick(700);
  event(paused, "pointerenter");
  close.focus();
  event(paused, "focusin", document.body);
  timers.tick(5000);
  event(paused, "pointerleave");
  timers.tick(5000);
  assert.equal(container.children[0], paused);
  document.body.focus();
  event(paused, "focusout", document.body);
  timers.tick(799);
  assert.equal(container.children[0], paused);
  timers.tick(1);
  assert.deepEqual(messages(), []);

  notify("Thời lượng nhỏ", { duration: 1 });
  const [minimum] = container.children;
  timers.tick(950);
  event(minimum, "pointerenter");
  event(minimum, "pointerleave");
  timers.tick(399);
  assert.equal(container.children[0], minimum);
  timers.tick(1);
  assert.deepEqual(messages(), []);

  notify("Thời lượng lớn", { duration: 50000 });
  timers.tick(14999);
  assert.deepEqual(messages(), ["Thời lượng lớn"]);
  timers.tick(1);
  assert.deepEqual(messages(), []);

  notify("Chạm cảm ứng", { duration: 1200 });
  const [touchToast] = container.children;
  event(touchToast, "pointerenter", undefined, { pointerType: "touch" });
  timers.tick(1200);
  assert.deepEqual(messages(), []);

  const toClose = notify.success("Đóng ngay");
  let stopped = false;
  const closeEvent = new Event("click");
  closeEvent.stopPropagation = () => { stopped = true; };
  container.children[0].children[2].dispatchEvent(closeEvent);
  assert.equal(stopped, true);
  assert.equal(notify.dismiss(toClose), false);
  assert.equal(container.opened, false);
  notify.info("Dọn khi rời trang");
  window.dispatchEvent(new Event("pagehide"));
  assert.deepEqual(messages(), []);
  assert.equal(container.opened, false);

  const fallback = document.createElement("div");
  fallback.showPopover = undefined;
  document.body.append(fallback);
  const fallbackNotify = createToastStack(fallback, { maxVisible: 1 });
  fallbackNotify("Chế độ dự phòng");
  assert.equal(fallback.children.length, 1);
  fallbackNotify("Thay thẻ");
  assert.equal(fallback.children.length, 1);
  assert.equal(fallback.children[0].children[1].textContent, "Thay thẻ");
  fallbackNotify.clear();
});
