import assert from "node:assert/strict";
import test from "node:test";
import { enhanceDialog, isPointOutsideRect } from "../src/components/dialog-ux.js";

test("drawer backdrop hit testing and focus restoration respect gestures and open dialogs", t => {
  const rect = { left: 20, top: 30, right: 320, bottom: 440 };
  for (const [x, y] of [[20, 30], [320, 440], [27, 36], [NaN, 100], [0, Infinity]]) {
    assert.equal(isPointOutsideRect(rect, x, y), false);
  }
  for (const [x, y] of [[19, 50], [321, 50], [35, 29], [35, 441]]) {
    assert.equal(isPointOutsideRect(rect, x, y), true);
  }
  class Element extends EventTarget {
    isConnected = true;
    open = false;
    focusCount = 0;
    contains() { return false; }
    closest() { return this.inactiveParent; }
    getBoundingClientRect() { return rect; }
    close() {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    }
    focus(options) {
      assert.deepEqual(options, { preventScroll: true });
      this.focusCount++;
      document.activeElement = this;
    }
  }
  const [drawer, other, trigger, opener, body] = Array.from({ length: 5 }, () => new Element());
  const document = { body, activeElement: body, querySelector: () => [drawer, other].find(dialog => dialog.open) };
  Object.assign(globalThis, { document, HTMLElement: Element });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.HTMLElement;
  });
  const { recordOpener } = enhanceDialog(drawer, { trigger });
  const pointer = (type, { x = 10, y = 50, button = 0, target = drawer } = {}) => {
    const event = new Event(type);
    Object.defineProperty(event, "target", { value: target });
    Object.assign(event, { clientX: x, clientY: y, button });
    drawer.dispatchEvent(event);
  };

  trigger.dispatchEvent(new Event("click"));
  drawer.open = true;
  pointer("pointerdown", { x: 24 });
  pointer("click", { x: 24 });
  assert.equal(drawer.open, true);
  pointer("pointerdown", { x: 50 });
  pointer("click");
  assert.equal(drawer.open, true);
  pointer("pointerdown", { button: 2 });
  pointer("click");
  assert.equal(drawer.open, true);
  pointer("pointerdown");
  pointer("pointercancel");
  pointer("click");
  assert.equal(drawer.open, true);
  pointer("pointerdown");
  pointer("click", { x: 29 });
  assert.equal(drawer.open, true);
  pointer("pointerdown");
  pointer("click");
  assert.equal(drawer.open, false);
  assert.equal(document.activeElement, trigger);

  document.activeElement = opener;
  recordOpener();
  drawer.open = true;
  document.activeElement = body;
  drawer.close();
  assert.equal(document.activeElement, opener);
  assert.equal(opener.focusCount, 1);

  for (const state of [{ hidden: true }, { disabled: true }, { isConnected: false }, { inactiveParent: body }]) {
    const unavailable = Object.assign(new Element(), state);
    recordOpener(unavailable);
    drawer.open = true;
    drawer.close();
    assert.equal(unavailable.focusCount, 0);
    assert.equal(document.activeElement, trigger);
  }

  recordOpener(opener);
  drawer.open = other.open = true;
  document.activeElement = other;
  drawer.close();
  assert.equal(document.activeElement, other);
  assert.equal(opener.focusCount, 1);
  other.open = false;
  drawer.open = true;
  drawer.close();
  assert.equal(document.activeElement, trigger);
});
