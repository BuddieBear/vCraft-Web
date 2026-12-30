const MAPLIBRE_CSS_URL = "/vendor/maplibre/maplibre-gl.css";
const MAPLIBRE_ESM_URL = "/vendor/maplibre/maplibre-gl.mjs";
const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const BUILDINGS_GEOJSON_URL = "/public/maps/nha-xa-buildings.geojson";
const LIBRARY_TIMEOUT_MS = 10000;

let maplibreReady;

export function hasWebGL2() {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas?.getContext?.("webgl2"));
  } catch {
    return false;
  }
}

export function enhanceVietnameseStyle(style) {
  if (!style || !Array.isArray(style.layers)) return style;
  return {
    ...style,
    layers: style.layers.map(layer => {
      if (layer.id === "building-3d") {
        return {
          ...layer,
          paint: {
            ...layer.paint,
            "fill-extrusion-color": "#d8c6b0",
            "fill-extrusion-opacity": 0.78,
          },
        };
      }
      const field = layer.layout?.["text-field"];
      if (layer.type === "symbol" && field) {
        const serialized = JSON.stringify(field);
        if (/name_en|name:latin|"name"/.test(serialized) && !serialized.includes("name:vi")) {
          return {
            ...layer,
            layout: {
              ...layer.layout,
              "text-field": ["coalesce", ["get", "name:vi"], ["get", "name"], ["get", "name:latin"], ["get", "name_en"]],
            },
          };
        }
      }
      return layer;
    }),
  };
}

export function buildSatelliteStyle() {
  return {
    version: 8,
    sources: {
      "esri-imagery": {
        type: "raster",
        tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
        tileSize: 256,
        maxzoom: 18,
        attribution: "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics",
      },
      "esri-labels": {
        type: "raster",
        tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"],
        tileSize: 256,
        maxzoom: 19,
        attribution: "Labels &copy; Esri",
      },
    },
    layers: [
      { id: "esri-imagery-layer", type: "raster", source: "esri-imagery" },
      { id: "esri-labels-layer", type: "raster", source: "esri-labels" },
    ],
  };
}

function loadCss(href) {
  return new Promise((resolve, reject) => {
    const existing = document.head.querySelector(`link[rel="stylesheet"][href="${href}"]`);
    if (existing?.sheet) {
      resolve();
      return;
    }
    const link = existing || document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    const timer = setTimeout(() => {
      cleanup();
      link.remove();
      reject(new Error("Chưa tải được giao diện bản đồ."));
    }, LIBRARY_TIMEOUT_MS);
    function cleanup() {
      clearTimeout(timer);
      link.removeEventListener("load", onLoad);
      link.removeEventListener("error", onError);
    }
    function onLoad() {
      cleanup();
      resolve();
    }
    function onError() {
      cleanup();
      link.remove();
      reject(new Error("Chưa tải được giao diện bản đồ."));
    }
    link.addEventListener("load", onLoad);
    link.addEventListener("error", onError);
    if (!link.isConnected) document.head.append(link);
  });
}

export function loadMapLibre() {
  maplibreReady ??= (async () => {
    await loadCss(MAPLIBRE_CSS_URL);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LIBRARY_TIMEOUT_MS);
    try {
      const mod = await Promise.race([
        import(MAPLIBRE_ESM_URL),
        new Promise((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("Hết thời gian tải MapLibre.")), { once: true })),
      ]);
      const ml = mod?.Map ? mod : mod?.default;
      if (!ml?.Map) throw new Error("Không tìm thấy MapLibre GL JS.");
      return ml;
    } finally {
      clearTimeout(timer);
    }
  })().catch(error => {
    maplibreReady = undefined;
    throw error;
  });
  return maplibreReady;
}

export async function fetchVectorStyle(signal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, LIBRARY_TIMEOUT_MS);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const response = await fetch(OPENFREEMAP_STYLE_URL, { signal: controller.signal });
    if (!response.ok) throw new Error("Không tải được cấu hình bản đồ vector.");
    return enhanceVietnameseStyle(await response.json());
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export function createMapLibreAdapter(ml, mapNode, {
  embedded = false,
  initialCenter,
  initialZoom = 16.4,
  initialPitch = 48,
  initialBearing = -14,
  vectorStyle,
  signal,
  onUserMove,
}) {
  let currentMode = "vector";
  let is3d = initialPitch > 0;
  let regionalMode = false;
  let activePopup = null;
  let activePopupAnchor = null;
  let buildingsGeoJson = null;
  let styleReady = false;
  let workshopMarkers = [];
  let workshopCaptions = [];
  let localLandmarkMarkers = [];
  let regionalLandmarkMarkers = [];
  let onBuildingsStatus = () => {};

  const CAPTION_ZOOM_THRESHOLD = 15.6;
  function syncCaptions() {
    const hidden = gl.getZoom() < CAPTION_ZOOM_THRESHOLD;
    for (const captionEl of workshopCaptions) captionEl.hidden = hidden;
  }

  const gl = new ml.Map({
    container: mapNode,
    style: vectorStyle,
    center: [initialCenter[1], initialCenter[0]],
    zoom: initialZoom,
    pitch: initialPitch,
    bearing: initialBearing,
    maxZoom: 20,
    maxPitch: 60,
    scrollZoom: !embedded,
    attributionControl: { compact: true },
  });

  const nav = new ml.NavigationControl({ visualizePitch: true });
  gl.addControl(nav, "top-right");
  gl.addControl(new ml.ScaleControl({ maxWidth: 110, unit: "metric" }), "bottom-left");

  for (const [selector, label] of [
    [".maplibregl-ctrl-zoom-in", "Phóng to"],
    [".maplibregl-ctrl-zoom-out", "Thu nhỏ"],
    [".maplibregl-ctrl-compass", "Đặt lại hướng Bắc"],
  ]) {
    const control = mapNode.querySelector(selector);
    if (control) {
      control.setAttribute("aria-label", label);
      control.title = label;
    }
  }

  gl.on("dragstart", () => onUserMove?.());
  gl.on("zoomstart", event => { if (event?.originalEvent) onUserMove?.(); });
  gl.on("zoom", syncCaptions);

  function attachBuildingsLayer() {
    if (!buildingsGeoJson || currentMode !== "vector") return;
    if (!gl.getSource("nha-xa-buildings")) {
      gl.addSource("nha-xa-buildings", {
        type: "geojson",
        data: buildingsGeoJson,
        attribution: '<a href="https://docs.overturemaps.org/attribution/#buildings">Overture Maps Foundation</a>',
      });
    }
    if (!gl.getLayer("nha-xa-buildings-3d")) {
      gl.addLayer({
        id: "nha-xa-buildings-3d",
        type: "fill-extrusion",
        source: "nha-xa-buildings",
        minzoom: 14.5,
        paint: {
          "fill-extrusion-color": "#d6c1a7",
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 16.5, 7.5],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.85,
        },
      });
    }
    if (!gl.getLayer("nha-xa-buildings-outline")) {
      gl.addLayer({
        id: "nha-xa-buildings-outline",
        type: "line",
        source: "nha-xa-buildings",
        minzoom: 14.5,
        paint: {
          "line-color": "#8c7056",
          "line-width": 0.8,
          "line-opacity": 0.65,
        },
      });
    }
  }

  gl.on("style.load", () => {
    styleReady = true;
    if (currentMode === "vector") attachBuildingsLayer();
  });

  fetch(BUILDINGS_GEOJSON_URL, { signal })
    .then(response => {
      if (!response.ok) throw new Error("Không tải được dữ liệu công trình.");
      return response.json();
    })
    .then(data => {
      if (signal?.aborted) return;
      buildingsGeoJson = data;
      // Not isStyleLoaded(): it stays false while tiles load, and then nothing would ever add the layer.
      if (styleReady) attachBuildingsLayer();
    })
    .catch(() => {
      if (!signal?.aborted) onBuildingsStatus("Chưa tải được lớp công trình.");
    });

  function closePopup() {
    if (activePopup) {
      activePopup.remove();
      activePopup = null;
      activePopupAnchor = null;
    }
  }

  // The popup belongs to the spread pin, not to the shared anchor in the middle of its ring.
  function pinPopupOffsets([dx, dy]) {
    const up = [dx, dy - 18], down = [dx, dy + 18];
    return { center: [dx, dy], top: down, "top-left": down, "top-right": down, bottom: up, "bottom-left": up, "bottom-right": up, left: [dx + 18, dy], right: [dx - 18, dy] };
  }

  function openPopupAt(point, domContent, anchorEl, { maxWidth = "300px", offset = 20 } = {}) {
    closePopup();
    const popup = new ml.Popup({
      closeButton: true,
      closeOnClick: true,
      offset,
      maxWidth: Math.min(parseInt(maxWidth, 10), mapNode.clientWidth - 16) + "px",
      anchor: "bottom",
    })
      .setLngLat([point[1], point[0]])
      .setDOMContent(domContent)
      .addTo(gl);
    const popupEl = popup.getElement();
    popupEl?.querySelector(".maplibregl-popup-close-button")?.setAttribute("aria-label", "Đóng thông tin trên bản đồ");
    popupEl?.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      closePopup();
      anchorEl?.focus?.({ preventScroll: true });
    });
    popup.on("close", () => {
      if (activePopup === popup) {
        activePopup = null;
        activePopupAnchor = null;
      }
    });
    activePopup = popup;
    activePopupAnchor = anchorEl ?? null;
    revealPopup(popupEl);
    return popup;
  }

  // MapLibre has no auto-pan. The popup stays above its pin, so one pan brings all of it into the map.
  function revealPopup(popupEl, retry = true) {
    if (!popupEl) return;
    const box = popupEl.getBoundingClientRect(), frame = mapNode.getBoundingClientRect();
    const shift = (low, high, min, max) => low < min ? low - min : high > max ? high - max : 0;
    const dx = shift(box.left, box.right, frame.left + 8, frame.right - 8);
    const dy = shift(box.top, box.bottom, frame.top + 8, frame.bottom - 8);
    if (!dx && !dy) return;
    // A tilted view moves by a little less or more than asked, so check once again.
    if (retry) gl.once("moveend", () => popupEl.isConnected && revealPopup(popupEl, false));
    gl.panBy([dx, dy], { duration: 250 });
  }

  function clearMarkers(list) {
    for (const marker of list) marker.remove();
    list.length = 0;
  }

  function createLandmarkMarker(place) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "map-landmark-marker";
    el.setAttribute("aria-label", place.name);
    const dot = document.createElement("span");
    dot.className = "map-landmark-dot";
    const text = document.createElement("span");
    text.className = "map-landmark-text";
    text.textContent = place.name;
    el.append(dot, text);

    const popup = document.createElement("div");
    popup.className = "map-workshop";
    const heading = document.createElement("h3");
    heading.textContent = place.name;
    const detail = document.createElement("p");
    detail.textContent = place.description;
    popup.append(heading, detail);
    if (place.source) {
      const link = document.createElement("a");
      link.href = place.source;
      link.textContent = "Xem vị trí khu vực trên Mapcarta";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      popup.append(link);
    }

    el.addEventListener("click", event => {
      event.stopPropagation();
      openPopupAt(place.point, popup, el, { maxWidth: "260px" });
    });
    el.addEventListener("keydown", event => {
      if (event.key === "Escape") closePopup();
    });
    return new ml.Marker({ element: el, anchor: "center" }).setLngLat([place.point[1], place.point[0]]);
  }

  function syncMarkerVisibility() {
    for (const m of localLandmarkMarkers) {
      if (regionalMode) m.remove();
      else m.addTo(gl);
    }
    for (const m of workshopMarkers) {
      if (regionalMode) m.remove();
      else m.addTo(gl);
    }
    for (const m of regionalLandmarkMarkers) {
      if (regionalMode) m.addTo(gl);
      else m.remove();
    }
  }

  return {
    engine: "maplibre",
    setBuildingsStatusHandler(fn) {
      onBuildingsStatus = fn;
    },
    getSize() {
      const rect = mapNode.getBoundingClientRect();
      return { x: rect.width || 800, y: rect.height || 500 };
    },
    getZoom() {
      return gl.getZoom();
    },
    resize() {
      gl.resize();
    },
    flyTourStop({ point, zoom = 17.2, pitch = 55, bearing = -18, duration = 1800 }) {
      gl.flyTo({
        center: [point[1], point[0]],
        zoom,
        pitch,
        bearing,
        duration,
        essential: true,
      });
    },
    latLngToContainerPoint(point) {
      return gl.project([point[1], point[0]]);
    },
    closePopup,
    onceMoveEnd(cb) {
      gl.once("moveend", cb);
    },
    setView(point, zoom, { animate = true } = {}) {
      const options = {
        center: [point[1], point[0]],
        zoom,
        pitch: is3d ? 48 : 0,
      };
      if (animate) gl.flyTo({ ...options, duration: 650, essential: true });
      else gl.jumpTo(options);
    },
    fitBounds(points, { padding = { top: 48, right: 68, bottom: 54, left: 44 }, maxZoom = 17, animate = true } = {}) {
      if (!points.length) return;
      if (points.length === 1) {
        this.setView(points[0], Math.min(maxZoom, 17.2), { animate });
        return;
      }
      const resolvedPadding = typeof padding === "number"
        ? { top: padding, right: Math.max(padding, 68), bottom: padding, left: padding }
        : padding;
      const bounds = new ml.LngLatBounds([points[0][1], points[0][0]], [points[0][1], points[0][0]]);
      for (const point of points.slice(1)) bounds.extend([point[1], point[0]]);
      gl.fitBounds(bounds, { padding: resolvedPadding, maxZoom, duration: animate ? 600 : 0 });
    },
    setStyleMode(mode) {
      if (mode === currentMode) return;
      currentMode = mode;
      gl.setStyle(mode === "satellite" ? buildSatelliteStyle() : vectorStyle);
    },
    set3D(enabled) {
      is3d = Boolean(enabled);
      gl.easeTo({
        pitch: is3d ? 48 : 0,
        bearing: is3d ? -14 : 0,
        duration: 500,
      });
    },
    is3D: () => is3d,
    setLandmarkMarkers(localPlaces, regionalPlaces) {
      clearMarkers(localLandmarkMarkers);
      clearMarkers(regionalLandmarkMarkers);
      localLandmarkMarkers = localPlaces.map(createLandmarkMarker);
      regionalLandmarkMarkers = regionalPlaces.map(createLandmarkMarker);
      syncMarkerVisibility();
    },
    setRegionalMode(active) {
      if (regionalMode === active) return;
      closePopup();
      regionalMode = Boolean(active);
      syncMarkerVisibility();
    },
    clearWorkshopMarkers() {
      closePopup();
      clearMarkers(workshopMarkers);
      workshopCaptions = [];
    },
    addWorkshopMarker({ point, label, offset, area, referenceOnly, open, text, spiderLine, popupElement }) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "workshop-pin numbered maplibregl-marker" + (area ? " is-area" : "") + (referenceOnly ? " is-reference" : "") + (open ? " is-open" : "");
      btn.setAttribute("aria-label", label);
      btn.title = label;

      const pin = document.createElement("div");
      pin.className = "map-pin-number";
      pin.textContent = text;
      let lineEl = null;
      if (spiderLine) {
        lineEl = document.createElement("i");
        lineEl.style.width = spiderLine.width + "px";
        lineEl.style.transform = spiderLine.transform;
        pin.append(lineEl);
      }

      const hoverLabel = document.createElement("span");
      hoverLabel.className = "map-pin-hover-label";
      hoverLabel.textContent = label;
      let captionEl = null;
      if (!referenceOnly) {
        captionEl = document.createElement("span");
        captionEl.className = "map-pin-caption";
        captionEl.textContent = label;
        captionEl.hidden = gl.getZoom() < CAPTION_ZOOM_THRESHOLD;
        btn.append(pin, captionEl, hoverLabel);
      } else {
        btn.append(pin, hoverLabel);
      }

      const baseOffset = Array.isArray(offset) ? offset : [0, 0];
      // Shared pins stay spread at every zoom so none of them is ever stacked under another.
      const marker = new ml.Marker({ element: btn, offset: baseOffset, anchor: "center" }).setLngLat([point[1], point[0]]);
      const openMarkerPopup = () => openPopupAt(point, popupElement, btn, { maxWidth: "300px", offset: pinPopupOffsets(baseOffset) });
      btn.addEventListener("click", event => {
        event.stopPropagation();
        openMarkerPopup();
      });
      btn.addEventListener("keydown", event => {
        if (event.key === "Escape") closePopup();
      });
      workshopMarkers.push(marker);
      if (captionEl) workshopCaptions.push(captionEl);
      if (!regionalMode) marker.addTo(gl);
      return {
        focus() {
          btn.focus({ preventScroll: true });
          openMarkerPopup();
        },
      };
    },
    remove() {
      closePopup();
      clearMarkers(workshopMarkers);
      clearMarkers(localLandmarkMarkers);
      clearMarkers(regionalLandmarkMarkers);
      gl.remove();
    },
  };
}
