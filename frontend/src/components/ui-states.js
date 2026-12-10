import { internalHref, signInReturnUrl, sitePaths } from "../site-paths.js";

function div(className) {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

function block(shape) {
  return div(`skeleton-block skeleton-${shape}`);
}

function card(...shapes) {
  const node = div("skeleton-card");
  node.append(...shapes.map(block));
  return node;
}

export function createSkeleton(variant, { count, compact = false } = {}) {
  if (!["product-grid", "dashboard", "detail"].includes(variant)) variant = "card-list";
  const group = div(`skeleton-group skeleton-${variant}${compact ? " is-compact" : ""}`);
  group.dataset.skeleton = "true";
  group.dataset.variant = variant;
  group.setAttribute("aria-hidden", "true");

  if (variant === "dashboard") {
    const kpis = div("dashboard-kpis");
    for (let index = 0; index < 4; index++) kpis.append(card("line", "value", "short-line"));
    const charts = div("dashboard-grid");
    for (let index = 0; index < 2; index++) charts.append(card("short-line", "chart"));
    group.append(kpis, charts);
  } else if (variant === "detail") {
    group.append(block("image"), card("heading", "value", "line", "line", "short-line", "action"));
  } else {
    const product = variant === "product-grid";
    const size = Number.isFinite(count) ? Math.min(12, Math.max(1, Math.trunc(count))) : product ? 6 : 3;
    for (let index = 0; index < size; index++) {
      group.append(product ? card("image", "line", "short-line", "value") : card("short-line", "pill", "line", "short-line"));
    }
  }
  return group;
}

function stateIcon(className, drawing) {
  const icon = div(className);
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  for (const [name, value] of Object.entries({ width: "24", height: "24", viewBox: "0 0 24 24",
    "aria-hidden": "true", fill: "none", stroke: "currentColor", "stroke-width": "1.6",
    "stroke-linecap": "round", "stroke-linejoin": "round" })) svg.setAttribute(name, value);
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", drawing);
  svg.append(path);
  icon.append(svg);
  return icon;
}

export function createEmptyState({ title, description = "", actions = [], compact = false } = {}) {
  const state = div("empty-results empty-state" + (compact ? " is-compact" : ""));
  state.dataset.emptyState = "true";
  const heading = document.createElement("p");
  heading.className = "empty-state-title";
  heading.textContent = typeof title === "string" ? title.trim() : "";
  state.append(stateIcon("empty-state-icon", "M3 14l3-8h12l3 8v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4Zm0 0h5l2 2h4l2-2h5"), heading);
  const detail = typeof description === "string" ? description.trim() : "";
  if (detail) {
    const text = document.createElement("p");
    text.className = "empty-state-description";
    text.textContent = detail;
    state.append(text);
  }
  const controls = stateActions("empty-state-actions", actions);
  if (controls.childElementCount) state.append(controls);
  return state;
}

function stateActions(className, actions) {
  const controls = div(className);
  for (const { label, href, onClick, primary, className } of actions) {
    const text = typeof label === "string" ? label.trim() : "";
    if (!text) continue;
    const link = internalHref(href);
    if (href !== undefined && !link) continue;
    if (!link && typeof onClick !== "function") continue;
    const control = document.createElement(link ? "a" : "button");
    control.className = `button button-${primary ? "primary" : "outline"}${className ? " " + className : ""}`;
    control.textContent = text;
    if (link) control.href = link;
    else {
      control.type = "button";
      control.addEventListener("click", onClick);
    }
    controls.append(control);
  }
  return controls;
}

export function classifyError(error, { online = globalThis.navigator?.onLine } = {}) {
  const { status, code, cause } = error ?? {};
  if (status === 401 || code === "UNAUTHENTICATED") return "auth";
  if (status === 403 || code === "FORBIDDEN") return "forbidden";
  if (status === 404) return "not-found";
  if (online === false || (!status && (code === "NETWORK_ERROR" || cause instanceof TypeError))) return "offline";
  return "server";
}

const errorCopy = {
  auth: {
    badge: "401 · Yêu cầu đăng nhập",
    title: "Bạn chưa đăng nhập hoặc phiên đã hết hạn",
    description: "Vui lòng đăng nhập lại để tiếp tục thao tác tại trang này.",
    icon: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3",
  },
  forbidden: {
    badge: "403 · Không đủ quyền truy cập",
    title: "Tài khoản hiện tại không có quyền mở mục này",
    description: "Hãy kiểm tra vai trò của tài khoản đang đăng nhập.",
    icon: "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zM8 14l8-5",
  },
  "not-found": {
    badge: "404 · Không tìm thấy dữ liệu",
    title: "Nội dung bạn tìm không tồn tại hoặc đã bị ẩn",
    description: "Kiểm tra đường dẫn hoặc quay về trang trước để tiếp tục.",
    icon: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM16 8l-2 6-6 2 2-6z",
  },
  offline: {
    badge: "Mất kết nối mạng",
    title: "Không kết nối được với máy chủ",
    description: "Hãy kiểm tra đường truyền Internet rồi bấm Thử lại.",
    icon: "M2 2l20 20M3 9a15 15 0 0 1 3-2m4-1a15 15 0 0 1 11 3M6 13a9 9 0 0 1 4-2m7 2 1 1m-9 2a4 4 0 0 1 6 0m-3 4h.01",
  },
  server: {
    badge: "Đã xảy ra sự cố",
    title: "Hệ thống tạm thời chưa phản hồi",
    description: "Hãy thử lại sau ít phút.",
    icon: "M12 3 2 20h20L12 3zM12 9v5m0 3h.01",
  },
};

export function createErrorState({
  error, kind, title, description, requiredRole, returnTo, onSignIn, onRetry,
  retryLabel = "Thử lại", actions = [], compact = false, live = "polite",
} = {}) {
  const type = Object.hasOwn(errorCopy, kind) ? kind : classifyError(error);
  const copy = errorCopy[type];
  const state = div("error-state" + (compact ? " is-compact" : ""));
  state.dataset.errorState = "true";
  state.dataset.errorKind = type;
  state.setAttribute("role", live === "polite" ? "status" : "alert");

  const text = div("error-state-copy");
  const badge = document.createElement("span");
  badge.className = "error-state-badge";
  badge.textContent = type === "server" && Number.isInteger(error?.status) && error.status >= 500 && error.status < 600
    ? error.status + " · Lỗi máy chủ" : copy.badge;
  const heading = document.createElement("p");
  heading.className = "error-state-title";
  heading.textContent = title || copy.title;
  const detail = document.createElement("p");
  detail.className = "error-state-description";
  detail.textContent = [
    description ?? copy.description,
    type === "forbidden" && requiredRole && `Mục này dành cho ${requiredRole}.`,
  ].filter(Boolean).join(" ");
  text.append(badge, heading, detail);
  state.append(stateIcon("error-state-icon", copy.icon), text);

  const defaults = [];
  if (type === "auth") {
    defaults.push({ label: "Đăng nhập", primary: true,
      ...(typeof onSignIn === "function" ? { onClick: onSignIn } : { href: signInReturnUrl(returnTo) }) });
  }
  if ((type === "server" || type === "offline") && typeof onRetry === "function") {
    defaults.push({ label: retryLabel, primary: true, onClick: onRetry });
  }
  const controls = stateActions("error-state-actions", [...defaults, ...actions]);
  if (!controls.childElementCount && (type === "forbidden" || type === "not-found")) {
    state.append(stateActions("error-state-actions", [{ label: "Về trang chủ", href: sitePaths.home, primary: true }]));
  } else if (controls.childElementCount) state.append(controls);
  return state;
}
