import assert from "node:assert/strict";
import test from "node:test";
import { isEditableTarget, mountKeyboardShortcuts, shouldHandleGlobalShortcut } from "../src/components/keyboard-shortcuts.js";

test("keyboard shortcuts respect editing, modal state, search priority and page lifecycle", t => {
  const field = { closest: selector => selector === "input, textarea, select" ? field : null };
  const richText = { closest: selector => selector === "[contenteditable]" ? { getAttribute: () => "" } : null };
  assert.equal(isEditableTarget(null), false);
  for (const target of [field, richText, { isContentEditable: true }]) {
    assert.equal(isEditableTarget(target), true);
    assert.equal(shouldHandleGlobalShortcut({ target }), false);
  }
  for (const key of ["defaultPrevented", "isComposing", "ctrlKey", "metaKey", "altKey"]) {
    assert.equal(shouldHandleGlobalShortcut({ [key]: true }), false);
  }
  assert.equal(shouldHandleGlobalShortcut({}, { hasOpenDialog: true }), false);
  assert.equal(shouldHandleGlobalShortcut({}), true);

  const document = new EventTarget();
  const window = new EventTarget();
  const search = (extra = {}) => ({
    value: "Nâu Đất",
    selected: false,
    matches: () => false,
    closest: () => null,
    getClientRects: () => [1],
    focus() { document.activeElement = this; },
    select() { this.selected = true; },
    ...extra,
  });
  const preferred = search();
  const fallback = search();
  const fields = new Map([
    ["#catalog-search", [search({ disabled: true }), search({ closest: () => true }), preferred]],
    ['input[type="search"]', [fallback]],
  ]);
  let open = false;
  document.querySelector = () => open ? {} : null;
  document.querySelectorAll = selector => fields.get(selector) ?? [];
  Object.assign(globalThis, { document, window, getComputedStyle: () => ({ visibility: "visible" }) });
  t.after(() => {
    window.dispatchEvent(new Event("pagehide"));
    delete globalThis.document;
    delete globalThis.window;
    delete globalThis.getComputedStyle;
  });
  let searches = 0;
  let escapes = 0;
  mountKeyboardShortcuts({ onSearch: () => searches++, onEscape: () => escapes++ });
  function press(key, { target, ...flags } = {}) {
    const event = new Event("keydown", { cancelable: true });
    if (target) Object.defineProperty(event, "target", { value: target });
    Object.assign(event, { key }, flags);
    document.dispatchEvent(event);
    return event.defaultPrevented;
  }

  assert.equal(press("/"), true);
  assert.equal(document.activeElement, preferred);
  assert.equal(preferred.selected, true);
  assert.equal(press("/", { target: field }), false);
  assert.equal(press("/", { target: richText }), false);
  fields.delete("#catalog-search");
  assert.equal(press("/"), true);
  assert.equal(document.activeElement, fallback);
  fields.clear();
  assert.equal(press("/"), true);
  assert.equal(searches, 1);

  press("Escape");
  assert.equal(escapes, 1);
  open = true;
  assert.equal(press("/"), false);
  press("Escape");
  assert.equal(escapes, 1);
  open = false;
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(press("/"), false);
  window.dispatchEvent(new Event("pageshow"));
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(press("/"), true);
  assert.equal(searches, 2);
});
