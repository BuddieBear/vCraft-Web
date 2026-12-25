import { getSessionToken, onSessionChange, openEventStream, request, setToken, signedIn } from "../api/http.js";
import { icon, keepFocus } from "./ui.js";
import { resolveNotificationLink } from "../data/notification-links.js";
import { sitePaths } from "../site-paths.js";
import { createEmptyState, createSkeleton } from "./ui-states.js";
import { enhanceDialog } from "./dialog-ux.js";
import { markNotificationRead, notificationReadPending } from "./notification-write.js";
import { formatDateTimeVN } from "../data/formatters.js";

const retryDelays = [2000, 4000, 8000, 15000, 30000];
const MAX_BACKOFF_MS = 30000;
const emptyActionsByRole = {
  ADMIN: { label: "Mở tổng quan quản trị", href: sitePaths.dashboard },
  ARTISAN: { label: "Mở Xưởng của tôi", href: sitePaths.workshop },
  BUYER: { label: "Khám phá sản phẩm đang bán", href: sitePaths.catalog + "?mua=1" },
};

export function computeBackoffDelay(attempt, randomFn = Math.random) {
  const index = Math.min(Math.max(0, Math.floor(Number(attempt) || 0)), retryDelays.length - 1);
  const base = retryDelays[index];
  const sample = Number(randomFn?.());
  const unit = Number.isFinite(sample) ? Math.min(1, Math.max(0, sample)) : 0.5;
  const factor = 0.8 + unit * 0.4;
  return Math.min(MAX_BACKOFF_MS, Math.max(1000, Math.round(base * factor)));
}

export function mountNotificationBell(dialog, trigger, badge, account, notify, options = {}) {
  const {
    hiddenPauseMs = 15_000,
    random = Math.random,
    openStream = openEventStream,
    fetchApi = request,
    onSession = onSessionChange,
    isSignedIn = signedIn,
    getToken = getSessionToken,
    clearToken = setToken,
    win = typeof window !== "undefined" ? window : null,
    doc = typeof document !== "undefined" ? document : null,
    nav = typeof navigator !== "undefined" ? navigator : null,
  } = options;

  const lifecycle = new AbortController();
  const listenerOptions = { signal: lifecycle.signal };
  const dialogUx = enhanceDialog(dialog, { trigger, signal: lifecycle.signal });

  let unreadCount = 0;
  let streamController = null;
  let activeToken = null;
  let sessionToken = null;
  let retryTimer = null;
  let hiddenPauseTimer = null;
  let pausedForHidden = false;
  let retryAttempt = 0;
  let streamState = "idle"; // "live" | "reconnecting" | "idle"
  let drawerItems = [];
  let drawerLoaded = false;
  let drawerLoading = false;
  let drawerError = "";
  let drawerRequestId = 0;
  let drawerController = null;
  let fallbackController = null;
  let activeProfile = account.profile;
  let readVersion = 0;
  let liveRevision = 0;
  let destroyed = false;

  const isOnline = () => (nav ? nav.onLine !== false : true);
  const isHidden = () => Boolean(doc?.hidden);

  function dispatch(name, detail) {
    win?.dispatchEvent(new CustomEvent(name, { detail }));
  }

  function applyUnreadUI(count) {
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count <= 0;
    trigger.setAttribute("aria-label", count > 0 ? `Mở thông báo (${count} chưa đọc)` : "Mở thông báo");
  }

  function setUnreadCount(next) {
    const count = Math.max(0, Number(next) || 0);
    unreadCount = count;
    applyUnreadUI(count);
    dispatch("vcraft:unread-count", { unreadCount: count });
  }

  win?.addEventListener("vcraft:unread-count", event => {
    const next = event.detail?.unreadCount;
    if (typeof next === "number" && next !== unreadCount) {
      const count = Math.max(0, next);
      unreadCount = count;
      applyUnreadUI(count);
    }
  }, listenerOptions);

  function resetDrawerState() {
    drawerRequestId++;
    drawerController?.abort();
    drawerController = null;
    drawerItems = [];
    drawerLoaded = false;
    drawerLoading = false;
    drawerError = "";
  }

  function abortTransientFetches() {
    drawerController?.abort();
    drawerController = null;
    fallbackController?.abort();
    fallbackController = null;
  }

  function publishNotificationsRead(detail, profile) {
    if (account.profile !== profile || !isSignedIn()) return;
    dispatch("vcraft:notifications-read", detail);
  }

  win?.addEventListener("vcraft:notifications-read", event => {
    if (!isSignedIn()) return;
    const detail = event.detail;
    if (detail?.refresh) {
      readVersion++;
      fetchUnreadFallback();
      if (dialog.open) refreshDrawer();
      return;
    }
    if (detail?.all === true) {
      drawerItems.forEach(item => {
        item.isRead = true;
      });
    } else if (detail?.id != null) {
      const item = drawerItems.find(entry => entry.id === detail.id);
      if (item) item.isRead = true;
    } else {
      return;
    }
    // A count requested before the successful write is no longer authoritative.
    fallbackController?.abort();
    readVersion++;
    if (dialog.open) renderDrawerBody();
  }, listenerOptions);

  function updateConnectionPill() {
    if (!dialog.open) return;
    const pill = dialog.querySelector?.(".notification-status-pill");
    if (!pill) return;
    pill.dataset.state = streamState;
    pill.textContent = streamState === "live" ? "Trực tiếp" : streamState === "reconnecting" ? "Đang kết nối lại…" : "Ngoại tuyến";
  }

  function createDrawerItemNode(item) {
    const row = document.createElement("article");
    row.className = "notification-item" + (item.isRead ? "" : " is-unread");
    row.dataset.id = item.id;

    const top = document.createElement("header");
    top.className = "notification-item-head";
    const titleWrap = document.createElement("div");
    titleWrap.className = "notification-item-title";
    if (!item.isRead) {
      const dot = document.createElement("span");
      dot.className = "notification-unread-dot";
      dot.setAttribute("aria-hidden", "true");
      const tag = document.createElement("span");
      tag.className = "notification-unread-label";
      tag.textContent = "Chưa đọc";
      titleWrap.append(dot, tag);
    }
    const heading = document.createElement("h3");
    heading.textContent = item.title;
    titleWrap.append(heading);
    const time = document.createElement("time");
    time.dateTime = item.createdAt;
    time.textContent = formatDateTimeVN(item.createdAt);
    top.append(titleWrap, time);

    const body = document.createElement("p");
    body.className = "notification-item-body";
    body.textContent = item.message;
    row.append(top, body);

    const actions = document.createElement("div");
    actions.className = "trade-toolbar notification-item-actions";
    const resolved = resolveNotificationLink(item, account.profile?.role);
    if (resolved) {
      const link = document.createElement("a");
      link.className = "text-link notification-link";
      link.href = resolved.href;
      link.textContent = resolved.label;
      link.addEventListener("click", () => {
        const profile = account.profile;
        if (!item.isRead && !notificationReadPending(account, item.id)) {
          const write = markNotificationRead(account, item.id);
          item.isRead = true;
          setUnreadCount(Math.max(0, unreadCount - 1));
          write
            .then(res => {
              if (account.profile !== profile || !isSignedIn()) return;
              if (typeof res?.data?.unreadCount === "number") setUnreadCount(res.data.unreadCount);
              publishNotificationsRead({ id: item.id }, profile);
            })
            .catch(() => {
              if (account.profile !== profile) return;
              item.isRead = false;
              if (dialog.open) renderDrawerBody();
              fetchUnreadFallback();
            });
        }
      });
      actions.append(link);
    }
    if (!item.isRead) {
      const mark = document.createElement("button");
      mark.type = "button";
      mark.className = "text-button";
      mark.textContent = "Đánh dấu đã đọc";
      mark.addEventListener("click", async () => {
        if (item.isRead || notificationReadPending(account, item.id)) return;
        const profile = account.profile;
        const status = dialog.querySelector("[data-drawer-status]");
        const restoreFocus = keepFocus(status, dialog.querySelector("[data-mark-all]"));
        try {
          const { data } = await markNotificationRead(account, item.id, mark);
          if (account.profile !== profile) return;
          if (typeof data?.unreadCount === "number") setUnreadCount(data.unreadCount);
          publishNotificationsRead({ id: item.id }, profile);
        } catch (error) {
          if (account.profile !== profile) return;
          if (status) status.textContent = error.message;
          fetchUnreadFallback();
        } finally {
          restoreFocus();
        }
      });
      actions.append(mark);
    }
    if (actions.childElementCount) row.append(actions);
    return row;
  }

  function renderDrawerBody() {
    if (!dialog.open) return;
    const status = dialog.querySelector?.("[data-drawer-status]");
    const list = dialog.querySelector?.(".notification-drawer-list");
    const markAll = dialog.querySelector?.("[data-mark-all]");
    if (!status || !list || !markAll) return;

    markAll.hidden = unreadCount === 0 && !drawerItems.some(item => !item.isRead);
    updateConnectionPill();

    if (drawerLoading && !drawerItems.length) {
      status.textContent = "Đang tải thông báo…";
      if (!list.querySelector("[data-skeleton]")) list.replaceChildren(createSkeleton("card-list", { compact: true }));
      return;
    }
    if (drawerError && !drawerItems.length) {
      status.textContent = drawerError;
      list.replaceChildren();
      return;
    }
    if (!drawerItems.length) {
      status.textContent = "";
      const role = account.profile?.role;
      const actionKey = Object.hasOwn(emptyActionsByRole, role) ? role : "BUYER";
      const existing = list.querySelector("[data-empty-state]");
      if (!existing || existing.dataset.role !== actionKey) {
        const empty = createEmptyState({
          compact: true,
          title: "Bạn chưa có thông báo mới",
          description: "Cập nhật về đơn hàng, báo giá và xưởng dệt sẽ xuất hiện tại đây.",
          actions: [{ ...emptyActionsByRole[actionKey], primary: true }],
        });
        empty.dataset.role = actionKey;
        list.replaceChildren(empty);
      }
      return;
    }
    status.textContent = "";
    list.replaceChildren(...drawerItems.map(createDrawerItemNode));
  }

  function renderShell() {
    dialog.innerHTML = `
      <div class="account-drawer notification-drawer">
        <div class="cart-header">
          <div class="notification-drawer-heading">
            <h2 id="notification-drawer-title">Thông báo</h2>
            <span class="notification-status-pill" data-state="${streamState}"></span>
          </div>
          <button class="icon-button" type="button" data-close-drawer aria-label="Đóng thông báo">${icon("close")}</button>
        </div>
        <div class="account-body">
          <div class="trade-toolbar notification-drawer-toolbar">
            <button class="button button-outline" type="button" data-mark-all hidden>Đánh dấu tất cả đã đọc</button>
          </div>
          <p class="account-status" data-drawer-status role="status" aria-live="polite"></p>
          <div class="notification-drawer-list"></div>
        </div>
        <footer class="account-footer">
          <a class="button button-outline cart-checkout" href="${sitePaths.notifications}">Xem tất cả thông báo</a>
        </footer>
      </div>`;

    dialog.querySelector("[data-close-drawer]").addEventListener("click", () => dialog.close());
    dialog.querySelector("[data-mark-all]").addEventListener("click", async () => {
      const profile = account.profile;
      const btn = dialog.querySelector("[data-mark-all]");
      if (btn.hidden || notificationReadPending(account)) return;
      const status = dialog.querySelector("[data-drawer-status]");
      const restoreFocus = keepFocus(status, dialog.querySelector("[data-close-drawer]"));
      const before = liveRevision;
      try {
        const res = await markNotificationRead(account, null, btn);
        if (account.profile !== profile) return;
        if (before !== liveRevision || res?.data?.unreadCount > 0) {
          publishNotificationsRead({ refresh: true }, profile);
          return;
        }
        setUnreadCount(typeof res?.data?.unreadCount === "number" ? res.data.unreadCount : 0);
        publishNotificationsRead({ all: true }, profile);
        status.textContent = "Đã đánh dấu tất cả thông báo là đã đọc.";
      } catch (error) {
        if (account.profile !== profile) return;
        status.textContent = error.message;
        fetchUnreadFallback();
      } finally {
        restoreFocus();
      }
    });
  }

  async function refreshDrawer() {
    if (destroyed || !isSignedIn()) return;
    const profile = account.profile;
    const requestId = ++drawerRequestId;
    const previousIds = new Set(drawerItems.map(item => item.id));
    drawerController?.abort();
    const controller = drawerController = new AbortController();
    drawerLoading = true;
    drawerError = "";
    renderDrawerBody();
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const readVersionAtRequest = readVersion;
        const { data } = await fetchApi("/notifications?page=1&limit=12", { auth: true, signal: controller.signal });
        if (destroyed || controller.signal.aborted || drawerController !== controller || requestId !== drawerRequestId || account.profile !== profile) return;
        if (readVersion !== readVersionAtRequest) continue;
        const fetchedIds = new Set(data.map(item => item.id));
        const live = drawerItems.filter(item => !previousIds.has(item.id) && !fetchedIds.has(item.id));
        drawerItems = [...live, ...data].slice(0, 12);
        drawerLoaded = true;
        break;
      }
    } catch (error) {
      if (destroyed || controller.signal.aborted || error?.name === "AbortError" || drawerController !== controller || requestId !== drawerRequestId || account.profile !== profile) return;
      drawerError = error.message;
    } finally {
      if (drawerController === controller) drawerController = null;
      if (!destroyed && !controller.signal.aborted && requestId === drawerRequestId && account.profile === profile) {
        drawerLoading = false;
        renderDrawerBody();
      }
    }
  }

  function stopStream({ keepPausedFlag = false } = {}) {
    clearTimeout(retryTimer);
    retryTimer = null;
    clearTimeout(hiddenPauseTimer);
    hiddenPauseTimer = null;
    if (!keepPausedFlag) pausedForHidden = false;
    const prev = streamController;
    streamController = null;
    activeToken = null;
    prev?.abort();
    streamState = "idle";
    updateConnectionPill();
  }

  async function fetchUnreadFallback() {
    if (destroyed || !isSignedIn() || !isOnline()) return;
    const profile = account.profile;
    fallbackController?.abort();
    const controller = fallbackController = new AbortController();
    try {
      const { data } = await fetchApi("/notifications/unread-count", { auth: true, signal: controller.signal });
      if (!destroyed && !controller.signal.aborted && fallbackController === controller && account.profile === profile && isSignedIn()) {
        setUnreadCount(data.unreadCount);
      }
    } catch { /* Handled by request/stream retry. */ } finally {
      if (fallbackController === controller) fallbackController = null;
    }
  }

  async function connectStream() {
    if (destroyed || !isSignedIn() || !isOnline()) {
      stopStream();
      return;
    }
    if (isHidden()) {
      stopStream({ keepPausedFlag: true });
      pausedForHidden = true;
      return;
    }

    clearTimeout(retryTimer);
    retryTimer = null;
    clearTimeout(hiddenPauseTimer);
    hiddenPauseTimer = null;
    pausedForHidden = false;

    const prev = streamController;
    const controller = new AbortController();
    streamController = controller;
    activeToken = getToken();
    sessionToken = activeToken;
    prev?.abort();

    let revoked = false;

    try {
      await openStream("/notifications/stream?retail=1", {
        signal: controller.signal,
        onEvent(eventName, payload) {
          if (destroyed || controller.signal.aborted || streamController !== controller) return;
          if (eventName === "connected") {
            retryAttempt = 0;
            streamState = "live";
            fallbackController?.abort();
            fallbackController = null;
            setUnreadCount(payload?.unreadCount ?? 0);
            updateConnectionPill();
            if (dialog.open) refreshDrawer();
          } else if (eventName === "retail-change") {
            dispatch("vcraft:retail-change", {});
          } else if (eventName === "notification" && payload) {
            liveRevision++;
            if (!drawerItems.some(entry => entry.id === payload.id)) {
              drawerItems = [payload, ...drawerItems].slice(0, 12);
              if (!payload.isRead) setUnreadCount(unreadCount + 1);
            }
            // A preceding count can already include this event, even with the drawer closed.
            // Replace any older request so only the latest count can be applied.
            fetchUnreadFallback();
            if (dialog.open) renderDrawerBody();
            notify?.("Thông báo mới · " + payload.title, "info");
            dispatch("vcraft:notification", payload);
          } else if (eventName === "unread-count") {
            fallbackController?.abort();
            const count = Number(payload?.unreadCount ?? 0);
            setUnreadCount(count);
            if (count === 0) {
              drawerItems = drawerItems.map(item => ({ ...item, isRead: true }));
              if (dialog.open) renderDrawerBody();
            }
          } else if (eventName === "revoked") {
            revoked = true;
            stopStream();
            abortTransientFetches();
            clearToken(null, account?.revokingSelf ? "logout" : "revoked");
            if (!account?.revokingSelf) {
              notify?.("Phiên đăng nhập đã kết thúc từ thiết bị khác. Vui lòng đăng nhập lại.", "warning");
            }
          }
        },
      });
    } catch (error) {
      if (destroyed || controller.signal.aborted || streamController !== controller) return;
      if (error?.status === 401 || !isSignedIn()) {
        stopStream();
        return;
      }
      if (!drawerLoaded && unreadCount === 0 && isOnline()) fetchUnreadFallback();
    }

    if (destroyed || controller.signal.aborted || revoked || !isSignedIn() || streamController !== controller) return;
    streamController = null;
    activeToken = null;
    if (!isOnline()) {
      streamState = "idle";
      updateConnectionPill();
      return;
    }
    if (isHidden()) {
      pausedForHidden = true;
      streamState = "idle";
      updateConnectionPill();
      return;
    }
    streamState = "reconnecting";
    updateConnectionPill();
    const delay = computeBackoffDelay(retryAttempt++, random);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connectStream();
    }, delay);
  }

  function syncSession() {
    if (destroyed) return;
    const active = isSignedIn();
    trigger.hidden = !active;
    if (!active) {
      sessionToken = null;
      stopStream();
      abortTransientFetches();
      resetDrawerState();
      setUnreadCount(0);
      if (dialog.open) dialog.close();
      return;
    }
    const nextToken = getToken();
    if (sessionToken !== null && nextToken !== sessionToken) {
      sessionToken = nextToken;
      stopStream();
      abortTransientFetches();
      resetDrawerState();
      retryAttempt = 0;
      connectStream();
      return;
    }
    if (streamController && activeToken === nextToken) return;
    sessionToken = nextToken;
    if (!retryTimer && !pausedForHidden) connectStream();
  }

  function onOffline() {
    if (destroyed) return;
    stopStream();
    abortTransientFetches();
  }

  function onOnline() {
    if (destroyed || !isSignedIn()) return;
    retryAttempt = 0;
    fetchUnreadFallback();
    if (!isHidden() && streamState !== "live") {
      pausedForHidden = false;
      connectStream();
    }
  }

  function onVisibilityChange() {
    if (destroyed || !isSignedIn()) return;
    if (isHidden()) {
      if (retryTimer) {
        stopStream({ keepPausedFlag: true });
        pausedForHidden = true;
      } else if (streamController && !hiddenPauseTimer) {
        hiddenPauseTimer = setTimeout(() => {
          hiddenPauseTimer = null;
          if (!destroyed && isHidden() && isSignedIn()) {
            pausedForHidden = true;
            stopStream({ keepPausedFlag: true });
          }
        }, hiddenPauseMs);
      }
      return;
    }
    clearTimeout(hiddenPauseTimer);
    hiddenPauseTimer = null;
    if (pausedForHidden || (streamState !== "live" && isOnline())) {
      pausedForHidden = false;
      retryAttempt = 0;
      connectStream();
    }
  }

  function onPageHide() {
    stopStream();
    abortTransientFetches();
  }

  function onPageShow(event) {
    if (destroyed || event?.persisted === false || !isSignedIn() || isHidden() || !isOnline()) return;
    if (streamController && activeToken === getToken()) {
      if (dialog.open && streamState === "live") refreshDrawer();
      return;
    }
    if (streamState !== "live") {
      retryAttempt = 0;
      pausedForHidden = false;
      connectStream();
    } else if (dialog.open) {
      refreshDrawer();
    }
  }

  trigger.addEventListener("click", () => {
    if (destroyed || !isSignedIn()) return;
    renderShell();
    if (!dialog.open) {
      dialogUx.recordOpener(trigger);
      dialog.showModal();
    }
    refreshDrawer();
  }, listenerOptions);

  dialog.addEventListener("close", () => {
    drawerController?.abort();
    drawerController = null;
  }, listenerOptions);

  const unsubscribeSession = onSession(syncSession);
  const unsubscribeAccount = account.onChange(() => {
    if (destroyed) return;
    if (account.profile !== activeProfile) {
      const previousId = activeProfile?.id ?? null;
      const nextId = account.profile?.id ?? null;
      activeProfile = account.profile;
      resetDrawerState();
      if (previousId && nextId && previousId !== nextId && isSignedIn()) {
        stopStream();
        abortTransientFetches();
        retryAttempt = 0;
        connectStream();
      }
    }
    if (dialog.open) renderDrawerBody();
  });

  function onSessionExpired() {
    if (destroyed) return;
    sessionToken = null;
    stopStream();
    abortTransientFetches();
    resetDrawerState();
    setUnreadCount(0);
    trigger.hidden = true;
    if (dialog.open) dialog.close();
    if (!account?.revokingSelf && isSignedIn()) {
      clearToken(null);
    }
  }

  doc?.addEventListener("visibilitychange", onVisibilityChange, listenerOptions);
  win?.addEventListener("pagehide", onPageHide, listenerOptions);
  win?.addEventListener("pageshow", onPageShow, listenerOptions);
  win?.addEventListener("online", onOnline, listenerOptions);
  win?.addEventListener("offline", onOffline, listenerOptions);
  win?.addEventListener("vcraft:session-expired", onSessionExpired, listenerOptions);

  syncSession();

  return {
    setUnreadCount,
    refresh: fetchUnreadFallback,
    getState: () => ({
      streamState,
      unreadCount,
      pausedForHidden,
      hasActiveStream: Boolean(streamController),
      activeToken,
      hasRetryTimer: Boolean(retryTimer),
    }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopStream();
      abortTransientFetches();
      lifecycle.abort();
      unsubscribeSession?.();
      unsubscribeAccount?.();
    },
  };
}
