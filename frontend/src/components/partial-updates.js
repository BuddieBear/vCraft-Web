const contextDetails = "details[data-context-key]";

export function captureDetails(root) {
  return new Map(Array.from(root.querySelectorAll(contextDetails), details => [details.dataset.contextKey, details.open]));
}

export function restoreDetails(root, state) {
  for (const details of root.querySelectorAll(contextDetails)) {
    const key = details.dataset.contextKey;
    if (state.has(key)) details.open = state.get(key);
  }
}

export function restoreScroll(savedScrollY) {
  if (window.scrollY !== savedScrollY) window.scrollTo({ top: savedScrollY, behavior: "instant" });
}

export function preserveScroll(update, savedScrollY = window.scrollY) {
  update();
  restoreScroll(savedScrollY);
}

export function refreshLists(lists, selection = "lists") {
  if (!lists?.size) return;
  const reloads = selection === "lists" ? [...lists.values()]
    : Array.isArray(selection) ? [...new Set(selection)].map(key => lists.get(key)).filter(Boolean) : [];
  if (reloads.length) return Promise.all(reloads.map(reload => reload()));
}

export async function readListPages(fetchPage, count) {
  if (count <= 1) return fetchPage(1);
  const pages = await Promise.all(Array.from({ length: count }, (_, index) => fetchPage(index + 1)));
  const rows = new Map();
  for (const { data } of pages) {
    for (const item of data) rows.set(item.id, item);
  }
  const first = pages[0];
  const last = pages.findLast(page => page.data.length) ?? first;
  return { ...first, data: [...rows.values()], pagination: last.pagination };
}
