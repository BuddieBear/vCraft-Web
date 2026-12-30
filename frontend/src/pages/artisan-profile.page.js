import { mountReferenceShowroom, setWorkshopLogo, workshopLogoExtensions } from "./workshop-reference.page.js";
import { mediaUrl, request } from "../api/http.js";
import { applyResponsiveImage } from "../data/media-url.js";
import { referenceWorkshopPath, sitePaths, verifiedWorkshopPath } from "../site-paths.js";
import { mountPublicReviews } from "../components/public-reviews.js";
import { createBreadcrumb } from "../components/breadcrumb.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { workshopCover } from "../components/workshop-cover.js";
import { renderWorkshopProductCard, wholesaleQuoteHref } from "../components/workshop-product-card.js";
import { icon } from "../components/ui.js";
import { foldVietnamese } from "../data/formatters.js";
import { loadRegisteredWorkshops } from "../data/storefront-workshops.js";

function mergeUnifiedWorkshops(storefrontList = [], referenceList = []) {
  const merged = [];
  const usedRefs = new Set();

  for (const db of storefrontList) {
    // Linked only by the explicit verifiedAccountId, never by a similar name.
    const matchIndex = referenceList.findIndex((ref, idx) => !usedRefs.has(idx) && ref.verifiedAccountId === db.id);
    const ref = matchIndex >= 0 ? referenceList[matchIndex] : null;
    if (matchIndex >= 0) usedRefs.add(matchIndex);
    merged.push({
      key: `db-${db.id}`,
      name: db.workshopName,
      subtitle: db.address || ref?.description || "",
      artisanId: db.id,
      referenceSlug: ref?.slug || null,
      coverImageUrl: db.coverImageUrl || null,
      productCount: ref?.productCount || 0,
      hasLiveAccount: true,
      db,
      ref,
    });
  }

  for (let i = 0; i < referenceList.length; i += 1) {
    if (usedRefs.has(i)) continue;
    const ref = referenceList[i];
    merged.push({
      key: `ref-${ref.slug}`,
      name: ref.name,
      subtitle: ref.location?.address || ref.description || "",
      artisanId: null,
      referenceSlug: ref.slug,
      coverImageUrl: null,
      productCount: ref.productCount || 0,
      hasLiveAccount: false,
      db: null,
      ref,
    });
  }

  return merged.sort((a, b) => {
    const rankA = a.hasLiveAccount ? 0 : (a.productCount > 0 ? 1 : 2);
    const rankB = b.hasLiveAccount ? 0 : (b.productCount > 0 ? 1 : 2);
    if (rankA !== rankB) return rankA - rankB;
    if (rankA === 1 && b.productCount !== a.productCount) return b.productCount - a.productCount;
    return a.name.localeCompare(b.name, "vi");
  });
}

function buildWorkshopCoverFrame(workshop) {
  const frame = document.createElement("div");
  frame.className = "workshop-directory-media";
  if (workshop.referenceSlug && workshopLogoExtensions.has(workshop.referenceSlug)) {
    const img = document.createElement("img");
    img.className = "is-workshop-logo";
    img.alt = workshop.name;
    img.width = 480;
    img.height = 278;
    img.loading = "lazy";
    img.decoding = "async";
    setWorkshopLogo(img, workshop.referenceSlug);
    frame.append(img);
    return frame;
  }
  const cover = workshopCover(workshop.db || { workshopName: workshop.name, coverImageUrl: workshop.coverImageUrl });
  frame.append(cover);
  return frame;
}
import { visitorText } from "../data/visitor-status.js";

export function renderArtisans(container, referenceSlug, routeWorkshopId) {
  if (referenceSlug) return mountReferenceShowroom(container, referenceSlug);
  const workshopId = routeWorkshopId || new URLSearchParams(location.search).get("xuong");
  if (workshopId) {
    const requests = createLatestRequest();
    let pending = false;
    function load() {
      const current = requests.next();
      pending = true;
      return renderWorkshop(container, workshopId, current, load).finally(() => {
        if (current.isCurrent()) pending = false;
      });
    }
    bindPageLifecycle(() => requests.abort(), () => { if (pending) load(); });
    return load();
  }

  container.innerHTML = `
    <div class="village-intro artisans-intro">
      <p class="eyebrow"><span></span>Người giữ nghề</p>
      <h1 id="artisans-title" class="page-title">Các xưởng lụa Nha Xá</h1>
      <p class="workshop-directory-note">Chọn một xưởng để xem giới thiệu và toàn bộ mặt hàng mua lẻ hoặc đặt sỉ theo báo giá.</p>
      <a class="text-link" href="${sitePaths.map}">Bản đồ làng nghề</a>
    </div>
    <p class="reference-status" role="status">Đang tải danh sách xưởng…</p>
    <div class="workshop-directory-container"></div>`;

  const statusEl = container.querySelector("[role=status]");
  const gridContainer = container.querySelector(".workshop-directory-container");
  const requests = createLatestRequest();

  function renderDirectory(workshops) {
    if (!workshops.length) {
      gridContainer.replaceChildren(createEmptyState({
        title: "Chưa có xưởng lụa nào",
        description: "Bạn có thể xem thêm trên bản đồ làng nghề.",
        actions: [{ label: "Mở bản đồ làng nghề", href: sitePaths.map, primary: true }],
      }));
      return;
    }

    const grid = document.createElement("div");
    grid.className = "workshop-directory-grid";

    for (const workshop of workshops) {
      const card = document.createElement("article");
      card.className = "workshop-directory-card";

      const link = document.createElement("a");
      link.className = "workshop-card-link";
      link.href = workshop.artisanId
        ? verifiedWorkshopPath(workshop.artisanId)
        : referenceWorkshopPath(workshop.referenceSlug);

      const body = document.createElement("div");
      body.className = "workshop-directory-body";

      const title = document.createElement("h2");
      title.textContent = workshop.name;
      body.append(title);

      if (workshop.subtitle) {
        const sub = document.createElement("p");
        sub.textContent = workshop.subtitle;
        body.append(sub);
      }

      const badge = document.createElement("span");
      badge.className = "workshop-scope-badge" + (workshop.hasLiveAccount ? " is-verified" : "");
      badge.textContent = workshop.hasLiveAccount ? "Xưởng đã xác minh trên vCraft" : "Cơ sở tham khảo, chưa xác minh tài khoản";
      const visitors = document.createElement("p");
      visitors.textContent = visitorText(workshop.db || workshop.ref);
      body.append(badge, visitors);

      const action = document.createElement("span");
      action.className = "workshop-directory-cta";
      action.textContent = "Xem giới thiệu & mặt hàng";
      action.insertAdjacentHTML("beforeend", icon("arrow"));

      link.append(buildWorkshopCoverFrame(workshop), body, action);
      card.append(link);
      grid.append(card);
    }

    gridContainer.replaceChildren(grid);
  }

  async function loadDirectory() {
    const { signal, isCurrent } = requests.next();
    statusEl.textContent = "Đang tải danh sách xưởng…";
    gridContainer.replaceChildren(createSkeleton("card-list", { count: 6 }));
    // Verified workshops never wait on the reference list, and a failed reference list does not hide them.
    const references = request("/artisans/reference", { signal }).then(res => res.data, () => null);
    try {
      const registered = await loadRegisteredWorkshops(signal);
      if (!isCurrent()) return;
      if (registered.length) {
        renderDirectory(mergeUnifiedWorkshops(registered));
        statusEl.textContent = "";
      }
      const listed = await references;
      if (!isCurrent()) return;
      renderDirectory(mergeUnifiedWorkshops(registered, listed ?? []));
      statusEl.textContent = listed ? "" : "Chưa tải được danh sách cơ sở tham khảo. Tải lại trang để thử lại.";
    } catch (error) {
      if (!isCurrent()) return;
      statusEl.textContent = "";
      gridContainer.replaceChildren(createErrorState({ error, onRetry: loadDirectory }));
    }
  }

  bindPageLifecycle(() => requests.abort(), loadDirectory);
  loadDirectory();
}

async function renderWorkshop(container, id, { signal, isCurrent }, retry) {
  container.innerHTML = `
    <h1 id="artisans-title" class="page-title">Hồ sơ xưởng</h1>
    <p class="reference-status" role="status">Đang tải hồ sơ…</p>
    <article class="trade-card workshop-showroom" hidden>
      <div data-workshop-cover></div>
      <p class="workshop-address"></p>
      <p class="workshop-hours"></p>
      <p class="workshop-title"></p>
      <p class="workshop-experience" hidden></p>
      <p class="workshop-story"></p>
      <div class="workshop-pictures"></div>
      <section class="workshop-certificates" hidden><h2>Chứng nhận chất lượng</h2><ul></ul></section>
      <div class="trade-toolbar">
        <a class="button button-primary" data-quote-link>Đặt sỉ / Yêu cầu báo giá xưởng này</a>
        <a class="button button-outline" data-products-link>Xem trong danh mục</a>
      </div>
    </article>
    <section class="workshop-products-section" hidden aria-labelledby="workshop-products-heading">
      <div class="workshop-products-head">
        <h2 id="workshop-products-heading">Mặt hàng của xưởng</h2>
        <p>Chọn mua lẻ hoặc bấm mua sỉ để chuyển sang biểu mẫu đặt sỉ đã điền sẵn mặt hàng.</p>
      </div>
      <div class="workshop-products-grid" data-workshop-products></div>
    </section>`;
  const breadcrumb = createBreadcrumb([
    { label: "Trang chủ", href: sitePaths.home },
    { label: "Hồ sơ xưởng", href: sitePaths.artisans },
    { label: "Hồ sơ xưởng" },
  ]);
  container.prepend(breadcrumb.element);
  const status = container.querySelector("[role=status]");
  try {
    const [{ data: workshop }, liveProductsRes, refListRes] = await Promise.all([
      request("/artisans/" + encodeURIComponent(id) + "?storefront=true", { signal }),
      request(`/products?artisanId=${encodeURIComponent(id)}&storefront=true&limit=24`, { signal }).catch(() => ({ data: [] })),
      request("/artisans/reference", { signal }).catch(() => ({ data: [] })),
    ]);
    if (!isCurrent()) return;

    const refList = Array.isArray(refListRes?.data) ? refListRes.data : [];
    const matchedRef = refList.find(ref => ref.verifiedAccountId === workshop.id);
    const refDetailRes = matchedRef
      ? await request(`/artisans/reference/${encodeURIComponent(matchedRef.slug)}`, { signal }).catch(() => null)
      : null;
    if (!isCurrent()) return;

    breadcrumb.setCurrent(workshop.workshopName);
    container.querySelector("h1").textContent = workshop.workshopName;
    document.title = workshop.workshopName + " · vCraft";
    const article = container.querySelector("article");
    article.querySelector("[data-workshop-cover]").replaceChildren(workshopCover(workshop));
    article.querySelector(".workshop-address").textContent = workshop.address;
    article.querySelector(".workshop-hours").textContent = visitorText(workshop);
    article.querySelector(".workshop-title").textContent = workshop.artisanTitle || "";
    if (workshop.experienceYears != null) {
      const experience = article.querySelector(".workshop-experience");
      experience.textContent = workshop.experienceYears + " năm kinh nghiệm";
      experience.hidden = false;
    }
    article.querySelector(".workshop-story").textContent = workshop.familyHistory || "";
    for (const [index, photo] of workshop.galleryImages.entries()) {
      const src = mediaUrl(photo);
      if (!src) continue;
      const image = document.createElement("img");
      image.width = 126;
      image.height = 95;
      image.alt = `Ảnh xưởng ${index + 1}`;
      image.loading = "lazy";
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      applyResponsiveImage(image, src, "160px");
      article.querySelector(".workshop-pictures").append(image);
    }
    const certificates = article.querySelector(".workshop-certificates");
    for (const documentInfo of workshop.certificates) {
      const item = document.createElement("li");
      item.textContent = `${documentInfo.title} · ${documentInfo.issuingAuthority} · ${documentInfo.issuedYear}`;
      const url = mediaUrl(documentInfo.certificateImageUrl);
      if (url) {
        const link = document.createElement("a");
        link.className = "text-link";
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Xem ảnh chứng nhận";
        item.append(" ", link);
      }
      certificates.querySelector("ul").append(item);
    }
    certificates.hidden = !workshop.certificates.length;
    article.querySelector("[data-products-link]").href = sitePaths.catalog + "?" + new URLSearchParams({ mua: "1", xuong: workshop.id });
    article.querySelector("[data-quote-link]").href = wholesaleQuoteHref({
      workshopName: workshop.workshopName,
      artisanId: workshop.id,
    });
    article.hidden = false;

    const liveProducts = Array.isArray(liveProductsRes?.data) ? liveProductsRes.data : [];
    const refProducts = Array.isArray(refDetailRes?.data?.products) ? refDetailRes.data.products : [];
    const entries = [];
    const seen = new Set();
    for (const product of liveProducts) {
      const folded = foldVietnamese(product.name);
      if (folded) seen.add(folded);
      entries.push({ kind: "live", data: product });
    }
    for (const product of refProducts) {
      const folded = foldVietnamese(product.name);
      if (folded && seen.has(folded)) continue;
      if (folded) seen.add(folded);
      entries.push({ kind: "reference", data: product });
    }

    const productsSection = container.querySelector(".workshop-products-section");
    const productsGrid = productsSection.querySelector("[data-workshop-products]");
    const workshopMeta = { id: workshop.id, artisanId: workshop.id, name: workshop.workshopName };
    if (entries.length) {
      productsGrid.replaceChildren(...entries.map(entry => renderWorkshopProductCard(entry, workshopMeta)));
    } else {
      productsGrid.replaceChildren(createEmptyState({
        title: "Xưởng chưa đăng mặt hàng cụ thể",
        description: "Bạn có thể gửi yêu cầu báo giá riêng cho xưởng này.",
        actions: [{
          label: "Yêu cầu báo giá xưởng này",
          href: wholesaleQuoteHref({ workshopName: workshop.workshopName, artisanId: workshop.id }),
          primary: true,
        }],
      }));
    }
    // The profile loads one page of products; the catalogue's workshop filter has the rest.
    if (liveProductsRes.pagination?.hasNext) {
      const more = document.createElement("a");
      more.className = "button button-outline";
      more.href = article.querySelector("[data-products-link]").href;
      more.textContent = "Xem tất cả mặt hàng của xưởng";
      productsSection.append(more);
    }
    productsSection.hidden = false;

    status.textContent = "";
    mountPublicReviews(container, { workshopId: workshop.id });
  } catch (error) {
    if (!isCurrent()) return;
    status.replaceWith(createErrorState({
      error, onRetry: retry, live: "assertive",
      actions: [{ label: "Về danh sách xưởng", href: sitePaths.artisans }],
    }));
  }
}
