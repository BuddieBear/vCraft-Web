import { mediaUrl } from "../api/http.js";
import { applyResponsiveImage } from "../data/media-url.js";
import { saleUnitLabel } from "../data/display-labels.js";
import { productPagePath, quoteDraftPath, sitePaths } from "../site-paths.js";
import { referenceProductPrice } from "./reference-product-card.js";
import { formatPrice, icon } from "./ui.js";

export function wholesaleQuoteHref({ slug, reference = false, name, workshopName, artisanId } = {}) {
  if (slug) {
    const base = quoteDraftPath(slug, reference);
    if (!reference || !artisanId) return base;
    const params = new URLSearchParams({ xuong: artisanId });
    if (workshopName) params.set("xuongTen", workshopName);
    return `${base}&${params.toString()}`;
  }
  const params = new URLSearchParams();
  if (name) params.set("ten", name);
  if (workshopName) params.set("xuongTen", workshopName);
  if (artisanId) params.set("xuong", artisanId);
  const qs = params.toString();
  return qs ? `${sitePaths.wholesale}?${qs}` : sitePaths.wholesale;
}

function createThumb(src, alt, href) {
  const link = document.createElement("a");
  link.className = "workshop-product-media";
  link.href = href;
  link.setAttribute("aria-label", `Xem ${alt}`);
  if (src) {
    const img = document.createElement("img");
    applyResponsiveImage(img, src, "(max-width: 640px) 50vw, (max-width: 1120px) 33vw, 280px");
    img.alt = alt;
    img.width = 400;
    img.height = 300;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    link.append(img);
    return link;
  }
  link.classList.add("is-empty");
  link.innerHTML = icon("thread");
  return link;
}

export function renderWorkshopProductCard(entry, workshop = {}) {
  const card = document.createElement("article");
  card.className = "workshop-product-card";

  if (entry.kind === "known") {
    card.classList.add("is-known-line");
    const body = document.createElement("div");
    body.className = "workshop-product-body";

    const title = document.createElement("h3");
    title.className = "workshop-product-title";
    title.textContent = entry.name;

    const subtitle = document.createElement("p");
    subtitle.className = "workshop-product-price";
    subtitle.textContent = "Đặt dệt theo yêu cầu";

    body.append(title, subtitle);

    const actions = document.createElement("div");
    actions.className = "workshop-product-actions";
    const quoteBtn = document.createElement("a");
    quoteBtn.className = "button button-primary";
    quoteBtn.href = wholesaleQuoteHref({
      name: entry.name,
      workshopName: workshop.name,
      artisanId: workshop.artisanId,
    });
    quoteBtn.textContent = "Mua sỉ / Báo giá";
    actions.append(quoteBtn);

    card.append(body, actions);
    return card;
  }

  const isLive = entry.kind === "live";
  const product = entry.data;
  const detailHref = productPagePath(product.slug, !isLive);
  const imgSrc = mediaUrl(isLive ? product.mediaUrls?.[0] : product.image);

  const body = document.createElement("div");
  body.className = "workshop-product-body";

  if (!isLive && product.type) {
    const tag = document.createElement("span");
    tag.className = "product-tag";
    tag.textContent = product.type;
    body.append(tag);
  }

  const title = document.createElement("h3");
  title.className = "workshop-product-title";
  const titleLink = document.createElement("a");
  titleLink.href = detailHref;
  titleLink.textContent = product.name;
  title.append(titleLink);

  const price = document.createElement("p");
  price.className = "workshop-product-price";
  if (isLive) {
    price.textContent = product.pricingMode === "FIXED" && product.price != null
      ? formatPrice(product.price, saleUnitLabel(product.saleUnit))
      : "Liên hệ báo giá";
  } else {
    price.textContent = referenceProductPrice(product);
  }

  body.append(title, price);

  const actions = document.createElement("div");
  actions.className = "workshop-product-actions";

  const quoteHref = wholesaleQuoteHref({
    slug: product.slug,
    reference: !isLive,
    artisanId: workshop.artisanId,
    workshopName: workshop.name,
  });

  if (isLive && product.pricingMode === "FIXED") {
    const retailBtn = document.createElement("a");
    retailBtn.className = "button button-primary";
    retailBtn.href = detailHref;
    retailBtn.textContent = "Mua lẻ";

    const quoteBtn = document.createElement("a");
    quoteBtn.className = "button button-outline";
    quoteBtn.href = quoteHref;
    quoteBtn.textContent = "Mua sỉ";

    actions.append(retailBtn, quoteBtn);
  } else {
    const quoteBtn = document.createElement("a");
    quoteBtn.className = "button button-primary";
    quoteBtn.href = quoteHref;
    quoteBtn.textContent = "Mua sỉ / Báo giá";

    const detailBtn = document.createElement("a");
    detailBtn.className = "button button-outline";
    detailBtn.href = detailHref;
    detailBtn.textContent = "Xem chi tiết";

    actions.append(quoteBtn, detailBtn);
  }

  card.append(createThumb(imgSrc, product.name, detailHref), body, actions);
  return card;
}
