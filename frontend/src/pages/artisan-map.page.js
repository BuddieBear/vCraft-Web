import { loadRegisteredWorkshops } from "../data/storefront-workshops.js";
import { foldVietnamese } from "../data/formatters.js";
import { request } from "../api/http.js";
import { icon } from "../components/ui.js";
import { referenceWorkshopPath, sitePaths } from "../site-paths.js";
import { addBasemap, loadLeaflet } from "./map/basemap.js";

const village = [20.66024, 106.02325]; // OpenStreetMap node 9959123317.
const villageBounds = [[20.6594, 106.0145], [20.6694, 106.030]];
const landmarks = [
  { name: "Làng lụa Nha Xá", point: village, description: "Làng dệt lụa truyền thống ở phường Duy Tân, Ninh Bình." },
  { name: "Đền Lảnh Giang", point: [20.6689599, 106.0253848], description: "Di tích ở tổ dân phố Yên Lạc, bên sông Hồng." },
];
const buildingAttribution = '<a href="https://docs.overturemaps.org/attribution/#buildings">Overture Maps Foundation</a>';
const coordinateFormat = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 5, maximumFractionDigits: 5 });

export function filterMapWorkshops(workshops, query, visitsOnly = false) {
  const term = foldVietnamese(query);
  return workshops.filter(workshop =>
    (!visitsOnly || workshop.isOpenForVisitors) &&
    (!term || foldVietnamese(workshop.workshopName).includes(term))
  );
}

export function revealWorkshopMatches(map, points) {
  if (!points.length) return;
  const size = map.getSize();
  // The 36 px icon is anchored 18 px from the left and 34 px from the top.
  const visible = points.some(point => {
    const { x, y } = map.latLngToContainerPoint(point);
    return x >= 18 && x <= size.x - 18 && y >= 34 && y <= size.y - 2;
  });
  if (!visible) map.fitBounds(points, { padding: [28, 38], maxZoom: 18, animate: false });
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

// Reserve the left edge for Leaflet zoom controls, including touch targets.
const popupOptions = { autoPanPaddingTopLeft: [64, 6], autoPanPaddingBottomRight: [6, 42] };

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
      .bindPopup(popup, popupOptions).addTo(map);
    marker.getElement().setAttribute("aria-label", name);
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
    style: { color: "#8b7764", weight: 0.55, opacity: 0.65, fillColor: "#a8937e", fillOpacity: 0.56 },
  });
  function updateVisibility() {
    if (!isActive()) return;
    if (map.getZoom() >= 15 && map.getBounds().intersects(layer.getBounds())) layer.addTo(map);
    else layer.removeFrom(map);
  }
  map.on("moveend", updateVisibility);
  signal.addEventListener("abort", () => map.off("moveend", updateVisibility), { once: true });
  updateVisibility();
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
  const dragHint = touchDevice ? "Dùng hai ngón tay để di chuyển bản đồ." : "Kéo bản đồ để khám phá khu vực khác.";
  section.innerHTML = `
    <div class="section-heading map-heading">
      <div>
        ${embedded ? "" : '<p class="eyebrow"><span></span>Ghé thăm Nha Xá</p>'}
        <${headingTag} id="${titleId}" class="page-title">Bản đồ làng nghề</${headingTag}>
        <p>Chọn ghim để xem thông tin xưởng. Phóng to để tìm đường và các công trình trong làng.</p></div>
      <button class="button button-outline map-reset" type="button" data-map-reset hidden>${icon("pin")} Về Nha Xá</button>
    </div>
    <div class="artisan-map-layout">
      <div class="map-panel">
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
        <div class="map-directory-controls">
          <label for="${directoryId}-search">Tìm theo tên xưởng</label>
          <div class="map-search">
            <input id="${directoryId}-search" type="search" placeholder="Ví dụ: Sơn Thúy" disabled>
            <button class="text-button" type="button" hidden>Xóa tìm kiếm</button>
          </div>
          <label class="map-visit-filter"><input type="checkbox" data-visits-only disabled> Chỉ xưởng đang đón khách trải nghiệm</label>
        </div>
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
  const search = section.querySelector(".map-search input");
  const clearSearch = section.querySelector(".map-search button");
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

  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const isActive = () => !signal.aborted && mapNode.isConnected;
  function cleanup() {
    if (signal.aborted) return;
    mountedMaps.delete(section);
    observer.disconnect();
    lifecycle.abort();
    workshopsController?.abort();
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
    const workshops = filterMapWorkshops(all, search.value, visitsOnly.checked)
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
          .bindPopup(popup, { ...popupOptions, maxHeight: 250 }).addTo(markers);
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
            if (!isActive()) return;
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
      if (search.value.trim() || visitsOnly.checked) revealWorkshopMatches(map, workshopPoints);
    }
    return { visible: workshops.length, total: all.length, pinned: pinned.length, open };
  }

  function refreshDirectory() {
    clearSearch.hidden = !search.value;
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
    try {
      L = await loadLeaflet();
      if (!isActive()) return;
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
      addBuildingOutlines(L, map, signal, isActive).catch(() => {
        if (isActive()) section.querySelector("[data-building-status]").textContent = "Chưa tải được lớp công trình.";
      });
    } catch {
      if (!isActive()) return;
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
    if (signal.aborted || !isActive()) return;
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
    search.disabled = visitsOnly.disabled;
    list.removeAttribute("aria-busy");
    refreshDirectory();
  }

  mapRetry.addEventListener("click", loadMap, { signal });
  mapReset.addEventListener("click", () => {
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
