import { request, signedIn } from "../api/http.js";
import { refreshBackofficeBadge } from "../components/backoffice-nav.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { captureDetails, preserveScroll, restoreDetails, restoreScroll } from "../components/partial-updates.js";
import { confirmAction, icon, keepFocus } from "../components/ui.js";
import { reconciliationStateLabel, retailPaymentMethods } from "../data/payment-labels.js";
import { retailStatusLabels as orderStates } from "../data/retail-status.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { sitePaths } from "../site-paths.js";
import { renderOrderCard } from "./retail/order-card.js";
const nextState = { PENDING: "CONFIRMED", CONFIRMED: "SHIPPING", SHIPPING: "DELIVERED" };
const nextLabel = { CONFIRMED: "Xác nhận đơn", SHIPPING: "Bắt đầu giao", DELIVERED: "Xác nhận đã giao" };
const pageSize = 12;
const validSorts = ["newest", "oldest", "total_desc", "total_asc"];
const statusKeys = Object.keys(orderStates);

export function mountRetailOrders(section, account, notify) {
  section.innerHTML = `
    <div class="section-heading"><div><p class="eyebrow"><span></span>Quản lý bán hàng</p><h1 id="retail-orders-title" class="page-title">Đơn bán lẻ</h1></div></div>
    <div class="retail-access"></div>
    <div class="trade-toolbar retail-toolbar" hidden>
      <div class="retail-filter-bar">
        <div class="retail-search-row">
          <label class="search-field">${icon("search")}<span class="sr-only">Tìm đơn bán lẻ</span><input id="retail-order-search" type="search" maxlength="100" placeholder=""></label>
          <label class="sort-field retail-sort-field"><span class="retail-filter-label">Sắp xếp</span><select id="retail-order-sort"><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="total_desc">Tổng tiền cao đến thấp</option><option value="total_asc">Tổng tiền thấp đến cao</option></select></label>
          <button type="button" class="button button-outline" id="clear-retail-filters" hidden>Xóa bộ lọc</button>
          <button type="button" class="button button-outline" data-refresh>Tải lại đơn lẻ</button>
        </div>
        <div class="retail-status-tabs" role="group" aria-label="Lọc theo trạng thái"></div>
      </div>
      <p role="status" class="trade-feedback"></p>
      <p data-order-change role="status" hidden>Có thay đổi đơn hàng. Chọn “Tải lại đơn lẻ” sau khi hoàn tất thao tác.</p>
    </div>
    <div class="trade-content retail-order-list" hidden></div>
    <div class="trade-toolbar retail-pagination" role="group" aria-label="Phân trang đơn bán lẻ" hidden>
      <button type="button" class="button button-outline" data-previous>Trang trước</button>
      <span></span>
      <button type="button" class="button button-outline" data-next>Trang sau</button>
    </div>`;
  const refresh = section.querySelector("[data-refresh]");
  const orderChange = section.querySelector("[data-order-change]");
  let liveTimer;
  const toolbar = section.querySelector(".retail-toolbar");
  const title = section.querySelector("h1");
  const access = section.querySelector(".retail-access");
  const status = section.querySelector("[role=status]");
  const content = section.querySelector(".trade-content");
  const pagination = section.querySelector(".retail-pagination");
  const previous = pagination.querySelector("[data-previous]");
  const nextPage = pagination.querySelector("[data-next]");
  const search = section.querySelector("#retail-order-search");
  const sort = section.querySelector("#retail-order-sort");
  const clearBtn = section.querySelector("#clear-retail-filters");
  const tabsContainer = section.querySelector(".retail-status-tabs");
  const tabButtons = {};
  const tabCounts = {};
  const requiredRole = "Nghệ nhân hoặc Ban quản lý";
  const allTabKeys = ["", ...statusKeys];
  for (const key of allTabKeys) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "retail-status-tab";
    btn.dataset.status = key;
    const textSpan = document.createElement("span");
    textSpan.textContent = key === "" ? "Tất cả" : orderStates[key];
    const countSpan = document.createElement("span");
    countSpan.className = "tab-count";
    countSpan.dataset.count = key === "" ? "ALL" : key;
    countSpan.textContent = "0";
    btn.append(textSpan, countSpan);
    tabsContainer.append(btn);
    tabButtons[key] = btn;
    tabCounts[key] = countSpan;
  }
  let activeStatus = "";
  let page = 1;
  let hasNext = false;
  let saving = false;
  let confirming = false;
  const mutations = createSubmitGuard();
  let loading = false;
  const requests = createLatestRequest();
  let paused = false;
  let confirmController = null;
  let actorKey = account.profile ? `${account.profile.id}:${account.profile.role}` : null;
  let restoreFocus;

  const url = new URL(location.href);
  const urlStatus = url.searchParams.get("status") || "";
  activeStatus = urlStatus === "" || statusKeys.includes(urlStatus) ? urlStatus : "";
  search.value = (url.searchParams.get("q") || "").replaceAll("\0", "").slice(0, 100);
  const urlSort = url.searchParams.get("sort") || "newest";
  sort.value = validSorts.includes(urlSort) ? urlSort : "newest";
  const urlPage = url.searchParams.get("page") || "1";
  page = /^[1-9]\d{0,4}$/.test(urlPage) && Number(urlPage) <= 10000 ? Number(urlPage) : 1;
  syncTabPress();
  updateSearchPlaceholder();
  syncClearButton();
  syncUrl();

  function syncControls() {
    const busy = saving || loading;
    if (busy) restoreFocus ??= keepFocus(status);
    refresh.disabled = content.inert = busy;
    if (loading) content.setAttribute("aria-busy", "true");
    else content.removeAttribute("aria-busy");
    search.readOnly = saving;
    sort.disabled = saving;
    for (const key of allTabKeys) tabButtons[key].disabled = saving;
    clearBtn.disabled = saving;
    previous.disabled = busy || page === 1;
    nextPage.disabled = busy || !hasNext;
    if (!busy) {
      restoreFocus?.();
      restoreFocus = undefined;
    }
  }

  function syncTabPress() {
    for (const key of allTabKeys) {
      tabButtons[key].setAttribute("aria-pressed", key === activeStatus ? "true" : "false");
    }
  }

  function getTrimmedQuery() {
    return search.value.replaceAll("\0", "").trim();
  }

  function updateSearchPlaceholder() {
    const seller = account.profile?.role === "ARTISAN";
    search.placeholder = seller ? "Tìm mã đơn, người nhận, SĐT…" : "Tìm mã đơn, người nhận, SĐT, tên xưởng…";
  }

  function syncClearButton() {
    const activeCount = (getTrimmedQuery() ? 1 : 0) + (activeStatus ? 1 : 0) + (sort.value !== "newest" ? 1 : 0);
    if (activeCount > 0) {
      clearBtn.hidden = false;
      clearBtn.textContent = `Xóa bộ lọc (${activeCount})`;
    } else {
      clearBtn.hidden = true;
    }
  }

  function syncUrl() {
    const next = new URL(location.href);
    if (activeStatus) next.searchParams.set("status", activeStatus);
    else next.searchParams.delete("status");
    const q = getTrimmedQuery();
    if (q) next.searchParams.set("q", q);
    else next.searchParams.delete("q");
    if (sort.value && sort.value !== "newest") next.searchParams.set("sort", sort.value);
    else next.searchParams.delete("sort");
    if (page > 1) next.searchParams.set("page", String(page));
    else next.searchParams.delete("page");
    history.replaceState(history.state, "", next);
  }

  function updateCounts(counts) {
    if (!counts) return;
    tabCounts[""].textContent = String(counts.ALL ?? 0);
    for (const key of statusKeys) {
      tabCounts[key].textContent = String(counts[key] ?? 0);
    }
  }

  let displayedStatus;
  let displayedPage;
  async function load(targetPage = page, message = "", recoverPage = true, savedScrollY = window.scrollY) {
    if (paused) return;
    clearTimeout(liveTimer);
    orderChange.hidden = true;
    searchControl.cancel();
    const { signal, isCurrent } = requests.next();
    access.replaceChildren();
    content.querySelector("[data-error-state]")?.remove();
    if (!account.profile && signedIn()) {
      access.textContent = "Đang xác minh tài khoản…";
      try { await account.resolveProfile(); }
      catch (error) {
        if (isCurrent()) {
          access.replaceChildren(createErrorState({ error, onRetry: () => load(), live: "assertive" }));
        }
        return;
      }
      if (!isCurrent()) return;
      access.replaceChildren();
    }
    const seller = account.profile?.role === "ARTISAN";
    const allowed = seller || account.profile?.role === "ADMIN";
    title.textContent = seller ? "Đơn bán của xưởng" : "Đơn bán lẻ";
    toolbar.hidden = content.hidden = !allowed;
    access.hidden = allowed;
    updateSearchPlaceholder();
    loading = allowed;
    syncControls();
    if (!allowed) {
      hasNext = false;
      content.replaceChildren();
      status.textContent = "";
      pagination.hidden = true;
      access.replaceChildren(createErrorState(account.profile ? {
        kind: "forbidden", requiredRole, live: "assertive",
      } : { kind: "auth", title: "Đăng nhập để xem đơn bán lẻ", live: "assertive" }));
      return;
    }
    syncUrl();
    syncClearButton();
    status.textContent = "Đang tải đơn bán lẻ…";
    const skeleton = (!content.querySelector(".retail-order") || displayedStatus !== activeStatus || displayedPage !== targetPage)
      && createSkeleton("card-list");
    if (skeleton) content.replaceChildren(skeleton);
    try {
      const query = new URLSearchParams({ limit: pageSize, page: targetPage });
      if (activeStatus) query.set("status", activeStatus);
      const q = getTrimmedQuery();
      if (q) query.set("q", q);
      if (sort.value) query.set("sort", sort.value);
      const path = seller ? "/retail/sales" : "/retail/admin/orders";
      const { data, pagination: pages, counts } = await request(path + "?" + query, { auth: true, signal });
      if (!isCurrent()) return;
      if (recoverPage && targetPage > 1 && !data.length) {
        const matching = counts[activeStatus || "ALL"];
        const lastPage = Math.max(1, Math.ceil(matching / pageSize));
        return load(Math.min(targetPage - 1, lastPage), message, false, savedScrollY);
      }
      const details = captureDetails(content);
      preserveScroll(() => {
        page = targetPage;
        hasNext = pages.hasNext;
        updateCounts(counts);
        syncUrl();
        syncClearButton();
        renderContent(data, seller);
        restoreDetails(content, details);
        displayedStatus = activeStatus;
        displayedPage = targetPage;
        pagination.hidden = page === 1 && !hasNext;
        pagination.querySelector("span").textContent = "Trang " + page;
        status.textContent = message || "";
      }, savedScrollY);
    } catch (error) {
      if (isCurrent()) {
        status.textContent = message;
        content.prepend(createErrorState({
          error, requiredRole, onRetry: () => load(targetPage, message, recoverPage), live: "assertive",
        }));
      }
    } finally {
      if (skeleton) skeleton.remove();
      if (isCurrent()) {
        loading = false;
        syncControls();
      }
    }
  }

  function renderContent(data, seller) {
    content.replaceChildren(...(data.length
      ? data.map(order => renderOrderCard(order, {
        seller,
        appendAction,
        onReconcile: seller ? undefined : handleReconcile,
      }))
      : [renderEmpty(seller)]));
  }

  async function handleReconcile({ order, form, button, feedback, payload }) {
    if (saving || confirming || loading) return;
    if (!Number.isFinite(payload.receivedAmount) || payload.receivedAmount < 0) {
      feedback.textContent = "Vui lòng nhập số tiền thực nhận hợp lệ.";
      return;
    }
    const profile = account.profile;
    const savedScrollY = window.scrollY;
    const card = form.closest(".retail-order");
    saving = true;
    syncControls();
    feedback.textContent = "";
    try {
      await mutations.run(button, async () => {
        const res = await request(`/payments/bank-transfer/${encodeURIComponent(order.id)}/reconcile`, {
          method: "POST",
          auth: true,
          body: payload,
        });
        if (profile !== account.profile) return;
        const nextData = res?.data ?? {};
        const nextFulfillments = nextData.fulfillments
          ?? (nextData.paymentStatus === "PAID" && Array.isArray(order.fulfillments)
            ? order.fulfillments.map(part => (part.status !== "CANCELLED" ? { ...part, paymentStatus: "PAID" } : part))
            : order.fulfillments);
        const updatedOrder = { ...order, ...nextData, fulfillments: nextFulfillments };
        const recStatus = updatedOrder.transferReconciliation?.matchStatus ?? updatedOrder.transferReconciliation?.status;
        const message = recStatus
          ? `Đã đối chiếu đơn ${order.orderCode}: ${reconciliationStateLabel(recStatus)}.`
          : `Đã ghi nhận đối chiếu đơn ${order.orderCode}.`;
        const tone = recStatus === "EXACT" ? "success" : recStatus ? "warning" : "info";
        if (card?.isConnected) {
          const details = captureDetails(card);
          const nextCard = renderOrderCard(updatedOrder, {
            seller: false,
            appendAction,
            onReconcile: handleReconcile,
          });
          card.replaceWith(nextCard);
          restoreDetails(nextCard, details);
          nextCard.querySelector(".reconcile-feedback").textContent = message;
        }
        status.textContent = message;
        notify?.(message, tone);
        refreshBackofficeBadge("retailOrders");
      }, {
        lockControls: form.querySelectorAll("input, button"),
        statusEl: feedback,
        pendingLabel: "Đang ghi nhận…",
      });
    } catch (error) {
      if (profile === account.profile) {
        feedback.textContent = error.message || "Không thể ghi nhận đối chiếu.";
        notify?.(feedback.textContent, "error");
      }
    } finally {
      saving = false;
      syncControls();
      if (profile === account.profile) restoreScroll(savedScrollY);
    }
  }

  function clearFilters() {
    activeStatus = "";
    search.value = "";
    sort.value = "newest";
    page = 1;
    syncTabPress();
    syncClearButton();
    search.focus({ preventScroll: true });
    load();
  }

  function renderEmpty(seller) {
    const filtered = Boolean(getTrimmedQuery() || activeStatus || sort.value !== "newest");
    const actions = filtered
      ? [{ label: "Xóa bộ lọc", onClick: clearFilters, primary: true }]
      : [seller
        ? { label: "Quản lý sản phẩm của xưởng", href: sitePaths.workshop, primary: true }
        : { label: "Về tổng quan quản trị", href: sitePaths.dashboard, primary: true }];
    if (activeStatus && Number(tabCounts[""].textContent) > 0) actions.push({
      label: `Xem ${tabCounts[""].textContent} đơn ở mục Tất cả`,
      onClick() {
        activeStatus = "";
        page = 1;
        syncTabPress();
        tabButtons[""].focus({ preventScroll: true });
        load();
      },
    });
    return createEmptyState({
      title: filtered ? "Không tìm thấy đơn bán lẻ phù hợp" : "Chưa có đơn bán lẻ",
      description: filtered ? "Thử xóa bộ lọc để xem các đơn khác." : "Đơn mua lẻ mới sẽ xuất hiện tại đây để bạn theo dõi.",
      actions,
    });
  }

  function appendAction(card, order, part) {
    const next = nextState[part.status];
    if (!next) return;
    const form = document.createElement("form");
    form.className = "account-form";
    const collect = next === "DELIVERED" && order.paymentMethod === "COD" && part.paymentStatus === "UNPAID";
    if (next === "DELIVERED" && !collect && part.paymentStatus !== "PAID") {
      const feedback = document.createElement("p");
      feedback.textContent = "Chỉ xác nhận giao hàng khi đơn đã thanh toán.";
      card.append(feedback);
      return;
    }
    if (collect) {
      const label = document.createElement("label");
      label.className = "trade-choice";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.required = true;
      label.append(input, order.paymentMethod === "BANK_TRANSFER"
        ? "Đã nhận đủ tiền chuyển khoản cho phần hàng của xưởng này"
        : "Đã thu tiền khi giao phần hàng của xưởng này");
      form.append(label);
    }
    const button = document.createElement("button");
    button.type = "submit";
    button.className = "button button-primary";
    button.textContent = nextLabel[next];
    if (order.paymentMethod === "VNPAY" && part.paymentStatus !== "PAID") {
      button.disabled = true;
      button.textContent = "Chờ xác nhận thanh toán";
    }
    const feedback = document.createElement("p");
    feedback.className = "trade-feedback";
    feedback.setAttribute("role", "status");
    if (order.paymentMethod === "BANK_TRANSFER" && next === "SHIPPING" && part.paymentStatus !== "PAID") {
      button.disabled = true;
      button.textContent = "Chờ xác nhận chuyển khoản";
      feedback.textContent = "Chỉ bắt đầu giao hàng sau khi đơn chuyển khoản được xác nhận đã thanh toán.";
    }
    form.append(button);
    if (["PENDING", "CONFIRMED"].includes(part.status) && part.paymentStatus === "UNPAID") {
      const cancel = document.createElement("button");
      cancel.type = "submit";
      cancel.className = "button button-danger-outline";
      cancel.value = "CANCELLED";
      cancel.textContent = "Hủy phần hàng của xưởng";
      form.append(cancel);
    }
    form.append(feedback);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (saving || confirming || loading) return;
      const profile = account.profile;
      const submitter = event.submitter instanceof HTMLElement ? event.submitter : null;
      const statusToSave = submitter?.value === "CANCELLED" ? "CANCELLED" : next;
      if (statusToSave === "CANCELLED") {
        confirmController = new AbortController();
        confirming = true;
        let confirmed;
        try {
          confirmed = await confirmAction({
            title: "Hủy phần hàng của xưởng",
            message: "Hủy phần hàng thuộc đơn " + order.orderCode + " và hoàn toàn bộ số lượng sản phẩm về kho?",
            confirmLabel: "Xác nhận hủy & hoàn kho",
            cancelLabel: "Quay lại",
            tone: "danger",
            trigger: submitter,
            signal: confirmController.signal,
          });
        } finally { confirming = false; }
        if (!confirmed || saving || loading || profile !== account.profile || !form.isConnected) return;
      }
      const savedScrollY = window.scrollY;
      restoreFocus ??= keepFocus(status);
      saving = true;
      syncControls();
      status.textContent = "";
      let staleOrderError;
      let updated = false;
      try {
        await mutations.run(submitter ?? button, async () => {
          await request("/retail/orders/" + encodeURIComponent(order.id) + "/workshops/" + encodeURIComponent(part.artisanId) + "/status", {
            method: "PATCH", auth: true,
            body: { status: statusToSave, ...(collect ? { paymentCollected: true } : {}) },
          });
          if (profile === account.profile) {
            feedback.textContent = "Đã cập nhật trạng thái.";
            await load(page, "Đã cập nhật đơn " + order.orderCode + ".", true, savedScrollY);
            updated = true;
          }
        }, { lockControls: form.querySelectorAll('button[type="submit"]'), statusEl: feedback,
          pendingLabel: statusToSave === "CANCELLED" ? "Đang hủy…" : "Đang lưu…" });
      } catch (error) {
        if (profile === account.profile) {
          feedback.textContent = error.message;
          if (error.status === 409) staleOrderError = error;
        }
      } finally {
        saving = false;
        syncControls();
        if (updated && profile === account.profile) restoreScroll(savedScrollY);
        if (staleOrderError) await load(page, staleOrderError.message, true, savedScrollY);
        // Search narrows the page counts, but the navigation covers all orders.
        if ((updated || staleOrderError) && profile === account.profile) refreshBackofficeBadge("retailOrders");
      }
    });
    card.append(form);
  }

  account.onChange(() => {
    confirmController?.abort();
    const nextKey = account.profile ? `${account.profile.id}:${account.profile.role}` : null;
    if (actorKey !== null && nextKey !== null && actorKey !== nextKey) {
      activeStatus = "";
      search.value = "";
      sort.value = "newest";
      page = 1;
      syncTabPress();
      syncClearButton();
    }
    if (nextKey !== null) actorKey = nextKey;
    updateCounts({});
    hasNext = false;
    content.replaceChildren();
    pagination.hidden = true;
    load(page);
  });
  refresh.addEventListener("click", () => {
    refreshBackofficeBadge("retailOrders");
    load();
  });
  for (const key of allTabKeys) {
    tabButtons[key].addEventListener("click", () => {
      if (saving) return;
      activeStatus = key;
      page = 1;
      syncTabPress();
      load();
    });
  }
  sort.addEventListener("change", () => {
    if (saving) return;
    page = 1;
    load();
  });
  const searchControl = bindDebouncedSearch(search, {
    shouldIgnore: () => saving || paused,
    onImmediate() {
      if (saving || paused) return;
      requests.abort();
      loading = false;
      if (status.textContent === "Đang tải đơn bán lẻ…") status.textContent = "";
      syncControls();
      syncClearButton();
    },
    onSearch() {
      page = 1;
      load();
    },
  });
  function onOrderNotification(event) {
    if (paused || toolbar.hidden) return;
    if (event.type === "vcraft:notification" && event.detail?.linkUrl !== sitePaths.retailOrders) return;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      // Replacing cards mid-action can discard the payment confirmation.
      if (saving || confirming || loading || search === document.activeElement ||
          content.contains(document.activeElement) || content.querySelector("input:checked")) {
        orderChange.hidden = false;
        return;
      }
      load();
    }, 400);
  }
  window.addEventListener("vcraft:notification", onOrderNotification);
  window.addEventListener("vcraft:retail-change", onOrderNotification);
  bindPageLifecycle(persisted => {
    paused = true;
    clearTimeout(liveTimer);
    if (!persisted) {
      window.removeEventListener("vcraft:notification", onOrderNotification);
      window.removeEventListener("vcraft:retail-change", onOrderNotification);
    }
    if (persisted) searchControl.cancel();
    else searchControl.dispose();
    requests.abort();
    content.removeAttribute("aria-busy");
    confirmController?.abort();
  }, () => { paused = false; load(); });
  clearBtn.addEventListener("click", clearFilters);
  previous.addEventListener("click", () => load(page - 1));
  nextPage.addEventListener("click", () => load(page + 1));
  load();
}
