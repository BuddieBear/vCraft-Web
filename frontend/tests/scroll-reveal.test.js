import assert from "node:assert/strict";
import test from "node:test";
import { mountScrollReveal, shouldAnimateReveal } from "../src/components/scroll-reveal.js";

test("scroll reveal progressively shows sections and restores visibility on cleanup", t => {
  assert.equal(shouldAnimateReveal(), false);
  assert.equal(shouldAnimateReveal({ hasObserver: false, reducedMotion: false }), false);
  assert.equal(shouldAnimateReveal({ hasObserver: true, reducedMotion: true }), false);
  assert.equal(shouldAnimateReveal({ hasObserver: true, reducedMotion: false }), true);

  const motion = Object.assign(new EventTarget(), { matches: false });
  const browser = Object.assign(new EventTarget(), {
    innerHeight: 720,
    matchMedia: query => {
      assert.equal(query, "(prefers-reduced-motion: reduce)");
      return motion;
    },
  });
  const instances = [];
  class Observer {
    constructor(callback) {
      this.callback = callback;
      this.observed = new Set();
      this.disconnected = false;
      instances.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() {
      this.observed.clear();
      this.disconnected = true;
    }
    notify(target, isIntersecting) {
      this.callback([{ target, isIntersecting }]);
    }
  }
  globalThis.window = browser;
  t.after(() => { delete globalThis.window; });

  const target = (top, hidden = false) => ({
    dataset: {},
    hidden,
    getBoundingClientRect: () => ({ top }),
    contains: node => node.id === top,
  });
  const current = target(540);
  const below = target(730);
  const later = target(1400);
  const hidden = target(2400, true);
  const targets = [current, below, later, hidden];
  const root = Object.assign(new EventTarget(), {
    querySelectorAll: selector => {
      assert.equal(selector, "[data-reveal]");
      return targets;
    },
  });
  const states = () => targets.map(section => section.dataset.reveal);
  const allVisible = ["visible", "visible", "visible", "visible"];

  mountScrollReveal(root)();
  assert.deepEqual(states(), allVisible);
  browser.IntersectionObserver = Observer;
  motion.matches = true;
  mountScrollReveal(root)();
  assert.deepEqual(states(), allVisible);
  assert.equal(instances.length, 0);

  motion.matches = false;
  mountScrollReveal(root);
  const observer = instances.at(-1);
  assert.deepEqual(states(), ["visible", "pending", "pending", "visible"]);
  assert.deepEqual([...observer.observed], [below, later]);
  observer.notify(below, false);
  assert.equal(below.dataset.reveal, "pending");
  observer.notify(below, true);
  assert.equal(below.dataset.reveal, "visible");
  assert.equal(observer.observed.has(below), false);
  motion.matches = true;
  motion.dispatchEvent(new Event("change"));
  assert.deepEqual(states(), allVisible);
  assert.equal(observer.disconnected, true);

  motion.matches = false;
  mountScrollReveal(root);
  const focused = new Event("focusin");
  Object.defineProperty(focused, "target", { value: { id: 730 } });
  root.dispatchEvent(focused);
  assert.equal(below.dataset.reveal, "visible");
  assert.equal(later.dataset.reveal, "pending");
  browser.dispatchEvent(new Event("pagehide"));
  assert.deepEqual(states(), allVisible);
  assert.equal(instances.at(-1).disconnected, true);

  const cleanup = mountScrollReveal(root);
  cleanup();
  assert.deepEqual(states(), allVisible);
  assert.equal(instances.at(-1).disconnected, true);
  assert.doesNotThrow(mountScrollReveal({ querySelectorAll: () => [] }));
});
