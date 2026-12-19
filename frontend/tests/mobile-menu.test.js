import assert from "node:assert/strict";
import test from "node:test";
import { mountMobileMenu } from "../src/components/mobile-menu.js";

test("mobile menu controls its scroll lock across actions, dialogs and navigation", t => {
  const attrs = new Map([["aria-expanded", "false"]]);
  const classes = new Set();
  const body = { dataset: {} };
  let dialogOpen = false;
  let dialogChanged;
  let observes = false;
  let focusedWith;
  const toggle = Object.assign(new EventTarget(), {
    setAttribute: (name, value) => attrs.set(name, value),
    focus: options => { focusedWith = options; },
  });
  const nav = Object.assign(new EventTarget(), {
    classList: {
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
    },
  });
  const header = Object.assign(new EventTarget(), {
    contains: target => target.insideHeader,
  });
  const desktop = Object.assign(new EventTarget(), { matches: false });
  globalThis.document = Object.assign(new EventTarget(), {
    body,
    querySelector: selector => {
      assert.equal(selector, "dialog[open]");
      return dialogOpen ? {} : null;
    },
  });
  globalThis.window = Object.assign(new EventTarget(), {
    matchMedia: query => {
      assert.equal(query, "(min-width: 931px)");
      return desktop;
    },
    MutationObserver: class {
      constructor(callback) { dialogChanged = callback; }
      observe(target, options) {
        assert.equal(target, body);
        assert.deepEqual(options.attributeFilter, ["open"]);
        assert.equal(options.childList && options.subtree, true);
        observes = true;
      }
      disconnect() { observes = false; }
    },
  });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });

  const dispatch = (node, type, fields = {}) => {
    const event = new Event(type);
    for (const [name, value] of Object.entries(fields)) Object.defineProperty(event, name, { value });
    node.dispatchEvent(event);
  };
  const assertOpen = expected => {
    assert.equal(attrs.get("aria-expanded"), String(expected));
    assert.equal(attrs.get("aria-label"), expected ? "Đóng menu" : "Mở menu");
    assert.equal(classes.has("is-open"), expected);
    assert.equal(body.dataset.menuOpen, expected ? "true" : undefined);
    assert.equal(observes, expected);
  };
  const open = () => {
    dispatch(toggle, "click");
    assertOpen(true);
  };

  mountMobileMenu(header, nav, toggle);
  open();
  dispatch(toggle, "click");
  assertOpen(false);
  open();
  dispatch(nav, "click", { target: { closest: selector => selector === "a[href]" } });
  assertOpen(false);
  open();
  dispatch(document, "pointerdown", { target: { insideHeader: true } });
  assertOpen(true);
  dispatch(document, "pointerdown", { target: {} });
  assertOpen(false);
  open();
  dispatch(document, "keydown", { key: "Escape" });
  assertOpen(false);
  assert.deepEqual(focusedWith, { preventScroll: true });
  open();
  desktop.matches = true;
  dispatch(desktop, "change", { matches: true });
  assertOpen(false);
  dispatch(toggle, "click");
  assertOpen(false);
  desktop.matches = false;
  open();
  dispatch(header, "click", { target: { closest: selector => selector.includes("aria-haspopup") } });
  assertOpen(false);
  open();
  dialogOpen = true;
  dialogChanged();
  assertOpen(false);
  dispatch(toggle, "click");
  assertOpen(false);
  dialogOpen = false;
  open();
  dispatch(window, "pagehide");
  assertOpen(false);
  open();
  dispatch(document, "focusin", { target: {} });
  assertOpen(false);
});
