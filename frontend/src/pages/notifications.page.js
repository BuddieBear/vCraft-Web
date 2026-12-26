import { request, signedIn } from "../api/http.js";
import { keepFocus } from "../components/ui.js";
import { resolveNotificationLink } from "../data/notification-links.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { sitePaths } from "../site-paths.js";
import { bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { markNotificationRead, notificationReadPending } from "../components/notification-write.js";
import { formatDateTimeVN } from "../data/formatters.js";

const notificationActions = {
  ADMIN: { label: "Mở tổng quan quản trị", href: sitePaths.dashboard },
  ARTISAN: { label: "Mở Xưởng của tôi", href: sitePaths.workshop },
  BUYER: { label: "Khám phá sản phẩm đang bán", href: sitePaths.catalog + "?mua=1" },
};

let activeCleanup = null;
let currentAccountSync = null;
let accountBound = false;

function notifyUnreadCount(unreadCount) {
  if (typeof unreadCount === "number") {
    window.dispatchEvent(new CustomEvent("vcraft:unread-count", { detail: { unreadCount } }));
  }
}

export function mountNotifications(section, account) {
  activeCleanup?.();

  section.innerHTML = `
    <div class="village-intro account-intro">
      <p class="eyebrow"><span></span>Tài khoản</p>
      <h1 id="notifications-title" class="page-title">Thông báo</h1>
      <p>Theo dõi cập nhật mới về đơn hàng và hoạt động của bạn.</p>
      <div class="trade-toolbar">
        <button class="button button-outline" type="button" data-mark-all hidden>Đánh dấu tất cả đã đọc</button>
      </div>
    </div>
    <p role="status"></p>
    <div class="trade-content"></div>
    <button class="button button-outline" type="button" data-more hidden>Xem thêm</button>`;
  const status = section.querySelector("[role=status]");
  const markAll = section.querySelector("[data-mark-all]");
  const more = section.querySelector("[data-more]");
  const list = section.querySelector(".trade-content");
  let page = 1;
  const listRequests = createLatestRequest();
  const unreadRequests = createLatestRequest();
  let readRevision = 0;
  let liveRevision = 0;

  function resyncUnreadCount(profile) {
    if (!active || !profile || account.profile !== profile) return;
    const { signal, isCurrent } = unreadRequests.next();
    request("/notifications/unread-count", { auth: true, signal })
      .then(res => {
        if (isCurrent() && account.profile === profile) notifyUnreadCount(res?.data?.unreadCount);
      })
      .catch(() => {});
  }

  function publishRead(profile, detail, unreadCount) {
    if (!active || account.profile !== profile) return;
    window.dispatchEvent(new CustomEvent("vcraft:notifications-read", { detail }));
    notifyUnreadCount(unreadCount);
  }

  function syncMarkAllButton() {
    markAll.hidden = !account.profile || !list.querySelector(".trade-card.is-unread");
  }

  function buildCard(item) {
    const isRead = Boolean(item.isRead);
    const card = document.createElement("article");
    card.className = "trade-card" + (isRead ? "" : " is-unread");
    card.dataset.id = item.id;

    const head = document.createElement("div");
    head.className = "notification-item-title";
    if (!isRead) {
      const dot = document.createElement("span");
      dot.className = "notification-unread-dot";
      dot.setAttribute("aria-hidden", "true");
      const badge = document.createElement("span");
      badge.className = "notification-unread-label";
      badge.textContent = "Chưa đọc";
      head.append(dot, badge);
    }
    const heading = document.createElement("h2");
    heading.textContent = item.title;
    head.append(heading);

    const body = document.createElement("p");
    body.textContent = item.message;
    const time = document.createElement("time");
    time.dateTime = item.createdAt;
    time.textContent = formatDateTimeVN(item.createdAt);
    card.append(head, body, time);

    const actions = document.createElement("div");
    actions.className = "trade-toolbar notification-item-actions";
    const resolved = resolveNotificationLink(item, account.profile?.role);
    if (resolved) {
      const link = document.createElement("a");
      link.className = "text-link notification-link";
      link.href = resolved.href;
      link.textContent = resolved.label;
      link.addEventListener("click", () => {
        if (card.classList.contains("is-unread") && !notificationReadPending(account, item.id)) {
          const profile = account.profile;
          markNotificationRead(account, item.id)
            .then(res => {
              publishRead(profile, { id: item.id }, res?.data?.unreadCount);
            })
            .catch(() => {
              resyncUnreadCount(profile);
            });
        }
      });
      actions.append(link);
    }
    if (!isRead) {
      const read = document.createElement("button");
      read.className = "button button-outline";
      read.type = "button";
      read.textContent = "Đánh dấu đã đọc";
      read.addEventListener("click", async () => {
        if (!card.classList.contains("is-unread") || notificationReadPending(account, item.id)) return;
        const restoreFocus = keepFocus(status, markAll);
        const profile = account.profile;
        try {
          const res = await markNotificationRead(account, item.id, read);
          publishRead(profile, { id: item.id }, res?.data?.unreadCount);
        } catch (error) {
          if (active && card.isConnected && account.profile === profile) status.textContent = error.message;
          resyncUnreadCount(profile);
        } finally {
          restoreFocus();
        }
      });
      actions.append(read);
    }
    if (actions.childElementCount) card.append(actions);
    return card;
  }

  function markCardRead(card) {
    card.classList.remove("is-unread");
    card.querySelector(".notification-unread-dot")?.remove();
    card.querySelector(".notification-unread-label")?.remove();
    card.querySelector(".notification-item-actions button")?.remove();
  }

  async function load() {
    if (!active) return;
    const { signal, isCurrent } = listRequests.next();
    more.disabled = true;
    list.querySelector("[data-error-state]")?.remove();
    if (page === 1 && !list.querySelector("[data-id]")) {
      list.replaceChildren(createSkeleton("card-list"));
      status.textContent = "Đang tải thông báo…";
    }
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const revision = readRevision;
        const { data, pagination } = await request(`/notifications?page=${page}&limit=24`, { auth: true, signal });
        if (!isCurrent()) return;
        if (readRevision !== revision) continue;
        list.querySelector("[data-skeleton]")?.remove();
        for (const item of data) {
          if (!list.querySelector(`[data-id="${CSS.escape(item.id)}"]`)) {
            list.append(buildCard(item));
          }
        }
        if (!list.querySelector("[data-id]")) list.replaceChildren(createEmptyState({
          title: "Chưa có thông báo",
          description: "Các cập nhật về đơn hàng, báo giá và xưởng dệt sẽ xuất hiện ở đây.",
          actions: [{ ...(notificationActions[account.profile?.role] ?? notificationActions.BUYER), primary: true }],
        }));
        status.textContent = "";
        const hasNext = typeof pagination?.hasNext === "boolean" ? pagination.hasNext : data.length >= 24;
        more.hidden = !hasNext;
        page++;
        syncMarkAllButton();
        return;
      }
      status.textContent = "Thông báo vừa thay đổi. Bạn có thể thử tải lại danh sách.";
      more.hidden = false;
    } catch (error) {
      if (isCurrent()) {
        status.textContent = "";
        more.hidden = true;
        list.prepend(createErrorState({ error, onRetry: load, live: "assertive" }));
      }
    } finally {
      if (isCurrent()) {
        list.querySelector("[data-skeleton]")?.remove();
        more.disabled = false;
      }
    }
  }

  async function sync() {
    const { isCurrent } = listRequests.next();
    unreadRequests.abort();
    page = 1;
    list.replaceChildren();
    more.hidden = true;
    markAll.hidden = true;
    status.textContent = "";
    if (!account.profile && signedIn()) {
      status.textContent = "Đang xác minh tài khoản…";
      try { await account.resolveProfile(); }
      catch (error) {
        if (isCurrent()) {
          status.textContent = "";
          list.append(createErrorState({ error, onRetry: sync, live: "assertive" }));
        }
        return;
      }
    }
    if (!isCurrent()) return;
    status.textContent = "";
    if (account.profile) load();
    else list.append(createErrorState({ kind: "auth", title: "Đăng nhập để xem thông báo", live: "assertive" }));
  }

  markAll.addEventListener("click", async () => {
    if (markAll.hidden || notificationReadPending(account)) return;
    const restoreFocus = keepFocus(status);
    const profile = account.profile;
    const before = liveRevision;
    try {
      const res = await markNotificationRead(account, null, markAll);
      if (!active || account.profile !== profile) return;
      if (before !== liveRevision || res?.data?.unreadCount > 0) {
        // The write response may predate the live notification.
        window.dispatchEvent(new CustomEvent("vcraft:notifications-read", { detail: { refresh: true } }));
        return;
      }
      publishRead(profile, { all: true }, res?.data?.unreadCount ?? 0);
      if (active && account.profile === profile) status.textContent = "Đã đánh dấu tất cả thông báo là đã đọc.";
    } catch (error) {
      if (active && account.profile === profile) status.textContent = error.message;
      resyncUnreadCount(profile);
    } finally {
      if (active && account.profile === profile) {
        restoreFocus();
      }
    }
  });

  function onLiveNotification(event) {
    if (!active || !section.isConnected || !account.profile) return;
    unreadRequests.abort();
    const item = event.detail;
    if (item?.id) liveRevision++;
    if (!item?.id || list.querySelector(`[data-id="${CSS.escape(item.id)}"]`)) return;
    list.querySelector("[data-empty-state], [data-skeleton]")?.remove();
    list.prepend(buildCard(item));
    status.textContent = "";
    syncMarkAllButton();
  }

  function onUnreadSync(event) {
    if (!active || !section.isConnected) return;
    unreadRequests.abort();
    if (event.detail?.unreadCount === 0) {
      readRevision++;
      for (const card of list.querySelectorAll(".trade-card.is-unread")) markCardRead(card);
      syncMarkAllButton();
    }
  }

  function onNotificationsRead(event) {
    if (!active || !section.isConnected || !account.profile) return;
    const detail = event.detail;
    if (detail?.refresh) {
      sync();
      return;
    }
    if (!detail || (detail.all !== true && detail.id == null)) return;

    unreadRequests.abort();
    readRevision++;
    const restoreFocus = keepFocus(status, markAll);
    if (detail.all === true) {
      for (const card of list.querySelectorAll(".trade-card.is-unread")) markCardRead(card);
    } else {
      const id = String(detail.id);
      const card = list.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (card) markCardRead(card);
    }
    syncMarkAllButton();
    restoreFocus();
  }

  window.addEventListener("vcraft:notification", onLiveNotification);
  window.addEventListener("vcraft:unread-count", onUnreadSync);
  window.addEventListener("vcraft:notifications-read", onNotificationsRead);
  more.addEventListener("click", load);

  let active = true;
  const accountHandler = () => {
    if (active) sync();
  };
  currentAccountSync = accountHandler;
  if (!accountBound) {
    accountBound = true;
    account.onChange(() => currentAccountSync?.());
  }

  activeCleanup = () => {
    active = false;
    listRequests.abort();
    unreadRequests.abort();
    removeLifecycle();
    window.removeEventListener("vcraft:notification", onLiveNotification);
    window.removeEventListener("vcraft:unread-count", onUnreadSync);
    window.removeEventListener("vcraft:notifications-read", onNotificationsRead);
    if (currentAccountSync === accountHandler) currentAccountSync = null;
  };
  const removeLifecycle = bindPageLifecycle(persisted => {
    if (!persisted) {
      activeCleanup();
      return;
    }
    active = false;
    listRequests.abort();
    unreadRequests.abort();
  }, () => { active = true; sync(); });

  sync();
}
