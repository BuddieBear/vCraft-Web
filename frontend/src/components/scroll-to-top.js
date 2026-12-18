const svgNamespace = "http://www.w3.org/2000/svg";

export function shouldShowScrollTop(scrollY, threshold = 400) {
  return Number.isFinite(scrollY) && scrollY > threshold;
}

export function mountScrollToTop({ threshold = 400 } = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "scroll-top-button";
  button.setAttribute("aria-label", "Về đầu trang");
  button.hidden = true;

  const icon = document.createElementNS(svgNamespace, "svg");
  icon.setAttribute("width", "20");
  icon.setAttribute("height", "20");
  icon.setAttribute("viewBox", "0 0 20 20");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("fill", "none");
  icon.setAttribute("stroke", "currentColor");
  icon.setAttribute("stroke-width", "1.8");
  icon.setAttribute("stroke-linecap", "round");
  icon.setAttribute("stroke-linejoin", "round");
  const arrow = document.createElementNS(svgNamespace, "path");
  arrow.setAttribute("d", "M10 16V4m-5 5 5-5 5 5");
  icon.append(arrow);
  button.append(icon);
  document.body.append(button);

  let frame;
  function syncVisibility() {
    frame = undefined;
    button.hidden = !shouldShowScrollTop(window.scrollY, threshold);
  }
  function scheduleVisibility() {
    frame ??= window.requestAnimationFrame(syncVisibility);
  }
  function listen() {
    window.addEventListener("scroll", scheduleVisibility, { passive: true });
    scheduleVisibility();
  }
  window.addEventListener("pagehide", () => {
    window.removeEventListener("scroll", scheduleVisibility);
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
  });
  window.addEventListener("pageshow", listen);
  button.addEventListener("click", event => {
    if (event.detail === 0 || document.activeElement === button) {
      const main = document.getElementById("main-content");
      if (main) {
        main.tabIndex = -1;
        main.focus({ preventScroll: true });
      }
    }
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  });
  syncVisibility();
  listen();
}
