export const sitePaths = Object.freeze({
  home: "/",
  about: "/gioi-thieu",
  journal: "/nhat-ky-lo",
  artisans: "/ho-so-xuong",
  catalog: "/danh-muc",
  wholesale: "/dat-si",
  bidding: "/dau-thau",
  workshop: "/xuong-cua-toi",
  myOrders: "/don-hang-cua-toi",
  paymentResult: "/thanh-toan",
  retailOrders: "/don-ban-le",
  map: "/ban-do",
  news: "/tin-tuc",
  notifications: "/thong-bao",
  administration: "/quan-ly-xuong",
  dashboard: "/quan-tri",
  adminSystem: "/quan-tri-he-thong",
});

export const signInPath = "/dang-nhap";
export const homeMapId = "ban-do-lang-nghe";
export const homeFaqId = "cau-hoi-thuong-gap";
export const homeContactId = "lien-he-bql";
export const productPageRoots = Object.freeze({ retail: "/san-pham", reference: "/mau-lua" });
export const quotePageRoot = sitePaths.wholesale + "/yeu-cau";
export const quoteJournalRoot = sitePaths.journal + "/don-si";
export const batchTraceRoot = "/trace/batch";
export const privateBatchTraceRoot = "/trace/private";
export const referenceWorkshopRoot = sitePaths.artisans + "/co-so";

export function internalHref(value) {
  if (typeof value !== "string" || /[\\\x00-\x1f\x7f]/.test(value)) return undefined;
  const href = value.trim();
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (!/^https?:\/\//i.test(href)) return undefined;
  try {
    const url = new URL(href);
    if (url.origin === globalThis.location?.origin && !url.username && !url.password) return url.href;
  } catch { /* Invalid URLs are omitted. */ }
}

export function signInDestination(params) {
  return params.get("returnTo") ?? params.get("next");
}

export function signInReturnUrl(target) {
  const location = globalThis.location;
  const currentPath = location && location.pathname + location.search + location.hash;
  const href = internalHref(target === undefined ? currentPath : target);
  if (!href) return signInPath;
  try {
    const url = new URL(href, location?.origin ?? "https://vcraft.invalid");
    const path = decodeURIComponent(url.pathname).toLowerCase().replace(/\/+$/, "");
    if (path.startsWith("//") || path === signInPath || path === "/login.html") return signInPath;
    return signInPath + "?" + new URLSearchParams({ returnTo: url.pathname + url.search + url.hash });
  } catch {
    return signInPath;
  }
}

export function referenceWorkshopPath(slug) {
  return referenceWorkshopRoot + "/" + encodeURIComponent(slug);
}

export function verifiedWorkshopPath(id) {
  const value = id == null ? "" : String(id).trim();
  return value ? sitePaths.artisans + "/" + encodeURIComponent(value) : sitePaths.artisans;
}

export function quotePagePath(id) {
  return quotePageRoot + "/" + encodeURIComponent(id);
}

export function quoteJournalPath(id) {
  return quoteJournalRoot + "/" + encodeURIComponent(id);
}

export function batchTracePath(code) { return batchTraceRoot + "/" + encodeURIComponent(code); }

export function privateBatchTracePath(code) {
  return privateBatchTraceRoot + "/" + encodeURIComponent(code);
}

export function biddingPagePath(id) {
  return sitePaths.bidding + "/" + encodeURIComponent(id);
}

export function quoteDraftPath(slug, reference) {
  return sitePaths.wholesale + "?" + new URLSearchParams({ [reference ? "mau" : "san-pham"]: slug });
}

export function newsArticlePath(slug) {
  return sitePaths.news + "/" + encodeURIComponent(slug);
}

export function paymentResultPath(orderId) {
  if (!orderId) return sitePaths.paymentResult;
  return sitePaths.paymentResult + "?" + new URLSearchParams({ don: String(orderId) });
}

export function pageSegment(path, root) {
  if (!path.startsWith(root + "/")) return null;
  const segment = path.slice(root.length + 1);
  if (!segment || segment.includes("/")) return null;
  try { return decodeURIComponent(segment); } catch { return null; }
}

export function productPagePath(slug, reference = false) {
  return (reference ? productPageRoots.reference : productPageRoots.retail) + "/" + encodeURIComponent(slug);
}

export function matchProductPage(path) {
  const [root, segment, ...rest] = path.slice(1).split("/");
  let slug;
  try { slug = segment && decodeURIComponent(segment); } catch { return null; }
  if (rest.length || !slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  if ("/" + root === productPageRoots.retail) return { slug, reference: false };
  if ("/" + root === productPageRoots.reference) return { slug, reference: true };
  return null;
}

export function productTraceSegment(slug, reference = false) {
  return `${reference ? "reference/" : ""}${encodeURIComponent(slug)}`;
}
