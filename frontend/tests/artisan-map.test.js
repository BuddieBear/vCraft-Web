import assert from "node:assert/strict";
import test from "node:test";
import { filterMapWorkshops, formatCoordinates, mountArtisanMap, revealWorkshopMatches, workshopPoint } from "../src/pages/artisan-map.page.js";

test("detaching or remounting cancels pending map work and releases the active map once", async t => {
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const requests = [];
  const observers = new Set();
  const maps = [];
  const layers = [];
  function element() {
    const children = new Map();
    return Object.assign(new EventTarget(), {
      value: "", isConnected: true, append() {}, setAttribute() {}, hasAttribute: () => true,
      querySelector(key) {
        if (!children.has(key)) children.set(key, element());
        return children.get(key);
      },
    });
  }
  const section = element();
  section.querySelector(".artisan-map").parentNode = section;
  const parent = section.parentNode = element();
  function detach(reattach = false) {
    section.isConnected = section.querySelector(".artisan-map").isConnected = reattach;
    for (const observer of observers) {
      if (observer.targets.has(parent)) observer.callback([{ target: parent, removedNodes: [section] }]);
    }
  }
  const chain = {
    bindTooltip() { return this; }, bindPopup() { return this; }, addTo() { return this; },
    getElement: element, on() {}, once() {},
  };
  const L = {
    map() {
      const listeners = new Set();
      const map = {
        listeners, removed: 0, attributionControl: { setPrefix() {} },
        setView() { return this; }, getSize: () => ({ x: 800 }), getZoom: () => 14,
        on(name, fn) { if (name === "moveend") listeners.add(fn); },
        off(name, fn) { if (name === "moveend") listeners.delete(fn); },
        once(name, fn) { if (name === "unload") this.unload = fn; },
        remove() { this.removed++; this.unload?.(); },
      };
      maps.push(map);
      return map;
    },
    marker: () => chain, tileLayer: () => chain, layerGroup: () => chain,
    control: { scale: () => chain }, divIcon() {}, canvas() {},
    geoJSON(data) { layers.push(data); return { removeFrom() {} }; },
  };
  const globals = {
    matchMedia: () => ({ matches: false }), location: { search: "" }, window: { L },
    document: { head: { querySelector: () => ({ isConnected: true, sheet: {} }) }, createElement: element },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      targets = new Set();
      observe(target) { this.targets.add(target); observers.add(this); }
      disconnect() { observers.delete(this); }
    },
    fetch(url, { signal }) {
      const pending = Promise.withResolvers();
      requests.push({ url, signal, ...pending });
      return pending.promise;
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }

  mountArtisanMap(section, { embedded: true });
  detach();
  await flush();
  assert.equal(requests.length, 2);
  assert.ok(requests.every(request => request.signal.aborted));
  assert.equal(maps.length, 0);

  section.isConnected = section.querySelector(".artisan-map").isConnected = true;
  const oldCleanup = mountArtisanMap(section);
  await flush();
  const body = Promise.withResolvers();
  const geo = requests.find(request => request.url.endsWith(".geojson"));
  geo.resolve({ ok: true, json: () => body.promise });
  await flush();
  const cleanup = mountArtisanMap(section);
  assert.ok(requests.slice(0, 5).every(request => request.signal.aborted));
  assert.equal(maps[0].removed, 1);
  oldCleanup();
  body.resolve("stale");
  for (const request of requests.slice(0, 5)) request.reject(new Error("late failure"));
  await flush();
  assert.deepEqual(layers, []);
  assert.equal(section.querySelector("[data-workshop-state]").textContent, "Đang tải danh sách cơ sở…");
  const map = maps[1];
  const before = new Set(map.listeners);
  requests.at(-1).resolve({ ok: true, json: async () => "current" });
  await flush();
  assert.deepEqual(layers, ["current"]);
  assert.equal(map.listeners.size, before.size + 1);
  detach(true);
  assert.equal(map.removed, 1);
  cleanup();
  assert.deepEqual(map.listeners, before);
  assert.equal(map.removed, 1);
  assert.equal(observers.size, 0);
});

test("a search after zooming to another workshop brings offscreen matches back into view", () => {
  const nepVan = [20.66309, 106.01553];
  const luomTo = [20.66750, 106.02620];
  const calls = [];
  const map = {
    getSize: () => ({ x: 800, y: 480 }),
    latLngToContainerPoint: point => point === luomTo ? { x: 400, y: 240 } : { x: -1590, y: 1100 },
    fitBounds: (points, options) => calls.push({ points, options }),
  };
  revealWorkshopMatches(map, []);
  revealWorkshopMatches(map, [luomTo, nepVan]);
  assert.equal(calls.length, 0, "keep the user's view if a match is already visible");
  revealWorkshopMatches(map, [nepVan]);
  assert.deepEqual(calls[0].points, [nepVan]);
  assert.equal(calls[0].options.animate, false);
  map.latLngToContainerPoint = () => ({ x: 100, y: 1 });
  revealWorkshopMatches(map, [nepVan, luomTo]);
  assert.deepEqual(calls[1].points, [nepVan, luomTo], "a clipped pin should not count as visible");
});

test("map search matches Vietnamese workshop names and combines with the visitor filter", () => {
  const point = { latitude: 20.66, longitude: 106.02 };
  const open = { ...point, workshopName: "Lụa Đông Hà", isOpenForVisitors: true };
  const closed = { ...point, workshopName: "Đông Sơn", isOpenForVisitors: false };
  const other = { workshopName: "Sơn Thúy", address: "Đông Hà", isOpenForVisitors: true };
  const all = [open, closed, other];
  assert.deepEqual(filterMapWorkshops(all, "  DONG   ha "), [open]);
  assert.deepEqual(filterMapWorkshops(all, "ĐÔNG".normalize("NFD")), [open, closed]);
  assert.deepEqual(filterMapWorkshops(all, "dong", true), [open]);
  assert.deepEqual(filterMapWorkshops(all, "dong son", true), []);
  assert.deepEqual(filterMapWorkshops(all, "thuy"), [other]);
  assert.deepEqual(filterMapWorkshops(all, "", true), [open, other]);
  assert.deepEqual(filterMapWorkshops(all, "  "), all);
});

test("workshop coordinates accept finite numbers within geographic bounds and format five decimal places", () => {
  for (const [latitude, longitude, expected] of [
    [20.6644888, 106.019715, [20.6644888, 106.019715]],
    [" 20.6644888 ", "106.019715", [20.6644888, 106.019715]],
    [-90, -180, [-90, -180]],
    ["90", "180", [90, 180]],
    [0, "0", [0, 0]],
  ]) assert.deepEqual(workshopPoint({ latitude, longitude }), expected);
  for (const invalid of [null, undefined, "", "   ", NaN, Infinity, true, [], "abc"]) {
    assert.equal(workshopPoint({ latitude: invalid, longitude: 106 }), null);
    assert.equal(workshopPoint({ latitude: 20, longitude: invalid }), null);
    assert.equal(formatCoordinates([invalid, 106]), "");
  }
  for (const invalid of [null, undefined, {}, { latitude: 91, longitude: 106 }, { latitude: 20, longitude: -181 }]) {
    assert.equal(workshopPoint(invalid), null);
  }
  assert.equal(formatCoordinates([20.6644888, 106.019715]), "20.66449, 106.01972");
  assert.equal(formatCoordinates(["90", "-180"]), "90.00000, -180.00000");
  assert.equal(formatCoordinates([0, 0]), "0.00000, 0.00000");
  for (const invalid of [null, undefined, "", [], [90], [91, 106], [20, -181]]) {
    assert.equal(formatCoordinates(invalid), "");
  }
});

test("storefront workshop list follows every page including an exact multiple", async t => {
  const { loadRegisteredWorkshops } = await import("../src/data/storefront-workshops.js");
  for (const total of [100, 101, 200]) {
    const rows = Array.from({ length: total }, (_, id) => ({ id }));
    let calls = 0;
    const fetchPage = async path => {
      const page = Number(new URL(path, "http://localhost").searchParams.get("page"));
      assert.equal(page, ++calls);
      return { data: rows.slice((page - 1) * 100, page * 100), pagination: { hasNext: page * 100 < total } };
    };
    assert.deepEqual(await loadRegisteredWorkshops(undefined, fetchPage), rows);
    assert.equal(calls, Math.ceil(total / 100));
  }
});
