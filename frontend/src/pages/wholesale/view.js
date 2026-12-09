import { request } from "../../api/http.js";
import { formatPrice, icon, keepFocus } from "../../components/ui.js";
import { vietnamToday } from "../../data/input-values.js";
import { allocatedPriceCents, decimalFromCents, moneyCents } from "../../data/quote-pricing.js";
import { weaveTypes } from "../../data/weave-types.js";
import { createEmptyState, createSkeleton } from "../../components/ui-states.js";

export const labels = {
  DRAFT: "Bản nháp riêng", PENDING_DISPATCH: "Chờ Ban quản lý điều phối", SENT_TO_ARTISANS: "Đã gửi", ARTISANS_BIDDING: "Đang nhận báo giá",
  BUYER_ACCEPTED: "Đã chốt báo giá", ASSIGNED: "Đã phân công", IN_PRODUCTION: "Đang sản xuất",
  READY_FOR_DELIVERY: "Sẵn sàng giao", COMPLETED: "Hoàn thành", DELIVERED: "Đã giao", CANCELLED: "Đã hủy",
  SUBMITTED: "Đã gửi", ACCEPTED: "Đã chọn", REJECTED: "Không được chọn", WITHDRAWN: "Đã rút",
  ALL: "Tất cả", EXPIRED: "Đã quá hạn",
};
const quoteSteps = ["DRAFT", "SENT_TO_ARTISANS", "ARTISANS_BIDDING", "BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED"];
const openQuoteStates = ["DRAFT", "PENDING_DISPATCH", "SENT_TO_ARTISANS", "ARTISANS_BIDDING"];
const deliveryStates = ["BUYER_ACCEPTED", "IN_PRODUCTION", "ASSIGNED", "READY_FOR_DELIVERY"];
export const quoteFilterStatuses = ["ALL", ...openQuoteStates, "BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED", "CANCELLED", "EXPIRED"];
export const hasQuoteJournal = status => quoteSteps.indexOf(status) >= quoteSteps.indexOf("BUYER_ACCEPTED");

export function quoteProgress(status) {
  if (status === "CANCELLED") return paragraph(labels[status]);
  const current = quoteSteps.indexOf(status === "PENDING_DISPATCH" ? "DRAFT" : status);
  const list = document.createElement("ol");
  list.className = "quote-progress";
  list.setAttribute("aria-label", "Tiến độ đặt sỉ");
  for (const [index, step] of quoteSteps.entries()) {
    const item = document.createElement("li");
    item.textContent = step === "SENT_TO_ARTISANS" ? "Đã gửi tới xưởng" : labels[step];
    if (index < current) item.dataset.completed = "";
    if (index === current) item.setAttribute("aria-current", "step");
    list.append(item);
  }
  return list;
}

export const displayDate = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", dateStyle: "medium" });
export const displayLogDate = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "medium" });
export function daysUntilDeadline(deadline) {
  const date = typeof deadline === "string" ? deadline.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(time.valueOf()) || time.toISOString().slice(0, 10) !== date) return null;
  const today = Date.parse(vietnamToday() + "T00:00:00Z");
  return Math.round((time.getTime() - today) / 86_400_000);
}

export function deadlineAlert(record, status = record?.status) {
  const days = daysUntilDeadline(record?.deadline ?? record?.quotationRequest?.deadline);
  if (days == null) return null;
  if (openQuoteStates.includes(status)) {
    if (days < 0) return { text: "Đã quá hạn", tone: "is-expired" };
    if (days === 0) return { text: "Còn < 24h · Hết hạn hôm nay", tone: "is-urgent" };
    if (days === 1) return { text: "Còn 1 ngày · Hết hạn ngày mai", tone: "is-soon" };
    if (days <= 3) return { text: `Còn ${days} ngày`, tone: "is-soon" };
  }
  if (deliveryStates.includes(status)) {
    if (days < 0) return { text: "Quá hạn giao hàng", tone: "is-expired" };
    if (days === 0) return { text: "Còn < 24h · Hạn giao hôm nay", tone: "is-urgent" };
    if (days === 1) return { text: "Còn 1 ngày đến hạn giao", tone: "is-soon" };
  }
  return null;
}

export function deadlineBadge(record, statusOverride) {
  const alert = deadlineAlert(record, statusOverride);
  if (!alert) return null;
  const badge = document.createElement("span");
  badge.className = "quote-deadline-badge " + alert.tone;
  badge.textContent = alert.text;
  return badge;
}

export function quoteMeta(record) {
  const meta = document.createElement("div");
  meta.className = "quote-meta-badges";
  const code = document.createElement("span");
  code.className = "quote-code-tag";
  code.textContent = "#" + (record.quotationRequestId ?? record.id).slice(0, 8);
  meta.append(code);
  const weave = weaveTypes[record.preferredWeaveType ?? record.quotationRequest?.preferredWeaveType];
  if (weave) {
    const tag = document.createElement("span");
    tag.textContent = weave;
    meta.append(tag);
  }
  const badge = deadlineBadge(record);
  if (badge) meta.append(badge);
  return meta;
}

export const quoteExpired = quote => (daysUntilDeadline(quote.deadline) ?? 0) < 0;
export const quoteLabel = quote => openQuoteStates.includes(quote.status) && quoteExpired(quote) ? "Đã hết hạn" : labels[quote.status];
export function allocationPreview(output, quote, bids, allocations) {
  if (!allocations.length || allocations.some(item => !Number.isInteger(item.quantity) || item.quantity <= 0) || allocations.reduce((sum, item) => sum + item.quantity, 0) !== quote.targetQuantity) {
    output.textContent = `Chia đủ ${quote.targetQuantity} sản phẩm để xem tổng tiền.`;
    return;
  }
  const prices = allocations.map(item => allocatedPriceCents(bids.find(bid => bid.id === item.bidId).proposedPrice, item.quantity, quote.targetQuantity));
  const total = prices.reduce((sum, value) => sum + value, 0n);
  output.textContent = `Tổng tiền phân công · ${formatPrice(decimalFromCents(total))}`;
  if (prices.includes(0n)) output.textContent += " · Có phần hàng dưới 0,01 ₫.";
  if (quote.maxBudget != null && total > moneyCents(quote.maxBudget)) output.textContent += " · Vượt ngân sách tối đa.";
}
export const get = async (path, signal) => (await request(path, { auth: true, signal })).data;
export const write = (path, body, method = "POST") => request(path, { method, body, auth: true });

function filterButton(label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button button-outline";
  button.textContent = label;
  return button;
}

const cleanQuery = value => String(value ?? "").replaceAll("\0", "").slice(0, 100).trim();

export function mountWholesaleFilterBar(target, {
  key, statuses, defaultStatus = "ALL", placeholder, showWeave = true, initial, signal, onChange, onInput,
}) {
  const bar = document.createElement("div");
  bar.className = "wholesale-filter-bar";
  const row = document.createElement("div");
  row.className = "wholesale-search-row";
  const searchLabel = document.createElement("label");
  searchLabel.className = "search-field";
  searchLabel.innerHTML = icon("search") + '<span class="sr-only">Tìm yêu cầu đặt sỉ</span>';
  const search = document.createElement("input");
  search.type = "search";
  search.dataset.wholesaleSearch = "";
  search.id = key + "-search";
  search.maxLength = 100;
  search.placeholder = placeholder;
  search.value = cleanQuery(initial?.q);
  searchLabel.append(search);
  row.append(searchLabel);
  const weave = document.createElement("select");
  weave.setAttribute("aria-label", "Lọc theo loại lụa");
  weave.append(new Option("Tất cả loại lụa", ""));
  for (const [code, label] of Object.entries(weaveTypes)) weave.append(new Option(label, code));
  if (showWeave) row.append(weave);
  weave.value = showWeave && Object.hasOwn(weaveTypes, initial?.weaveType) ? initial.weaveType : "";
  const clearButton = filterButton("Xóa bộ lọc");
  row.append(clearButton);

  const tabs = document.createElement("div");
  tabs.className = "wholesale-status-tabs";
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Lọc theo trạng thái");
  let status = statuses.includes(initial?.status) ? initial.status : defaultStatus;
  let composing = false;
  let debounce;
  const controls = new Map();
  for (const value of statuses) {
    const button = filterButton(labels[value]);
    button.className = "wholesale-status-tab";
    button.dataset.status = value;
    const count = document.createElement("span");
    count.className = "tab-count";
    count.dataset.count = value;
    count.textContent = "0";
    button.append(count);
    button.addEventListener("click", () => {
      if (value === status) return;
      status = value;
      change();
    });
    tabs.append(button);
    controls.set(value, { button, count });
  }

  const getParams = () => ({ q: cleanQuery(search.value), weaveType: weave.value, status });
  const activeCount = () => Number(Boolean(cleanQuery(search.value))) + Number(Boolean(weave.value)) + Number(status !== defaultStatus);
  function sync() {
    for (const [value, { button }] of controls) button.setAttribute("aria-pressed", String(value === status));
    const count = activeCount();
    clearButton.hidden = count === 0;
    clearButton.textContent = `Xóa bộ lọc (${count})`;
  }
  function change() {
    clearTimeout(debounce);
    sync();
    if (!signal?.aborted) onChange?.();
  }
  function scheduleSearch() {
    clearTimeout(debounce);
    onInput?.();
    sync();
    debounce = setTimeout(change, 250);
  }
  function clear() {
    status = defaultStatus;
    search.value = weave.value = "";
    search.focus();
    change();
  }
  function resetToAll() {
    status = "ALL";
    controls.get("ALL")?.button.focus();
    change();
  }
  search.addEventListener("compositionstart", () => {
    composing = true;
    clearTimeout(debounce);
    onInput?.();
  });
  search.addEventListener("compositionend", () => { composing = false; scheduleSearch(); });
  search.addEventListener("input", event => { if (!composing && !event.isComposing) scheduleSearch(); });
  weave.addEventListener("change", change);
  clearButton.addEventListener("click", clear);
  signal?.addEventListener("abort", () => clearTimeout(debounce), { once: true });
  sync();
  bar.append(row, tabs);
  target.append(bar);

  return {
    getParams, hasActiveFilters: () => activeCount() > 0, clear, resetToAll,
    updateCounts(counts) {
      for (const [value, { count }] of controls) count.textContent = String(counts?.[value] ?? 0);
    },
  };
}

function filteredEmpty(target, filter, result, label) {
  const actions = [{ label: "Xóa bộ lọc", onClick: filter.clear, primary: true }];
  if (filter.getParams().status !== "ALL" && result.counts?.ALL > 0) actions.push({
    label: `Xem ${result.counts.ALL} ${label} ở mục Tất cả`, onClick: filter.resetToAll,
  });
  target.append(createEmptyState({
    title: "Không tìm thấy kết quả phù hợp",
    description: "Thử đổi từ khóa hoặc xóa bộ lọc để xem thêm.",
    actions,
  }));
}

export function mountPageList(target, {
  key, path, label, empty, emptyAction, render, state, signal, auth = true, limit = 10,
  getParams, onResponse, renderEmpty, filter,
}) {
  const [pathname, baseQuery] = path.split("?");
  const filterKey = "filters:" + key;
  const initial = filter?.url
    ? Object.fromEntries(new URL(location.href).searchParams)
    : state.get(filterKey);
  const filters = filter && mountWholesaleFilterBar(target, {
    ...filter, key, initial, signal,
    onInput: () => requestController?.abort(),
    onChange() {
      state.set(filterKey, filters.getParams());
      syncFilterUrl();
      load(1, true);
    },
  });
  const items = document.createElement("div");
  items.className = "trade-list-items";
  const toolbar = document.createElement("div");
  toolbar.className = "trade-toolbar trade-list-toolbar";
  const status = paragraph("");
  status.setAttribute("role", "status");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "text-button";
  retry.textContent = "Thử lại";
  retry.hidden = true;
  const nav = document.createElement("nav");
  nav.className = "trade-toolbar";
  nav.setAttribute("aria-label", "Phân trang " + label);
  nav.innerHTML = `<button type="button" class="button button-outline">Trang trước</button>
    <span aria-current="page"></span><button type="button" class="button button-outline">Trang sau</button>`;
  nav.hidden = true;
  const [previous, pageLabel, next] = nav.children;
  toolbar.append(status, retry, nav);
  target.append(items, toolbar);

  let pending = false;
  let hasNext = false;
  let page = state.get(key) || 1;
  let requestedPage = page;
  let visiblePage;
  let restoreFocus;
  let requestController;

  function syncFilterUrl() {
    if (!filter?.url) return;
    const nextUrl = new URL(location.href);
    for (const [name, value] of Object.entries(filters.getParams())) {
      if (value && (name !== "status" || value !== "ALL")) nextUrl.searchParams.set(name, value);
      else nextUrl.searchParams.delete(name);
    }
    history.replaceState(history.state, "", nextUrl);
  }
  function sync() {
    items.inert = pending;
    items.setAttribute("aria-busy", String(pending));
    previous.disabled = pending || page === 1;
    next.disabled = pending || !hasNext;
    if (!pending) {
      restoreFocus?.();
      restoreFocus = undefined;
    }
  }

  async function load(destination, force = false) {
    if ((pending && !force) || signal.aborted) return;
    requestController?.abort();
    const controller = requestController = new AbortController();
    signal.addEventListener("abort", () => controller.abort(), { once: true, signal: controller.signal });
    restoreFocus ??= keepFocus(status);
    pending = true;
    requestedPage = destination;
    retry.hidden = true;
    status.textContent = "Đang tải…";
    sync();
    const skeleton = destination === 1 && (!items.childElementCount || items.firstElementChild.matches("[data-empty-state], [data-skeleton]"))
      && createSkeleton("card-list", { count: 2 });
    if (skeleton) items.replaceChildren(skeleton);
    try {
      const query = new URLSearchParams(baseQuery);
      const params = filters?.getParams() ?? getParams?.() ?? {};
      for (const [name, value] of Object.entries(params)) if (value) query.set(name, value);
      const fetchPage = number => {
        query.set("page", String(number));
        query.set("limit", String(limit));
        return request(pathname + "?" + query, { auth, signal: controller.signal });
      };
      let result = await fetchPage(destination);
      if (controller.signal.aborted) return;
      if (!result.data.length && destination > 1) {
        const matching = result.counts?.[params.status || "ALL"];
        const last = matching == null ? destination - 1 : Math.ceil(matching / limit);
        result = await fetchPage(Math.max(1, Math.min(destination - 1, last)));
        if (controller.signal.aborted) return;
        if (matching == null && !result.data.length && destination > 2) result = await fetchPage(1);
      }
      if (controller.signal.aborted) return;
      const fragment = document.createDocumentFragment();
      const pageController = new AbortController();
      signal.addEventListener("abort", () => pageController.abort(), { once: true, signal: pageController.signal });
      try {
        if (result.data.length) render(result.data, fragment, pageController.signal);
        else if (renderEmpty) renderEmpty(fragment, result);
        else if (filters?.hasActiveFilters()) filteredEmpty(fragment, filters, result, filter.emptyLabel ?? "yêu cầu");
        else if (emptyAction) fragment.append(createEmptyState({
          title: empty,
          description: emptyAction.description,
          actions: [{ label: emptyAction.label, href: emptyAction.href, onClick: emptyAction.onClick, primary: true }],
        }));
      } catch (error) {
        pageController.abort();
        throw error;
      }
      visiblePage?.abort();
      visiblePage = pageController;
      items.replaceChildren(fragment);
      page = result.pagination.page;
      hasNext = result.pagination.hasNext;
      state.set(key, page);
      pageLabel.textContent = "Trang " + page;
      nav.hidden = page === 1 && !hasNext;
      filters?.updateCounts(result.counts);
      onResponse?.(result);
      status.textContent = !result.data.length && !items.childElementCount ? empty : "";
    } catch (error) {
      if (controller.signal.aborted) return;
      status.textContent = error.message;
      retry.hidden = false;
    } finally {
      if (skeleton) skeleton.remove();
      controller.abort();
      if (controller === requestController && !signal.aborted) {
        if (status.textContent === "Đang tải…") status.textContent = "";
        pending = false;
        sync();
      }
    }
  }

  previous.addEventListener("click", () => load(page - 1));
  next.addEventListener("click", () => load(page + 1));
  retry.addEventListener("click", () => load(requestedPage));
  syncFilterUrl();
  load(page);
  return (destination = page) => load(destination, true);
}

export function paragraph(text) {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}

export function card(target, title, subtitle) {
  const panel = document.createElement("article");
  panel.className = "trade-card";
  const h = document.createElement("h3");
  h.textContent = title;
  panel.append(h, paragraph(subtitle));
  target.append(panel);
  return panel;
}

export function listSection(target, title) {
  const section = document.createElement("section");
  section.className = "trade-list-section";
  const heading = document.createElement("h2");
  heading.textContent = title;
  section.append(heading);
  target.append(section);
  return section;
}

export const workshopName = record => record.artisan?.workshopName || "Xưởng";
export const bidText = bid => workshopName(bid) + " · " + formatPrice(bid.proposedPrice) + " · " + bid.proposedCompletionDays + " ngày";
