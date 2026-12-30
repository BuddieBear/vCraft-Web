import { loadRegisteredWorkshops } from "../data/storefront-workshops.js";
import { foldVietnamese } from "../data/formatters.js";
import { request } from "../api/http.js";
import { icon } from "../components/ui.js";
import { referenceWorkshopPath, sitePaths, verifiedWorkshopPath } from "../site-paths.js";
import { addBasemap, loadLeaflet } from "./map/basemap.js";
import { createMapLibreAdapter, fetchVectorStyle, hasWebGL2, loadMapLibre } from "./map/maplibre-engine.js";
import { workshopCover } from "../components/workshop-cover.js";

const village = [20.66024, 106.02325]; // OpenStreetMap node 9959123317.
const villageBounds = [[20.6594, 106.0145], [20.6694, 106.030]];
const landmarks = [
  { name: "Làng lụa Nha Xá", point: village, description: "Làng dệt lụa truyền thống ở phường Duy Tân, Ninh Bình." },
  { name: "Ngã tư Nha Xá", point: [20.66320, 106.01890], description: "Khu trung tâm giao thương và các gian trưng bày lụa Nha Xá." },
  { name: "Đường Mương Nha Xá", point: [20.66450, 106.02050], description: "Tuyến đường tập trung nhiều hộ dệt và gian trưng bày lụa truyền thống." },
  { name: "Cầu Yên Lệnh – Sông Hồng", point: [20.65970, 106.02460], description: "Cửa ngõ kết nối làng nghề Nha Xá bên hữu ngạn sông Hồng." },
  { name: "Đền Lảnh Giang", point: [20.6689599, 106.0253848], description: "Di tích ở tổ dân phố Yên Lạc, bên sông Hồng." },
];

const villageTourStops = [
  { name: "Ngã tư Nha Xá · Nhaxasilk", point: [20.66320, 106.01890], zoom: 17.5, pitch: 55, bearing: -16 },
  { name: "Đường Mương · Vũ Việt Silk", point: [20.66449, 106.01972], zoom: 17.6, pitch: 56, bearing: 22 },
  { name: "Đền Lảnh Giang · ven sông Hồng", point: [20.66896, 106.02538], zoom: 17.1, pitch: 52, bearing: -35 },
  { name: "Toàn cảnh Làng lụa Nha Xá", point: [20.66310, 106.02020], zoom: 15.8, pitch: 48, bearing: -14 },
];

const zoneCoordinates = new Map([
  ["hoat-ha-silk", { latitude: 20.66348, longitude: 106.01932, zone: "Khu vực Ngã tư làng Nha Xá" }],
  ["nhaxasilk", { latitude: 20.66320, longitude: 106.01890, zone: "Khu vực Ngã tư Nha Xá" }],
  ["vu-viet-silk", { latitude: 20.6644888, longitude: 106.019715, zone: "Đường Mương Nha Xá · gần Đền Lảnh Giang" }],
  ["mon-silk", { latitude: 20.66362, longitude: 106.01692, zone: "Tổ dân phố Nha Xá · trung tâm làng nghề" }],
  ["ngoc-tam-silk", { latitude: 20.66262, longitude: 106.01622, zone: "Ngõ 37, tổ dân phố Nha Xá · trung tâm làng nghề" }],
  ["son-thuy-silk", { latitude: 20.663089, longitude: 106.015528, zone: "Tổ dân phố Nha Xá · trung tâm làng nghề" }],
  ["htx-hong-tien", { latitude: 20.66212, longitude: 106.01762, zone: "Tổ dân phố Nha Xá · khu trung tâm làng nghề" }],
  ["hong-duc-silk", { latitude: 20.66048, longitude: 106.02268, zone: "Làng nghề Nha Xá · ven sông Hồng (chân cầu Yên Lệnh)" }],
  ["ngoc-an-y", { latitude: 20.66128, longitude: 106.02102, zone: "Làng Nha Xá · khu vực xã Mộc Nam cũ" }],
  ["hai-huyen-silk", { latitude: 20.66188, longitude: 106.02382, zone: "Làng nghề Nha Xá · ven sông Hồng" }],
  ["moc-tra-silk", { latitude: 20.65996, longitude: 106.02182, zone: "Khu vực làng lụa Nha Xá · chân cầu Yên Lệnh" }],
  ["nguyet-hung-silk", { latitude: 20.66522, longitude: 106.02115, zone: "Đường Mương · khu dân cư truyền thống" }],
  ["thuc-lien-silk", { latitude: 20.66398, longitude: 106.02288, zone: "Làng nghề Nha Xá · ven sông Hồng" }],
]);

function namesMatch(left, right) {
  const a = foldVietnamese(left);
  const b = foldVietnamese(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  return shorter >= 6 && (a.includes(b) || b.includes(a));
}
// Regional reference points, not individual workshop addresses.
const villages = [
  landmarks[0],
  { name: "Lụa Vạn Phúc", point: [20.98036, 105.77562], description: "Khu vực làng dệt lụa Vạn Phúc, Hà Đông, Hà Nội.", source: "https://mapcarta.com/36723688" },
  { name: "Tơ lụa Cổ Chất", point: [20.31405, 106.30021], below: true, description: "Khu vực làng nghề ươm tơ, dệt lụa Cổ Chất.", source: "https://mapcarta.com/N9959158318" },
  { name: "Đũi Nam Cao", point: [20.4292, 106.4525], description: "Khu vực làng nghề dệt đũi Nam Cao, Kiến Xương.", source: "https://mapcarta.com/29484658" },
];

// Spread shared pins in CSS pixels. Never change the coordinates used for navigation.
export function pinOffset(index, count) {
  if (count < 2) return [0, 0];
  const angle = 2 * Math.PI * index / count - Math.PI / 2;
  const radius = Math.max(26, 23 / Math.sin(Math.PI / count));
  return [Math.round(radius * Math.cos(angle)), Math.round(radius * Math.sin(angle))];
}
const buildingAttribution = '<a href="https://docs.overturemaps.org/attribution/#buildings">Overture Maps Foundation</a>';
const coordinateFormat = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 5, maximumFractionDigits: 5 });

export function filterMapWorkshops(workshops, query, visitsOnly = false) {
  const term = foldVietnamese(query);
  return workshops.filter(workshop =>
    (!visitsOnly || (!workshop.visitorStatusUnknown && workshop.isOpenForVisitors === true)) &&
    (!term || [workshop.workshopName, workshop.artisanTitle].some(value => foldVietnamese(value).includes(term)))
  );
}

export function mergeMapWorkshops(registered = [], references = []) {
  // Keep reference listings separate from registered accounts unless explicitly linked by verifiedAccountId.
  const registeredIds = new Set(registered.map(workshop => workshop.id).filter(Boolean));
  const separateReferences = references.filter(workshop => {
    const linkedId = workshop.verifiedAccountId;
    return !(linkedId && registeredIds.has(linkedId));
  });
  return [...registered, ...separateReferences];
}

export function visitorBadgeState(workshop) {
  if (workshop?.visitorStatusUnknown === true) {
    return { className: "is-unknown", label: "Chưa xác minh lịch đón khách" };
  }
  if (workshop?.isOpenForVisitors === true) {
    return { className: "is-open", label: "Đang đón khách trải nghiệm" };
  }
  return { className: "is-closed", label: "Chưa mở cửa đón khách" };
}

export function buildPopupOptions(containerWidth = 800, { isWorkshop = false } = {}) {
  const narrow = Number.isFinite(containerWidth) && containerWidth <= 480;
  if (narrow) {
    return {
      autoPan: true,
      autoPanPaddingTopLeft: [54, 16],
      autoPanPaddingBottomRight: [16, 48],
      maxWidth: Math.max(180, Math.min(250, Math.floor(containerWidth - 96))),
      minWidth: 160,
      offset: [0, -6],
      maxHeight: isWorkshop ? 210 : 180,
    };
  }
  return {
    autoPan: true,
    autoPanPaddingTopLeft: [64, 16],
    autoPanPaddingBottomRight: [20, 48],
    maxWidth: 280,
    minWidth: 190,
    offset: [0, -8],
    maxHeight: isWorkshop ? 240 : 200,
  };
}

export function workshopSummary(workshops, total) {
  if (!total) return "";
  const shown = `Đang hiển thị ${workshops.length}/${total} cơ sở.`;
  if (!workshops.length) return shown;
  const pinned = workshops.filter(workshopPoint);
  if (!pinned.length) return `Không có ghim tọa độ trong kết quả. ${shown}`;
  const open = pinned.filter(workshop => !workshop.visitorStatusUnknown && workshop.isOpenForVisitors === true).length;
  return `${open}/${pinned.length} cơ sở có ghim đang đón khách. ${shown}`;
}

export function revealWorkshopMatches(map, points) {
  if (!points.length) return;
  const size = map.getSize();
  // Allow room for the numbered pins around a shared coordinate.
  const visible = points.some(point => {
    const { x, y } = map.latLngToContainerPoint(point);
    return x >= 18 && x <= size.x - 18 && y >= 18 && y <= size.y - 18;
  });
  if (!visible) map.fitBounds(points, { padding: [80, 80], maxZoom: 18, animate: false });
}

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

function workshopInfo(workshop, tag, { headingTag, showCoordinates = false, point = workshopPoint(workshop) }) {
  const card = document.createElement(tag);
  card.className = "map-workshop";
  if (workshop.registered) card.append(workshopCover(workshop));
  const heading = document.createElement(headingTag);
  heading.textContent = workshop.workshopName;
  const badges = document.createElement("div");
  badges.className = "map-workshop-badges";
  const sourceTag = document.createElement("span");
  sourceTag.className = "map-source-tag " + (workshop.registered ? "is-verified" : "is-reference");
  sourceTag.textContent = workshop.registered ? "Tài khoản vCraft" : "Tham khảo làng nghề";
  const badge = document.createElement("span");
  const visitorState = visitorBadgeState(workshop);
  badge.className = "map-visitor-badge " + visitorState.className;
  badge.textContent = visitorState.label;
  badges.append(sourceTag, badge);
  card.append(heading, badges);
  const craft = [workshop.artisanTitle?.trim(), workshop.experienceYears > 0 && `${workshop.experienceYears} năm kinh nghiệm`].filter(Boolean);
  if (craft.length) {
    const artisan = document.createElement("p");
    artisan.textContent = craft.join(" · ");
    card.append(artisan);
  }
  const addressLine = document.createElement("p");
  addressLine.className = "map-detail-line";
  const addressLabel = document.createElement("strong");
  addressLabel.textContent = "Địa chỉ: ";
  addressLine.append(addressLabel, workshop.address?.trim() || "Chưa công bố");
  card.append(addressLine);

  if (workshop.zone) {
    const zoneLine = document.createElement("p");
    zoneLine.className = "map-zone-tag";
    zoneLine.textContent = "Khu vực: " + workshop.zone;
    card.append(zoneLine);
  }

  if (workshop.hours) {
    const hoursLine = document.createElement("p");
    hoursLine.textContent = workshop.hours;
    card.append(hoursLine);
  }

  if (showCoordinates || workshop.areaPoint) {
    const coordinates = document.createElement("p");
    coordinates.className = "map-coordinates";
    const note = workshop.areaPoint ? "Ghim khu vực làng nghề" : "Vị trí xưởng";
    if (showCoordinates) {
      coordinates.textContent = point ? `Tọa độ: ${formatCoordinates(point)} · ${note}` : "Chưa có tọa độ công khai.";
    } else {
      coordinates.textContent = note;
      if (point) coordinates.title = `Tọa độ: ${formatCoordinates(point)}`;
    }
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
  if (point) {
    const directions = document.createElement("a");
    directions.className = "text-link";
    directions.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(point[0] + "," + point[1])}`;
    directions.target = "_blank";
    directions.rel = "noopener noreferrer";
    directions.textContent = "Chỉ đường Google Maps ↗";
    actions.append(directions);
  }
  card.append(actions);
  return card;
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

function addLandmarks(L, map, headingTag, layer, places, regional = false) {
  const landmarkPopupOptions = buildPopupOptions(map.getSize().x);
  const landmarkIcon = L.divIcon({
    className: "map-landmark-pin",
    html: icon("pin"),
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
  for (const { name, point, description, source, below } of places) {
    const popup = document.createElement("div");
    popup.className = "map-workshop";
    const heading = document.createElement(headingTag);
    heading.textContent = name;
    const detail = document.createElement("p");
    detail.textContent = description;
    popup.append(heading, detail);
    if (source) {
      const link = document.createElement("a");
      link.href = source;
      link.textContent = "Xem vị trí khu vực trên Mapcarta";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      popup.append(link);
    }
    const marker = L.marker(point, { icon: landmarkIcon, title: name, zIndexOffset: -500 })
      .bindTooltip(name, { className: "map-landmark-label", direction: below ? "bottom" : "top", offset: [0, below ? 11 : -11], permanent: regional || map.getSize().x >= 650 })
      .bindPopup(popup, landmarkPopupOptions);
    marker.on("add", () => marker.getElement().setAttribute("aria-label", name));
    marker.addTo(layer);
    closePopupOnEscape(map, marker);
  }
}

async function addBuildingOutlines(L, map, signal, isActive) {
  const response = await fetch("/public/maps/nha-xa-buildings.geojson", { signal });
  if (!isActive()) return;
  if (!response.ok) throw new Error("Không tải được dữ liệu công trình.");
  const data = await response.json();
  if (!isActive()) return;
  const layer = L.geoJSON(data, {
    attribution: buildingAttribution,
    interactive: false,
    renderer: L.canvas(),
    style: { color: "#8b7764", weight: 0.7, opacity: 0.7, fillColor: "#c8b39a", fillOpacity: 0.42 },
  });
  function updateVisibility() {
    if (!isActive()) return;
    if (map.getZoom() >= 15 && map.getBounds().intersects(layer.getBounds()) && map._vcraftBasemapMode !== "satellite") layer.addTo(map);
    else layer.removeFrom(map);
  }
  map.on("moveend", updateVisibility);
  signal.addEventListener("abort", () => map.off("moveend", updateVisibility), { once: true });
  updateVisibility();
  return updateVisibility;
}

const mountedMaps = new WeakMap();

export function mountArtisanMap(section, { embedded = false } = {}) {
  mountedMaps.get(section)?.();
  if (!section.isConnected) return () => {};
  const headingTag = embedded ? "h2" : "h1";
  const titleId = embedded ? "home-map-title" : "map-title";
  const directoryTag = embedded ? "h3" : "h2";
  const cardHeading = embedded ? "h4" : "h3";
  const directoryId = embedded ? "home-map-directory-title" : "map-directory-title";
  const touchDevice = matchMedia("(pointer: coarse)").matches;
  section.innerHTML = `
    <div class="section-heading map-heading">
      <div>
        ${embedded ? "" : '<p class="eyebrow"><span></span>Ghé thăm Nha Xá</p>'}
        <${headingTag} id="${titleId}" class="page-title">Bản đồ làng nghề</${headingTag}>
        <p>Chọn ghim trên bản đồ hoặc tên xưởng bên cạnh để xem địa chỉ, sản phẩm và chỉ đường thực tế tại làng Nha Xá.</p></div>
      <button class="button button-outline map-reset" type="button" data-map-reset hidden>${icon("pin")} Về Nha Xá</button>
    </div>
    <div class="artisan-map-layout">
      <div class="map-panel">
        <div class="map-places" data-map-places hidden>
          <button type="button" data-map-style="vector" aria-pressed="true">Bản đồ Vector</button>
          <button type="button" data-map-style="satellite" aria-pressed="false">Ảnh vệ tinh</button>
          <button type="button" data-map-3d aria-pressed="true" hidden>Góc nhìn 3D</button>
          <button type="button" data-map-tour aria-pressed="false" hidden>Tham quan Nha Xá 3D</button>
          ${embedded ? "" : '<button type="button" data-map-expand aria-pressed="false">Mở rộng bản đồ</button>'}
          <button type="button" data-map-region>${villages.length} làng nghề</button>
          <button type="button" data-map-all>Xem các xưởng trên bản đồ</button>
        </div>
        <p class="map-feedback" role="status" data-map-state>Đang tải bản đồ…</p>
        <button class="text-button" type="button" data-map-retry hidden>Thử tải lại</button>
        <div class="artisan-map" role="region" aria-label="Bản đồ tương tác, mở đầu tại Nha Xá"></div>
        <ul class="map-legend" aria-label="Ký hiệu bản đồ" hidden>
          <li><span class="map-legend-workshop"></span>Xưởng có tài khoản vCraft</li>
          <li><span class="map-legend-reference"></span>Cơ sở tham khảo làng nghề</li>
          <li><span class="map-legend-open"></span>Đang đón khách</li>
          <li><span class="map-legend-area"></span>Ghim khu vực (tham khảo)</li>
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
        <div class="map-directory-controls">
          <label for="${directoryId}-search">Tên xưởng hoặc nghề của nghệ nhân</label>
          <div class="map-search">
            <input id="${directoryId}-search" type="search" placeholder="Sơn Thúy, dệt gấm…" disabled>
            <button class="text-button" type="button" hidden>Xóa tìm kiếm</button>
          </div>
          <label class="map-visit-filter"><input type="checkbox" data-visits-only disabled><span class="map-visit-filter-text">Chỉ xưởng đang đón khách trải&nbsp;nghiệm</span></label>
        </div>
        <p class="map-feedback" role="status" data-workshop-state>Đang tải danh sách cơ sở…</p>
        <p class="map-feedback map-scope-counts" data-workshop-counts hidden></p>
        <button class="text-button" type="button" data-workshop-retry hidden>Tải lại danh sách</button>
        <div class="map-workshops"></div>
      </aside>
    </div>`;
  const mapNode = section.querySelector(".artisan-map");
  const mapStatus = section.querySelector("[data-map-state]");
  const mapRetry = section.querySelector("[data-map-retry]");
  const mapReset = section.querySelector("[data-map-reset]");
  const places = section.querySelector("[data-map-places]");
  const vectorBtn = section.querySelector('[data-map-style="vector"]');
  const satelliteBtn = section.querySelector('[data-map-style="satellite"]');
  const toggle3dBtn = section.querySelector("[data-map-3d]");
  const tourBtn = section.querySelector("[data-map-tour]");
  const expandBtn = section.querySelector("[data-map-expand]");
  const mapLayout = section.querySelector(".artisan-map-layout");
  const region = section.querySelector("[data-map-region]");
  const allPins = section.querySelector("[data-map-all]");
  const legend = section.querySelector(".map-legend");
  const workshopStatus = section.querySelector("[data-workshop-state]");
  const workshopCounts = section.querySelector("[data-workshop-counts]");
  const workshopRetry = section.querySelector("[data-workshop-retry]");
  const visitsOnly = section.querySelector("[data-visits-only]");
  const search = section.querySelector(".map-search input");
  const clearSearch = section.querySelector(".map-search button");
  const list = section.querySelector(".map-workshops");
  visitsOnly.checked = !embedded && new URLSearchParams(location.search).get("don-khach") === "1";
  let L, map, markers, localLayer, regionalLayer, basemapControl, updateBuildings;
  let glAdapter = null;
  let workshopsController;
  let workshopPoints = [];
  let registered = [];
  let references = [];
  let viewChanged = false;
  let fittingVillage = false;
  let incomplete = false;
  let tourTimer = null;
  let tourStep = 0;

  function stopTour(clearText = false) {
    if (tourTimer) {
      clearTimeout(tourTimer);
      tourTimer = null;
    }
    if (tourBtn) {
      tourBtn.setAttribute("aria-pressed", "false");
      tourBtn.textContent = "Tham quan Nha Xá 3D";
    }
    if (clearText && mapStatus.textContent.startsWith("Đang tham quan:")) mapStatus.textContent = "";
  }

  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const isActive = () => !signal.aborted && mapNode.isConnected;
  function cleanup() {
    if (signal.aborted) return;
    stopTour(false);
    mountedMaps.delete(section);
    observer.disconnect();
    lifecycle.abort();
    workshopsController?.abort();
    glAdapter?.remove();
    glAdapter = null;
    map?.remove();
    map = markers = undefined;
  }
  mountedMaps.set(section, cleanup);
  // Observe the ancestor chain without watching Leaflet's own DOM mutations.
  const ancestors = new Set([mapNode]);
  const observer = new MutationObserver(records => {
    // A removed section can already be reattached by the time this runs.
    if (records.some(record => [...record.removedNodes].some(node => ancestors.has(node)))) cleanup();
  });
  for (let node = mapNode.parentNode; node; node = node.parentNode) {
    ancestors.add(node);
    observer.observe(node, { childList: true });
  }

  function setRegional(active) {
    if (region.getAttribute("aria-pressed") === String(active)) return;
    if (glAdapter) {
      region.setAttribute("aria-pressed", String(active));
      glAdapter.setRegionalMode(active);
      return;
    }
    map.closePopup();
    region.setAttribute("aria-pressed", String(active));
    if (active) {
      localLayer.remove();
      markers.remove();
      regionalLayer.addTo(map);
    } else {
      regionalLayer.remove();
      localLayer.addTo(map);
      markers.addTo(map);
    }
  }

  function showVillage() {
    setRegional(false);
    if (glAdapter) {
      const localPoints = workshopPoints.filter(p => Math.abs(p[0] - village[0]) <= 0.015 && Math.abs(p[1] - village[1]) <= 0.02);
      const targets = [village, ...localPoints, [20.66320, 106.01890]];
      glAdapter.closePopup();
      fittingVillage = true;
      glAdapter.fitBounds(targets, { padding: 68, maxZoom: 16.6, animate: false });
      fittingVillage = false;
      return;
    }
    const wide = map.getSize().x >= 650;
    const nearby = L.latLngBounds(villageBounds);
    const villageArea = nearby.pad(0.4);
    const localPoints = workshopPoints.filter(point => villageArea.contains(point));
    const bounds = L.latLngBounds([village, ...localPoints]);
    if (wide) bounds.extend(nearby);
    map.closePopup();
    fittingVillage = true;
    if (!wide && !localPoints.length) map.setView(village, 16);
    else map.fitBounds(bounds, { paddingTopLeft: [60, 60], paddingBottomRight: [60, 72], maxZoom: 17, animate: false });
    fittingVillage = false;
  }

  function renderWorkshops() {
    const directory = new Intl.Collator("vi");
    const all = mergeMapWorkshops(registered, references);
    const workshops = filterMapWorkshops(all, search.value, visitsOnly.checked)
      .sort((a, b) => directory.compare(a.workshopName, b.workshopName));
    const points = new Map();
    let number = 0;
    list.replaceChildren();
    markers?.clearLayers();
    for (const workshop of workshops) {
      const point = workshopPoint(workshop);
      const card = workshopInfo(workshop, "article", { headingTag: cardHeading, showCoordinates: true, point });
      if (point) {
        const key = point.join(",");
        if (!points.has(key)) points.set(key, { point, entries: [] });
        points.get(key).entries.push({ workshop, card, number: ++number });
      }
      list.append(card);
    }
    workshopPoints = [...points.values()].map(({ point }) => point);
    allPins.disabled = !workshopPoints.length;
    if (glAdapter) {
      glAdapter.clearWorkshopMarkers();
      if (region.getAttribute("aria-pressed") === "true" && (search.value.trim() || visitsOnly.checked)) {
        viewChanged = false;
        showVillage();
      }
      for (const { point, entries } of points.values()) {
        const groups = entries.length > 8 ? [entries] : entries.map(entry => [entry]);
        groups.forEach((group, index) => {
          const popup = document.createElement("div");
          popup.className = "map-popup";
          const label = group.map(({ workshop }) => workshop.workshopName).join(", ");
          const [dx, dy] = pinOffset(index, groups.length);
          const spiderLine = groups.length > 1
            ? { width: Math.hypot(dx, dy), transform: `rotate(${Math.atan2(-dy, -dx)}rad)` }
            : null;
          const area = group.every(({ workshop }) => workshop.areaPoint);
          const referenceOnly = group.every(({ workshop }) => !workshop.registered);
          const open = group.some(({ workshop }) => !workshop.visitorStatusUnknown && workshop.isOpenForVisitors === true);
          const handle = glAdapter.addWorkshopMarker({
            point,
            label,
            offset: [dx, dy],
            area,
            referenceOnly,
            open,
            text: group.length > 1 ? group.length + "×" : String(group[0].number),
            spiderLine,
            popupElement: popup,
          });
          for (const { workshop, card, number } of group) {
            popup.append(workshopInfo(workshop, "div", { headingTag: cardHeading, showCoordinates: true, point }));
            const show = document.createElement("button");
            show.type = "button";
            show.className = "text-button map-show-pin";
            show.textContent = group.length > 1 ? "Xem nhóm xưởng" : "Xem ghim " + number;
            show.setAttribute("aria-label", "Xem ghim " + workshop.workshopName);
            show.addEventListener("click", () => {
              if (!isActive()) return;
              setRegional(false);
              viewChanged = true;
              const targetZoom = Math.max(glAdapter.getZoom(), 17.5);
              glAdapter.onceMoveEnd(() => {
                if (isActive()) handle.focus();
              });
              glAdapter.setView(point, targetZoom, { animate: true });
              mapNode.scrollIntoView({ block: "nearest" });
            });
            card.append(show);
          }
        });
      }
      if (!viewChanged) showVillage();
      if (search.value.trim() || visitsOnly.checked) revealWorkshopMatches(glAdapter, workshopPoints);
    } else if (map) {
      if (region.getAttribute("aria-pressed") === "true" && (search.value.trim() || visitsOnly.checked)) {
        viewChanged = false;
        showVillage();
      }
      for (const { point, entries } of points.values()) {
        // Keep very large groups compact and list every member in their popup.
        const groups = entries.length > 8 ? [entries] : entries.map(entry => [entry]);
        groups.forEach((group, index) => {
          const popup = document.createElement("div");
          popup.className = "map-popup";
          const label = group.map(({ workshop }) => workshop.workshopName).join(", ");
          const [dx, dy] = pinOffset(index, groups.length);
          const pin = document.createElement("div");
          pin.className = "map-pin-number";
          pin.textContent = group.length > 1 ? group.length + "×" : String(group[0].number);
          if (groups.length > 1) {
            const line = document.createElement("i");
            line.style.width = Math.hypot(dx, dy) + "px";
            line.style.transform = `rotate(${Math.atan2(-dy, -dx)}rad)`;
            pin.append(line);
          }
          const area = group.every(({ workshop }) => workshop.areaPoint);
          const referenceOnly = group.every(({ workshop }) => !workshop.registered);
          const open = group.some(({ workshop }) => !workshop.visitorStatusUnknown && workshop.isOpenForVisitors === true);
          const markerIcon = L.divIcon({
            className: "workshop-pin numbered" + (area ? " is-area" : "") + (referenceOnly ? " is-reference" : "") + (open ? " is-open" : ""),
            html: pin,
            iconSize: [36, 36],
            iconAnchor: [18 - dx, 18 - dy],
            popupAnchor: [dx, dy - 16],
            tooltipAnchor: [dx, dy - 18],
          });
          const title = document.createElement("span");
          title.textContent = label;
          const marker = L.marker(point, { icon: markerIcon, title: label })
            .bindTooltip(title, { direction: "top", className: "map-workshop-label" })
            .bindPopup(popup, buildPopupOptions(map.getSize().x, { isWorkshop: true }));
          marker.on("add", () => marker.getElement().setAttribute("aria-label", label));
          marker.addTo(markers);
          closePopupOnEscape(map, marker);
          for (const { workshop, card, number } of group) {
            popup.append(workshopInfo(workshop, "div", { headingTag: cardHeading, showCoordinates: true, point }));
            const show = document.createElement("button");
            show.type = "button";
            show.className = "text-button map-show-pin";
            show.textContent = group.length > 1 ? "Xem nhóm xưởng" : "Xem ghim " + number;
            show.setAttribute("aria-label", "Xem ghim " + workshop.workshopName);
            show.addEventListener("click", () => {
              if (!isActive()) return;
              setRegional(false);
              viewChanged = true;
              map.setView(point, Math.max(map.getZoom(), 18), { animate: false });
              mapNode.scrollIntoView({ block: "nearest" });
              marker.getElement().focus({ preventScroll: true });
              marker.openPopup();
            });
            card.append(show);
          }
        });
      }
      if (!viewChanged) showVillage();
      if (search.value.trim() || visitsOnly.checked) revealWorkshopMatches(map, workshopPoints);
    }
    return {
      visible: workshops.length,
      total: all.length,
      verifiedCount: workshops.filter(workshop => workshop.registered).length,
      referenceCount: workshops.filter(workshop => !workshop.registered).length,
      summary: workshopSummary(workshops, all.length),
    };
  }

  function refreshDirectory() {
    clearSearch.hidden = !search.value;
    const { visible, total, verifiedCount, referenceCount, summary } = renderWorkshops();
    workshopStatus.textContent = [summary, incomplete && "Chưa tải được đầy đủ danh sách."].filter(Boolean).join(" ");
    if (visible) {
      workshopCounts.textContent = `${verifiedCount} xưởng có tài khoản vCraft · ${referenceCount} cơ sở tham khảo làng nghề.`;
      workshopCounts.hidden = false;
    } else {
      workshopCounts.textContent = "";
      workshopCounts.hidden = true;
    }
    if (!visible) {
      const empty = document.createElement("div");
      empty.className = "empty-results";
      const description = document.createElement("p");
      description.textContent = !total && incomplete
        ? "Chưa tải được danh sách cơ sở. Hãy bấm Tải lại danh sách."
        : search.value.trim() && visitsOnly.checked ? "Không tìm thấy xưởng đón khách có tên phù hợp. Hãy thử tên khác hoặc bỏ lọc đón khách."
        : search.value.trim() ? "Không tìm thấy xưởng có tên phù hợp. Hãy thử tên khác hoặc xóa tìm kiếm."
        : visitsOnly.checked ? "Hiện chưa có xưởng nào xác nhận đón khách trải nghiệm." : "Chưa có cơ sở công khai.";
      empty.append(description);
      if ((visitsOnly.checked || search.value.trim()) && !visitsOnly.disabled) {
        const reset = document.createElement("button");
        reset.className = "button button-outline";
        reset.type = "button";
        reset.textContent = "Hiển thị tất cả cơ sở";
        reset.addEventListener("click", () => {
          if (!isActive()) return;
          search.value = "";
          visitsOnly.checked = false;
          applyVisitFilter();
          search.focus();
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

    if (hasWebGL2()) {
      try {
        const [ml, vectorStyle] = await Promise.all([
          loadMapLibre(),
          fetchVectorStyle(signal),
        ]);
        if (!isActive()) return;
        mapNode.hidden = false;
        const default3d = !touchDevice;
        glAdapter = createMapLibreAdapter(ml, mapNode, {
          embedded,
          initialCenter: village,
          initialZoom: 16.4,
          initialPitch: default3d ? 48 : 0,
          initialBearing: default3d ? -14 : 0,
          vectorStyle,
          signal,
          onUserMove: () => {
            if (!fittingVillage) {
              viewChanged = true;
              stopTour(true);
            }
          },
        });
        glAdapter.setBuildingsStatusHandler(text => {
          if (isActive()) section.querySelector("[data-building-status]").textContent = text;
        });
        region.setAttribute("aria-pressed", "false");
        toggle3dBtn.hidden = false;
        toggle3dBtn.setAttribute("aria-pressed", String(default3d));
        if (tourBtn) tourBtn.hidden = false;
        glAdapter.setLandmarkMarkers(landmarks, villages);
        if (!list.hasAttribute("aria-busy")) refreshDirectory();
        mapStatus.textContent = "";
        places.hidden = mapReset.hidden = legend.hidden = false;
        return;
      } catch {
        glAdapter?.remove();
        glAdapter = null;
        if (!isActive()) return;
      }
    }

    try {
      L = await loadLeaflet();
      if (!isActive()) return;
      mapNode.hidden = false;
      map = L.map(mapNode, { dragging: !touchDevice, scrollWheelZoom: !embedded, zoomSnap: 0.25, maxZoom: 20, worldCopyJump: true }).setView(village, 16);
      map._vcraftBasemapMode = "street";
      map.attributionControl.setPrefix('<a href="https://leafletjs.com" title="Thư viện bản đồ tương tác Leaflet">Leaflet</a>');
      map.on("popupopen", ({ popup }) => {
        popup.getElement()?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", "Đóng thông tin trên bản đồ");
        const isWorkshop = popup.getContent()?.classList?.contains("map-popup");
        const next = buildPopupOptions(map.getSize().x, { isWorkshop });
        if (popup.options.maxWidth !== next.maxWidth || popup.options.maxHeight !== next.maxHeight) {
          Object.assign(popup.options, next);
          popup.update();
        }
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
      localLayer = L.layerGroup().addTo(map);
      regionalLayer = L.layerGroup();
      region.setAttribute("aria-pressed", "false");
      addLandmarks(L, map, cardHeading, localLayer, landmarks);
      addLandmarks(L, map, cardHeading, regionalLayer, villages, true);
      if (!list.hasAttribute("aria-busy")) refreshDirectory();
      basemapControl = addBasemap(L, map, section.querySelector("[data-tile-feedback]"), { initialMode: "street" });
      mapStatus.textContent = "";
      places.hidden = mapReset.hidden = legend.hidden = false;
      addBuildingOutlines(L, map, signal, isActive).then(updater => { updateBuildings = updater; }).catch(() => {
        if (isActive()) section.querySelector("[data-building-status]").textContent = "Chưa tải được lớp công trình.";
      });
    } catch {
      if (!isActive()) return;
      map?.remove();
      map = markers = undefined;
      mapNode.hidden = true;
      places.hidden = mapReset.hidden = legend.hidden = true;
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
    if (signal.aborted || !isActive()) return;
    if (accounts.status === "fulfilled") registered = accounts.value.map(workshop => ({
      ...workshop,
      registered: true,
      hours: "Giờ mở cửa · " + (workshop.openingHours?.trim() || "Chưa công bố"),
      action: "Xem hồ sơ xưởng",
      href: verifiedWorkshopPath(workshop.id),
      productsAction: "Xem sản phẩm của xưởng",
      productsHref: sitePaths.catalog + "?" + new URLSearchParams({ mua: "1", xuong: workshop.id }),
    }));
    if (catalog.status === "fulfilled") {
      references = catalog.value.data.map(workshop => {
        const matched = registered.find(db => namesMatch(db.workshopName, workshop.name));
        const fallbackZone = zoneCoordinates.get(workshop.slug);
        if (matched && !matched.zone) matched.zone = workshop.location?.zone || fallbackZone?.zone || "";
        const hasOwnCoords = workshop.location?.latitude != null && workshop.location?.longitude != null;
        return {
          ...workshop.location,
          zone: workshop.location?.zone || fallbackZone?.zone || "",
          ...(hasOwnCoords ? {} : fallbackZone ? { latitude: fallbackZone.latitude, longitude: fallbackZone.longitude, areaPoint: true } : {}),
          isReference: true,
          verifiedAccountId: workshop.verifiedAccountId ?? matched?.id ?? null,
          workshopName: workshop.name,
          visitorStatusUnknown: Boolean(workshop.visitorStatusUnknown),
          isOpenForVisitors: Boolean(workshop.isOpenForVisitors),
          hours: "Giờ làm việc · " + (workshop.location?.workingHours?.trim() || "Chưa công bố"),
          action: "Xem gian trưng bày",
          href: referenceWorkshopPath(workshop.slug),
          productsAction: "Xem mẫu lụa của cơ sở",
          productsHref: sitePaths.catalog + "?" + new URLSearchParams({ "co-so": workshop.slug }),
        };
      });
    }
    incomplete = accounts.status === "rejected" || catalog.status === "rejected";
    visitsOnly.disabled = accounts.status === "rejected" && catalog.status === "rejected" && !registered.length && !references.length;
    search.disabled = visitsOnly.disabled;
    list.removeAttribute("aria-busy");
    refreshDirectory();
  }

  function setMapStyle(mode) {
    vectorBtn.setAttribute("aria-pressed", String(mode === "vector"));
    satelliteBtn.setAttribute("aria-pressed", String(mode === "satellite"));
    if (glAdapter) {
      glAdapter.setStyleMode(mode);
      return;
    }
    if (!map || !basemapControl) return;
    const leafletMode = mode === "vector" ? "street" : mode;
    map._vcraftBasemapMode = leafletMode;
    basemapControl.setMode(leafletMode);
    updateBuildings?.();
  }
  vectorBtn.addEventListener("click", () => setMapStyle("vector"), { signal });
  satelliteBtn.addEventListener("click", () => setMapStyle("satellite"), { signal });
  toggle3dBtn.addEventListener("click", () => {
    if (!glAdapter) return;
    stopTour(true);
    const next = !glAdapter.is3D();
    glAdapter.set3D(next);
    toggle3dBtn.setAttribute("aria-pressed", String(next));
  }, { signal });
  if (tourBtn) {
    tourBtn.addEventListener("click", () => {
      if (!glAdapter) return;
      if (tourTimer) {
        stopTour(true);
        return;
      }
      setRegional(false);
      glAdapter.closePopup();
      if (!glAdapter.is3D()) {
        glAdapter.set3D(true);
        toggle3dBtn.setAttribute("aria-pressed", "true");
      }
      tourStep = 0;
      tourBtn.setAttribute("aria-pressed", "true");
      tourBtn.textContent = "Dừng tham quan";
      const runStop = () => {
        if (!isActive() || !glAdapter) {
          stopTour(false);
          return;
        }
        const stop = villageTourStops[tourStep];
        mapStatus.textContent = `Đang tham quan: ${stop.name} (${tourStep + 1}/${villageTourStops.length})`;
        fittingVillage = true;
        glAdapter.flyTourStop(stop);
        fittingVillage = false;
        tourStep = (tourStep + 1) % villageTourStops.length;
        tourTimer = setTimeout(runStop, 4200);
      };
      runStop();
    }, { signal });
  }
  if (expandBtn && mapLayout) {
    expandBtn.addEventListener("click", () => {
      const expanded = mapLayout.classList.toggle("is-expanded");
      expandBtn.setAttribute("aria-pressed", String(expanded));
      expandBtn.textContent = expanded ? "Thu gọn bản đồ" : "Mở rộng bản đồ";
      setTimeout(() => {
        glAdapter?.resize?.();
        map?.invalidateSize?.();
      }, 60);
    }, { signal });
  }
  mapRetry.addEventListener("click", loadMap, { signal });
  region.addEventListener("click", () => {
    stopTour(true);
    if (region.getAttribute("aria-pressed") === "true") {
      viewChanged = false;
      showVillage();
      return;
    }
    viewChanged = true;
    setRegional(true);
    const activeMap = glAdapter || map;
    activeMap?.fitBounds(villages.map(place => place.point), { padding: glAdapter ? 68 : [68, 68], animate: Boolean(glAdapter) });
  }, { signal });
  allPins.addEventListener("click", () => {
    if (!workshopPoints.length) return;
    stopTour(true);
    setRegional(false);
    viewChanged = true;
    const activeMap = glAdapter || map;
    activeMap?.closePopup();
    activeMap?.fitBounds(workshopPoints, { padding: glAdapter ? 80 : [80, 80], maxZoom: 18, animate: Boolean(glAdapter) });
  }, { signal });
  mapReset.addEventListener("click", () => {
    stopTour(true);
    viewChanged = false;
    showVillage();
  }, { signal });
  workshopRetry.addEventListener("click", loadWorkshops, { signal });
  visitsOnly.addEventListener("change", applyVisitFilter, { signal });
  search.addEventListener("input", refreshDirectory, { signal });
  clearSearch.addEventListener("click", () => {
    search.value = "";
    refreshDirectory();
    search.focus();
  }, { signal });
  loadWorkshops();
  loadMap();
  return cleanup;
}
