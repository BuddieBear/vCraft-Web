import { request, signedIn } from "../api/http.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { captureDetails, preserveScroll, restoreDetails, restoreScroll } from "../components/partial-updates.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { confirmAction, icon, keepFocus } from "../components/ui.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { quoteJournalPath, quotePagePath, sitePaths } from "../site-paths.js";
import { renderOrderCard } from "./cart/orders.js";
import { hasQuoteJournal, progressStatus, quoteLabel, quoteMeta, quoteProgress, statusPill } from "./wholesale/view.js";

const browseProducts = { label: "Khám phá sản phẩm đang bán", href: sitePaths.catalog + "?mua=1", primary: true };
const createWholesaleAction = { label: "Tạo yêu cầu đặt sỉ", href: sitePaths.wholesale, primary: true };
const requiredRole = "Người mua";
const kindLabels = {
  all: "Đang xử lý",
  retail: "Mua lẻ",
  wholesale: "Đặt sỉ",
  delivered: "Giao thành công",
  cancelled: "Đã hủy",
};
const kindToUrlParam = {
  retail: "le",
  wholesale: "si",
  delivered: "da-giao",
  cancelled: "da-huy",
};
const urlParamToKind = {
  le: "retail",
  si: "wholesale",
  "da-giao": "delivered",
  "da-huy": "cancelled",
};

function parseTimestamp(value) {
  const ts = Date.parse(value || "");
  return Number.isFinite(ts) ? ts : 0;
}

function entryBucket(entry) {
  const status = entry?.data?.status;
  if (status === "CANCELLED") return "cancelled";
  if (status === "DELIVERED") return "delivered";
  return "active";
}

function matchesTab(entry, tab) {
  const bucket = entryBucket(entry);
  if (tab === "cancelled") return bucket === "cancelled";
  if (tab === "delivered") return bucket === "delivered";
  if (bucket !== "active") return false;
  if (tab === "all") return true;
  return entry.kind === tab;
}

function makeKindBadge(kind) {
  const badge = document.createElement("span");
  badge.className = `order-kind-badge is-${kind}`;
  badge.textContent = kind === "wholesale" ? "Đặt sỉ" : "Mua lẻ";
  return badge;
}

function renderUnifiedWholesaleCard(quote) {
  const item = document.createElement("li");
  item.className = "trade-card buyer-wholesale-card";

  const head = document.createElement("div");
  head.className = "buyer-wholesale-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "buyer-order-title-wrap";
  const title = document.createElement("a");
  title.className = "buyer-wholesale-title text-link";
  title.href = quotePagePath(quote.id);
  title.textContent = quote.title;
  titleWrap.append(makeKindBadge("wholesale"), title);
  head.append(titleWrap, statusPill(progressStatus(quote), quoteLabel(quote)));

  const meta = quoteMeta(quote);

  const actions = document.createElement("div");
  actions.className = "trade-toolbar";
  const detailLink = document.createElement("a");
  detailLink.className = "button button-primary";
  detailLink.href = quotePagePath(quote.id);
  detailLink.textContent = "Xem chi tiết & báo giá";
  actions.append(detailLink);

  if (hasQuoteJournal(quote.status)) {
    const journal = document.createElement("a");
    journal.className = "button button-outline";
    journal.href = quoteJournalPath(quote.id);
    journal.textContent = "Xem nhật ký đơn đặt sỉ";
    actions.append(journal);
  }

  item.append(head, meta, quoteProgress(progressStatus(quote)), actions);
  return item;
}

function renderUnifiedRetailCard(order, detailId) {
  const card = renderOrderCard(order, { page: 1, id: detailId || undefined });
  const header = card.querySelector(".cart-order-header");
  if (header) header.prepend(makeKindBadge("retail"));
  return card;
}

export function mountBuyerOrders(section, account, notify) {
  section.innerHTML = `
    <div class="section-heading">
      <div>
        <p class="eyebrow"><span></span>Tài khoản người mua</p>
        <h1 id="buyer-orders-title" class="page-title">Đơn hàng của tôi</h1>
        <p class="section-lead">Theo dõi toàn bộ đơn mua lẻ và đơn đặt sỉ đang xử lý, đã giao thành công hoặc đã hủy.</p>
      </div>
    </div>
    <div class="buyer-orders-access"></div>
    <div class="buyer-order-back" hidden>
      <button type="button" class="button button-outline" data-action="back-to-list">${icon("left")} Quay lại danh sách đơn hàng</button>
    </div>
    <div class="trade-toolbar buyer-unified-toolbar" data-unified-toolbar hidden>
      <div class="buyer-unified-row">
        <label class="search-field">${icon("search")}<span class="sr-only">Tìm đơn hàng của tôi</span><input id="buyer-order-search" type="search" maxlength="100" placeholder="Tìm mã đơn, sản phẩm, yêu cầu đặt sỉ…"></label>
        <button type="button" class="button button-outline" id="clear-buyer-order-filters" hidden>Xóa bộ lọc</button>
        <button type="button" class="button button-outline" data-refresh>Tải lại</button>
        <a class="button button-primary" href="${sitePaths.wholesale}">Tạo yêu cầu đặt sỉ</a>
      </div>
      <div class="buyer-kind-pills" role="group" aria-label="Lọc theo loại và trạng thái đơn">
        <button type="button" class="button button-outline is-active" data-kind="all" aria-pressed="true">Đang xử lý (0)</button>
        <button type="button" class="button button-outline" data-kind="retail" aria-pressed="false">Mua lẻ (0)</button>
        <button type="button" class="button button-outline" data-kind="wholesale" aria-pressed="false">Đặt sỉ (0)</button>
        <button type="button" class="button button-outline" data-kind="delivered" aria-pressed="false">Giao thành công (0)</button>
        <button type="button" class="button button-outline" data-kind="cancelled" aria-pressed="false">Đã hủy (0)</button>
      </div>
      <p role="status" class="trade-feedback" data-list-status></p>
    </div>
    <p role="status" class="trade-feedback buyer-detail-status" hidden></p>
    <div class="trade-content buyer-orders-content" hidden></div>`;

  const access = section.querySelector(".buyer-orders-access");
  const backBar = section.querySelector(".buyer-order-back");
  const backButton = backBar.querySelector('[data-action="back-to-list"]');
  const toolbar = section.querySelector("[data-unified-toolbar]");
  const search = section.querySelector("#buyer-order-search");
  const kindButtons = {
    all: section.querySelector('[data-kind="all"]'),
    retail: section.querySelector('[data-kind="retail"]'),
    wholesale: section.querySelector('[data-kind="wholesale"]'),
    delivered: section.querySelector('[data-kind="delivered"]'),
    cancelled: section.querySelector('[data-kind="cancelled"]'),
  };
  const clearBtn = section.querySelector("#clear-buyer-order-filters");
  const refresh = section.querySelector("[data-refresh]");
  const listStatus = section.querySelector("[data-list-status]");
  const detailStatus = section.querySelector(".buyer-detail-status");
  const content = section.querySelector(".buyer-orders-content");

  let activeKind = "all";
  let detailId = "";
  let counts = { all: 0, retail: 0, wholesale: 0, delivered: 0, cancelled: 0 };
  let saving = false;
  let confirming = false;
  let loading = false;
  let paused = false;
  let confirmController = null;
  let restoreFocus;
  let actorKey = account.profile ? `${account.profile.id}:${account.profile.role}` : null;
  let cachedList = null;
  const requests = createLatestRequest();
  const mutations = createSubmitGuard();

  const initialUrl = new URL(location.href);
  detailId = (initialUrl.searchParams.get("don-hang") || "").trim();
  const urlKind = (initialUrl.searchParams.get("loai") || "").toLowerCase();
  if (!detailId && Object.hasOwn(urlParamToKind, urlKind)) activeKind = urlParamToKind[urlKind];
  search.value = (initialUrl.searchParams.get("q") || "").replaceAll("\0", "").slice(0, 100);

  function getTrimmedQuery() {
    return search.value.replaceAll("\0", "").trim();
  }

  function activeStatusEl() {
    return detailId ? detailStatus : listStatus;
  }

  function computeCounts(entries) {
    const next = { all: 0, retail: 0, wholesale: 0, delivered: 0, cancelled: 0 };
    for (const entry of entries) {
      const bucket = entryBucket(entry);
      if (bucket === "cancelled") {
        next.cancelled += 1;
      } else if (bucket === "delivered") {
        next.delivered += 1;
      } else {
        next.all += 1;
        if (entry.kind === "retail") next.retail += 1;
        else if (entry.kind === "wholesale") next.wholesale += 1;
      }
    }
    return next;
  }

  function syncKindButtons() {
    for (const [key, btn] of Object.entries(kindButtons)) {
      const selected = activeKind === key;
      btn.textContent = `${kindLabels[key]} (${counts[key] ?? 0})`;
      btn.setAttribute("aria-pressed", String(selected));
      btn.classList.toggle("is-active", selected);
    }
  }

  function syncClearButton() {
    const count = (getTrimmedQuery() ? 1 : 0) + (activeKind !== "all" ? 1 : 0);
    clearBtn.hidden = count === 0;
    if (count > 0) clearBtn.textContent = `Xóa bộ lọc (${count})`;
  }

  function syncUrl() {
    const next = new URL(location.href);
    next.searchParams.delete("don-hang");
    next.searchParams.delete("loai");
    next.searchParams.delete("q");
    next.searchParams.delete("status");
    next.searchParams.delete("sort");
    next.searchParams.delete("weaveType");
    next.searchParams.delete("page");
    if (detailId) {
      next.searchParams.set("don-hang", detailId);
    } else {
      if (Object.hasOwn(kindToUrlParam, activeKind)) next.searchParams.set("loai", kindToUrlParam[activeKind]);
      const q = getTrimmedQuery();
      if (q) next.searchParams.set("q", q);
    }
    history.replaceState(history.state, "", next);
  }

  function syncControls() {
    const busy = saving || loading;
    if (busy) restoreFocus ??= keepFocus(activeStatusEl());
    refresh.disabled = backButton.disabled = content.inert = busy;
    search.readOnly = saving;
    clearBtn.disabled = saving;
    for (const btn of Object.values(kindButtons)) btn.disabled = saving;
    if (loading) content.setAttribute("aria-busy", "true");
    else content.removeAttribute("aria-busy");
    if (!busy) {
      restoreFocus?.();
      restoreFocus = undefined;
    }
  }

  function clearFilters() {
    activeKind = "all";
    search.value = "";
    syncKindButtons();
    syncClearButton();
    search.focus({ preventScroll: true });
    load();
  }

  function renderEmpty() {
    const filtered = Boolean(getTrimmedQuery() || activeKind !== "all");
    let title = "Bạn chưa có đơn hàng nào đang xử lý";
    let description = "Các đơn mua lẻ và yêu cầu đặt sỉ còn hiệu lực sẽ xuất hiện tại đây.";
    if (getTrimmedQuery()) {
      title = "Không tìm thấy đơn hàng phù hợp";
      description = "Thử thay đổi từ khóa tìm kiếm hoặc chọn mục lọc khác.";
    } else if (activeKind === "delivered") {
      title = "Chưa có đơn giao thành công";
      description = "Các đơn mua lẻ và đặt sỉ đã giao hoàn tất sẽ được lưu tại đây.";
    } else if (activeKind === "cancelled") {
      title = "Chưa có đơn đã hủy";
      description = "Các đơn mua lẻ hoặc yêu cầu đặt sỉ đã hủy sẽ được lưu tại đây.";
    } else if (activeKind === "retail") {
      title = "Không có đơn mua lẻ đang xử lý";
      description = "Xem các đơn đã hoàn tất ở mục Giao thành công hoặc đặt thêm sản phẩm mới.";
    } else if (activeKind === "wholesale") {
      title = "Không có đơn đặt sỉ đang xử lý";
      description = "Xem các đơn đã hoàn tất ở mục Giao thành công hoặc tạo yêu cầu đặt sỉ mới.";
    }
    const actions = filtered
      ? [{ label: "Xem tất cả đơn đang xử lý", onClick: clearFilters, primary: true }]
      : [browseProducts, { ...createWholesaleAction, primary: false }];
    return createEmptyState({ title, description, actions });
  }

  function renderUnifiedList(retailRows, wholesaleRows) {
    const allEntries = [
      ...retailRows.map(order => ({ kind: "retail", createdAt: parseTimestamp(order.createdAt), data: order })),
      ...wholesaleRows.map(quote => ({ kind: "wholesale", createdAt: parseTimestamp(quote.createdAt || quote.updatedAt), data: quote })),
    ];

    if (!detailId) {
      counts = computeCounts(allEntries);
      syncKindButtons();
    }

    const visible = (detailId ? allEntries : allEntries.filter(entry => matchesTab(entry, activeKind)))
      .sort((a, b) => b.createdAt - a.createdAt);

    if (!visible.length) {
      content.replaceChildren(renderEmpty());
      return;
    }
    const list = document.createElement("ul");
    list.className = "buyer-unified-order-list";
    for (const entry of visible) {
      list.append(entry.kind === "wholesale"
        ? renderUnifiedWholesaleCard(entry.data)
        : renderUnifiedRetailCard(entry.data, detailId));
    }
    content.replaceChildren(list);
  }

  let initialResolved = false;

  async function load(message = "", savedScrollY = window.scrollY) {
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
          access.replaceChildren(createErrorState({ error, onRetry: () => load(message), live: "assertive" }));
        }
        return;
      }
      if (!isCurrent()) return;
      access.replaceChildren();
    }
    initialResolved = true;
    actorKey = account.profile ? `${account.profile.id}:${account.profile.role}` : null;

    const allowed = account.profile?.role === "BUYER";
    access.hidden = allowed;
    content.hidden = !allowed;
    backBar.hidden = !allowed || !detailId;
    toolbar.hidden = !allowed || Boolean(detailId);
    detailStatus.hidden = !allowed || !detailId;

    loading = allowed;
    syncKindButtons();
    syncClearButton();
    syncControls();

    if (!allowed) {
      content.replaceChildren();
      listStatus.textContent = "";
      detailStatus.textContent = "";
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
    const feedbackEl = activeStatusEl();
    feedbackEl.textContent = detailId ? "Đang tải chi tiết đơn hàng…" : "Đang tải danh sách đơn hàng…";
    const skeleton = createSkeleton("card-list", { count: detailId ? 1 : 3 });
    content.replaceChildren(skeleton);

    try {
      if (detailId) {
        const { data } = await request(`/retail/orders/${encodeURIComponent(detailId)}`, { auth: true, signal });
        if (!isCurrent()) return;
        preserveScroll(() => {
          renderUnifiedList(data ? [data] : [], []);
          detailStatus.textContent = message || "";
        }, savedScrollY);
        return;
      }

      const params = new URLSearchParams({ limit: "100", page: "1" });
      const q = getTrimmedQuery();
      if (q) params.set("q", q);

      const [retailRes, wholesaleRes] = await Promise.all([
        request("/retail/orders?" + params, { auth: true, signal }),
        request("/wholesale/quotes?" + params, { auth: true, signal }),
      ]);
      if (!isCurrent()) return;

      const retailRows = Array.isArray(retailRes?.data) ? retailRes.data : [];
      const wholesaleRows = Array.isArray(wholesaleRes?.data) ? wholesaleRes.data : [];
      cachedList = { query: q, retailRows, wholesaleRows };

      const details = captureDetails(content);
      preserveScroll(() => {
        syncClearButton();
        syncUrl();
        renderUnifiedList(retailRows, wholesaleRows);
        restoreDetails(content, details);
        listStatus.textContent = message || "";
      }, savedScrollY);
    } catch (error) {
      if (isCurrent()) {
        feedbackEl.textContent = message || "";
        const errorActions = detailId
          ? [{ label: "Quay lại danh sách đơn hàng", onClick() { detailId = ""; load(); } }]
          : [];
        content.replaceChildren(createErrorState({
          error,
          requiredRole,
          onRetry: () => load(message),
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

  for (const [key, btn] of Object.entries(kindButtons)) {
    btn.addEventListener("click", () => {
      if (saving || activeKind === key) return;
      activeKind = key;
      syncKindButtons();
      syncClearButton();
      if (!detailId && cachedList && cachedList.query === getTrimmedQuery()) {
        syncUrl();
        renderUnifiedList(cachedList.retailRows, cachedList.wholesaleRows);
        return;
      }
      load();
    });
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
        cachedList = null;
        notify?.("Đã hủy đơn hàng. Đơn đã được chuyển sang mục Đã hủy.", "success");
        await load("Đã hủy đơn hàng. Đơn đã được chuyển sang mục Đã hủy.", savedScrollY);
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
    load();
  });

  refresh.addEventListener("click", () => { cachedList = null; load(); });
  clearBtn.addEventListener("click", clearFilters);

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
      cachedList = null;
      load();
    },
  });

  account.onChange(() => {
    const nextKey = account.profile ? `${account.profile.id}:${account.profile.role}` : null;
    if (!initialResolved || (actorKey !== null && nextKey === actorKey)) return;
    confirmController?.abort();
    cachedList = null;
    if (actorKey !== null && nextKey !== null && actorKey !== nextKey) {
      activeKind = "all";
      search.value = "";
      detailId = "";
      counts = { all: 0, retail: 0, wholesale: 0, delivered: 0, cancelled: 0 };
      syncKindButtons();
      syncClearButton();
    }
    actorKey = nextKey;
    content.replaceChildren();
    load();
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
    load();
  });

  load();
}
