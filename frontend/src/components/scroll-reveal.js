export function shouldAnimateReveal({ hasObserver = false, reducedMotion = false } = {}) {
  return Boolean(hasObserver && !reducedMotion);
}

export function mountScrollReveal(root, selector = "[data-reveal]") {
  const targets = Array.from(root.querySelectorAll(selector));
  if (!targets.length) return () => {};

  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const animate = shouldAnimateReveal({
    hasObserver: typeof window.IntersectionObserver === "function",
    reducedMotion: motion?.matches,
  });
  const pending = new Set(animate
    ? targets.filter(target => !target.hidden && target.getBoundingClientRect().top >= window.innerHeight)
    : []);

  for (const target of targets) target.dataset.reveal = pending.has(target) ? "pending" : "visible";
  if (!pending.size) return () => {};

  const observer = new window.IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) reveal(entry.target);
    }
  });
  for (const target of pending) observer.observe(target);
  motion?.addEventListener?.("change", onMotionChange);
  window.addEventListener("pagehide", cleanup, { once: true });
  root.addEventListener("focusin", onFocus);
  return cleanup;

  function reveal(target) {
    if (!pending.delete(target)) return;
    target.dataset.reveal = "visible";
    observer.unobserve(target);
    if (!pending.size) cleanup();
  }

  function onFocus(event) {
    const target = [...pending].find(section => section.contains(event.target));
    if (target) reveal(target);
  }

  function onMotionChange() {
    if (motion.matches) cleanup();
  }

  function cleanup() {
    for (const target of pending) target.dataset.reveal = "visible";
    pending.clear();
    observer.disconnect();
    motion?.removeEventListener?.("change", onMotionChange);
    window.removeEventListener("pagehide", cleanup);
    root.removeEventListener("focusin", onFocus);
  }
}
