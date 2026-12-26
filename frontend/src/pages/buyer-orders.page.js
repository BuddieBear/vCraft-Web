import { request, signedIn } from "../api/http.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { captureDetails, preserveScroll, restoreDetails, restoreScroll } from "../components/partial-updates.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { confirmAction, icon, keepFocus } from "../components/ui.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { retailStatusLabels as orderStates } from "../data/retail-status.js";
import { sitePaths } from "../site-paths.js";
import { renderOrderCard } from "./cart/orders.js";

const pageSize = 12;
const validSorts = ["newest", "oldest", "total_desc", "total_asc"];
const statusKeys = Object.keys(orderStates);
const allTabKeys = ["ALL", ...statusKeys];
const browseProducts = { label: "Khám phá sản phẩm đang bán", href: sitePaths.catalog + "?mua=1", primary: true };
const requiredRole = "Người mua";

export function mountBuyerOrders(section, account, notify) {
  section.innerHTML = `
    <div class="section-heading">
      <div>
        <p class="eyebrow"><span></span>Tài khoản người mua</p>
        <h1 id="buyer-orders-title" class="page-title">Đơn hàng của tôi</h1>
      </div>
    </div>
    <div class="buyer-orders-access"></div>
    <div class="buyer-order-back" hidden>
      <button type="button" class="button button-outline" data-action="back-to-list">${icon("left")} Quay lại danh sách đơn hàng</button>
    </div>
    <div class="trade-toolbar retail-toolbar" hidden>
      <div class="retail-filter-bar">
        <div class="retail-search-row">
          <label class="search-field">${icon("search")}<span class="sr-only">Tìm đơn hàng của tôi</span><input id="buyer-order-search" type="search" maxlength="100" placeholder="Tìm mã đơn, tên người nhận, sản phẩm…"></label>
          <label class="sort-field retail-sort-field"><span class="sr-only">Sắp xếp đơn hàng</span><select id="buyer-order-sort"><option value="newest">Mới nhất</option><option value="oldest">Cũ nhất</option><option value="total_desc">Tổng tiền giảm dần</option><option value="total_asc">Tổng tiền tăng dần</option></select></label>
          <button type="button" class="button button-outline" id="clear-buyer-order-filters" hidden>Xóa bộ lọc</button>
          <button type="button" class="button button-outline" data-refresh>Tải lại</button>
        </div>
        <div class="retail-status-tabs" role="group" aria-label="Lọc theo trạng thái đơn hàng"></div>
      </div>
      <p role="status" class="trade-feedback"></p>
    </div>
    <p role="status" class="trade-feedback buyer-detail-status" hidden></p>
    <div class="trade-content buyer-orders-content" hidden></div>
    <div class="trade-toolbar retail-pagination" role="group" aria-label="Phân trang đơn hàng của tôi" hidden>
      <button type="button" class="button button-outline" data-previous>Trang trước</button>
      <span></span>
      <button type="button" class="button button-outline" data-next>Trang sau</button>
    </div>`;

  const access = section.querySelector(".buyer-orders-access");
  const backBar = section.querySelector(".buyer-order-back");
  const backButton = backBar.querySelector('[data-action="back-to-list"]');
  const toolbar = section.querySelector(".retail-toolbar");
  const refresh = section.querySelector("[data-refresh]");
  const search = section.querySelector("#buyer-order-search");
  const sort = section.querySelector("#buyer-order-sort");
  const clearBtn = section.querySelector("#clear-buyer-order-filters");
  const tabsContainer = section.querySelector(".retail-status-tabs");
  const listStatus = toolbar.querySelector("[role=status]");
  const detailStatus = section.querySelector(".buyer-detail-status");
  const content = section.querySelector(".buyer-orders-content");
  const pagination = section.querySelector(".retail-pagination");
  const previous = pagination.querySelector("[data-previous]");
  const nextPage = pagination.querySelector("[data-next]");

  const tabButtons = {};
  const tabCounts = {};
  for (const key of allTabKeys) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "retail-status-tab";
    btn.dataset.status = key;
    const textSpan = document.createElement("span");
    textSpan.textContent = key === "ALL" ? "Tất cả" : orderStates[key];
    const countSpan = document.createElement("span");
    countSpan.className = "tab-count";
    countSpan.dataset.count = key;
    countSpan.textContent = "0";
    btn.append(textSpan, countSpan);
    tabsContainer.append(btn);
    tabButtons[key] = btn;
    tabCounts[key] = countSpan;
  }

  let activeStatus = "ALL";
  let page = 1;
  let hasNext = false;
  let detailId = "";
  let saving = false;
  let confirming = false;
  let loading = false;
  let paused = false;
  let confirmController = null;
  let restoreFocus;
  let actorKey = account.profile ? `${account.profile.id}:${account.profile.role}` : null;
  const requests = createLatestRequest();
  const mutations = createSubmitGuard();

  const initialUrl = new URL(location.href);
  const urlStatus = (initialUrl.searchParams.get("status") || "ALL").toUpperCase();
  activeStatus = allTabKeys.includes(urlStatus) ? urlStatus : "ALL";
  search.value = (initialUrl.searchParams.get("q") || "").replaceAll("\0", "").slice(0, 100);
  const urlSort = initialUrl.searchParams.get("sort") || "newest";
  sort.value = validSorts.includes(urlSort) ? urlSort : "newest";
  const urlPage = initialUrl.searchParams.get("page") || "1";
  page = /^[1-9]\d{0,4}$/.test(urlPage) && Number(urlPage) <= 10000 ? Number(urlPage) : 1;
  detailId = (initialUrl.searchParams.get("don-hang") || "").trim();

  syncTabPress();
  syncClearButton();

  function activeStatusEl() {
    return detailId ? detailStatus : listStatus;
  }

  function getTrimmedQuery() {
    return search.value.replaceAll("\0", "").trim();
  }

  function syncTabPress() {
    for (const key of allTabKeys) {
      tabButtons[key].setAttribute("aria-pressed", key === activeStatus ? "true" : "false");
    }
  }

  function syncClearButton() {
    const activeCount = (getTrimmedQuery() ? 1 : 0) + (activeStatus !== "ALL" ? 1 : 0) + (sort.value !== "newest" ? 1 : 0);
    if (activeCount > 0) {
      clearBtn.hidden = false;
      clearBtn.textContent = `Xóa bộ lọc (${activeCount})`;
    } else {
      clearBtn.hidden = true;
    }
  }

  function syncUrl() {
    const next = new URL(location.href);
    if (detailId) {
      next.searchParams.set("don-hang", detailId);
    } else {
      next.searchParams.delete("don-hang");
    }
    if (activeStatus !== "ALL") next.searchParams.set("status", activeStatus);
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
    for (const key of allTabKeys) {
      tabCounts[key].textContent = String(counts[key] ?? 0);
    }
  }

  function syncControls() {
    const busy = saving || loading;
    if (busy) restoreFocus ??= keepFocus(activeStatusEl());
    refresh.disabled = backButton.disabled = content.inert = busy;
    if (loading) content.setAttribute("aria-busy", "true");
    else content.removeAttribute("aria-busy");
    search.readOnly = saving;
    sort.disabled = saving;
    for (const key of allTabKeys) tabButtons[key].disabled = saving;
    clearBtn.disabled = saving;
    previous.disabled = busy || page <= 1;
    nextPage.disabled = busy || !hasNext;
    if (!busy) {
      restoreFocus?.();
      restoreFocus = undefined;
    }
  }

  function clearFilters() {
    activeStatus = "ALL";
    search.value = "";
    sort.value = "newest";
    page = 1;
    syncTabPress();
    syncClearButton();
    search.focus({ preventScroll: true });
    load();
  }

  function renderEmpty() {
    const filtered = Boolean(getTrimmedQuery() || activeStatus !== "ALL" || sort.value !== "newest");
    const actions = filtered
      ? [{ label: "Xóa bộ lọc", onClick: clearFilters, primary: true }]
      : [browseProducts];
    if (activeStatus !== "ALL" && Number(tabCounts.ALL.textContent) > 0) {
      actions.push({
        label: `Xem ${tabCounts.ALL.textContent} đơn ở mục Tất cả`,
        onClick() {
          activeStatus = "ALL";
          page = 1;
          syncTabPress();
          tabButtons.ALL.focus({ preventScroll: true });
          load();
        },
      });
    }
    return createEmptyState({
      title: filtered ? "Không tìm thấy đơn hàng phù hợp" : "Bạn chưa có đơn hàng nào",
      description: filtered
        ? "Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái."
        : "Các đơn mua lẻ bạn đặt sẽ được theo dõi tiến độ giao nhận tại đây.",
      actions,
    });
  }

  function renderOrders(rows) {
    if (!rows.length) {
      content.replaceChildren(renderEmpty());
      return;
    }
    const list = document.createElement("ul");
    list.className = "cart-order-list";
    for (const order of rows) {
      list.append(renderOrderCard(order, { page, id: detailId || undefined }));
    }
    content.replaceChildren(list);
  }

  async function load(targetPage = page, message = "", recoverPage = true, savedScrollY = window.scrollY) {
    if (paused) return;
    searchControl.cancel();
    const { signal, isCurrent } = requests.next();
    access.replaceChildren();
    content.querySelector("[data-error-state]")?.remove();

    if (!account.profile && signedIn()) {
      access.hidden = false;
      access.textContent = "Đang xác minh tài khoản…";
      try {
        await account.resolveProfile();
      } catch (error) {
        if (isCurrent()) {
          access.replaceChildren(createErrorState({ error, onRetry: () => load(targetPage, message, recoverPage), live: "assertive" }));
        }
        return;
      }
      if (!isCurrent()) return;
      access.replaceChildren();
    }

    const role = account.profile?.role;
    const allowed = role === "BUYER";
    access.hidden = allowed;
    content.hidden = !allowed;
    backBar.hidden = !allowed || !detailId;
    toolbar.hidden = !allowed || Boolean(detailId);
    detailStatus.hidden = !allowed || !detailId;

    loading = allowed;
    syncControls();

    if (!allowed) {
      hasNext = false;
      content.replaceChildren();
      listStatus.textContent = "";
      detailStatus.textContent = "";
      pagination.hidden = true;
      access.replaceChildren(createErrorState(account.profile ? {
        kind: "forbidden",
        requiredRole,
        live: "assertive",
        actions: [{ label: "Về trang chủ", href: sitePaths.home }],
      } : {
        kind: "auth",
        title: "Đăng nhập để xem đơn hàng của tôi",
        live: "assertive",
      }));
      return;
    }

    syncUrl();
    syncClearButton();
    const feedbackEl = activeStatusEl();
    feedbackEl.textContent = detailId ? "Đang tải chi tiết đơn hàng…" : "Đang tải danh sách đơn hàng…";
    const skeleton = createSkeleton("card-list", { count: detailId ? 1 : 3 });
    content.replaceChildren(skeleton);
    if (detailId) pagination.hidden = true;

    try {
      if (detailId) {
        const { data } = await request(`/retail/orders/${encodeURIComponent(detailId)}`, { auth: true, signal });
        if (!isCurrent()) return;
        preserveScroll(() => {
          hasNext = false;
          renderOrders(data ? [data] : []);
          pagination.hidden = true;
          detailStatus.textContent = message || "";
        }, savedScrollY);
        return;
      }

      const query = new URLSearchParams({ limit: pageSize, page: targetPage });
      if (activeStatus !== "ALL") query.set("status", activeStatus);
      const q = getTrimmedQuery();
      if (q) query.set("q", q);
      if (sort.value) query.set("sort", sort.value);

      const { data = [], pagination: pages, counts } = await request("/retail/orders?" + query, { auth: true, signal });
      if (!isCurrent()) return;

      if (recoverPage && targetPage > 1 && !data.length) {
        const matching = Number(counts?.[activeStatus] ?? 0);
        const lastPage = Math.max(1, Math.ceil(matching / pageSize));
        return load(Math.min(targetPage - 1, lastPage), message, false, savedScrollY);
      }

      const details = captureDetails(content);
      preserveScroll(() => {
        page = targetPage;
        hasNext = Boolean(pages?.hasNext);
        updateCounts(counts);
        syncUrl();
        syncClearButton();
        renderOrders(data);
        restoreDetails(content, details);
        pagination.hidden = page <= 1 && !hasNext;
        pagination.querySelector("span").textContent = "Trang " + page;
        listStatus.textContent = message || "";
      }, savedScrollY);
    } catch (error) {
      if (isCurrent()) {
        feedbackEl.textContent = message || "";
        const errorActions = detailId
          ? [{
            label: "Quay lại danh sách đơn hàng",
            onClick() {
              detailId = "";
              load(page);
            },
          }]
          : [];
        content.replaceChildren(createErrorState({
          error,
          requiredRole,
          onRetry: () => load(targetPage, message, recoverPage),
          actions: errorActions,
          live: "assertive",
        }));
      }
    } finally {
      skeleton.remove();
      if (isCurrent()) {
        loading = false;
        syncControls();
      }
    }
  }

  content.addEventListener("click", async event => {
    const cancelBtn = event.target.closest('[data-action="cancel-order"]');
    if (!cancelBtn || saving || confirming || loading || cancelBtn.disabled) return;
    const orderId = cancelBtn.dataset.order;
    if (!orderId) return;
    const buyer = account.profile;

    confirmController = new AbortController();
    confirming = true;
    let confirmed = false;
    try {
      confirmed = await confirmAction({
        title: "Hủy đơn hàng lẻ",
        message: "Bạn có chắc muốn hủy đơn hàng này? Số lượng sản phẩm sẽ được hoàn về kho.",
        confirmLabel: "Xác nhận hủy đơn",
        cancelLabel: "Giữ lại đơn",
        tone: "danger",
        trigger: cancelBtn,
        signal: confirmController.signal,
      });
    } finally {
      confirming = false;
    }
    if (!confirmed || saving || loading || buyer !== account.profile || !cancelBtn.isConnected) return;

    const savedScrollY = window.scrollY;
    const feedbackEl = activeStatusEl();
    restoreFocus ??= keepFocus(feedbackEl);
    saving = true;
    syncControls();
    let updated = false;
    try {
      await mutations.run(cancelBtn, async () => {
        await request(`/retail/orders/${encodeURIComponent(orderId)}/status`, {
          method: "PATCH",
          auth: true,
          body: { status: "CANCELLED" },
        });
        if (buyer !== account.profile) return;
        notify?.("Đã hủy đơn hàng.", "success");
        await load(page, "Đã hủy đơn hàng.", true, savedScrollY);
        updated = true;
      }, { pendingLabel: "Đang hủy đơn…" });
    } catch (error) {
      if (buyer === account.profile) {
        feedbackEl.textContent = error.message;
        notify?.(error.message, "error");
      }
    } finally {
      saving = false;
      syncControls();
      if (updated && buyer === account.profile) restoreScroll(savedScrollY);
    }
  });

  backButton.addEventListener("click", () => {
    if (saving) return;
    detailId = "";
    load(page);
  });

  refresh.addEventListener("click", () => load(page));

  for (const key of allTabKeys) {
    tabButtons[key].addEventListener("click", () => {
      if (saving) return;
      activeStatus = key;
      page = 1;
      syncTabPress();
      load(1);
    });
  }

  sort.addEventListener("change", () => {
    if (saving) return;
    page = 1;
    load(1);
  });

  clearBtn.addEventListener("click", clearFilters);

  previous.addEventListener("click", () => {
    if (page > 1) load(page - 1);
  });

  nextPage.addEventListener("click", () => {
    if (hasNext) load(page + 1);
  });

  const searchControl = bindDebouncedSearch(search, {
    shouldIgnore: () => saving || paused || Boolean(detailId),
    onImmediate() {
      if (saving || paused || detailId) return;
      requests.abort();
      loading = false;
      if (listStatus.textContent === "Đang tải danh sách đơn hàng…") listStatus.textContent = "";
      syncControls();
      syncClearButton();
    },
    onSearch() {
      page = 1;
      load(1);
    },
  });

  account.onChange(() => {
    confirmController?.abort();
    const nextKey = account.profile ? `${account.profile.id}:${account.profile.role}` : null;
    if (actorKey !== null && nextKey !== null && actorKey !== nextKey) {
      activeStatus = "ALL";
      search.value = "";
      sort.value = "newest";
      page = 1;
      detailId = "";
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

  bindPageLifecycle(persisted => {
    paused = true;
    if (persisted) searchControl.cancel();
    else searchControl.dispose();
    requests.abort();
    content.removeAttribute("aria-busy");
    confirmController?.abort();
  }, () => {
    paused = false;
    load(page);
  });

  load(page);
}
