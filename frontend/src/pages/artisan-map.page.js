import { request } from "../api/http.js";
import { icon } from "../components/ui.js";
import { referenceWorkshopPath, sitePaths } from "../site-paths.js";

const village = [20.66024, 106.02325]; // OpenStreetMap node 9959123317.
const villageBounds = [[20.6594, 106.0145], [20.6694, 106.030]];
const landmarks = [
  { name: "Làng lụa Nha Xá", point: village, description: "Làng dệt lụa truyền thống ở phường Duy Tân, Ninh Bình." },
  { name: "Đền Lảnh Giang", point: [20.6689599, 106.0253848], description: "Di tích ở tổ dân phố Yên Lạc, bên sông Hồng." },
];
const pageSize = 100;
const detailedStyleUrl = "https://tiles.openfreemap.org/styles/liberty";
const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Cộng đồng đóng góp';
const detailedAttribution = '<a href="https://openfreemap.org/">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> ' + osmAttribution;
const buildingAttribution = '<a href="https://docs.overturemaps.org/attribution/#buildings">Overture Maps Foundation</a>';
const coordinateFormat = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 5, maximumFractionDigits: 5 });
let leafletReady;
let maplibreReady;

export function workshopPoint(workshop) {
  const { latitude, longitude } = workshop ?? {};
  const coordinates = [latitude, longitude];
  if (!coordinates.every(value => typeof value === "number" || (typeof value === "string" && value.trim()))) return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? [lat, lng] : null;
}

export function formatCoordinates(point) {
  if (!Array.isArray(point) || point.length !== 2) return "";
  const coordinates = workshopPoint({ latitude: point[0], longitude: point[1] });
  return coordinates ? coordinates.map(value => coordinateFormat.format(value)).join(", ") : "";
}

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

function loadLeaflet() {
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

async function loadDetailedStyle(L) {
  if (!document.createElement("canvas").getContext("webgl2")) {
    throw new Error("Thiết bị chưa hỗ trợ đồ họa bản đồ vector.");
  }
  const [response] = await Promise.all([
    fetch(detailedStyleUrl, { signal: AbortSignal.timeout(10000) }),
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

async function loadRegisteredWorkshops(signal) {
  const workshops = [];
  for (let page = 1; ; page++) {
    const { data, pagination } = await request(`/artisans?storefront=true&limit=${pageSize}&page=${page}`, { signal });
    workshops.push(...data);
    if (!pagination?.hasNext || data.length < pageSize) return workshops;
  }
}

function workshopInfo(workshop, tag, { headingTag, showCoordinates = false, point = workshopPoint(workshop) }) {
  const card = document.createElement(tag);
  card.className = "map-workshop";
  const heading = document.createElement(headingTag);
  heading.textContent = workshop.workshopName;
  const badge = document.createElement("span");
  const open = workshop.isOpenForVisitors === true;
  badge.className = "map-visitor-badge " + (open ? "is-open" : "is-closed");
  badge.textContent = open ? "Đang đón khách trải nghiệm" : "Chưa mở cửa đón khách";
  card.append(heading, badge);
  for (const text of [workshop.address?.trim() || "Địa chỉ chưa công bố", workshop.hours]) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    card.append(paragraph);
  }
  if (showCoordinates || workshop.areaPoint) {
    const coordinates = document.createElement("p");
    coordinates.className = "map-coordinates";
    const note = "Ghim khu vực · liên hệ để xác nhận điểm đến";
    if (showCoordinates) {
      coordinates.textContent = point ? "Tọa độ · " + formatCoordinates(point) : "Chưa có tọa độ công khai.";
      if (point && workshop.areaPoint) coordinates.append(" · " + note);
    } else coordinates.textContent = note;
    card.append(coordinates);
  }
  const actions = document.createElement("div");
  actions.className = "map-workshop-actions";
  for (const [label, href] of [[workshop.action, workshop.href], [workshop.productsAction, workshop.productsHref]]) {
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = href;
    link.textContent = label;
    actions.append(link);
  }
  card.append(actions);
  return card;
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

function waitForVector(gl) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(onError, 14000);
    function cleanup() {
      clearTimeout(timeout);
      gl.off("load", onLoad);
      gl.off("error", onError);
      gl.off("webglcontextlost", onError);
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
  });
}

function addBasemap(L, map, feedback) {
  const retry = feedback.querySelector("button");
  const message = feedback.querySelector("span");
  const raster = rasterBasemap(L, message, retry);
  const listenerController = new AbortController();
  map.once("unload", () => listenerController.abort());
  let pending = false;

  function useRaster(vector) {
    if (!map._container) return;
    if (vector) {
      // A failed WebGL constructor leaves the Leaflet layer registered without a GL map to remove.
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
      const style = await loadDetailedStyle(L);
      if (!map._container) return;
      vector = L.maplibreGL({ style, interactive: false, attributionControl: { customAttribution: detailedAttribution } });
      vector.addTo(map);
      const gl = vector.getMaplibreMap();
      await waitForVector(gl);
      if (!map._container) return;
      function onFailure() {
        gl.off("error", onFailure);
        gl.off("webglcontextlost", onFailure);
        queueMicrotask(() => { if (map.hasLayer(vector)) useRaster(vector); });
      }
      gl.once("error", onFailure);
      gl.once("webglcontextlost", onFailure);
      raster.removeFrom(map);
      feedback.hidden = true;
    } catch {
      useRaster(vector);
    } finally {
      pending = false;
      retry.disabled = false;
    }
  }

  retry.addEventListener("click", tryDetailed, { signal: listenerController.signal });
  tryDetailed();
}

// Leaflet only handles Escape while the map container has focus, not a focused pin or anything in its popup.
function closePopupOnEscape(map, marker) {
  marker.on("keydown", ({ originalEvent }) => { if (originalEvent.key === "Escape") map.closePopup(); });
  // Leaflet creates the popup element (including its close button) on first open and reuses it, so attach once.
  marker.once("popupopen", ({ popup }) => popup.getElement().addEventListener("keydown", ({ key }) => {
    if (key !== "Escape") return;
    map.closePopup();
    marker.getElement().focus({ preventScroll: true });
  }));
}

function addLandmarks(L, map, headingTag) {
  const landmarkIcon = L.divIcon({
    className: "map-landmark-pin",
    html: icon("pin"),
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
  for (const { name, point, description } of landmarks) {
    const popup = document.createElement("div");
    popup.className = "map-workshop";
    const heading = document.createElement(headingTag);
    heading.textContent = name;
    const detail = document.createElement("p");
    detail.textContent = description;
    popup.append(heading, detail);
    const marker = L.marker(point, { icon: landmarkIcon, title: name, zIndexOffset: -500 })
      .bindTooltip(name, { className: "map-landmark-label", direction: "top", offset: [0, -11], permanent: map.getSize().x >= 650 })
      .bindPopup(popup).addTo(map);
    marker.getElement().setAttribute("aria-label", name);
    closePopupOnEscape(map, marker);
  }
}

async function addBuildingOutlines(L, map) {
  const response = await fetch("/public/maps/nha-xa-buildings.geojson");
  if (!response.ok) throw new Error("Không tải được dữ liệu công trình.");
  const layer = L.geoJSON(await response.json(), {
    attribution: buildingAttribution,
    interactive: false,
    renderer: L.canvas(),
    style: { color: "#8b7764", weight: 0.55, opacity: 0.65, fillColor: "#a8937e", fillOpacity: 0.56 },
  });
  function updateVisibility() {
    if (map.getZoom() >= 15 && map.getBounds().intersects(layer.getBounds())) layer.addTo(map);
    else layer.removeFrom(map);
  }
  map.on("moveend", updateVisibility);
  updateVisibility();
}

export function mountArtisanMap(section, { embedded = false } = {}) {
  const headingTag = embedded ? "h2" : "h1";
  const titleId = embedded ? "home-map-title" : "map-title";
  const directoryTag = embedded ? "h3" : "h2";
  const cardHeading = embedded ? "h4" : "h3";
  const directoryId = embedded ? "home-map-directory-title" : "map-directory-title";
  const touchDevice = matchMedia("(pointer: coarse)").matches;
  const dragHint = touchDevice ? "Dùng hai ngón tay để di chuyển bản đồ." : "Kéo bản đồ để khám phá khu vực khác.";
  section.innerHTML = `
    <div class="section-heading map-heading">
      <div><${headingTag} id="${titleId}" class="page-title">Bản đồ làng nghề</${headingTag}>
        <p>${dragHint} Phóng to để thấy đường nhỏ và công trình. Chọn ghim để xem thông tin từng cơ sở.</p></div>
      <button class="button button-outline map-reset" type="button" data-map-reset hidden>${icon("pin")} Về Nha Xá</button>
    </div>
    <div class="artisan-map-layout">
      <div>
        <p class="map-feedback" role="status" data-map-state>Đang tải bản đồ…</p>
        <button class="text-button" type="button" data-map-retry hidden>Thử tải lại</button>
        <div class="artisan-map" role="region" aria-label="Bản đồ tương tác, mở đầu tại Nha Xá"></div>
        <ul class="map-legend" aria-label="Ký hiệu bản đồ" hidden>
          <li><span class="map-legend-workshop"></span>Xưởng lụa</li>
          <li><span class="map-legend-area"></span>Ghim khu vực</li>
          <li><span class="map-legend-landmark"></span>Địa danh</li>
          <li><span class="map-legend-building"></span>Công trình khi phóng to</li>
        </ul>
        <p class="map-feedback" role="status" data-building-status></p>
        <div class="map-feedback" data-tile-feedback hidden>
          <span role="status"></span> <button class="text-button" type="button">Thử tải nền chi tiết</button>
        </div>
      </div>
      <aside class="map-directory" aria-labelledby="${directoryId}">
        <${directoryTag} id="${directoryId}">Cơ sở dệt lụa</${directoryTag}>
        <label class="map-visit-filter"><input type="checkbox" data-visits-only disabled> Chỉ xưởng đang đón khách trải nghiệm</label>
        <p class="map-feedback" role="status" data-workshop-state>Đang tải danh sách cơ sở…</p>
        <button class="text-button" type="button" data-workshop-retry hidden>Tải lại danh sách</button>
        <div class="map-workshops"></div>
      </aside>
    </div>`;
  const mapNode = section.querySelector(".artisan-map");
  const mapStatus = section.querySelector("[data-map-state]");
  const mapRetry = section.querySelector("[data-map-retry]");
  const mapReset = section.querySelector("[data-map-reset]");
  const legend = section.querySelector(".map-legend");
  const workshopStatus = section.querySelector("[data-workshop-state]");
  const workshopRetry = section.querySelector("[data-workshop-retry]");
  const visitsOnly = section.querySelector("[data-visits-only]");
  const list = section.querySelector(".map-workshops");
  visitsOnly.checked = !embedded && new URLSearchParams(location.search).get("don-khach") === "1";
  let L, map, markers;
  let workshopsController;
  let workshopPoints = [];
  let registered = [];
  let references = [];
  let viewChanged = false;
  let fittingVillage = false;
  let incomplete = false;

  function showVillage() {
    const wide = map.getSize().x >= 650;
    const nearby = L.latLngBounds(villageBounds);
    const villageArea = nearby.pad(0.4);
    const localPoints = workshopPoints.filter(point => villageArea.contains(point));
    const bounds = L.latLngBounds([village, ...localPoints]);
    if (wide) bounds.extend(nearby);
    map.closePopup();
    fittingVillage = true;
    if (!wide && !localPoints.length) map.setView(village, 16);
    else map.fitBounds(bounds, { padding: wide ? [28, 26] : [28, 34], maxZoom: 17, animate: false });
    fittingVillage = false;
  }

  function renderWorkshops() {
    const directory = new Intl.Collator("vi");
    const workshopNameKey = workshop => workshop.workshopName.trim().normalize("NFC").toLocaleLowerCase("vi");
    const knownNames = new Set(registered.map(workshopNameKey));
    const all = [...registered, ...references.filter(workshop => !knownNames.has(workshopNameKey(workshop)))];
    const workshops = all
      .filter(workshop => !visitsOnly.checked || workshop.isOpenForVisitors)
      .sort((a, b) => directory.compare(a.workshopName, b.workshopName));
    const pinned = all.filter(workshopPoint);
    const open = pinned.filter(workshop => workshop.isOpenForVisitors).length;
    const points = new Map();
    list.replaceChildren();
    markers?.clearLayers();
    for (const workshop of workshops) {
      const point = workshopPoint(workshop);
      const card = workshopInfo(workshop, "article", { headingTag: cardHeading, showCoordinates: true, point });
      if (point) {
        const key = point.join(",");
        if (!points.has(key)) points.set(key, { point, entries: [] });
        points.get(key).entries.push({ workshop, card });
      }
      list.append(card);
    }
    workshopPoints = [...points.values()].map(({ point }) => point);
    if (map) {
      for (const { point, entries } of points.values()) {
        const popup = document.createElement("div");
        popup.className = "map-popup";
        const label = entries.map(({ workshop }) => workshop.workshopName).join(", ");
        const pinCount = entries.length > 1 ? document.createElement("span") : null;
        if (pinCount) pinCount.textContent = String(entries.length);
        const markerIcon = L.divIcon({
          className: entries.every(({ workshop }) => workshop.areaPoint) ? "workshop-pin is-area" : "workshop-pin",
          html: pinCount ?? "",
          iconSize: [36, 36],
          iconAnchor: [18, 34],
          popupAnchor: [0, -30],
        });
        const marker = L.marker(point, { icon: markerIcon, title: label })
          .bindPopup(popup, { maxHeight: 250 }).addTo(markers);
        marker.getElement().setAttribute("aria-label", label);
        closePopupOnEscape(map, marker);
        for (const { workshop, card } of entries) {
          popup.append(workshopInfo(workshop, "div", { headingTag: cardHeading, point }));
          const show = document.createElement("button");
          show.type = "button";
          show.className = "text-button map-show-pin";
          show.textContent = "Xem ghim";
          show.setAttribute("aria-label", "Xem ghim " + workshop.workshopName);
          show.addEventListener("click", () => {
            viewChanged = true;
            map.setView(point, Math.max(map.getZoom(), 18), { animate: false });
            mapNode.scrollIntoView({ block: "nearest" });
            marker.getElement().focus({ preventScroll: true });
            marker.openPopup();
          });
          card.append(show);
        }
      }
      if (!viewChanged) showVillage();
    }
    return { visible: workshops.length, total: all.length, pinned: pinned.length, open };
  }

  function refreshDirectory() {
    const { visible, total, pinned, open } = renderWorkshops();
    const summary = !total ? ""
      : pinned
        ? `${open}/${pinned} cơ sở có ghim đang đón khách. Đang hiển thị ${visible}/${total} cơ sở.`
        : `Chưa có cơ sở nào có ghim tọa độ. Đang hiển thị ${visible}/${total} cơ sở.`;
    workshopStatus.textContent = [summary, incomplete && "Chưa tải được đầy đủ danh sách."].filter(Boolean).join(" ");
    if (!visible) {
      const empty = document.createElement("div");
      empty.className = "empty-results";
      const description = document.createElement("p");
      description.textContent = !total && incomplete
        ? "Chưa tải được danh sách cơ sở. Hãy bấm Tải lại danh sách."
        : visitsOnly.checked ? "Hiện chưa có xưởng nào xác nhận đón khách trải nghiệm." : "Chưa có cơ sở công khai.";
      empty.append(description);
      if (visitsOnly.checked && !visitsOnly.disabled) {
        const reset = document.createElement("button");
        reset.className = "button button-outline";
        reset.type = "button";
        reset.textContent = "Hiển thị tất cả cơ sở";
        reset.addEventListener("click", () => {
          visitsOnly.checked = false;
          applyVisitFilter();
          visitsOnly.focus();
        });
        empty.append(reset);
      }
      list.append(empty);
    }
    workshopRetry.hidden = !incomplete;
  }

  function applyVisitFilter() {
    if (!embedded) {
      const url = new URL(location.href);
      if (visitsOnly.checked) url.searchParams.set("don-khach", "1");
      else url.searchParams.delete("don-khach");
      if (url.href !== location.href) history.replaceState(history.state, "", url);
    }
    refreshDirectory();
  }

  async function loadMap() {
    mapRetry.hidden = true;
    section.querySelector("[data-building-status]").textContent = "";
    section.querySelector("[data-tile-feedback]").hidden = true;
    mapStatus.textContent = "Đang tải bản đồ…";
    try {
      L = await loadLeaflet();
      mapNode.hidden = false;
      map = L.map(mapNode, { dragging: !touchDevice, scrollWheelZoom: false, zoomSnap: 0.25, maxZoom: 20, worldCopyJump: true }).setView(village, 16);
      map.attributionControl.setPrefix('<a href="https://leafletjs.com" title="Thư viện bản đồ tương tác Leaflet">Leaflet</a>');
      map.on("popupopen", ({ popup }) => {
        popup.getElement()?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", "Đóng thông tin trên bản đồ");
      });
      map.on("dragstart", () => { viewChanged = true; });
      map.on("zoomstart", () => { if (!fittingVillage) viewChanged = true; });
      for (const [selector, label] of [[".leaflet-control-zoom-in", "Phóng to"], [".leaflet-control-zoom-out", "Thu nhỏ"]]) {
        const control = mapNode.querySelector(selector);
        control.setAttribute("aria-label", label);
        control.title = label;
      }
      markers = L.layerGroup().addTo(map);
      L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);
      addLandmarks(L, map, cardHeading);
      if (!list.hasAttribute("aria-busy")) refreshDirectory();
      addBasemap(L, map, section.querySelector("[data-tile-feedback]"));
      mapStatus.textContent = "";
      mapReset.hidden = legend.hidden = false;
      addBuildingOutlines(L, map).catch(() => {
        section.querySelector("[data-building-status]").textContent = "Chưa tải được lớp công trình.";
      });
    } catch {
      map?.remove();
      map = markers = undefined;
      mapNode.hidden = true;
      mapReset.hidden = legend.hidden = true;
      if (!list.hasAttribute("aria-busy")) refreshDirectory();
      mapStatus.textContent = "Chưa tải được bản đồ. Bạn vẫn có thể xem địa chỉ, giờ mở cửa và tọa độ trong danh sách cơ sở.";
      mapRetry.hidden = false;
    }
  }

  async function loadWorkshops() {
    workshopsController?.abort();
    workshopsController = new AbortController();
    const { signal } = workshopsController;
    list.setAttribute("aria-busy", "true");
    workshopStatus.textContent = "Đang tải danh sách cơ sở…";
    const [accounts, catalog] = await Promise.allSettled([
      loadRegisteredWorkshops(signal),
      request("/artisans/reference", { signal }),
    ]);
    if (signal.aborted) return;
    if (accounts.status === "fulfilled") registered = accounts.value.map(workshop => ({
      ...workshop,
      hours: "Giờ mở cửa · " + (workshop.openingHours?.trim() || "Chưa công bố"),
      action: "Xem hồ sơ xưởng",
      href: sitePaths.artisans + "?" + new URLSearchParams({ xuong: workshop.id }),
      productsAction: "Xem sản phẩm của xưởng",
      productsHref: sitePaths.catalog + "?" + new URLSearchParams({ mua: "1", xuong: workshop.id }),
    }));
    if (catalog.status === "fulfilled") references = catalog.value.data.map(workshop => ({
      ...workshop.location,
      workshopName: workshop.name,
      isOpenForVisitors: Boolean(workshop.isOpenForVisitors),
      hours: "Giờ làm việc · " + (workshop.location?.workingHours?.trim() || "Chưa công bố"),
      action: "Xem gian trưng bày",
      href: referenceWorkshopPath(workshop.slug),
      productsAction: "Xem mẫu lụa của cơ sở",
      productsHref: sitePaths.catalog + "?" + new URLSearchParams({ "co-so": workshop.slug }),
    }));
    incomplete = accounts.status === "rejected" || catalog.status === "rejected";
    visitsOnly.disabled = accounts.status === "rejected" && catalog.status === "rejected" && !registered.length && !references.length;
    list.removeAttribute("aria-busy");
    refreshDirectory();
  }

  mapRetry.addEventListener("click", loadMap);
  mapReset.addEventListener("click", () => {
    viewChanged = false;
    showVillage();
  });
  workshopRetry.addEventListener("click", loadWorkshops);
  visitsOnly.addEventListener("change", applyVisitFilter);
  loadWorkshops();
  loadMap();
}
