import assert from "node:assert/strict";
import test from "node:test";
import { mountScrollToTop, shouldShowScrollTop } from "../src/components/scroll-to-top.js";

test("scroll-to-top updates once per frame, restores focus and observes page lifecycle and motion preference", t => {
  for (const y of [0, 399, 400, NaN, Infinity, -10]) assert.equal(shouldShowScrollTop(y), false);
  for (const y of [401, 1200]) assert.equal(shouldShowScrollTop(y), true);
  assert.equal(shouldShowScrollTop(501, 500), true);

  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.attributes = new Map();
    }
    append(node) { this.children.push(node); }
    setAttribute(name, value) { this.attributes.set(name, value); }
  }
  const body = new Element("body");
  const main = new Element("main");
  const document = {
    body, activeElement: body,
    getElementById: id => id === "main-content" ? main : null,
    createElement: tagName => new Element(tagName),
    createElementNS(namespace, tagName) {
      assert.equal(namespace, "http://www.w3.org/2000/svg");
      return new Element(tagName);
    },
  };
  main.focus = options => {
    assert.deepEqual(options, { preventScroll: true });
    document.activeElement = main;
  };
  const window = new EventTarget();
  let reducedMotion = false;
  let nextFrame = 0;
  const frames = new Map();
  const scrollCalls = [];
  Object.assign(window, {
    scrollY: 0,
    requestAnimationFrame(callback) {
      frames.set(nextFrame, callback);
      return nextFrame++;
    },
    cancelAnimationFrame: frame => frames.delete(frame),
    matchMedia: query => ({ matches: query === "(prefers-reduced-motion: reduce)" && reducedMotion }),
    scrollTo: options => scrollCalls.push(options),
  });
  const emit = type => window.dispatchEvent(new Event(type));
  const flush = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback();
  };

  Object.assign(globalThis, { document, window });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });

  mountScrollToTop();
  const [button] = body.children;
  assert.equal(button.type, "button");
  assert.equal(button.attributes.get("aria-label"), "Về đầu trang");
  assert.equal(button.children[0].attributes.get("aria-hidden"), "true");
  assert.equal(button.hidden, true);
  window.scrollY = 401;
  emit("scroll");
  emit("scroll");
  assert.equal(frames.size, 1);
  flush();
  assert.equal(button.hidden, false);

  document.activeElement = button;
  button.dispatchEvent(new Event("click"));
  assert.equal(document.activeElement, main);
  assert.equal(main.tabIndex, -1);
  assert.deepEqual(scrollCalls, [{ top: 0, behavior: "smooth" }]);
  reducedMotion = true;
  button.dispatchEvent(new Event("click"));
  assert.deepEqual(scrollCalls.at(-1), { top: 0, behavior: "auto" });

  window.scrollY = 0;
  emit("scroll");
  flush();
  assert.equal(button.hidden, true);
  emit("scroll");
  emit("pagehide");
  assert.equal(frames.size, 0);
  window.scrollY = 600;
  emit("scroll");
  assert.equal(frames.size, 0);
  emit("pageshow");
  flush();
  assert.equal(button.hidden, false);
});
