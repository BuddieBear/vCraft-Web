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
  const timeoutSignal = AbortSignal.timeout(10000);
  const fetchSignal = signal && typeof AbortSignal.any === "function"
    ? AbortSignal.any([timeoutSignal, signal])
    : signal || timeoutSignal;
  const [response] = await Promise.all([
    fetch(detailedStyleUrl, { signal: fetchSignal }),
    loadMaplibre(L),
  ]);
  if (!response.ok) throw new Error("Không tải được cấu hình bản đồ.");
  const style = await response.json();
  style.layers = style.layers.filter(layer => layer.id !== "building-3d");
  const buildings = style.layers.find(layer => layer.id === "building");
  if (buildings) {
    delete buildings.maxzoom;
    buildings.paint = { "fill-color": "#c9b9a9", "fill-outline-color": "#a89787" };
  }
  return style;
}

function rasterBasemap(L, message, retry) {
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
  layer.on("loading", () => { failed = false; loaded = false; });
  layer.on("tileerror", () => { failed = true; });
  layer.on("tileload", () => { loaded = true; });
  layer.on("load", () => {
    retry.textContent = failed && !loaded ? "Thử tải lại" : "Thử tải nền chi tiết";
    message.textContent = !failed
      ? "Đang dùng bản đồ tiêu chuẩn."
      : loaded
      ? "Một phần nền bản đồ chưa tải được."
      : "Chưa tải được nền bản đồ. Ghim và danh sách xưởng kèm tọa độ vẫn có thể sử dụng.";
  });
  return layer;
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
  const raster = rasterBasemap(L, message, retry);
  const listenerController = new AbortController();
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
    if (map.hasLayer(raster)) raster.redraw();
    else raster.addTo(map);
  }

  async function tryDetailed() {
    if (pending || !map._container) return;
    pending = true;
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
      raster.removeFrom(map);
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
