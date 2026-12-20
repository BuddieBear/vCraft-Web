import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { setImmediate as settle } from "node:timers/promises";
import test from "node:test";

// Resolve the browser-only vendor URL locally. Leaflet supplies the mock GL adapter.
const source = readFileSync(new URL("../src/pages/map/basemap.js", import.meta.url), "utf8")
  .replace("/vendor/maplibre/maplibre-gl.mjs", "data:text/javascript,export default {}");
const { addBasemap } = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));

function freshModule(name) {
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64") + "#" + name);
}

function assetDocument(webgl) {
  const assets = [];
  return {
    assets,
    head: {
      append(element) { element.isConnected = true; assets.push(element); },
      querySelector: () => assets.find(el => el.isConnected && el.rel === "stylesheet"),
    },
    createElement: () => Object.assign(new EventTarget(), {
      getContext: () => webgl ? {} : null,
      remove() { this.isConnected = false; },
    }),
  };
}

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
    document: assetDocument(webgl),
    fetch: async () => ({ ok: true, json: async () => ({ layers: [] }) }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  const ready = attach(L, map, feedback);
  await settle();
  return { map, raster, layers, vectors, retry, message, feedback, ready };
}

for (const kind of ["css", "script"]) {
  test(`Leaflet retries stalled ${kind} and caches success despite late events`, async t => {
    const { loadLeaflet } = await freshModule(kind);
    const { ready } = await mount(t, false, loadLeaflet);
    const assets = document.assets;
    function finishCss() {
      assets.at(-1).sheet = {};
      assets.at(-1).dispatchEvent(new Event("load"));
    }
    if (kind === "script") { finishCss(); await settle(); }
    const stale = assets.at(-1);
    assert.equal(ready, loadLeaflet());
    const rejected = assert.rejects(ready, /thư viện/);
    t.mock.timers.tick(10_000);
    await settle();
    assert.equal(stale.isConnected, false);
    await rejected;
    const next = loadLeaflet();
    assert.notEqual(stale, assets.at(-1));
    stale.dispatchEvent(new Event("load"));
    if (kind === "css") { finishCss(); await settle(); }
    assert.equal(assets.at(-1).src, "/vendor/leaflet/leaflet.js");
    window.L = {};
    assets.at(-1).dispatchEvent(new Event("load"));
    assert.equal(await next, window.L);
    stale.dispatchEvent(new Event("error"));
    t.mock.timers.tick(30_000);
    assert.equal(loadLeaflet(), next);
    assert.equal(assets.length, 3);
    assert.ok(assets.at(-1).isConnected);
  });
}

test("retry replaces a stalled bridge and ignores its late events", async t => {
  const module = await freshModule("bridge");
  let install;
  const h = await mount(t, true, (L, map, feedback) => {
    const bridge = L.maplibreGL;
    delete L.maplibreGL;
    install = () => { L.maplibreGL = bridge; };
    module.addBasemap(L, map, feedback);
  });
  const [stale] = document.assets;
  t.mock.timers.tick(10_000);
  await settle();
  assert.deepEqual([...h.layers], [h.raster]);
  h.retry.dispatchEvent(new Event("click"));
  await settle();
  assert.equal(document.assets.length, 2);
  assert.equal(stale.isConnected, false);
  stale.dispatchEvent(new Event("load"));
  await settle();
  assert.equal(h.vectors.length, 0);
  install();
  document.assets[1].dispatchEvent(new Event("load"));
  await settle();
  h.vectors[0].emit("load");
  await settle();
  stale.dispatchEvent(new Event("error"));
  t.mock.timers.tick(30_000);
  assert.equal(h.layers.size, 1);
  assert.equal(h.feedback.hidden, true);
  assert.ok(document.assets[1].isConnected);
  h.vectors[0].emit("webglcontextlost");
  await settle();
  h.retry.dispatchEvent(new Event("click"));
  await settle();
  assert.equal(document.assets.length, 2);
  assert.equal(h.vectors.length, 2);
  h.vectors[1].emit("load");
  await settle();
  assert.equal(h.layers.size, 1);
  assert.equal(h.feedback.hidden, true);
});

test("a late tile restores partial feedback without a batch load", async t => {
  const h = await mount(t);
  t.mock.timers.tick(12_000);
  checkUnavailable(h);
  h.raster.emit("tileload");
  assert.match(h.message.textContent, /một phần/i);
  h.raster.emit("load");
  assert.match(h.message.textContent, /tiêu chuẩn/i);
});

test("a stalled tile outside the viewport does not mark a complete view as partial", async t => {
  const h = await mount(t);
  const box = { left: 0, top: 0, right: 256, bottom: 256 };
  h.map.getContainer = () => ({ getBoundingClientRect: () => box });
  h.map.getZoom = () => 10;
  let pendingBox = box;
  const pending = { tile: { getBoundingClientRect: () => pendingBox }, coords: { z: 10 } };
  h.raster.emit("tileloadstart", pending);
  pendingBox = { ...box, left: 256, right: 512 };
  h.raster.emit("tileload", { tile: { getBoundingClientRect: () => box }, coords: { z: 10 } });
  t.mock.timers.tick(12_000);
  assert.match(h.message.textContent, /tiêu chuẩn/i);
  pendingBox = { ...box, left: 128, right: 384 };
  h.map.emit("moveend");
  assert.match(h.message.textContent, /một phần/i);
});

test("only visible retained tiles contribute to later batches", async t => {
  const h = await mount(t);
  const box = { left: 0, top: 0, right: 300, bottom: 300 };
  h.map.getContainer = () => ({ getBoundingClientRect: () => box });
  h.map.getZoom = () => 10;
  const good = { getBoundingClientRect: () => box };
  let badBox = box;
  const bad = { getBoundingClientRect: () => badBox };
  h.raster.emit("tileerror", { tile: bad, coords: { z: 10 } });
  h.raster.emit("load");
  h.raster.emit("loading");
  h.raster.emit("tileload", { tile: good, coords: { z: 10 } });
  h.raster.emit("load");
  assert.match(h.message.textContent, /một phần/i);
  badBox = { ...box, left: 301, right: 557 };
  h.map.emit("moveend");
  assert.match(h.message.textContent, /tiêu chuẩn/i);
  h.raster.emit("loading");
  h.raster.emit("tileerror", { tile: { getBoundingClientRect: () => box }, coords: { z: 10 } });
  h.raster.emit("load");
  assert.match(h.message.textContent, /một phần/i);
  h.raster.emit("tileunload", { tile: good });
  h.map.emit("moveend");
  checkUnavailable(h);
  h.map.getZoom = () => 20;
  h.raster.emit("loading");
  h.raster.emit("tileload", { tile: good, coords: { z: 19 } });
  h.raster.emit("load");
  assert.match(h.message.textContent, /tiêu chuẩn/i);
});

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
