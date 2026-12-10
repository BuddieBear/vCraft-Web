import assert from "node:assert/strict";
import test from "node:test";
import { createSubmitGuard } from "../src/components/submit-guard.js";

class Button {
  disabled = false;
  attributes = new Map();
  childNodes = [{ localName: "svg" }, { textContent: "Gửi" }];

  set textContent(value) { this.childNodes = [{ textContent: value }]; }
  get textContent() { return this.childNodes.map(node => node.textContent ?? "").join(""); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  replaceChildren(...nodes) { this.childNodes = nodes; }
}

test("a guard locks synchronously and shares one execution across duplicate submissions", async () => {
  const guard = createSubmitGuard();
  const button = new Button();
  const sibling = new Button();
  const form = { inert: false };
  const status = {};
  const original = [...button.childNodes];
  const delay = Promise.withResolvers();
  let calls = 0;
  function work({ setLabel }) {
    calls++;
    assert.equal(button.disabled, true);
    assert.equal(sibling.disabled, true);
    assert.equal(form.inert, true);
    assert.equal(button.getAttribute("aria-busy"), "true");
    assert.equal(button.textContent, "Đang tải ảnh…");
    assert.equal(status.textContent, "Đang tải ảnh…");
    setLabel("Đang lưu…");
    return delay.promise;
  }
  const first = guard.run(button, work, {
    pendingLabel: "Đang tải ảnh…", lockControls: [sibling, button], inert: form, statusEl: status,
  });
  const second = guard.run(sibling, work);
  const third = guard.run(button, work);
  assert.equal(first, second);
  assert.equal(first, third);
  assert.equal(calls, 1);
  assert.equal(guard.pending, true);
  assert.equal(button.textContent, "Đang lưu…");
  delay.resolve("đã lưu");
  assert.deepEqual(await Promise.all([first, second, third]), ["đã lưu", "đã lưu", "đã lưu"]);
  assert.equal(guard.pending, false);
  assert.equal(button.disabled, false);
  assert.equal(sibling.disabled, false);
  assert.equal(form.inert, false);
  assert.equal(button.getAttribute("aria-busy"), null);
  assert.equal(button.childNodes[0], original[0]);
  assert.equal(button.childNodes[1], original[1]);
  await guard.run(button, () => { calls++; });
  assert.equal(calls, 2);
});

test("a rejected write restores controls before error handling, even if it requested a redirect lock", async () => {
  const guard = createSubmitGuard();
  const button = new Button();
  const sibling = new Button();
  sibling.disabled = true;
  const form = { inert: false };
  const original = [...button.childNodes];
  const error = new Error("Dữ liệu đã thay đổi.");
  await assert.rejects(guard.run(button, () => { throw error; }, { lockControls: [sibling], inert: form, keepLocked: true }), error);
  assert.equal(guard.pending, false);
  assert.equal(button.disabled, false);
  assert.equal(sibling.disabled, true);
  assert.equal(form.inert, false);
  assert.equal(button.getAttribute("aria-busy"), null);
  assert.equal(button.childNodes[0], original[0]);
  assert.equal(button.childNodes[1], original[1]);
});

test("successful navigation keeps pending controls locked until the page is restored", async t => {
  const previous = globalThis.window;
  const window = globalThis.window = new EventTarget();
  t.after(() => { globalThis.window = previous; });
  const guard = createSubmitGuard();
  const button = new Button();
  const original = [...button.childNodes];
  let calls = 0;
  const write = guard.run(button, ({ keepLocked }) => {
    keepLocked();
    return ++calls;
  });
  assert.equal(await write, 1);
  assert.equal(button.disabled, true);
  assert.equal(button.getAttribute("aria-busy"), "true");
  assert.equal(await guard.run(button, () => ++calls), 1);
  assert.equal(calls, 1);
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(guard.pending, false);
  assert.equal(button.disabled, false);
  assert.equal(button.getAttribute("aria-busy"), null);
  assert.equal(button.childNodes[0], original[0]);
  assert.equal(button.childNodes[1], original[1]);
});
