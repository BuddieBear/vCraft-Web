const themeColors = { hero: "#111d29", light: "#fff9ef" };

export function resolveHeaderState({ isHome = false, scrollY = 0, threshold = 40 } = {}) {
  const scrolled = Number.isFinite(scrollY) && scrollY > threshold;
  return { surface: isHome && !scrolled ? "hero" : "light", scrolled };
}

export function mountStickyHeader(header, { isHome = false, threshold = 40 } = {}) {
  let frame;
  function sync() {
    const { surface, scrolled } = resolveHeaderState({ isHome, scrollY: window.scrollY, threshold });
    const scrolling = String(scrolled);
    if (header.dataset.surface !== surface) header.dataset.surface = surface;
    if (header.dataset.scrolled !== scrolling) header.dataset.scrolled = scrolling;
    const meta = globalThis.document?.querySelector?.('meta[name="theme-color"]');
    const themeColor = themeColors[surface];
    if (meta && themeColor && meta.content !== themeColor) meta.content = themeColor;
  }
  function onScroll() {
    frame ??= window.requestAnimationFrame(() => {
      frame = undefined;
      sync();
    });
  }
  function listen() {
    window.addEventListener("scroll", onScroll, { passive: true });
    sync();
  }
  window.addEventListener("pagehide", () => {
    window.removeEventListener("scroll", onScroll);
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
  });
  window.addEventListener("pageshow", listen);
  listen();
  return sync;
}
