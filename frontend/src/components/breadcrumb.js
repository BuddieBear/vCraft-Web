function breadcrumbHref(value) {
  if (typeof value !== "string") return undefined;
  const href = value.trim();
  if (/[\\\x00-\x1f\x7f]/.test(href)) return undefined;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (!/^https?:\/\//i.test(href)) return undefined;
  try {
    const url = new URL(href);
    if (url.origin === globalThis.location?.origin && !url.username && !url.password) return url.href;
  } catch { /* An invalid URL becomes a plain breadcrumb label. */ }
}

export function normalizeBreadcrumbItems(items) {
  const normalized = items.flatMap(item => {
    const label = typeof item?.label === "string" ? item.label.trim() : "";
    if (!label) return [];
    const href = breadcrumbHref(item.href);
    return [href ? { label, href } : { label }];
  });
  if (normalized.length) delete normalized.at(-1).href;
  return normalized;
}

export function createBreadcrumb(items) {
  const element = document.createElement("nav");
  element.className = "breadcrumb";
  element.setAttribute("aria-label", "Đường dẫn trang");
  const list = document.createElement("ol");
  list.className = "breadcrumb-list";
  element.append(list);
  let current;

  function update(nextItems) {
    const items = normalizeBreadcrumbItems(nextItems);
    current = undefined;
    list.replaceChildren(...items.map(({ label, href }, index) => {
      const item = document.createElement("li");
      if (index === items.length - 1) {
        item.className = "breadcrumb-current";
        item.setAttribute("aria-current", "page");
        current = item;
      }
      if (href) {
        const link = document.createElement("a");
        link.className = "breadcrumb-link";
        link.href = href;
        link.textContent = label;
        item.append(link);
      } else {
        item.textContent = label;
      }
      return item;
    }));
    element.hidden = !items.length;
  }

  function setCurrent(label) {
    if (current && typeof label === "string" && label.trim()) current.textContent = label.trim();
  }

  update(items);
  return { element, update, setCurrent };
}
