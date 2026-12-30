import { loadRegisteredWorkshops } from "../data/storefront-workshops.js";
import { formatPrice, icon, keepFocus } from "../components/ui.js";
import { mediaUrl, request } from "../api/http.js";
import { applyResponsiveImage, normalizeGallery } from "../data/media-url.js";
import { productPagePath, sitePaths } from "../site-paths.js";
import { mountSearchSuggestions } from "../components/search-suggestions.js";
import { addProductPreview } from "../components/product-preview.js";
import { suggestionValue } from "../data/search-highlight.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { saleUnitLabel } from "../data/display-labels.js";
import { NO_JOURNAL_LABEL } from "../data/guest-cart.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRICE_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
const SORTS = new Set(["", "asc", "desc", "newest"]);

function validPrice(value) {
  return value === "" || (PRICE_PATTERN.test(value) && Number.isFinite(Number(value)) && Number(value) <= 9999999999.99);
}

function cleanPrice(value) {
  return typeof value === "string" && PRICE_PATTERN.test(value) && Number(value) <= 9999999999.99 ? value : "";
}

export function mountCatalog(container) {
  container.innerHTML = `
    <div class="village-intro">
      <p class="eyebrow"><span></span>Cửa hàng Nha Xá</p>
      <h1 id="catalog-title" class="page-title">Sản phẩm đang bán</h1>
      <p>Xem giá và số lượng còn hàng do từng xưởng cập nhật.</p>
    </div>
    <div class="catalog-layout">
      <aside class="catalog-tools" aria-label="Bộ lọc danh mục">
        <p class="control-label">Tra danh mục</p>
        <div class="category-list" role="group" aria-label="Lọc theo danh mục"></div>
        <div class="catalog-fields">
          <label class="search-field">
            ${icon("search")}<span class="sr-only">Tìm sản phẩm</span>
            <input id="catalog-search" type="search" maxlength="100" placeholder="Tìm lụa, xưởng…">
          </label>
          <label class="sort-field"><span class="sr-only">Sắp xếp sản phẩm</span>
            <select id="catalog-sort"><option value="">Mặc định</option><option value="asc">Giá thấp đến cao</option><option value="desc">Giá cao đến thấp</option><option value="newest">Mới nhất</option></select>
          </label>
          <label class="sort-field"><span class="sr-only">Lọc theo xưởng</span><select id="catalog-workshop"><option value="">Tất cả xưởng</option></select></label>
          <fieldset class="price-filter-group">
            <legend class="control-label">Khoảng giá (VNĐ)</legend>
            <div class="price-inputs">
              <input id="catalog-min-price" type="number" placeholder="Từ (VD: 500000)" inputmode="decimal" min="0" step="1000" aria-label="Giá tối thiểu (VNĐ)">
              <input id="catalog-max-price" type="number" placeholder="Đến (VD: 2000000)" inputmode="decimal" min="0" step="1000" aria-label="Giá tối đa (VNĐ)">
            </div>
            <div class="price-presets" aria-label="Khoảng giá nhanh">
              <button type="button" class="price-preset-chip" data-min="" data-max="500000" aria-pressed="false">&le; 500 nghìn</button>
              <button type="button" class="price-preset-chip" data-min="500000" data-max="1500000" aria-pressed="false">500 nghìn – 1,5 triệu</button>
              <button type="button" class="price-preset-chip" data-min="1500000" data-max="" aria-pressed="false">&ge; 1,5 triệu</button>
            </div>
            <p id="price-filter-error" class="filter-error" role="alert" hidden></p>
          </fieldset>
          <label class="stock-toggle"><input id="catalog-in-stock" type="checkbox"><span>Chỉ hiện sản phẩm còn hàng</span></label>
        </div>
      </aside>
      <div class="catalog-body">
        <div id="catalog-results" class="catalog-summary">
          <p id="result-count" role="status"></p>
          <button type="button" class="text-button" data-retry-catalog hidden>Thử lại</button>
          <button type="button" class="text-button" id="clear-catalog" hidden></button>
        </div>
        <div class="product-grid"></div>
        <nav class="pagination" aria-label="Phân trang sản phẩm" hidden>
          <button type="button" data-step="-1" aria-label="Trang trước">${icon("left")}</button>
          <span aria-current="page"></span>
          <button type="button" data-step="1" aria-label="Trang sau">${icon("right")}</button>
        </nav>
      </div>
    </div>`;

  const search = container.querySelector("#catalog-search");
  const showMatches = mountSearchSuggestions(search, () => resetPage());
  const sort = container.querySelector("#catalog-sort");
  const workshopSelect = container.querySelector("#catalog-workshop");
  const minPrice = container.querySelector("#catalog-min-price");
  const maxPrice = container.querySelector("#catalog-max-price");
  const inStock = container.querySelector("#catalog-in-stock");
  const priceError = container.querySelector("#price-filter-error");
  const grid = container.querySelector(".product-grid");
  const pagination = container.querySelector(".pagination");
  const previous = pagination.querySelector('[data-step="-1"]');
  const next = pagination.querySelector('[data-step="1"]');
  const count = container.querySelector("#result-count");
  const retry = container.querySelector("[data-retry-catalog]");
  const clear = container.querySelector("#clear-catalog");
  const chips = container.querySelector(".category-list");
  const url = new URL(location.href);
  let category = (url.searchParams.get("category") || "").trim().slice(0, 120);
  search.value = suggestionValue(url.searchParams.get("q") || "", search.maxLength);
  sort.value = SORTS.has(url.searchParams.get("sort") || "") ? url.searchParams.get("sort") || "" : "";
  let workshopId = UUID_PATTERN.test(url.searchParams.get("xuong") || "") ? url.searchParams.get("xuong") : null;
  let min = cleanPrice(url.searchParams.get("minPrice") || "");
  let max = cleanPrice(url.searchParams.get("maxPrice") || "");
  if (min && max && Number(min) > Number(max)) min = max = "";
  minPrice.value = min;
  maxPrice.value = max;
  inStock.checked = ["1", "true"].includes(url.searchParams.get("inStock"));
  syncPresetState();
  const requestedPage = url.searchParams.get("page") || "";
  let page = /^[1-9]\d{0,4}$/.test(requestedPage) && Number(requestedPage) <= 10000 ? Number(requestedPage) : 1;
  let hasNextPage = false;
  let restoreFocus;
  const requests = createLatestRequest();
  const filterRequests = createLatestRequest();
  let priceTimer;
  const title = container.querySelector("#catalog-title");
  const originalPageTitle = document.title;
  let backToWorkshops;

  function activeFilterCount() {
    const priceFilter = minPrice.value || maxPrice.value || minPrice.validity.badInput || maxPrice.validity.badInput;
    return [search.value.trim(), category, workshopId, priceFilter, inStock.checked, sort.value].filter(Boolean).length;
  }

  function updateClearButton() {
    const total = activeFilterCount();
    clear.hidden = total === 0;
    clear.textContent = total ? `Xóa toàn bộ bộ lọc (${total})` : "";
  }

  function updateWorkshopHeading(workshopName) {
    if (workshopId && workshopName) {
      title.textContent = workshopName;
      document.title = workshopName + " · vCraft";
      if (!backToWorkshops) {
        backToWorkshops = document.createElement("a");
        backToWorkshops.className = "text-link artisan-all";
        backToWorkshops.href = sitePaths.artisans;
        backToWorkshops.textContent = "Xem tất cả xưởng";
        container.prepend(backToWorkshops);
      }
    } else if (!workshopId) {
      title.textContent = "Sản phẩm đang bán";
      document.title = originalPageTitle;
      backToWorkshops?.remove();
      backToWorkshops = undefined;
    }
  }

  function addCategory(name, slug) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.textContent = name;
    chip.dataset.category = slug;
    chip.setAttribute("aria-pressed", String(slug === category));
    chip.addEventListener("click", () => { category = slug; resetPage(); });
    chips.append(chip);
  }

  function productCard(product) {
    const card = document.createElement("article");
    card.className = "product-card";
    card.innerHTML = `<a class="product-open"><span class="product-image"></span><span class="product-info"><span class="product-tag"></span><span class="product-name"></span><span class="product-workshop"></span><span class="product-badges"></span><span class="product-bottom"><strong></strong><span class="card-arrow">${icon("upRight")}</span></span></span></a>`;
    const link = card.querySelector("a");
    link.href = productPagePath(product.slug);
    link.setAttribute("aria-label", "Xem " + product.name);
    const gallery = normalizeGallery(product.mediaUrls, mediaUrl);
    const src = gallery[0];
    const imageWrap = card.querySelector(".product-image");
    if (src) {
      const image = document.createElement("img");
      image.width = 414;
      image.height = 414;
      image.loading = "lazy";
      image.decoding = "async";
      applyResponsiveImage(image, src, "(max-width: 640px) 50vw, (max-width: 1120px) 33vw, 280px");
      image.alt = product.name;
      imageWrap.append(image);
    } else {
      const placeholder = document.createElement("span");
      placeholder.className = "product-image-placeholder";
      placeholder.textContent = "Chưa có ảnh sản phẩm";
      imageWrap.append(placeholder);
    }
    addProductPreview(link, product.shortDescription || product.description ||
      `${product.category?.name || "Sản phẩm"} của ${product.artisan.workshopName}, bán theo ${saleUnitLabel(product.saleUnit)}.`);
    card.querySelector(".product-tag").textContent = product.category?.name || "Lụa Nha Xá";
    card.querySelector(".product-name").textContent = product.name;
    card.querySelector(".product-workshop").textContent = product.artisan.workshopName;
    card.querySelector("strong").textContent = formatPrice(product.price, saleUnitLabel(product.saleUnit));
    const badges = card.querySelector(".product-badges");
    if (product.isUniquePiece) {
      const badge = document.createElement("span");
      badge.className = "unique-badge";
      badge.textContent = "Độc bản";
      badges.append(badge);
    }
    if (product.pricingMode === "CONTACT" || product.price === null) {
      const badge = document.createElement("span");
      badge.className = "product-stock-badge is-contact";
      badge.textContent = "Liên hệ báo giá";
      badges.append(badge);
    } else if (product.pricingMode === "FIXED" && Number(product.stockQuantity) === 0) {
      const badge = document.createElement("span");
      badge.className = "product-stock-badge is-oos";
      badge.textContent = "Tạm hết hàng";
      badges.append(badge);
    } else if (product.pricingMode === "FIXED" && product.buyableQuantity === 0) {
      const badge = document.createElement("span");
      badge.className = "product-stock-badge is-oos";
      badge.textContent = NO_JOURNAL_LABEL;
      badges.append(badge);
    }
    return card;
  }

  function restorePagerFocus() {
    // preventScroll: a page change has just scrolled to the top of the results.
    restoreFocus?.({ preventScroll: true });
    restoreFocus = undefined;
  }

  function showLoading() {
    retry.hidden = true;
    const active = document.activeElement;
    if (active === previous || active === next) restoreFocus ??= keepFocus(active === previous ? next : previous, count);
    previous.disabled = next.disabled = true;
    grid.setAttribute("aria-busy", "true");
    const hasProducts = grid.querySelector(".product-card");
    if (!hasProducts && !grid.querySelector("[data-skeleton]")) grid.replaceChildren(createSkeleton("product-grid"));
    count.textContent = hasProducts ? "Đang tìm sản phẩm… Kết quả trước đó vẫn hiển thị." : "Đang tải sản phẩm…";
    showMatches([]);
  }

  function cancelLoading() {
    requests.abort();
    showMatches([]);
    previous.disabled = page === 1;
    next.disabled = !hasNextPage || page === 10000;
    grid.querySelector("[data-skeleton]")?.remove();
    if (grid.hasAttribute("aria-busy")) {
      grid.removeAttribute("aria-busy");
      count.textContent = "";
    }
    restorePagerFocus();
  }

  function setPriceError(message = "") {
    priceError.textContent = message;
    priceError.hidden = !message;
  }

  function validatePrices() {
    const values = [minPrice.value.trim(), maxPrice.value.trim()];
    if (minPrice.validity.badInput || maxPrice.validity.badInput) return "Nhập mức giá không âm, tối đa 10 chữ số và 2 chữ số thập phân.";
    if (!values.every(validPrice)) return "Nhập mức giá không âm, tối đa 10 chữ số và 2 chữ số thập phân.";
    if (values[0] && values[1] && Number(values[0]) > Number(values[1])) return "Giá tối thiểu không được lớn hơn giá tối đa.";
    return "";
  }

  function syncPresetState() {
    for (const chip of container.querySelectorAll(".price-preset-chip")) {
      chip.setAttribute("aria-pressed", String(chip.dataset.min === minPrice.value.trim() && chip.dataset.max === maxPrice.value.trim()));
    }
  }

  function syncUrl(query) {
    const address = new URL(location.href);
    address.searchParams.set("mua", "1");
    for (const [name, value] of Object.entries({ q: query, category, sort: sort.value, xuong: workshopId, minPrice: min, maxPrice: max, inStock: inStock.checked ? "1" : null, page: page > 1 ? page : null })) {
      if (value) address.searchParams.set(name, value);
      else address.searchParams.delete(name);
    }
    if (address.href !== location.href) history.replaceState(history.state, "", address);
  }

  async function update(fallbackPage = page > 1 ? page - 1 : 1) {
    searchControl.cancel();
    clearTimeout(priceTimer);
    const priceValidation = validatePrices();
    if (priceValidation) {
      cancelLoading();
      setPriceError(priceValidation);
      syncPresetState();
      return;
    }
    setPriceError();
    const { signal, isCurrent } = requests.next();
    const query = search.value.trim();
    min = cleanPrice(minPrice.value.trim());
    max = cleanPrice(maxPrice.value.trim());
    syncPresetState();
    syncUrl(query);
    showLoading();
    updateClearButton();
    for (const chip of chips.querySelectorAll("[data-category]")) chip.setAttribute("aria-pressed", String(chip.dataset.category === category));
    const params = new URLSearchParams({ page, limit: 12, storefront: "true" });
    if (category) params.set("category", category);
    if (workshopId) params.set("artisanId", workshopId);
    if (query) params.set("q", query);
    if (sort.value) params.set("sort", sort.value);
    if (min) params.set("minPrice", min);
    if (max) params.set("maxPrice", max);
    if (inStock.checked) params.set("inStock", "true");
    try {
      const result = await request("/products?" + params, { signal });
      if (!isCurrent() || query !== search.value.trim()) return;
      if (!result.data.length && page > 1) {
        page = fallbackPage;
        return update(1);
      }
      if (result.data.length) grid.replaceChildren(...result.data.map(productCard));
      else {
        const filtered = activeFilterCount() > 0;
        const reference = { label: "Xem mẫu lụa tham khảo", href: sitePaths.catalog };
        grid.replaceChildren(createEmptyState({
          title: filtered ? "Chưa tìm thấy sản phẩm phù hợp" : "Chưa có sản phẩm đang bán",
          description: filtered ? "Xóa bộ lọc để xem thêm sản phẩm." : "Bạn có thể xem mẫu lụa hoặc tìm hiểu các xưởng dệt.",
          actions: filtered
            ? [{ label: "Xóa toàn bộ bộ lọc", onClick: clearAllFilters, primary: true }, reference]
            : [{ ...reference, primary: true }, { label: "Xem hồ sơ xưởng", href: sitePaths.artisans }],
        }));
      }
      showMatches(result.data, query);
      count.textContent = result.data.length ? `${result.data.length} sản phẩm trên trang${workshopId ? " · " + result.data[0].artisan.workshopName : ""}` : "";
      pagination.querySelector("[aria-current]").textContent = "Trang " + page;
      hasNextPage = Boolean(result.pagination.hasNext);
      previous.disabled = page === 1;
      next.disabled = !hasNextPage || page === 10000;
      pagination.hidden = page === 1 && !hasNextPage;
    } catch (error) {
      if (!isCurrent() || query !== search.value.trim()) return;
      grid.querySelector("[data-skeleton]")?.remove();
      if (grid.querySelector(".product-card")) {
        count.textContent = "Chưa cập nhật được kết quả. Đang hiển thị kết quả trước đó.";
        retry.hidden = false;
      } else {
        count.textContent = "Chưa tải được sản phẩm.";
        pagination.hidden = true;
        grid.replaceChildren(createErrorState({
          error, onRetry: () => update(), live: "assertive",
          actions: [{ label: "Xem mẫu lụa tham khảo", href: sitePaths.catalog }],
        }));
      }
    } finally {
      if (isCurrent()) {
        grid.removeAttribute("aria-busy");
        restorePagerFocus();
      }
    }
  }

  function resetPage() { page = 1; restoreFocus = undefined; update(); }

  function clearAllFilters() {
    category = "";
    workshopId = null;
    workshopSelect.value = "";
    search.value = "";
    sort.value = "";
    minPrice.value = maxPrice.value = "";
    min = max = "";
    inStock.checked = false;
    setPriceError();
    updateWorkshopHeading();
    showMatches([]);
    resetPage();
    search.focus({ preventScroll: true });
  }

  addCategory("Tất cả", "");
  if (workshopId) {
    backToWorkshops = document.createElement("a");
    backToWorkshops.className = "text-link artisan-all";
    backToWorkshops.href = sitePaths.artisans;
    backToWorkshops.textContent = "Xem tất cả xưởng";
    container.prepend(backToWorkshops);
  }

  function loadFilters() {
    container.querySelector("[data-retry-workshops]")?.remove();
    const { signal, isCurrent } = filterRequests.next();
    const id = workshopId;
    if (id) request("/artisans/" + encodeURIComponent(id) + "?storefront=true", { signal }).then(({ data }) => {
      if (!isCurrent() || workshopId !== id) return;
      updateWorkshopHeading(data.workshopName);
      if (!workshopSelect.value) {
        workshopSelect.add(new Option(data.workshopName, id));
        workshopSelect.value = id;
      }
    }).catch(() => {});
    loadRegisteredWorkshops(signal).then(data => {
      if (!isCurrent()) return;
      workshopSelect.replaceChildren(new Option("Tất cả xưởng", ""), ...data.map(item => new Option(item.workshopName, item.id)));
      if (workshopId) workshopSelect.value = workshopId;
      if (workshopId && workshopSelect.selectedOptions[0]?.textContent) updateWorkshopHeading(workshopSelect.selectedOptions[0].textContent);
    }).catch(() => {
      if (!isCurrent()) return;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "text-link";
      retry.textContent = "Tải lại danh sách xưởng";
      retry.dataset.retryWorkshops = "";
      retry.addEventListener("click", loadFilters, { once: true });
      workshopSelect.parentElement.after(retry);
    });
    request("/categories", { signal }).then(({ data }) => {
      if (!isCurrent()) return;
      chips.replaceChildren();
      addCategory("Tất cả", "");
      data.forEach(item => addCategory(item.name, item.slug));
    }).catch(() => {
      if (!isCurrent() || chips.querySelector("p")) return;
      const message = document.createElement("p");
      message.textContent = "Chưa tải được bộ lọc danh mục.";
      chips.append(message);
    });
  }

  function schedulePrice() {
    searchControl.cancel();
    clearTimeout(priceTimer);
    cancelLoading();
    const error = validatePrices();
    setPriceError(error);
    updateClearButton();
    syncPresetState();
    if (!error) priceTimer = setTimeout(resetPage, 250);
  }
  const searchControl = bindDebouncedSearch(search, {
    onImmediate() {
      clearTimeout(priceTimer);
      cancelLoading();
      updateClearButton();
    },
    onSearch: resetPage,
  });
  minPrice.addEventListener("input", schedulePrice);
  maxPrice.addEventListener("input", schedulePrice);
  minPrice.addEventListener("change", schedulePrice);
  maxPrice.addEventListener("change", schedulePrice);
  container.querySelectorAll(".price-preset-chip").forEach(chip => chip.addEventListener("click", () => {
    const active = chip.getAttribute("aria-pressed") === "true";
    container.querySelectorAll(".price-preset-chip").forEach(item => item.setAttribute("aria-pressed", "false"));
    minPrice.value = active ? "" : chip.dataset.min;
    maxPrice.value = active ? "" : chip.dataset.max;
    chip.setAttribute("aria-pressed", String(!active));
    resetPage();
  }));
  inStock.addEventListener("change", resetPage);
  retry.addEventListener("click", () => update());
  sort.addEventListener("change", resetPage);
  workshopSelect.addEventListener("change", () => { workshopId = workshopSelect.value || null; updateWorkshopHeading(workshopSelect.selectedOptions[0]?.textContent); resetPage(); });
  clear.addEventListener("click", clearAllFilters);
  pagination.addEventListener("click", event => {
    const button = event.target.closest("[data-step]");
    if (!button || button.disabled || validatePrices()) return;
    page += Number(button.dataset.step);
    update();
    count.scrollIntoView({ block: "start" });
  });
  bindPageLifecycle(persisted => {
    clearTimeout(priceTimer);
    if (persisted) searchControl.cancel();
    else searchControl.dispose();
    cancelLoading();
    filterRequests.abort();
  }, () => { loadFilters(); update(); });
  loadFilters();
  update();

  return { focusSearch() { container.scrollIntoView(); search.focus({ preventScroll: true }); return true; } };
}
