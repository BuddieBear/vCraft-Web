export function isPointOutsideRect(rect, clientX, clientY) {
  return Number.isFinite(clientX) && Number.isFinite(clientY)
    && (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom);
}

export function bindDialogBackdrop(dialog, close, options) {
  let backdropDown = false;
  const hitsBackdrop = event => event.target === dialog
    && isPointOutsideRect(dialog.getBoundingClientRect(), event.clientX, event.clientY);
  const reset = () => { backdropDown = false; };
  dialog.addEventListener("pointerdown", event => {
    backdropDown = (event.button === undefined || event.button === 0)
      && event.isPrimary !== false && hitsBackdrop(event);
  }, options);
  dialog.addEventListener("pointercancel", reset, options);
  dialog.addEventListener("close", reset, options);
  dialog.addEventListener("click", event => {
    const closeDialog = backdropDown && hitsBackdrop(event);
    reset();
    if (closeDialog && dialog.open) close();
  }, options);
}

export function restoreDialogFocus(...candidates) {
  for (const element of candidates) {
    if (!element?.isConnected || element.disabled || element.hidden || element === document.body
      || element.closest?.("[hidden], [inert]")) continue;
    element.focus({ preventScroll: true });
    if (document.activeElement === element) return;
  }
}

export function enhanceDialog(dialog, { trigger = null, closeOnBackdrop = true, signal } = {}) {
  const options = signal ? { signal } : undefined;
  let lastOpener = null;
  function recordOpener(element) {
    const focused = typeof document !== "undefined" ? document.activeElement : null;
    lastOpener = typeof HTMLElement !== "undefined" && element instanceof HTMLElement ? element
      : typeof HTMLElement !== "undefined" && focused instanceof HTMLElement && focused !== document.body && !dialog.contains(focused) ? focused
      : trigger;
  }
  trigger?.addEventListener("click", () => {
    if (!dialog.open) recordOpener(trigger);
  }, options);
  if (closeOnBackdrop) bindDialogBackdrop(dialog, () => dialog.close(), options);
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const opener = lastOpener;
    lastOpener = null;
    if (typeof document !== "undefined" && !document.querySelector("dialog[open]")) restoreDialogFocus(opener, trigger);
  }, options);
  return { recordOpener };
}
