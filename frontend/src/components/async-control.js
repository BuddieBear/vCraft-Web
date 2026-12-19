export function createLatestRequest() {
  let controller;
  let token = 0;

  function isCurrent(requestToken) {
    return requestToken === token && Boolean(controller && !controller.signal.aborted);
  }

  return {
    next() {
      const previous = controller;
      controller = new AbortController();
      const { signal } = controller;
      const requestToken = ++token;
      previous?.abort();
      return { signal, token: requestToken, isCurrent: () => isCurrent(requestToken) };
    },
    abort() {
      const previous = controller;
      controller = undefined;
      token++;
      previous?.abort();
    },
    isCurrent,
  };
}

export function bindDebouncedSearch(input, { delay = 250, onImmediate, onSearch, shouldIgnore }) {
  let timer;
  let composing = false;
  let disposed = false;

  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }

  function flush() {
    if (timer === undefined) return;
    cancel();
    if (!disposed && !composing && !shouldIgnore?.()) onSearch();
  }

  function schedule() {
    cancel();
    if (shouldIgnore?.()) return;
    onImmediate?.();
    timer = setTimeout(flush, delay);
  }

  function startComposition() {
    if (disposed) return;
    composing = true;
    cancel();
    if (!shouldIgnore?.()) onImmediate?.();
  }

  function endComposition() {
    if (disposed) return;
    composing = false;
    schedule();
  }

  function onInput(event) {
    if (!composing && !event.isComposing) schedule();
  }

  input.addEventListener("compositionstart", startComposition);
  input.addEventListener("compositionend", endComposition);
  input.addEventListener("input", onInput);

  return {
    cancel,
    flush,
    dispose() {
      disposed = true;
      cancel();
      input.removeEventListener("compositionstart", startComposition);
      input.removeEventListener("compositionend", endComposition);
      input.removeEventListener("input", onInput);
    },
  };
}

// Abort work while leaving the page. A page restored from the back/forward
// cache keeps its DOM and listeners, so callers can resume with a fresh request.
export function bindPageLifecycle(pause, resume) {
  function onHide(event) {
    pause(event.persisted);
    if (!event.persisted) dispose();
  }
  function dispose() {
    window.removeEventListener("pagehide", onHide);
    if (resume) window.removeEventListener("pageshow", onShow);
  }
  function onShow(event) {
    if (event.persisted) resume();
  }
  window.addEventListener("pagehide", onHide);
  if (resume) window.addEventListener("pageshow", onShow);
  return dispose;
}
