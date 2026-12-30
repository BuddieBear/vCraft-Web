import assert from "node:assert/strict";
import test from "node:test";
import { createMapLibreAdapter } from "../src/pages/map/maplibre-engine.js";

test("3D buildings are added when their data arrives while tiles are still loading", async t => {
  const handlers = {};
  const layers = new Map();
  class MapStub {
    on(name, handler) { handlers[name] = handler; }
    addControl() {}
    isStyleLoaded() { return false; } // MapLibre reports false for as long as any tile is loading
    getSource() { return undefined; }
    addSource() {}
    getLayer(id) { return layers.get(id); }
    addLayer(layer) { layers.set(layer.id, layer); }
  }
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  let deliver;
  globalThis.fetch = () => new Promise(resolve => { deliver = resolve; });

  createMapLibreAdapter({ Map: MapStub, NavigationControl: class {}, ScaleControl: class {} },
    { querySelector: () => null }, { initialCenter: [20.66, 106.01] });
  handlers["style.load"]();
  deliver({ ok: true, json: async () => ({ type: "FeatureCollection", features: [] }) });
  await new Promise(resolve => setImmediate(resolve));

  assert.ok(layers.has("nha-xa-buildings-3d"));
});
