import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { setImmediate as settle } from "node:timers/promises";
import test from "node:test";

// Resolve the browser-only vendor URL locally. Leaflet supplies the mock GL adapter.
const source = readFileSync(new URL("../src/pages/map/basemap.js", import.meta.url), "utf8")
  .replace("/vendor/maplibre/maplibre-gl.mjs", "data:text/javascript,export default {}");
const { addBasemap } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

async function mount(t, webgl = false, attach = addBasemap) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const retry = new EventTarget();
  const message = {};
  const feedback = { querySelector: selector => selector === "button" ? retry : message };
  const layers = new Set();
  const map = Object.assign(new EventEmitter(), { _container: {}, hasLayer: layer => layers.has(layer) });
  const layer = () => Object.assign(new EventEmitter(), {
    addTo() { layers.add(this); this.emit("loading"); return this; },
    removeFrom() { layers.delete(this); return this; },
  });
  const raster = Object.assign(layer(), {
    // Leaflet may skip a second loading event if redraw interrupts an unfinished batch.
    redraw() { this.redraws++; }, redraws: 0,
  });
  const vectors = [];
  const L = {
    tileLayer: () => raster,
    maplibreGL() {
      const gl = new EventEmitter();
      const vector = Object.assign(layer(), { getMaplibreMap: () => gl });
      vectors.push(gl);
      return vector;
    },
  };

  const globals = {
    location: new URL("https://vcraft.example/ban-do"),
    window: {},
    document: { createElement: () => ({ getContext: () => webgl ? {} : null }) },
    fetch: async () => ({ ok: true, json: async () => ({ layers: [] }) }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  attach(L, map, feedback);
  await settle();
  return { map, raster, layers, vectors, retry, message, feedback };
}

function checkUnavailable({ message, feedback, retry }) {
  assert.equal(feedback.hidden, false);
  assert.match(message.textContent, /danh sách/i);
  assert.equal(retry.disabled, false);
  assert.match(retry.textContent, /thử tải lại/i);
}

for (const event of [null, "tileerror"]) {
  test(`raster without load after ${event || "silence"} eventually offers recovery`, async t => {
    const h = await mount(t);
    assert.ok(h.layers.has(h.raster));
    if (event) h.raster.emit(event);
    t.mock.timers.tick(60_000);
    checkUnavailable(h);
  });
}

test("stalled MapLibre import falls back even after the style request succeeds", async t => {
  const stalled = source.replace("export default {}", "await new Promise(() => {})");
  const module = await import("data:text/javascript;base64," + Buffer.from(stalled).toString("base64"));
  const h = await mount(t, true, module.addBasemap);
  assert.equal(h.retry.disabled, true);
  t.mock.timers.tick(10_000);
  await settle();
  assert.deepEqual([...h.layers], [h.raster]);
  assert.equal(h.retry.disabled, false);
});

test("mixed tiles show partial coverage and a late successful batch restores normal feedback", async t => {
  const h = await mount(t);
  h.raster.emit("tileload");
  h.raster.emit("tileerror");
  h.raster.emit("load");
  assert.match(h.message.textContent, /một phần/i);
  h.raster.emit("loading");
  t.mock.timers.tick(12_000);
  checkUnavailable(h);
  h.raster.emit("tileload");
  h.raster.emit("load");
  assert.match(h.message.textContent, /tiêu chuẩn/i);
});

test("redraw without loading discards tile successes from the previous batch", async t => {
  const h = await mount(t);
  h.raster.emit("tileload");
  h.retry.dispatchEvent(new Event("click"));
  await settle();
  assert.equal(h.raster.redraws, 1);
  h.raster.emit("tileerror");
  h.raster.emit("load");
  checkUnavailable(h);
});

test("both sources fail, concurrent retries recover one vector and context loss restores one raster", async t => {
  const h = await mount(t, true);
  h.vectors[0].emit("error", new Error("blocked"));
  await settle();
  assert.deepEqual([...h.layers], [h.raster]);
  h.raster.emit("tileerror");
  h.raster.emit("load");
  checkUnavailable(h);
  h.retry.dispatchEvent(new Event("click"));
  h.retry.dispatchEvent(new Event("click"));
  await settle();
  assert.equal(h.vectors.length, 2);
  h.vectors[1].emit("load");
  await settle();
  assert.equal(h.feedback.hidden, true);
  assert.equal(h.layers.size, 1);
  assert.equal(h.layers.has(h.raster), false);
  h.vectors[1].emit("webglcontextlost");
  await settle();
  assert.deepEqual([...h.layers], [h.raster]);
  h.raster.emit("tileload");
  h.raster.emit("load");
  t.mock.timers.tick(60_000);
  assert.equal(h.feedback.hidden, false);
  assert.match(h.message.textContent, /tiêu chuẩn/i);
});

test("unload cancels a pending vector and detaches retry", async t => {
  const h = await mount(t, true);
  h.map.emit("unload");
  h.layers.clear();
  await settle();
  h.vectors[0].emit("load");
  h.retry.dispatchEvent(new Event("click"));
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(h.layers.size, 0);
  assert.equal(h.vectors.length, 1);
});

test("unload prevents raster timers and late events from changing feedback", async t => {
  const h = await mount(t);
  h.map.emit("unload");
  const previous = h.message.textContent;
  h.raster.emit("tileerror");
  h.raster.emit("load");
  t.mock.timers.tick(60_000);
  assert.equal(h.message.textContent, previous);
});
