import { icon } from "./ui.js";

export function mountMobileMenu(header, nav, toggle) {
  const desktop = window.matchMedia("(min-width: 931px)");
  const dialogObserver = new window.MutationObserver(() => {
    if (document.querySelector("dialog[open]")) close();
  });
  let open = false;

  function setOpen(expanded) {
    if (open === expanded) return;
    open = expanded;
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute("aria-label", expanded ? "Đóng menu" : "Mở menu");
    toggle.innerHTML = icon(expanded ? "close" : "menu");
    nav.classList.toggle("is-open", expanded);
    if (expanded) {
      document.body.dataset.menuOpen = "true";
      dialogObserver.observe(document.body, {
        subtree: true, childList: true, attributes: true, attributeFilter: ["open"],
      });
    } else {
      delete document.body.dataset.menuOpen;
      dialogObserver.disconnect();
    }
  }

  function close() {
    setOpen(false);
  }

  function closeOutside(event) {
    if (open && !header.contains(event.target)) close();
  }

  toggle.addEventListener("click", () => {
    if (open) close();
    else if (!desktop.matches && !document.querySelector("dialog[open]")) setOpen(true);
  });
  nav.addEventListener("click", event => {
    if (open && event.target.closest("a[href]")) close();
  });
  header.addEventListener("click", event => {
    if (open && event.target.closest('[aria-haspopup="dialog"], #search-button')) close();
  }, { capture: true });
  document.addEventListener("pointerdown", closeOutside);
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", event => {
    if (!open || event.defaultPrevented || event.isComposing || event.key !== "Escape") return;
    if (document.querySelector("dialog[open]")) return;
    close();
    toggle.focus({ preventScroll: true });
  });
  desktop.addEventListener("change", event => {
    if (event.matches) close();
  });
  window.addEventListener("pagehide", close);
}
