import { internalHref } from "../site-paths.js";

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

function emptyIcon() {
  const icon = div("empty-state-icon");
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  for (const [name, value] of Object.entries({ width: "24", height: "24", viewBox: "0 0 24 24",
    "aria-hidden": "true", fill: "none", stroke: "currentColor", "stroke-width": "1.6",
    "stroke-linecap": "round", "stroke-linejoin": "round" })) svg.setAttribute(name, value);
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", "M3 14l3-8h12l3 8v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4Zm0 0h5l2 2h4l2-2h5");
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
  state.append(emptyIcon(), heading);
  const detail = typeof description === "string" ? description.trim() : "";
  if (detail) {
    const text = document.createElement("p");
    text.className = "empty-state-description";
    text.textContent = detail;
    state.append(text);
  }
  const controls = div("empty-state-actions");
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
  if (controls.childElementCount) state.append(controls);
  return state;
}
