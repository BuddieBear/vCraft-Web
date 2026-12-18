const searchSelectors = [
  "#catalog-search", "#reference-search", "#admin-search, #admin-workshop-search",
  "#retail-search, #retail-order-search", "#news-search", "#faq-search, .faq-search",
  "[data-wholesale-search]", 'input[type="search"]',
];

export function isEditableTarget(target) {
  if (target?.isContentEditable || target?.closest?.("input, textarea, select")) return true;
  const mode = target?.closest?.("[contenteditable]")?.getAttribute("contenteditable")?.toLowerCase();
  return mode === "" || mode === "true" || mode === "plaintext-only";
}

export function shouldHandleGlobalShortcut(event, { hasOpenDialog = false } = {}) {
  return !event.defaultPrevented && !event.isComposing && !event.ctrlKey && !event.metaKey
    && !event.altKey && !hasOpenDialog && !isEditableTarget(event.target);
}

function visibleSearch() {
  for (const selector of searchSelectors) {
    for (const input of document.querySelectorAll(selector)) {
      if (!input.disabled && !input.matches(":disabled") && !input.hidden && !input.closest("[hidden], [inert]")
        && input.getClientRects().length && getComputedStyle(input).visibility === "visible") return input;
    }
  }
}

export function mountKeyboardShortcuts({ onSearch, onEscape } = {}) {
  let controller;
  function keydown(event) {
    if (event.defaultPrevented || event.isComposing || (event.key !== "/" && event.key !== "Escape")) return;
    const hasOpenDialog = Boolean(document.querySelector("dialog[open]"));
    if (event.key === "Escape") {
      if (!hasOpenDialog) onEscape?.();
      return;
    }
    if (!shouldHandleGlobalShortcut(event, { hasOpenDialog })) return;
    const search = visibleSearch();
    if (!search && !onSearch) return;
    event.preventDefault();
    if (search) {
      search.focus();
      if (search.value) search.select?.();
    } else {
      onSearch();
    }
  }
  function listen() {
    if (controller) return;
    controller = new AbortController();
    document.addEventListener("keydown", keydown, { signal: controller.signal });
  }
  window.addEventListener("pagehide", () => {
    controller?.abort();
    controller = undefined;
  });
  window.addEventListener("pageshow", listen);
  listen();
}
