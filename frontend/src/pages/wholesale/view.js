import { request } from "../../api/http.js";
import { bindDebouncedSearch, createLatestRequest } from "../../components/async-control.js";
import { preserveScroll } from "../../components/partial-updates.js";
import { focusLost, formatPrice, icon, keepFocus } from "../../components/ui.js";
import { vietnamToday } from "../../data/input-values.js";
import { allocatedPriceCents, bidCutoff, decimalFromCents, moneyCents } from "../../data/quote-pricing.js";
import { weaveTypeLabel, weaveTypes } from "../../data/weave-types.js";
import { wholesaleStatusLabel } from "../../data/display-labels.js";
import { createEmptyState, createErrorState, createSkeleton } from "../../components/ui-states.js";
import { formatNumberVN, formatUtcDateVN, utcDateFormat, viDateFormat } from "../../data/formatters.js";

const quoteSteps = ["DRAFT", "SENT_TO_ARTISANS", "ARTISANS_BIDDING", "BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED"];
const openQuoteStates = ["DRAFT", "PENDING_DISPATCH", "SENT_TO_ARTISANS", "ARTISANS_BIDDING"];
const deliveryStates = ["BUYER_ACCEPTED", "IN_PRODUCTION", "ASSIGNED", "READY_FOR_DELIVERY"];
export const quoteFilterStatuses = ["ALL", ...openQuoteStates, "BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED", "CANCELLED", "EXPIRED"];
export const hasQuoteJournal = status => quoteSteps.indexOf(status) >= quoteSteps.indexOf("BUYER_ACCEPTED");

export function quoteProgress(status) {
  if (status === "CANCELLED" || status === "EXPIRED") {
    const expired = status === "EXPIRED";
    const box = document.createElement("div");
    box.className = expired ? "retail-order-stepper is-cancelled is-expired" : "retail-order-stepper is-cancelled";
    box.setAttribute("role", "status");
    box.setAttribute("aria-label", "Tiến độ đặt sỉ");

    const node = document.createElement("span");
    node.className = "retail-step-node is-cancelled";
    node.setAttribute("aria-hidden", "true");
    node.textContent = expired ? "!" : "✕";

    const copy = document.createElement("div");
    copy.className = "retail-step-cancel-copy";

    const label = document.createElement("strong");
    label.className = "retail-step-label";
    label.textContent = expired ? "Yêu cầu đặt sỉ đã quá hạn" : "Yêu cầu đặt sỉ đã hủy";

    const sub = document.createElement("span");
    sub.className = "retail-step-sub";
    sub.textContent = expired
      ? "Đã quá ngày cần hàng khi chưa chốt phương án"
      : "Đơn đặt sỉ không còn hiệu lực xử lý";

    copy.append(label);
    copy.append(sub);
    box.append(node);
    box.append(copy);
    return box;
  }
  const steps = status === "PENDING_DISPATCH" ? [status, ...quoteSteps.slice(1)] : quoteSteps;
  const current = steps.indexOf(status);
  if (current < 0) return statusPill(status);
  const list = document.createElement("ol");
  list.className = "quote-progress";
  list.setAttribute("aria-label", "Tiến độ đặt sỉ");
  list.dataset.stepCount = String(steps.length);
  for (const [index, step] of steps.entries()) {
    const item = document.createElement("li");
    const isCompleted = index < current || (status === "DELIVERED" && index === current);
    item.textContent = wholesaleStatusLabel(step);
    item.dataset.stepKey = step;
    item.dataset.stepSymbol = isCompleted ? "✓" : String(index + 1);
    if (isCompleted) item.dataset.completed = "";
    if (index < steps.length - 1 && index < current) item.dataset.nextLine = "done";
    if (index === current) item.setAttribute("aria-current", "step");
    list.append(item);
  }
  return list;
}

export const displayDate = utcDateFormat;
export const displayLogDate = viDateFormat;
export function daysUntilDeadline(deadline) {
  const date = typeof deadline === "string" ? deadline.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(time.valueOf()) || time.toISOString().slice(0, 10) !== date) return null;
  const today = Date.parse(vietnamToday() + "T00:00:00Z");
  return Math.round((time.getTime() - today) / 86_400_000);
}

// Once bids are in, the buyer can still choose until the needed-by date; earlier steps end with the bid cutoff.
const openUntil = (quote, status) => status === "ARTISANS_BIDDING" ? quote.deadline : bidCutoff(quote);

export function deadlineAlert(record, status = record?.status) {
  const source = (record?.deadline ? record : record?.quotationRequest) ?? {};
  const days = daysUntilDeadline(openQuoteStates.includes(status) ? openUntil(source, status) : source.deadline);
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
  const weave = record.preferredWeaveType ?? record.quotationRequest?.preferredWeaveType;
  if (weave) {
    const tag = document.createElement("span");
    tag.textContent = weaveTypeLabel(weave);
    meta.append(tag);
  }
  const badge = deadlineBadge(record);
  if (badge) meta.append(badge);
  return meta;
}

export const quoteExpired = quote => (daysUntilDeadline(openUntil(quote, quote.status)) ?? 0) < 0;
export const biddingClosed = quote => (daysUntilDeadline(bidCutoff(quote)) ?? 0) < 0;
export const bidTerms = bid => [
  bid.maxQuantity == null ? "Chưa khai số lượng làm được" : `Làm được tối đa ${formatNumberVN(bid.maxQuantity)} sản phẩm`,
  bid.earliestStartDate ? "Bắt đầu sớm nhất " + formatUtcDateVN(bid.earliestStartDate) : "Chưa khai ngày bắt đầu",
].join(" · ");
export const deliveryText = assignment => assignment.expectedDeliveryDate
  ? " · Giao dự kiến " + formatUtcDateVN(assignment.expectedDeliveryDate) : "";
export const capacityMessage = bid => `${workshopName(bid)} chỉ nhận tối đa ${formatNumberVN(bid.maxQuantity)} sản phẩm.`;
export const progressStatus = quote => openQuoteStates.includes(quote.status) && quoteExpired(quote) ? "EXPIRED" : quote.status;
export const quoteLabel = quote => progressStatus(quote) === "EXPIRED" ? "Đã hết hạn" : wholesaleStatusLabel(quote.status);

export function statusPill(status, label = wholesaleStatusLabel(status)) {
  const badge = document.createElement("span");
  badge.className = "quote-status-pill";
  badge.dataset.status = status;
  badge.textContent = label;
  return badge;
}

export function markQuoteCard(panel, status, label) {
  const summary = panel.querySelector(":scope > p");
  summary.className = "quote-card-summary";
  summary.prepend(statusPill(status, label), " ");
}

export function allocationPreview(output, quote, bids, allocations) {
  if (!allocations.length) {
    output.textContent = "Chọn một báo giá để giao toàn bộ hoặc chọn nhiều báo giá để chia số lượng.";
    return false;
  }
  if (allocations.some(item => !Number.isInteger(item.quantity) || item.quantity <= 0)) {
    output.textContent = "Nhập số nguyên dương cho mỗi xưởng đã chọn.";
    return false;
  }
  for (const item of allocations) {
    const bid = bids.find(row => row.id === item.bidId);
    if (bid.maxQuantity != null && item.quantity > bid.maxQuantity) {
      output.textContent = capacityMessage(bid) + " Hãy chia bớt cho xưởng khác.";
      return false;
    }
  }
  const selectedBids = allocations.map(item => bids.find(entry => entry.id === item.bidId)).filter(Boolean);
  if (selectedBids.length && selectedBids.every(bid => bid.maxQuantity != null)) {
    const totalCap = selectedBids.reduce((sum, bid) => sum + BigInt(bid.maxQuantity), 0n);
    if (totalCap < BigInt(quote.targetQuantity)) {
      output.textContent = `Tổng năng lực tối đa của các xưởng đã chọn (${totalCap}) chưa đủ ${quote.targetQuantity} sản phẩm.`;
      return false;
    }
  }
  const remaining = quote.targetQuantity - allocations.reduce((sum, item) => sum + item.quantity, 0);
  if (remaining) {
    output.textContent = `Đang ${remaining > 0 ? "thiếu" : "thừa"} ${Math.abs(remaining)} sản phẩm so với tổng ${quote.targetQuantity}.`;
    return false;
  }
  const prices = allocations.map(item => allocatedPriceCents(bids.find(bid => bid.id === item.bidId).proposedPrice, item.quantity, quote.targetQuantity));
  const total = prices.reduce((sum, value) => sum + value, 0n);
  output.textContent = `Tổng tiền phân công · ${formatPrice(decimalFromCents(total))}`;
  const zeroPrice = prices.includes(0n);
  const overBudget = quote.maxBudget != null && total > moneyCents(quote.maxBudget);
  if (zeroPrice) output.textContent += " · Có phần hàng dưới 0,01 ₫.";
  if (overBudget) output.textContent += " · Vượt ngân sách tối đa.";
  return !zeroPrice && !overBudget;
}

export function summarizeBidHighlights(bids = []) {
  const eligible = bids.filter(bid => bid && bid.status !== "WITHDRAWN" && bid.available !== false);
  const empty = { bestPriceIds: new Set(), fastestIds: new Set(), lowestPrice: null, fastestDays: null, count: eligible.length };
  if (eligible.length < 2) return empty;
  const parsed = eligible.map(bid => ({
    id: bid.id,
    price: moneyCents(bid.proposedPrice),
    days: Number(bid.proposedCompletionDays),
  }));
  let minPrice = parsed[0].price;
  let maxPrice = parsed[0].price;
  let minDays = parsed[0].days;
  let maxDays = parsed[0].days;
  for (const item of parsed) {
    if (item.price < minPrice) minPrice = item.price;
    if (item.price > maxPrice) maxPrice = item.price;
    if (Number.isFinite(item.days)) {
      if (!Number.isFinite(minDays) || item.days < minDays) minDays = item.days;
      if (!Number.isFinite(maxDays) || item.days > maxDays) maxDays = item.days;
    }
  }
  const bestPriceIds = new Set();
  const fastestIds = new Set();
  if (minPrice < maxPrice) {
    for (const item of parsed) {
      if (item.price === minPrice) bestPriceIds.add(item.id);
    }
  }
  if (Number.isFinite(minDays) && Number.isFinite(maxDays) && minDays < maxDays) {
    for (const item of parsed) {
      if (item.days === minDays) fastestIds.add(item.id);
    }
  }
  return {
    bestPriceIds,
    fastestIds,
    lowestPrice: decimalFromCents(minPrice),
    fastestDays: Number.isFinite(minDays) ? minDays : null,
    count: eligible.length,
  };
}

export function renderBidBadges(bid, highlights) {
  if (!bid || !highlights) return null;
  const bestPrice = highlights.bestPriceIds?.has(bid.id);
  const fastest = highlights.fastestIds?.has(bid.id);
  if (!bestPrice && !fastest) return null;
  const group = document.createElement("span");
  group.className = "quote-bid-badges";
  if (bestPrice) {
    const tag = document.createElement("span");
    tag.className = "quote-bid-badge is-best-price";
    tag.textContent = "Giá tốt nhất";
    group.append(tag);
  }
  if (fastest) {
    const tag = document.createElement("span");
    tag.className = "quote-bid-badge is-fastest";
    tag.textContent = "Giao nhanh nhất";
    group.append(tag);
  }
  return group;
}

export function summarizeAllocationMeter(quote, bids = [], allocations = []) {
  const target = Number(quote?.targetQuantity) || 0;
  const valid = allocations.filter(item => Number.isInteger(item?.quantity) && item.quantity > 0);
  const assigned = valid.reduce((sum, item) => sum + item.quantity, 0);
  const remaining = target - assigned;
  const denominator = Math.max(target, assigned, 1);
  let hasOverCapacity = false;
  const segments = valid.map(item => {
    const bid = bids.find(entry => entry.id === item.bidId);
    const overCapacity = bid?.maxQuantity != null && item.quantity > bid.maxQuantity;
    if (overCapacity) hasOverCapacity = true;
    const sharePercent = target > 0 ? Math.round((item.quantity / target) * 100) : 0;
    const widthPercent = Math.max(2, Math.round((item.quantity / denominator) * 1000) / 10);
    return {
      bidId: item.bidId,
      name: bid ? workshopName(bid) : "Xưởng",
      quantity: item.quantity,
      sharePercent,
      widthPercent,
      overCapacity,
    };
  });
  const rawPercent = target > 0 ? Math.round((assigned / target) * 100) : 0;
  const percent = Math.min(100, rawPercent);
  let state = "partial";
  if (!valid.length) state = "empty";
  else if (hasOverCapacity) state = "over-capacity";
  else if (remaining < 0) state = "excess";
  else if (remaining === 0) state = "exact";
  return { target, assigned, remaining, percent, rawPercent, state, segments };
}

export function createAllocationMeter(label = "Phân bổ số lượng đa xưởng") {
  const box = document.createElement("div");
  box.className = "quote-allocation-meter";
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", label);
  const head = document.createElement("div");
  head.className = "quote-allocation-head";
  const summary = document.createElement("strong");
  summary.className = "quote-allocation-summary";
  const status = document.createElement("span");
  status.className = "quote-allocation-state";
  head.append(summary, status);
  const track = document.createElement("div");
  track.className = "quote-allocation-track";
  track.setAttribute("aria-hidden", "true");
  const legend = document.createElement("ul");
  legend.className = "quote-allocation-legend";
  box.append(head, track, legend);
  return { box, summary, status, track, legend };
}

export function updateAllocationMeter(meter, quote, bids = [], allocations = []) {
  if (!meter?.box) return null;
  const info = summarizeAllocationMeter(quote, bids, allocations);
  meter.box.dataset.state = info.state;
  meter.summary.textContent = `Đã phân bổ ${info.assigned} / ${info.target} sản phẩm (${info.rawPercent}%)`;
  if (info.state === "empty") meter.status.textContent = "Chưa chọn xưởng";
  else if (info.state === "over-capacity") meter.status.textContent = "Có xưởng vượt năng lực";
  else if (info.state === "excess") meter.status.textContent = `Vượt ${Math.abs(info.remaining)} sản phẩm`;
  else if (info.state === "exact") meter.status.textContent = "Đủ số lượng · Sẵn sàng chốt";
  else meter.status.textContent = `Còn thiếu ${info.remaining} sản phẩm`;

  const bars = [];
  const legendItems = [];
  info.segments.forEach((segment, index) => {
    const tone = String(index % 5);
    const bar = document.createElement("span");
    bar.className = segment.overCapacity ? "quote-allocation-seg is-danger" : "quote-allocation-seg";
    bar.dataset.segTone = tone;
    if (bar.style) bar.style.width = `${segment.widthPercent}%`;
    bars.push(bar);

    const item = document.createElement("li");
    item.dataset.segTone = tone;
    const dot = document.createElement("span");
    dot.className = "quote-allocation-dot";
    dot.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = `${segment.name} · ${segment.quantity} sản phẩm (${segment.sharePercent}%)${segment.overCapacity ? " · Vượt năng lực" : ""}`;
    item.append(dot, text);
    legendItems.push(item);
  });
  meter.track.replaceChildren(...bars);
  meter.legend.replaceChildren(...legendItems);
  meter.legend.hidden = !legendItems.length;
  return info;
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
  key, statuses, defaultStatus = "ALL", placeholder, showWeave = true, compactStatus = false, initial, signal, onChange, onInput,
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

  let status = statuses.includes(initial?.status) ? initial.status : defaultStatus;
  let tabs;
  let statusSelect;
  const controls = new Map();
  const statusOptions = new Map();
  if (compactStatus) {
    statusSelect = document.createElement("select");
    statusSelect.dataset.wholesaleStatus = "";
    statusSelect.setAttribute("aria-label", "Lọc theo trạng thái");
    for (const value of statuses) {
      const baseLabel = value === "ALL" ? "Tất cả trạng thái" : wholesaleStatusLabel(value);
      const option = new Option(baseLabel, value);
      statusSelect.append(option);
      statusOptions.set(value, { option, baseLabel });
    }
    statusSelect.value = status;
    statusSelect.addEventListener("change", () => {
      if (statusSelect.value === status) return;
      status = statusSelect.value;
      change();
    });
    row.append(statusSelect);
  } else {
    tabs = document.createElement("div");
    tabs.className = "wholesale-status-tabs";
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", "Lọc theo trạng thái");
    for (const value of statuses) {
      const button = filterButton(wholesaleStatusLabel(value));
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
  }
  const clearButton = filterButton("Xóa bộ lọc");
  row.append(clearButton);

  const getParams = () => ({ q: cleanQuery(search.value), weaveType: weave.value, status });
  const activeCount = () => Number(Boolean(cleanQuery(search.value))) + Number(Boolean(weave.value)) + Number(status !== defaultStatus);
  function sync() {
    if (statusSelect) statusSelect.value = status;
    for (const [value, { button }] of controls) button.setAttribute("aria-pressed", String(value === status));
    const count = activeCount();
    clearButton.hidden = count === 0;
    clearButton.textContent = `Xóa bộ lọc (${count})`;
  }
  function change() {
    searchControl.cancel();
    sync();
    if (!signal?.aborted) onChange?.();
  }
  function clear() {
    status = defaultStatus;
    search.value = weave.value = "";
    if (statusSelect) statusSelect.value = defaultStatus;
    search.focus();
    change();
  }
  function resetToAll() {
    status = "ALL";
    if (statusSelect) {
      statusSelect.value = "ALL";
      statusSelect.focus();
    } else {
      controls.get("ALL")?.button.focus();
    }
    change();
  }
  const searchControl = bindDebouncedSearch(search, {
    onImmediate() { onInput?.(); sync(); },
    onSearch: change,
    shouldIgnore: () => signal?.aborted,
  });
  weave.addEventListener("change", change);
  clearButton.addEventListener("click", clear);
  if (signal?.aborted) searchControl.dispose();
  else signal?.addEventListener("abort", searchControl.dispose, { once: true });
  sync();
  if (tabs) bar.append(row, tabs);
  else bar.append(row);
  target.append(bar);

  return {
    getParams, hasActiveFilters: () => activeCount() > 0, clear, resetToAll,
    cancelSearch: searchControl.cancel,
    updateCounts(counts) {
      for (const [value, { count }] of controls) count.textContent = counts == null ? "—" : String(counts[value] ?? 0);
      for (const [value, { option, baseLabel }] of statusOptions) {
        option.textContent = `${baseLabel} (${counts == null ? "—" : counts[value] ?? 0})`;
      }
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
  const requests = createLatestRequest();
  const initial = filter?.url
    ? Object.fromEntries(new URL(location.href).searchParams)
    : state.get(filterKey);
  const filters = filter && mountWholesaleFilterBar(target, {
    ...filter, key, initial, signal,
    onInput() {
      requests.abort();
      restoreFocus = undefined;
      pending = true;
      errorSlot.replaceChildren();
      status.textContent = "Đang lọc…";
      sync();
    },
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
  const errorSlot = document.createElement("div");
  const nav = document.createElement("nav");
  nav.className = "trade-toolbar";
  nav.setAttribute("aria-label", "Phân trang " + label);
  nav.innerHTML = `<button type="button" class="button button-outline">Trang trước</button>
    <span aria-current="page"></span><button type="button" class="button button-outline">Trang sau</button>`;
  nav.hidden = true;
  const [previous, pageLabel, next] = nav.children;
  toolbar.append(status, nav);
  target.append(errorSlot, items, toolbar);

  let pending = false;
  let hasNext = false;
  let page = state.get(key) || 1;
  let visibleFilters;
  let visiblePage;
  let restoreFocus;
  signal.addEventListener("abort", () => {
    requests.abort();
    visiblePage?.abort();
  }, { once: true });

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

  function keepListFocus() {
    const active = document.activeElement;
    if (active !== previous && active !== next) return keepFocus(status);
    const restore = keepFocus(active === previous ? next : previous, status);
    return () => {
      // Without a pager, focus the empty state, or else the status line, which is display:none while empty.
      if (nav.hidden && focusLost()) {
        const emptyState = items.firstElementChild;
        if (emptyState?.matches("[data-empty-state]")) {
          emptyState.tabIndex = -1;
          emptyState.focus({ preventScroll: true });
        } else status.textContent ||= "Trang " + page;
      }
      restore();
    };
  }

  async function load(destination, force = false) {
    if ((pending && !force) || signal.aborted) return;
    filters?.cancelSearch();
    const { signal: requestSignal, isCurrent } = requests.next();
    restoreFocus ??= keepListFocus();
    pending = true;
    errorSlot.replaceChildren();
    status.textContent = "Đang tải…";
    sync();
    const filterKeyNow = filters && JSON.stringify(filters.getParams());
    if (filters && visibleFilters !== filterKeyNow) {
      visiblePage?.abort();
      visibleFilters = undefined;
      if (visiblePage) {
        page = 1;
        state.set(key, page);
        destination = 1;
      }
      items.replaceChildren();
      nav.hidden = true;
      filters.updateCounts(null);
    }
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
        return request(pathname + "?" + query, { auth, signal: requestSignal });
      };
      let result = await fetchPage(destination);
      if (!isCurrent()) return;
      if (!result.data.length && destination > 1) {
        const matching = result.counts?.[params.status || "ALL"];
        const last = matching == null ? destination - 1 : Math.ceil(matching / limit);
        result = await fetchPage(Math.max(1, Math.min(destination - 1, last)));
        if (!isCurrent()) return;
        if (matching == null && !result.data.length && destination > 2) result = await fetchPage(1);
      }
      if (!isCurrent()) return;
      const fragment = document.createDocumentFragment();
      const pageController = new AbortController();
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
      preserveScroll(() => {
        visiblePage?.abort();
        visiblePage = pageController;
        visibleFilters = filterKeyNow;
        items.replaceChildren(fragment);
        page = result.pagination.page;
        hasNext = result.pagination.hasNext;
        state.set(key, page);
        pageLabel.textContent = "Trang " + page;
        nav.hidden = page === 1 && !hasNext;
        filters?.updateCounts(result.counts);
        onResponse?.(result);
        status.textContent = !result.data.length && !items.childElementCount ? empty : "";
      });
    } catch (error) {
      if (!isCurrent()) return;
      status.textContent = "";
      if (filters && visibleFilters !== filterKeyNow) filters.updateCounts(undefined);
      errorSlot.replaceChildren(createErrorState({ error, onRetry: () => load(destination, true), compact: true }));
    } finally {
      if (skeleton) skeleton.remove();
      if (isCurrent()) {
        if (status.textContent === "Đang tải…") status.textContent = "";
        pending = false;
        sync();
      }
    }
  }

  previous.addEventListener("click", () => load(page - 1));
  next.addEventListener("click", () => load(page + 1));
  syncFilterUrl();
  const ready = load(page);
  return Object.assign((destination = page) => load(destination, true), { ready });
}

export function paragraph(text) {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}

export function card(target, title, subtitle, heading = "h3") {
  const panel = document.createElement("article");
  panel.className = "trade-card";
  const h = document.createElement(heading);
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
