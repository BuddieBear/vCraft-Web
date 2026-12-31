import { pageSegment, quotePageRoot, sitePaths } from "../site-paths.js";

const sections = {
  ADMIN: {
    heading: "Ban quản lý",
    ariaLabel: "Điều hướng phân hệ Ban quản lý",
    links: [
      ["dashboard", "Tổng quan"],
      ["administration", "Quản lý xưởng", "hồ sơ chờ duyệt"],
      ["wholesale", "Điều phối đặt sỉ", "yêu cầu cần xử lý"],
      ["retailOrders", "Đơn bán lẻ", "đơn chờ xác nhận"],
      ["news", "Tin tức & Ưu đãi"],
      ["adminSystem", "Hệ thống"],
      ["notifications", "Thông báo", "thông báo chưa đọc"],
    ],
  },
  ARTISAN: {
    heading: "Không gian xưởng",
    ariaLabel: "Điều hướng phân hệ xưởng dệt",
    links: [
      ["workshop", "Xưởng của tôi"],
      ["bidding", "Đấu thầu", "yêu cầu đang mở"],
      ["retailOrders", "Đơn bán của tôi", "đơn chờ xác nhận"],
      ["notifications", "Thông báo", "thông báo chưa đọc"],
    ],
  },
};

const countSources = {
  ADMIN: [
    ["administration", "/admin/artisans?limit=1", ["PENDING", "IDENTITY_REVIEW"]],
    ["wholesale", "/wholesale/admin/quotes?limit=1", ["PENDING_DISPATCH", "AWAITING_ALLOCATION"]],
    ["retailOrders", "/retail/admin/orders?limit=1", ["PENDING"]],
  ],
  ARTISAN: [
    ["bidding", "/wholesale/open-quotes?view=open&limit=1", ["SENT_TO_ARTISANS", "ARTISANS_BIDDING"]],
    ["retailOrders", "/retail/sales?limit=1", ["PENDING"]],
  ],
};

export function resolveBackofficeNav(role, currentPath) {
  if (!Object.hasOwn(sections, role) || typeof currentPath !== "string") return null;
  const path = currentPath.toLowerCase().replace(/\/+$/, "");
  const current = pageSegment(path, quotePageRoot) ? sitePaths.wholesale
    : pageSegment(path, sitePaths.bidding) ? sitePaths.bidding
    : pageSegment(path, sitePaths.news) ? sitePaths.news : path;
  const { heading, ariaLabel, links } = sections[role];
  if (!links.some(([key]) => sitePaths[key] === current)) return null;
  const items = links.map(([key, label, badgeLabel]) => ({
    key, href: sitePaths[key], label, active: sitePaths[key] === current, badgeLabel,
  }));
  return { role, heading, ariaLabel, items };
}

function positiveCount(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function formatBackofficeBadge(value) {
  const count = positiveCount(value);
  return count > 99 ? "99+" : count ? String(count) : "";
}

function canSeeBids(profile) {
  const workshop = profile?.artisanProfile;
  return !workshop || (workshop.verificationStatus === "APPROVED" && !workshop.isSuspended);
}

export function refreshBackofficeBadge(key) {
  window.dispatchEvent(new CustomEvent("vcraft:backoffice-refresh", { detail: { key } }));
}

export function mountBackofficeNav(main, account, currentPath) {
  const bar = document.createElement("div");
  bar.className = "backoffice-bar";
  bar.hidden = true;
  main.prepend(bar);
  if (!Object.keys(sections).some(role => resolveBackofficeNav(role, currentPath))) return;

  let badges = new Map();
  let scope;
  const badgeControllers = new Map();
  let listeners;
  let refreshTimer;
  let hasUnreadEvent = false;
  let pendingVisibilityRefresh = false;
  let revealActiveLink;

  function setBadge(key, count) {
    const badge = badges.get(key);
    if (!badge) return;
    const text = formatBackofficeBadge(count);
    const sizeChanged = badge.pill.textContent !== text;
    badge.pill.hidden = badge.description.hidden = !text;
    badge.pill.textContent = text;
    badge.description.textContent = text ? `, ${count} ${badge.label}` : "";
    if (sizeChanged) revealActiveLink?.();
  }

  function render(model) {
    const nav = document.createElement("nav");
    nav.className = "backoffice-nav section-shell";
    nav.setAttribute("aria-label", model.ariaLabel);
    const heading = document.createElement("span");
    heading.className = "backoffice-heading";
    heading.textContent = model.heading;
    const links = document.createElement("ul");
    links.className = "backoffice-links";
    let current;
    for (const item of model.items) {
      const entry = document.createElement("li");
      const link = document.createElement("a");
      link.className = "backoffice-link";
      link.href = item.href;
      link.textContent = item.label;
      if (item.active) {
        link.setAttribute("aria-current", "page");
        current = entry;
      }
      if (item.badgeLabel) {
        const pill = document.createElement("span");
        pill.className = "backoffice-badge";
        pill.setAttribute("aria-hidden", "true");
        const description = document.createElement("span");
        description.className = "sr-only";
        pill.hidden = description.hidden = true;
        link.append(pill, description);
        badges.set(item.key, { pill, description, label: item.badgeLabel });
      }
      entry.append(link);
      links.append(entry);
    }
    nav.append(heading, links);
    bar.replaceChildren(nav);
    bar.hidden = false;
    revealActiveLink = () => {
      if (!current || !links.clientWidth || links.scrollWidth <= links.clientWidth) return;
      const view = links.getBoundingClientRect();
      const item = current.getBoundingClientRect();
      if (item.left < view.left) links.scrollLeft -= Math.ceil(view.left - item.left);
      else if (item.right > view.right) links.scrollLeft += Math.ceil(item.right - view.right);
    };
    revealActiveLink();
  }

  function reset() {
    for (const controller of badgeControllers.values()) controller.abort();
    badgeControllers.clear();
    clearTimeout(refreshTimer);
    refreshTimer = undefined;
    scope = undefined;
    revealActiveLink = undefined;
    hasUnreadEvent = false;
    pendingVisibilityRefresh = false;
    badges.clear();
    bar.hidden = true;
    bar.replaceChildren();
  }

  async function refreshBadges(onlyKey) {
    if (!scope) return;
    const current = scope;
    const sources = countSources[current.role].filter(([key]) =>
      (!onlyKey || onlyKey === key) && (key !== "bidding" || canSeeBids(account.profile)));
    if (!onlyKey && !hasUnreadEvent) sources.push(["notifications", "/notifications/unread-count"]);
    const api = import("../api/http.js");
    await Promise.allSettled(sources.map(async ([key, path, states]) => {
      badgeControllers.get(key)?.abort();
      const controller = new AbortController();
      badgeControllers.set(key, controller);
      const { signal } = controller;
      const { request } = await api;
      if (signal.aborted) return;
      const result = await request(path, { auth: true, signal });
      if (signal.aborted || scope !== current) return;
      if (key === "notifications") {
        const unreadCount = result.data?.unreadCount;
        if (!hasUnreadEvent && Number.isSafeInteger(unreadCount) && unreadCount >= 0) {
          window.dispatchEvent(new CustomEvent("vcraft:unread-count", { detail: { unreadCount } }));
        }
      } else if (key !== "bidding" || canSeeBids(account.profile)) {
        setBadge(key, states.reduce((total, state) => total + positiveCount(result.counts?.[state]), 0));
      }
    }));
  }

  function syncAccount() {
    if (!listeners) return;
    const { id, role } = account.profile ?? {};
    const canBid = role === "ARTISAN" ? canSeeBids(account.profile) : false;
    if (scope && scope.id === id && scope.role === role) {
      if (role === "ARTISAN" && scope.canBid !== canBid) {
        scope.canBid = canBid;
        if (canBid) refreshBadges();
        else setBadge("bidding", 0);
      }
      return;
    }
    const model = id && resolveBackofficeNav(role, currentPath);
    if (scope) reset();
    if (!model) return;
    scope = { id, role, canBid };
    render(model);
    refreshBadges();
  }

  function listen() {
    if (listeners) return;
    listeners = new AbortController();
    const options = { signal: listeners.signal };
    window.addEventListener("resize", () => revealActiveLink?.(), options);
    window.addEventListener("vcraft:unread-count", event => {
      const count = event.detail?.unreadCount;
      if (!scope || !Number.isSafeInteger(count) || count < 0) return;
      hasUnreadEvent = true;
      setBadge("notifications", count);
    }, options);
    window.addEventListener("vcraft:notification", () => {
      if (!scope) return;
      if (document.hidden) {
        pendingVisibilityRefresh = true;
        return;
      }
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        refreshBadges();
      }, 800);
    }, options);
    window.addEventListener("vcraft:retail-change", () => refreshBackofficeBadge("retailOrders"), options);
    window.addEventListener("vcraft:backoffice-refresh", event => {
      const key = event.detail?.key;
      if (!badges.has(key)) return;
      if (document.hidden) pendingVisibilityRefresh = true;
      else refreshBadges(key);
    }, options);
    document.addEventListener("visibilitychange", () => {
      if (!scope || document.hidden || !pendingVisibilityRefresh) return;
      pendingVisibilityRefresh = false;
      refreshBadges();
    }, options);
    syncAccount();
  }

  account.onChange(syncAccount);
  window.addEventListener("pagehide", () => {
    listeners?.abort();
    listeners = undefined;
    reset();
  });
  window.addEventListener("pageshow", listen);
  listen();
  if (!account.profile) account.resolveProfile().then(syncAccount, () => {});
}
