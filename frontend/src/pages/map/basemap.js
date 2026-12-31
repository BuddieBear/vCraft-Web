const detailedStyleUrl = "https://tiles.openfreemap.org/styles/liberty";
const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Cộng đồng đóng góp';
const detailedAttribution = '<a href="https://openfreemap.org/">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> ' + osmAttribution;
let leafletReady;
let maplibreReady;

const libraryTimeout = 10000;

function loadAsset(element, signal) {
  return new Promise((resolve, reject) => {
    const timer = signal ? undefined : setTimeout(fail, libraryTimeout);
    function cleanup() {
      clearTimeout(timer);
      element.removeEventListener("load", loaded);
      element.removeEventListener("error", fail);
      signal?.removeEventListener("abort", fail);
    }
    function loaded() {
      cleanup();
      resolve();
    }
    function fail() {
      cleanup();
      element.remove();
      reject(new Error("Chưa tải được thư viện bản đồ."));
    }
    element.addEventListener("load", loaded);
    element.addEventListener("error", fail);
    signal?.addEventListener("abort", fail);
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
    // Share one deadline across the import and bridge, independent of any one map's lifetime.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), libraryTimeout);
    try {
      window.maplibregl = await Promise.race([
        import("/vendor/maplibre/maplibre-gl.mjs"),
        new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason))),
      ]);
      if (!L.maplibreGL) {
        const script = document.createElement("script");
        script.src = "/vendor/maplibre-leaflet.js";
        await loadAsset(script, controller.signal);
        if (!L.maplibreGL) {
          script.remove();
          throw new Error("Chưa tải được thư viện bản đồ.");
        }
      }
    } finally {
      clearTimeout(timer);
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
  const library = loadMaplibre(L);
  const timer = setTimeout(cancel, libraryTimeout);
  signal.addEventListener("abort", cancel, { once: true });
  let style;
  try {
    const preparation = Promise.all([
      fetch(detailedStyleUrl, { signal: controller.signal }).then(response => {
        if (!response.ok) throw new Error("Không tải được cấu hình bản đồ.");
        return response.json();
      }),
      library,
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

function streetBasemap(L, map, message, retry, signal) {
  const layer = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 20,
      maxNativeZoom: 19,
      attribution: "Tiles &copy; Esri &mdash; Source: Esri, TomTom, Garmin, OpenStreetMap contributors",
    },
  );
  const tiles = new Map();
  let failed = false;
  let loaded = false;
  let timedOut = false;
  let timer;
  let active = false;
  function pause() {
    active = false;
    tiles.clear();
    clearTimeout(timer);
  }
  signal.addEventListener("abort", pause, { once: true });
  function begin() {
    if (!active) return;
    failed = loaded = timedOut = false;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      report();
    }, 12000);
  }
  layer.on("loading", begin);
  function record(event, ok) {
    if (!active) return;
    if (event?.tile) tiles.set(event.tile, { ok, zoom: event.coords.z });
    else if (ok) loaded = true;
    else failed = true;
    if (timedOut) report();
  }
  layer.on("tileloadstart", event => {
    if (active) tiles.set(event.tile, { ok: null, zoom: event.coords.z });
  });
  layer.on("tileerror", event => record(event, false));
  layer.on("tileload", event => record(event, true));
  layer.on("tileunload", event => tiles.delete(event.tile));
  function report() {
    if (!active || !map._container) return;
    let hasSuccess = loaded;
    let hasError = failed || (timedOut && !tiles.size);
    if (tiles.size) {
      const view = map.getContainer().getBoundingClientRect();
      const currentZoom = Math.min(19, Math.round(map.getZoom()));
      for (const [tile, { ok, zoom }] of tiles) {
        if (zoom !== currentZoom) continue;
        const rect = tile.getBoundingClientRect();
        if (rect.right <= view.left || rect.left >= view.right ||
            rect.bottom <= view.top || rect.top >= view.bottom) continue;
        if (ok) hasSuccess = true;
        else hasError = true;
      }
    }
    if (!hasError && hasSuccess) {
      message.textContent = "Đang dùng bản đồ tiêu chuẩn.";
      retry.textContent = "Thử tải nền chi tiết";
    } else if (hasSuccess) {
      message.textContent = "Một phần nền bản đồ chưa tải được.";
      retry.textContent = "Thử tải nền chi tiết";
    } else if (hasError) {
      message.textContent = "Chưa tải được nền bản đồ. Ghim và danh sách xưởng kèm tọa độ vẫn có thể sử dụng.";
      retry.textContent = "Thử tải lại";
    }
  }
  layer.on("load", () => {
    clearTimeout(timer);
    timer = undefined;
    timedOut = false;
    report();
  });
  map.on("moveend", () => {
    if (!timer || timedOut) report();
  });
  function show() {
    active = true;
    begin();
    if (map.hasLayer?.(layer)) layer.redraw?.();
    else layer.addTo(map);
  }
  return { show, pause, remove: () => layer.removeFrom?.(map) };
}

function satelliteBasemap(L, map) {
  let group = null;
  function ensureGroup() {
    if (group) return group;
    const imagery = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 20,
        maxNativeZoom: 18,
        attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics",
      },
    );
    const labels = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 20,
        maxNativeZoom: 19,
        attribution: "Labels &copy; Esri",
      },
    );
    group = L.layerGroup ? L.layerGroup([imagery, labels]) : imagery;
    return group;
  }
  return {
    show() {
      if (!map._container) return;
      const layer = ensureGroup();
      if (!map.hasLayer?.(layer)) layer.addTo(map);
    },
    remove() {
      group?.removeFrom?.(map);
    },
  };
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

export function addBasemap(L, map, feedback, { initialMode = "vector" } = {}) {
  const retry = feedback.querySelector("button");
  const message = feedback.querySelector("span");
  const listenerController = new AbortController();
  const street = streetBasemap(L, map, message, retry, listenerController.signal);
  const satellite = satelliteBasemap(L, map);
  let activeVector = null;
  let currentMode = initialMode;
  let pending = false;

  map.once("unload", () => listenerController.abort());

  function clearVector() {
    if (!activeVector) return;
    if (!activeVector.getMaplibreMap?.()) activeVector.onRemove = () => activeVector.getContainer()?.remove();
    activeVector.removeFrom?.(map);
    activeVector = null;
  }

  function showStreet(fallbackText) {
    if (!map._container) return;
    currentMode = "street";
    satellite.remove();
    clearVector();
    feedback.hidden = false;
    message.textContent = fallbackText || "Đang tải bản đồ tiêu chuẩn…";
    retry.textContent = "Thử tải nền chi tiết";
    street.show();
  }

  function showSatellite() {
    if (!map._container) return;
    currentMode = "satellite";
    street.pause();
    street.remove();
    clearVector();
    satellite.show();
    feedback.hidden = false;
    message.textContent = "Đang xem ảnh vệ tinh (Esri World Imagery + nhãn đường).";
    retry.textContent = "Thử tải nền chi tiết";
  }

  async function tryDetailed() {
    if (pending || !map._container) return;
    pending = true;
    currentMode = "vector";
    street.pause();
    satellite.remove();
    retry.disabled = true;
    message.textContent = "Đang tải nền bản đồ chi tiết…";
    feedback.hidden = false;
    let vector;
    try {
      const style = await loadDetailedStyle(L, listenerController.signal);
      if (!map._container || listenerController.signal.aborted || currentMode !== "vector") return;
      vector = L.maplibreGL({ style, interactive: false, attributionControl: { customAttribution: detailedAttribution } });
      vector.addTo(map);
      const gl = vector.getMaplibreMap();
      await waitForVector(gl, listenerController.signal);
      if (!map._container || listenerController.signal.aborted || currentMode !== "vector") {
        vector.removeFrom?.(map);
        return;
      }
      activeVector = vector;
      function onFailure() {
        gl.off("error", onFailure);
        gl.off("webglcontextlost", onFailure);
        queueMicrotask(() => {
          if (!listenerController.signal.aborted && map.hasLayer?.(vector)) {
            showStreet("Chưa tải được nền chi tiết. Đang tải bản đồ tiêu chuẩn…");
          }
        });
      }
      gl.once("error", onFailure);
      gl.once("webglcontextlost", onFailure);
      street.remove();
      feedback.hidden = true;
    } catch {
      if (!listenerController.signal.aborted && map._container && currentMode === "vector") {
        if (vector) {
          if (!vector.getMaplibreMap?.()) vector.onRemove = () => vector.getContainer()?.remove();
          vector.removeFrom?.(map);
        }
        showStreet("Chưa tải được nền chi tiết. Đang tải bản đồ tiêu chuẩn…");
      }
    } finally {
      pending = false;
      retry.disabled = false;
    }
  }

  retry.addEventListener("click", tryDetailed, { signal: listenerController.signal });
  if (map._container) {
    if (initialMode === "street") showStreet("Đang tải bản đồ đường phố…");
    else if (initialMode === "satellite") showSatellite();
    else tryDetailed();
  }

  return {
    setMode(mode) {
      if (mode === "satellite") showSatellite();
      else if (mode === "vector") tryDetailed();
      else showStreet("Đang tải bản đồ đường phố…");
    },
    getMode: () => currentMode,
  };
}
