export { confirmAction } from "./confirm-modal.js";
export { formatPrice } from "../data/formatters.js";

const paths = {
  bell: '<path d="M5 10a7 7 0 1 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7ZM10 20a2.5 2.5 0 0 0 4 0"/>',
  user: '<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  upRight: '<path d="M7 17 17 7M7 7h10v10"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  bag: '<path d="M5 8h14l1 12H4L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  pin: '<path d="M19 10c0 4-7 9-7 9s-7-5-7-9a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  plus: '<path d="M6 12h12m-6-6v12"/>',
  minus: '<path d="M6 12h12"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  thread: '<rect x="5" y="4" width="14" height="3" rx="1"/><rect x="5" y="17" width="14" height="3" rx="1"/><path d="M8 7v10m8-10v10M8 11l8-3M8 15l8-3"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  chart: '<path d="M4 19h16M7 16V9m5 7V5m5 11v-4"/>',
};

export function icon(name) {
  return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

// A disabled control keeps focus until the next frame, so a fast response still sees it as active.
export const focusLost = () => document.activeElement === document.body || document.activeElement?.disabled === true;

// Making the focused control (or its container) inert/disabled drops focus to <body>. Call this before going busy and
// the returned function once idle: it refocuses that control, or else the first fallback (e.g. the status line) that takes focus.
export function keepFocus(...fallbacks) {
  const before = document.activeElement;
  return options => {
    if (!focusLost() || before === document.body) return;
    for (const target of [before, ...fallbacks]) {
      if (!target?.isConnected) continue;
      // Only make plain text focusable; a fallback button must stay in the Tab order.
      if (target !== before && target.tabIndex < 0) target.tabIndex = -1;
      target.focus(target === before ? options : { preventScroll: true });
      if (!focusLost()) return;
    }
  };
}

export function asset(file) {
  return `/public/images/${file}`;
}
