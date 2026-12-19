const tones = {
  success: { duration: 3500, glyph: "m5 10 3 3 7-7" },
  info: { duration: 4000, glyph: "M10 8.5v5m0-7h.01", circle: true },
  warning: { duration: 4500, glyph: "M10 2.5 18 17H2L10 2.5z M10 8v3m0 2.5h.01" },
  error: { duration: 5000, glyph: "M10 6v5m0 3h.01", circle: true },
};
const svgNamespace = "http://www.w3.org/2000/svg";

function toastIcon({ glyph, circle }) {
  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  if (circle) {
    const outline = document.createElementNS(svgNamespace, "circle");
    outline.setAttribute("cx", "10");
    outline.setAttribute("cy", "10");
    outline.setAttribute("r", "7.5");
    svg.append(outline);
  }
  const path = document.createElementNS(svgNamespace, "path");
  path.setAttribute("d", glyph);
  svg.append(path);
  return svg;
}

export function createToastStack(container, { maxVisible = 3 } = {}) {
  const home = container.parentNode;
  const limit = Number.isInteger(maxVisible) && maxVisible > 0 ? maxVisible : 3;
  const dialogSelector = globalThis.CSS?.supports?.("selector(dialog:modal)") ? "dialog:modal" : "dialog[open]";
  const active = new Map();
  let nextId = 0;

  function currentHost() {
    return document.activeElement?.closest?.(dialogSelector)
      || Array.from(document.querySelectorAll?.(dialogSelector) || []).at(-1) || home;
  }

  function hidePopover() {
    if (typeof container.hidePopover !== "function") return;
    try {
      if (container.matches?.(":popover-open")) container.hidePopover();
    } catch { /* Keep the stack in the document when popovers are unavailable. */ }
  }

  function placeStack() {
    const focused = container.contains(document.activeElement) ? document.activeElement : null;
    // The active modal makes its siblings inert even when they have their own popover.
    const host = currentHost();
    hidePopover();
    if (host && container.parentNode !== host) host.append(container);
    if (typeof container.showPopover === "function") {
      try { container.showPopover(); }
      catch { /* Fixed positioning is the fallback. */ }
    }
    if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  }

  const dialogObserver = typeof MutationObserver === "function" && document.body
    ? new MutationObserver(changes => {
        if (active.size && (!container.isConnected || changes.some(change => change.type === "attributes" && change.target.localName === "dialog"))) {
          if (!container.isConnected || currentHost() !== container.parentNode) placeStack();
        }
      })
    : null;

  function stopTimer(entry) {
    clearTimeout(entry.timer);
    entry.timer = undefined;
  }

  function syncTimer(entry) {
    if (!active.has(entry.id)) return;
    if (entry.hovered || entry.focused) {
      if (entry.timer !== undefined) {
        entry.remainingMs = Math.max(400, entry.remainingMs - (Date.now() - entry.startedAt));
        stopTimer(entry);
      }
    } else if (entry.timer === undefined) {
      entry.startedAt = Date.now();
      entry.timer = setTimeout(() => dismiss(entry.id), entry.remainingMs);
    }
  }

  function dismiss(id) {
    const entry = active.get(id);
    if (!entry) return false;
    const restoreFocus = entry.item.contains(document.activeElement) && entry.returnFocus;
    active.delete(id);
    stopTimer(entry);
    entry.item.remove();
    if (!active.size) {
      dialogObserver?.disconnect();
      hidePopover();
      if (home && container.parentNode !== home) home.append(container);
    }
    if (restoreFocus?.isConnected && !restoreFocus.disabled) restoreFocus.focus({ preventScroll: true });
    return true;
  }

  function notify(message, options = {}) {
    const text = typeof message === "string" ? message.trim() : "";
    if (!text) return null;
    const requestedType = typeof options === "string" ? options : options?.type;
    const type = Object.hasOwn(tones, requestedType) ? requestedType : "info";
    const duration = options?.duration;
    const remainingMs = Number.isFinite(duration) && duration > 0
      ? Math.min(15000, Math.max(1000, duration)) : tones[type].duration;

    const matching = [...active.values()].find(entry => entry.type === type && entry.text === text);
    if (matching) {
      const focused = matching.item.contains(document.activeElement) ? document.activeElement : null;
      stopTimer(matching);
      matching.remainingMs = remainingMs;
      active.delete(matching.id);
      active.set(matching.id, matching);
      if (container.lastElementChild !== matching.item) container.append(matching.item);
      placeStack();
      if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
      syncTimer(matching);
      return matching.id;
    }

    if (active.size >= limit) {
      const oldestNormal = [...active.values()].find(entry => entry.type === "info" || entry.type === "success");
      dismiss(oldestNormal?.id ?? active.keys().next().value);
    }
    const id = ++nextId;
    const item = document.createElement("div");
    item.className = "toast-item";
    item.dataset.tone = type;
    item.setAttribute("role", type === "error" ? "alert" : "status");
    item.setAttribute("aria-live", type === "error" ? "assertive" : "polite");
    item.setAttribute("aria-atomic", "true");
    const icon = document.createElement("span");
    icon.className = "toast-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.append(toastIcon(tones[type]));
    const paragraph = document.createElement("p");
    paragraph.className = "toast-message";
    paragraph.textContent = text;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Đóng thông báo");
    close.append(toastIcon({ glyph: "m5 5 10 10M15 5 5 15" }));
    item.append(icon, paragraph, close);
    const entry = { id, item, type, text, remainingMs, hovered: false, focused: false };

    close.addEventListener("click", event => {
      event.stopPropagation();
      dismiss(id);
    });
    item.addEventListener("pointerdown", event => {
      event.stopPropagation();
    });
    item.addEventListener("pointerenter", event => {
      if (event.pointerType === "touch") return;
      entry.hovered = true;
      syncTimer(entry);
    });
    item.addEventListener("pointerleave", event => {
      if (event.pointerType === "touch") return;
      entry.hovered = false;
      entry.focused = item.contains(document.activeElement);
      syncTimer(entry);
    });
    item.addEventListener("focusin", event => {
      entry.focused = true;
      if (event.relatedTarget && !item.contains(event.relatedTarget)) entry.returnFocus = event.relatedTarget;
      syncTimer(entry);
    });
    item.addEventListener("focusout", event => {
      entry.focused = item.contains(event.relatedTarget);
      syncTimer(entry);
    });

    const first = active.size === 0;
    active.set(id, entry);
    container.append(item);
    placeStack();
    if (first) dialogObserver?.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    syncTimer(entry);
    return id;
  }

  for (const type of Object.keys(tones)) notify[type] = (message, duration) => notify(message, { type, duration });
  notify.dismiss = dismiss;
  notify.clear = () => { for (const id of [...active.keys()]) dismiss(id); };
  window.addEventListener("pagehide", notify.clear);
  return notify;
}
