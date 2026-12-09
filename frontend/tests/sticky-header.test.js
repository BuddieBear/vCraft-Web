import assert from "node:assert/strict";
import test from "node:test";
import { mountStickyHeader, resolveHeaderState } from "../src/components/sticky-header.js";

test("sticky headers switch at the scroll threshold and restore their state after pagehide", t => {
  for (const scrollY of [0, 20, 40, -5, NaN, Infinity]) {
    assert.deepEqual(resolveHeaderState({ isHome: true, scrollY }), { surface: "hero", scrolled: false });
  }
  for (const scrollY of [41, 300]) {
    assert.deepEqual(resolveHeaderState({ isHome: true, scrollY }), { surface: "light", scrolled: true });
  }
  for (const scrollY of [0, 40, 41]) {
    assert.deepEqual(resolveHeaderState({ scrollY }), { surface: "light", scrolled: scrollY > 40 });
  }
  assert.deepEqual(resolveHeaderState({ isHome: true, scrollY: 21, threshold: 20 }), { surface: "light", scrolled: true });

  const window = new EventTarget();
  const frames = new Map();
  let nextFrame = 0;
  let cancelledFrame;
  Object.assign(window, {
    scrollY: 20,
    requestAnimationFrame(callback) {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) {
      cancelledFrame = id;
      frames.delete(id);
    },
  });
  const send = type => window.dispatchEvent(new Event(type));
  function tick() {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback());
  }
  const themeMeta = { content: "#192736" };
  globalThis.window = window;
  globalThis.document = { querySelector: selector => selector === 'meta[name="theme-color"]' ? themeMeta : null };
  t.after(() => {
    send("pagehide");
    delete globalThis.window;
    delete globalThis.document;
  });

  const header = { dataset: {} };
  const sync = mountStickyHeader(header, { isHome: true });
  assert.deepEqual(header.dataset, { surface: "hero", scrolled: "false" });
  assert.equal(themeMeta.content, "#111d29");
  window.scrollY = 41;
  send("scroll");
  window.scrollY = 300;
  send("scroll");
  assert.equal(frames.size, 1);
  assert.deepEqual(header.dataset, { surface: "hero", scrolled: "false" });
  tick();
  assert.deepEqual(header.dataset, { surface: "light", scrolled: "true" });
  assert.equal(themeMeta.content, "#fff9ef");

  window.scrollY = 0;
  send("scroll");
  const [pending] = frames.keys();
  send("pagehide");
  assert.equal(cancelledFrame, pending);
  assert.equal(frames.size, 0);
  send("scroll");
  assert.equal(frames.size, 0);
  assert.deepEqual(header.dataset, { surface: "light", scrolled: "true" });

  send("pageshow");
  assert.deepEqual(header.dataset, { surface: "hero", scrolled: "false" });
  window.scrollY = 100;
  send("scroll");
  assert.equal(frames.size, 1);
  tick();
  assert.deepEqual(header.dataset, { surface: "light", scrolled: "true" });
  window.scrollY = 40;
  sync();
  assert.deepEqual(header.dataset, { surface: "hero", scrolled: "false" });

  const internal = { dataset: {} };
  delete globalThis.document;
  mountStickyHeader(internal);
  assert.deepEqual(internal.dataset, { surface: "light", scrolled: "false" });
});
