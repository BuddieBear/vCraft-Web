const detailedStyleUrl = "https://tiles.openfreemap.org/styles/liberty";
const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Cộng đồng đóng góp';
const detailedAttribution = '<a href="https://openfreemap.org/">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> ' + osmAttribution;
let leafletReady;
let maplibreReady;

function loadAsset(element) {
  return new Promise((resolve, reject) => {
    element.addEventListener("load", resolve, { once: true });
    element.addEventListener("error", () => {
      element.remove();
      reject(new Error("Chưa tải được thư viện bản đồ."));
    }, { once: true });
    if (!element.isConnected) document.head.append(element);
  });
}

export function loadLeaflet() {
  leafletReady ??= (async () => {
    const href = "/vendor/leaflet/leaflet.css";
    const css = document.head.querySelector(`link[rel="stylesheet"][href="${href}"]`) || document.createElement("link");
    if (!css.isConnected) {
      css.rel = "stylesheet";
      css.href = href;
    }
    if (!css.sheet) await loadAsset(css);
    if (!window.L) {
      const script = document.createElement("script");
      script.src = "/vendor/leaflet/leaflet.js";
      await loadAsset(script);
      if (!window.L) {
        script.remove();
        throw new Error("Chưa tải được thư viện bản đồ.");
      }
    }
    return window.L;
  })().catch(error => {
    leafletReady = undefined;
    throw error;
  });
  return leafletReady;
}

function loadMaplibre(L) {
  maplibreReady ??= (async () => {
    window.maplibregl = await import("/vendor/maplibre/maplibre-gl.mjs");
    if (!L.maplibreGL) {
      const script = document.createElement("script");
      script.src = "/vendor/maplibre-leaflet.js";
      await loadAsset(script);
    }
  })().catch(error => {
    maplibreReady = undefined;
    throw error;
  });
  return maplibreReady;
}

async function loadDetailedStyle(L, signal) {
  if (!document.createElement("canvas").getContext("webgl2")) {
    throw new Error("Thiết bị chưa hỗ trợ đồ họa bản đồ vector.");
  }
  // Dynamic imports and the Leaflet bridge cannot be cancelled by fetch's signal.
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 10000);
  signal.addEventListener("abort", cancel, { once: true });
  let style;
  try {
    const preparation = Promise.all([
      fetch(detailedStyleUrl, { signal: controller.signal }).then(response => {
        if (!response.ok) throw new Error("Không tải được cấu hình bản đồ.");
        return response.json();
      }),
      loadMaplibre(L),
    ]);
    [style] = await Promise.race([
      preparation,
      new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true })),
    ]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
  style.layers = style.layers.filter(layer => layer.id !== "building-3d");
  const buildings = style.layers.find(layer => layer.id === "building");
  if (buildings) {
    delete buildings.maxzoom;
    buildings.paint = { "fill-color": "#c9b9a9", "fill-outline-color": "#a89787" };
  }
  return style;
}

function rasterBasemap(L, message, retry, signal) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const url = local
    ? "https://tiles.stadiamaps.com/tiles/osm_bright/{z}/{x}/{y}{r}.png"
    : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const attribution = local
    ? '&copy; <a href="https://stadiamaps.com/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> ' + osmAttribution
    : osmAttribution;
  const layer = L.tileLayer(url, { maxZoom: 20, maxNativeZoom: local ? 20 : 19, attribution });
  let failed = false;
  let loaded = false;
  let timer;
  let active = false;
  function pause() {
    active = false;
    clearTimeout(timer);
  }
  signal.addEventListener("abort", pause, { once: true });
  function begin() {
    if (!active) return;
    failed = loaded = false;
    clearTimeout(timer);
    // Leaflet may never emit load if a single tile remains pending.
    timer = setTimeout(() => report(true), 12000);
  }
  layer.on("loading", begin);
  layer.on("tileerror", () => { failed = true; });
  layer.on("tileload", () => { loaded = true; });
  function report(timedOut = false) {
    if (!active) return;
    retry.textContent = !loaded ? "Thử tải lại" : "Thử tải nền chi tiết";
    message.textContent = !failed && !timedOut && loaded
      ? "Đang dùng bản đồ tiêu chuẩn."
      : loaded
      ? "Một phần nền bản đồ chưa tải được."
      : "Chưa tải được nền bản đồ. Ghim và danh sách xưởng kèm tọa độ vẫn có thể sử dụng.";
  }
  layer.on("load", () => {
    clearTimeout(timer);
    report();
  });
  function show(map) {
    active = true;
    // Redraw can reuse an unfinished batch without a new loading event.
    begin();
    if (map.hasLayer(layer)) layer.redraw();
    else layer.addTo(map);
  }
  return { show, pause, remove: map => layer.removeFrom(map) };
}

function waitForVector(gl, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Đã hủy tải nền bản đồ."));
      return;
    }
    const timeout = setTimeout(onError, 14000);
    function cleanup() {
      clearTimeout(timeout);
      gl.off("load", onLoad);
      gl.off("error", onError);
      gl.off("webglcontextlost", onError);
      signal?.removeEventListener("abort", onError);
    }
    function onLoad() {
      cleanup();
      resolve();
    }
    function onError() {
      cleanup();
      reject(new Error("Chưa tải được nền bản đồ chi tiết."));
    }
    gl.once("load", onLoad);
    gl.once("error", onError);
    gl.once("webglcontextlost", onError);
    signal?.addEventListener("abort", onError, { once: true });
  });
}

export function addBasemap(L, map, feedback) {
  const retry = feedback.querySelector("button");
  const message = feedback.querySelector("span");
  const listenerController = new AbortController();
  const raster = rasterBasemap(L, message, retry, listenerController.signal);
  map.once("unload", () => listenerController.abort());
  let pending = false;

  function useRaster(vector) {
    if (!map._container) return;
    if (vector) {
      if (!vector.getMaplibreMap()) vector.onRemove = () => vector.getContainer()?.remove();
      vector.removeFrom(map);
    }
    feedback.hidden = false;
    message.textContent = "Chưa tải được nền chi tiết. Đang tải bản đồ tiêu chuẩn…";
    retry.textContent = "Thử tải nền chi tiết";
    raster.show(map);
  }

  async function tryDetailed() {
    if (pending || !map._container) return;
    pending = true;
    raster.pause();
    retry.disabled = true;
    message.textContent = "Đang tải nền bản đồ chi tiết…";
    feedback.hidden = false;
    let vector;
    try {
      const style = await loadDetailedStyle(L, listenerController.signal);
      if (!map._container || listenerController.signal.aborted) return;
      vector = L.maplibreGL({ style, interactive: false, attributionControl: { customAttribution: detailedAttribution } });
      vector.addTo(map);
      const gl = vector.getMaplibreMap();
      await waitForVector(gl, listenerController.signal);
      if (!map._container || listenerController.signal.aborted) return;
      function onFailure() {
        gl.off("error", onFailure);
        gl.off("webglcontextlost", onFailure);
        queueMicrotask(() => { if (!listenerController.signal.aborted && map.hasLayer(vector)) useRaster(vector); });
      }
      gl.once("error", onFailure);
      gl.once("webglcontextlost", onFailure);
      raster.remove(map);
      feedback.hidden = true;
    } catch {
      if (!listenerController.signal.aborted && map._container) useRaster(vector);
    } finally {
      pending = false;
      retry.disabled = false;
    }
  }

  retry.addEventListener("click", tryDetailed, { signal: listenerController.signal });
  tryDetailed();
}
