import { request } from "../api/http.js";
import { asset, icon } from "../components/ui.js";
import { referenceWorkshopPath, sitePaths } from "../site-paths.js";
import { mountSearchSuggestions } from "../components/search-suggestions.js";
import { suggestionValue } from "../data/search-highlight.js";
import { referenceProductCard } from "../components/reference-product-card.js";
import { createBreadcrumb } from "../components/breadcrumb.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { foldVietnamese } from "../data/formatters.js";

const workshopCovers = {
  nhaxasilk: "silk-rose.webp",
  "vu-viet-silk": "scarf-indigo.webp",
  "son-thuy-silk": "silk-brocade.webp",
  "thuc-lien-silk": "silk-undyed.webp",
  "htx-hong-tien": "stage-mac-cui.webp",
};

function card(link, className) {
  const item = document.createElement("article");
  item.className = className;
  item.append(link);
  return item;
}

export function mountReferenceWorkshops(section) {
  section.innerHTML = `
    <h2 id="reference-workshops">Cơ sở trong làng</h2>
    <p class="reference-status" role="status">Đang tải danh sách cơ sở…</p>
    <div class="reference-grid"></div>`;
  const status = section.querySelector("[role=status]");
  const grid = section.querySelector(".reference-grid");
  const requests = createLatestRequest();

  async function load() {
    const { signal, isCurrent } = requests.next();
    status.textContent = "Đang tải danh sách cơ sở…";
    if (!grid.querySelector(".reference-card")) grid.replaceChildren(createSkeleton("card-list"));
    try {
      const { data } = await request("/artisans/reference", { signal });
      if (!isCurrent()) return;
      section.querySelector("h2").textContent = `${data.length} cơ sở trong làng`;
      grid.replaceChildren(...data.map(workshop => {
        const link = document.createElement("a");
        link.href = referenceWorkshopPath(workshop.slug);
        link.innerHTML = `<img class="workshop-cover" alt="" width="480" height="278" loading="lazy" decoding="async"><h3></h3><p></p><span class="reference-link"></span>`;
        link.querySelector("img").src = asset(workshopCovers[workshop.slug] || "weaving-detail.webp");
        link.querySelector("h3").textContent = workshop.name;
        link.querySelector("p").textContent = workshop.description;
        const action = link.querySelector(".reference-link");
        action.textContent = workshop.productCount ? `Xem ${workshop.productCount} mẫu lụa` : "Xem thông tin cơ sở";
        action.insertAdjacentHTML("beforeend", icon("arrow"));
        return card(link, "reference-card");
      }));
      if (!data.length) grid.append(createEmptyState({
        title: "Chưa có cơ sở tham khảo",
        description: "Bạn có thể tìm hiểu thêm về làng nghề Nha Xá.",
        actions: [{ label: "Giới thiệu làng lụa Nha Xá", href: sitePaths.about, primary: true }],
      }));
      status.textContent = "";
    } catch (error) {
      if (!isCurrent()) return;
      status.textContent = "";
      grid.replaceChildren(createErrorState({ error, onRetry: load, compact: true }));
    }
  }

  bindPageLifecycle(() => requests.abort(), load);
  load();
}

export function mountReferenceShowroom(section, slug) {
  const requests = createLatestRequest();
  let pending = false;
  function load() {
    const current = requests.next();
    pending = true;
    return renderShowroom(section, slug, current, load).finally(() => {
      if (current.isCurrent()) pending = false;
    });
  }
  bindPageLifecycle(() => requests.abort(), () => { if (pending) load(); });
  return load();
}

async function renderShowroom(section, slug, { signal, isCurrent }, retry) {
  section.innerHTML = `
    <div class="village-intro showroom-intro">
      <div class="showroom-intro-copy">
        <p class="eyebrow"><span></span>Xưởng lụa Nha Xá</p>
        <h1 id="artisans-title" class="page-title">Cơ sở dệt lụa</h1>
        <p class="workshop-story"></p>
      </div>
      <img alt="" width="480" height="278" decoding="async">
    </div>
    <p class="reference-status" role="status">Đang tải gian trưng bày…</p>
    <article class="trade-card reference-showroom" hidden>
      <dl>
        <div><dt>Địa chỉ tại làng nghề</dt><dd data-address></dd></div>
        <div><dt>Giờ làm việc</dt><dd data-hours></dd></div>
        <div><dt>Điểm đến</dt><dd data-position></dd></div>
        <div><dt>Nguồn thông tin</dt><dd data-source></dd></div>
      </dl>
      <div class="trade-toolbar" data-contact></div>
    </article>
    <section class="reference-showroom-products" hidden>
      <h2>Sản phẩm của cơ sở</h2>
      <div class="reference-grid"></div>
      <ul class="reference-known-products" hidden></ul>
    </section>`;
  const breadcrumb = createBreadcrumb([
    { label: "Trang chủ", href: sitePaths.home },
    { label: "Hồ sơ xưởng", href: sitePaths.artisans },
    { label: "Gian trưng bày làng nghề" },
  ]);
  section.prepend(breadcrumb.element);
  const status = section.querySelector("[role=status]");
  try {
    const { data: workshop } = await request("/artisans/reference/" + encodeURIComponent(slug), { signal });
    if (!isCurrent()) return;
    breadcrumb.setCurrent(workshop.name);
    section.querySelector("h1").textContent = workshop.name;
    document.title = workshop.name + " · vCraft";
    const info = section.querySelector("article");
    const locationInfo = workshop.location;
    section.querySelector(".workshop-story").textContent = workshop.description;
    section.querySelector(".showroom-intro img").src = asset(workshopCovers[slug] || "weaving-detail.webp");
    info.querySelector("[data-address]").textContent = locationInfo.address;
    info.querySelector("[data-hours]").textContent = locationInfo.workingHours || "Chưa công bố. Liên hệ cơ sở để xác nhận lịch tham quan.";
    info.querySelector("[data-position]").textContent = locationInfo.areaPoint
      ? "Ghim khu vực theo hồ sơ công khai. Xác nhận địa điểm cụ thể trước khi đi."
      : Number.isFinite(locationInfo.latitude) ? "Có ghim trên bản đồ làng nghề." : "Chưa có tọa độ công khai.";
    info.querySelector("[data-source]").textContent = locationInfo.source
      ? new URL(locationInfo.source).hostname.replace(/^www\./, "") : "Chưa công bố";
    const contact = info.querySelector("[data-contact]");
    for (const [label, href] of [
      ["Xem bản đồ làng nghề", sitePaths.map],
      [locationInfo.phone, locationInfo.phone && "tel:" + locationInfo.phone],
      ["Gửi email hỏi lịch", locationInfo.email && "mailto:" + locationInfo.email],
    ]) {
      if (!href) continue;
      const link = document.createElement("a");
      link.href = href;
      link.className = "text-link";
      link.textContent = label;
      contact.append(link);
    }
    info.hidden = false;
    const showroom = section.querySelector(".reference-showroom-products");
    showroom.querySelector(".reference-grid").replaceChildren(...workshop.products.map(product =>
      referenceProductCard({ ...product, workshopName: workshop.name })));
    const known = showroom.querySelector("ul");
    for (const name of workshop.knownProducts ?? []) {
      const item = document.createElement("li");
      item.textContent = name;
      known.append(item);
    }
    known.hidden = !known.childElementCount;
    showroom.hidden = !workshop.products.length && known.hidden;
    status.textContent = "";
  } catch (error) {
    if (!isCurrent()) return;
    status.replaceWith(createErrorState({
      error, onRetry: retry, live: "assertive",
      actions: [{ label: "Về danh sách xưởng", href: sitePaths.artisans }],
    }));
  }
}

export function mountReferenceCatalog(section, slug) {
  section.innerHTML = `
    ${slug ? `<a class="text-link artisan-all" href="${sitePaths.artisans}">${icon("left")} Tất cả cơ sở dệt lụa</a>` : ""}
    <div class="village-intro">
      <p class="eyebrow"><span></span>Bộ sưu tập</p>
      <h1 class="page-title" id="catalog-title">Mẫu lụa Nha Xá</h1>
      <p class="reference-description">Giá tham khảo theo niêm yết của từng cơ sở.</p>
    </div>
    <div class="reference-filters">
      <label class="search-field">
        ${icon("search")}<span class="sr-only">Tìm sản phẩm</span>
        <input id="catalog-search" type="search" maxlength="100" placeholder="Tìm theo mẫu lụa, mã hoặc tên cơ sở…">
      </label>
      <label class="sort-field"><span class="sr-only">Lọc chất liệu</span>
        <select data-type><option value="">Tất cả loại sản phẩm</option></select>
      </label>
      <label class="sort-field"><span class="sr-only">Sắp xếp sản phẩm</span>
        <select data-sort><option value="">Mặc định</option><option value="asc">Giá thấp đến cao</option><option value="desc">Giá cao đến thấp</option></select>
      </label>
    </div>
    <div class="reference-results">
      <p class="reference-status" role="status"></p>
      <button type="button" class="text-button" data-reset hidden>Xóa bộ lọc ${icon("close")}</button>
    </div>
    <div class="reference-grid"></div>
    <section class="reference-other-products" hidden>
      <h2>Các dòng sản phẩm của cơ sở</h2>
      <ul class="reference-known-products"></ul>
    </section>`;
  const heading = section.querySelector("h1");
  const description = section.querySelector(".reference-description");
  const status = section.querySelector("[role=status]");
  const grid = section.querySelector(".reference-grid");
  const search = section.querySelector('input[type="search"]');
  const url = new URL(location.href);
  search.value = suggestionValue(url.searchParams.get("q") || "", search.maxLength);
  const showMatches = mountSearchSuggestions(search, applySearch);
  const type = section.querySelector("[data-type]");
  const sort = section.querySelector("[data-sort]");
  const requestedType = url.searchParams.get("loai");
  sort.value = url.searchParams.get("sort") || "";
  const filters = section.querySelector(".reference-filters");
  const requests = createLatestRequest();
  let products;
  let appliedQuery = search.value.trim();

  function searchKey(text) {
    return foldVietnamese(text);
  }

  function applySearch() {
    searchControl.cancel();
    appliedQuery = search.value.trim();
    updateProducts();
  }

  function updateProducts() {
    if (!products) return;
    const query = searchKey(appliedQuery);
    const address = new URL(location.href);
    for (const [name, value] of Object.entries({ q: appliedQuery, loai: type.value, sort: sort.value })) {
      if (value) address.searchParams.set(name, value);
      else address.searchParams.delete(name);
    }
    if (address.href !== location.href) history.replaceState(history.state, "", address);
    const matches = products.filter(product =>
      (!type.value || product.type === type.value) && searchKey(`${product.name} ${product.type} ${product.workshopName}`).includes(query));
    if (sort.value) {
      const direction = sort.value === "asc" ? 1 : -1;
      matches.sort((a, b) => {
        if (a.price == null) return b.price == null ? 0 : 1;
        if (b.price == null) return -1;
        return direction * (a.price - b.price);
      });
    }
    const hasFilters = Boolean(query || type.value || sort.value);
    const retail = { label: "Xem sản phẩm đang bán", href: sitePaths.catalog + "?mua=1" };
    grid.replaceChildren(...(matches.length ? matches.map(referenceProductCard) : [createEmptyState({
      title: hasFilters ? "Chưa tìm thấy mẫu lụa phù hợp" : "Chưa có mẫu lụa tham khảo",
      description: hasFilters ? "Thử xóa từ khóa và bộ lọc để xem thêm mẫu." : "Khám phá các sản phẩm đang mở bán từ các xưởng.",
      actions: hasFilters ? [{
        label: "Xóa từ khóa và bộ lọc", primary: true, onClick() {
          search.value = type.value = sort.value = "";
          applySearch();
          search.focus({ preventScroll: true });
        },
      }, retail] : [{ ...retail, primary: true }],
    })]));
    showMatches(matches, appliedQuery);
    status.textContent = matches.length ? `${matches.length} mẫu lụa` : "";
    section.querySelector("[data-reset]").hidden = !hasFilters || !matches.length;
  }

  async function load() {
    const { signal, isCurrent } = requests.next();
    status.textContent = "Đang tải sản phẩm…";
    if (!grid.querySelector(".reference-card")) grid.replaceChildren(createSkeleton("product-grid"));
    try {
      const { data } = await request("/artisans/reference/" + (slug ? encodeURIComponent(slug) : "products"), { signal });
      if (!isCurrent()) return;
      if (slug) {
        heading.textContent = data.name;
        document.title = data.name + " · vCraft";
        description.textContent = data.description;
        if (data.knownProducts?.length) {
          const otherProducts = section.querySelector(".reference-other-products");
          otherProducts.querySelector("ul").replaceChildren(...data.knownProducts.map(name => {
            const item = document.createElement("li");
            item.textContent = name;
            return item;
          }));
          otherProducts.hidden = false;
        }
        if (!data.products.length) {
          filters.hidden = true;
        }
        products = data.products.map(product => ({ ...product, workshopName: data.name }));
      } else products = data;
      const productTypes = new Set(products.map(product => product.type));
      for (const name of [...productTypes].sort((a, b) => a.localeCompare(b, "vi"))) type.add(new Option(name, name));
      if (productTypes.has(requestedType)) type.value = requestedType;
      updateProducts();
    } catch (error) {
      if (!isCurrent()) return;
      status.textContent = "";
      grid.replaceChildren(createErrorState({
        error, onRetry: load, live: "assertive",
        actions: [{ label: "Xem sản phẩm đang bán", href: sitePaths.catalog + "?mua=1" }],
      }));
    }
  }

  const searchControl = bindDebouncedSearch(search, { onImmediate: () => showMatches([]), onSearch: applySearch });
  section.querySelector("[data-reset]").addEventListener("click", () => {
    searchControl.cancel();
    search.value = type.value = sort.value = "";
    applySearch();
    search.focus({ preventScroll: true });
  });
  type.addEventListener("change", applySearch);
  sort.addEventListener("change", applySearch);
  bindPageLifecycle(persisted => {
    if (persisted) searchControl.cancel();
    else searchControl.dispose();
    requests.abort();
  }, () => {
    applySearch();
    if (!products) load();
  });
  load();
  return {
    focusSearch() {
      if (filters.hidden) return false;
      search.focus();
      return true;
    },
  };
}
