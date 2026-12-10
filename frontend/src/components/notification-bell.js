import { onSessionChange, openEventStream, request, setToken, signedIn } from "../api/http.js";
import { icon, keepFocus } from "./ui.js";
import { resolveNotificationLink } from "../data/notification-links.js";
import { sitePaths } from "../site-paths.js";
import { createEmptyState, createSkeleton } from "./ui-states.js";
import { enhanceDialog } from "./dialog-ux.js";
import { markNotificationRead, notificationReadPending } from "./notification-write.js";

const timeFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

const retryDelays = [2000, 4000, 8000, 15000, 30000];

export function mountNotificationBell(dialog, trigger, badge, account, notify) {
  const dialogUx = enhanceDialog(dialog, { trigger });
  let unreadCount = 0;
  let streamController = null;
  let retryTimer = null;
  let retryAttempt = 0;
  let streamState = "idle"; // "live" | "reconnecting" | "idle"
  let drawerItems = [];
  let drawerLoaded = false;
  let drawerLoading = false;
  let drawerError = "";
  let drawerRequestId = 0;
  let activeProfile = account.profile;
  let readVersion = 0;

  function applyUnreadUI(count) {
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count <= 0;
    trigger.setAttribute("aria-label", count > 0 ? `Mở thông báo (${count} chưa đọc)` : "Mở thông báo");
  }

  function setUnreadCount(next) {
    const count = Math.max(0, Number(next) || 0);
    unreadCount = count;
    applyUnreadUI(count);
    window.dispatchEvent(new CustomEvent("vcraft:unread-count", { detail: { unreadCount: count } }));
  }

  window.addEventListener("vcraft:unread-count", event => {
    const next = event.detail?.unreadCount;
    if (typeof next === "number" && next !== unreadCount) {
      const count = Math.max(0, next);
      unreadCount = count;
      applyUnreadUI(count);
    }
  });

  function resetDrawerState() {
    drawerRequestId++;
    drawerItems = [];
    drawerLoaded = false;
    drawerLoading = false;
    drawerError = "";
  }

  function publishNotificationsRead(detail, profile) {
    if (account.profile !== profile || !signedIn()) return;
    window.dispatchEvent(new CustomEvent("vcraft:notifications-read", { detail }));
  }

  window.addEventListener("vcraft:notifications-read", event => {
    if (!signedIn()) return;
    const detail = event.detail;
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
    readVersion++;
    if (dialog.open) renderDrawerBody();
  });

  function updateConnectionPill() {
    if (!dialog.open) return;
    const pill = dialog.querySelector(".notification-status-pill");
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
    time.textContent = timeFormat.format(new Date(item.createdAt));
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
              if (account.profile !== profile || !signedIn()) return;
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
    const status = dialog.querySelector("[data-drawer-status]");
    const list = dialog.querySelector(".notification-drawer-list");
    const markAll = dialog.querySelector("[data-mark-all]");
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
      if (!list.querySelector("[data-empty-state]")) list.replaceChildren(createEmptyState({
        compact: true,
        title: "Bạn chưa có thông báo mới",
        description: "Cập nhật về đơn hàng, báo giá và xưởng dệt sẽ xuất hiện tại đây.",
        actions: [{ label: "Khám phá danh mục lụa", href: sitePaths.catalog + "?mua=1", primary: true }],
      }));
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
      try {
        const res = await markNotificationRead(account, null, btn);
        if (account.profile !== profile) return;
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
    if (!signedIn()) return;
    const profile = account.profile;
    const requestId = ++drawerRequestId;
    const previousIds = new Set(drawerItems.map(item => item.id));
    drawerLoading = true;
    drawerError = "";
    renderDrawerBody();
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const readVersionAtRequest = readVersion;
        const { data } = await request("/notifications?page=1&limit=12", { auth: true });
        if (requestId !== drawerRequestId || account.profile !== profile) return;
        if (readVersion !== readVersionAtRequest) continue;
        const fetchedIds = new Set(data.map(item => item.id));
        const live = drawerItems.filter(item => !previousIds.has(item.id) && !fetchedIds.has(item.id));
        drawerItems = [...live, ...data].slice(0, 12);
        drawerLoaded = true;
        break;
      }
    } catch (error) {
      if (requestId !== drawerRequestId || account.profile !== profile) return;
      drawerError = error.message;
    } finally {
      if (requestId === drawerRequestId && account.profile === profile) {
        drawerLoading = false;
        renderDrawerBody();
      }
    }
  }

  function stopStream() {
    clearTimeout(retryTimer);
    retryTimer = null;
    streamController?.abort();
    streamController = null;
    streamState = "idle";
    updateConnectionPill();
  }

  async function fetchUnreadFallback() {
    if (!signedIn()) return;
    try {
      const { data } = await request("/notifications/unread-count", { auth: true });
      if (signedIn()) setUnreadCount(data.unreadCount);
    } catch { /* Handled by request/stream retry. */ }
  }

  async function connectStream() {
    if (!signedIn()) {
      stopStream();
      return;
    }
    streamController?.abort();
    const controller = streamController = new AbortController();
    let revoked = false;

    try {
      await openEventStream("/notifications/stream", {
        signal: controller.signal,
        onEvent(eventName, payload) {
          if (controller.signal.aborted) return;
          if (eventName === "connected") {
            retryAttempt = 0;
            streamState = "live";
            setUnreadCount(payload?.unreadCount ?? 0);
            updateConnectionPill();
            if (dialog.open) refreshDrawer();
          } else if (eventName === "notification" && payload) {
            setUnreadCount(unreadCount + 1);
            if (!drawerItems.some(entry => entry.id === payload.id)) {
              drawerItems = [payload, ...drawerItems].slice(0, 12);
            }
            if (dialog.open) renderDrawerBody();
            notify("Thông báo mới · " + payload.title, "info");
            window.dispatchEvent(new CustomEvent("vcraft:notification", { detail: payload }));
          } else if (eventName === "unread-count") {
            const count = Number(payload?.unreadCount ?? 0);
            setUnreadCount(count);
            if (count === 0) {
              drawerItems = drawerItems.map(item => ({ ...item, isRead: true }));
              if (dialog.open) renderDrawerBody();
            }
          } else if (eventName === "revoked") {
            revoked = true;
            stopStream();
            setToken(null);
            if (!account?.revokingSelf) {
              notify("Phiên đăng nhập đã kết thúc từ thiết bị khác. Vui lòng đăng nhập lại.", "warning");
            }
          }
        },
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status === 401 || !signedIn()) {
        stopStream();
        return;
      }
      if (!drawerLoaded && unreadCount === 0) fetchUnreadFallback();
    }

    if (controller.signal.aborted || revoked || !signedIn()) return;
    streamState = "reconnecting";
    updateConnectionPill();
    const delay = retryDelays[Math.min(retryAttempt++, retryDelays.length - 1)];
    retryTimer = setTimeout(connectStream, delay);
  }

  function syncSession() {
    const active = signedIn();
    trigger.hidden = !active;
    if (!active) {
      stopStream();
      resetDrawerState();
      setUnreadCount(0);
      if (dialog.open) dialog.close();
      return;
    }
    if (!streamController) connectStream();
  }

  function onOnline() {
    if (!signedIn()) return;
    fetchUnreadFallback();
    if (streamState === "live") return;
    clearTimeout(retryTimer);
    retryTimer = null;
    connectStream();
  }

  trigger.addEventListener("click", () => {
    if (!signedIn()) return;
    renderShell();
    if (!dialog.open) {
      dialogUx.recordOpener(trigger);
      dialog.showModal();
    }
    refreshDrawer();
  });

  onSessionChange(syncSession);
  account.onChange(() => {
    if (account.profile !== activeProfile) {
      activeProfile = account.profile;
      resetDrawerState();
    }
    if (dialog.open) renderDrawerBody();
  });
  window.addEventListener("pagehide", stopStream);
  window.addEventListener("online", onOnline);
  syncSession();

  return {
    setUnreadCount,
    refresh: fetchUnreadFallback,
  };
}
