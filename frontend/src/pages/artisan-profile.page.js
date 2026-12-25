import { mountReferenceShowroom, mountReferenceWorkshops } from "./workshop-reference.page.js";
import { mediaUrl, request } from "../api/http.js";
import { sitePaths, verifiedWorkshopPath } from "../site-paths.js";
import { card, mountPageList, paragraph } from "./wholesale/view.js";
import { mountPublicReviews } from "../components/public-reviews.js";
import { createBreadcrumb } from "../components/breadcrumb.js";
import { createErrorState } from "../components/ui-states.js";
import { bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { workshopCover } from "../components/workshop-cover.js";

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
      <a class="text-link" href="${sitePaths.map}">Bản đồ làng nghề</a>
    </div>
    <section class="workshop-directory trade-list-section" aria-labelledby="registered-workshops-title">
      <div class="workshop-directory-head">
        <h2 id="registered-workshops-title">Xưởng đã xác minh trên vCraft</h2>
        <p class="workshop-directory-note">Các xưởng có tài khoản đã được Ban quản lý duyệt, hỗ trợ đặt mua và đánh giá trực tiếp trên nền tảng.</p>
      </div>
    </section>
    <section class="reference-workshops" aria-labelledby="reference-workshops"></section>`;
  let directory;
  const pages = new Map();
  function loadDirectory() {
    directory = new AbortController();
    const target = container.querySelector(".workshop-directory");
    while (target.children.length > 1) target.lastElementChild.remove();
    mountPageList(target, {
      key: "public-workshops", path: "/artisans?storefront=true", label: "xưởng đã xác minh", auth: false,
      state: pages, signal: directory.signal, empty: "",
      render(workshops, target) {
        for (const workshop of workshops) {
          const entry = card(target, workshop.workshopName, workshop.address);
          entry.prepend(workshopCover(workshop));
          entry.append(paragraph(visitorStatus(workshop)));
          const link = document.createElement("a");
          link.className = "text-link";
          link.href = verifiedWorkshopPath(workshop.id);
          link.textContent = "Xem hồ sơ và sản phẩm";
          entry.append(link);
        }
      },
    });
  }
  bindPageLifecycle(() => directory?.abort(), loadDirectory);
  loadDirectory();
  mountReferenceWorkshops(container.querySelector(".reference-workshops"));
}

async function renderWorkshop(container, id, { signal, isCurrent }, retry) {
  container.innerHTML = `
    <h1 id="artisans-title" class="page-title">Hồ sơ xưởng</h1>
    <p class="reference-status" role="status">Đang tải hồ sơ…</p>
    <article class="trade-card workshop-showroom" hidden>
      <p class="workshop-scope-badge is-verified">Tài khoản xưởng đã xác minh trên vCraft</p>
      <div data-workshop-cover></div>
      <p class="workshop-address"></p>
      <p class="workshop-hours"></p>
      <p class="workshop-title"></p>
      <p class="workshop-experience" hidden></p>
      <p class="workshop-story"></p>
      <div class="workshop-pictures"></div>
      <section class="workshop-certificates" hidden><h2>Chứng nhận chất lượng</h2><ul></ul></section>
      <a class="button button-primary">Xem sản phẩm đang bán</a>
    </article>`;
  const breadcrumb = createBreadcrumb([
    { label: "Trang chủ", href: sitePaths.home },
    { label: "Hồ sơ xưởng", href: sitePaths.artisans },
    { label: "Hồ sơ xưởng" },
  ]);
  container.prepend(breadcrumb.element);
  const status = container.querySelector("[role=status]");
  try {
    const { data: workshop } = await request("/artisans/" + encodeURIComponent(id) + "?storefront=true", { signal });
    if (!isCurrent()) return;
    breadcrumb.setCurrent(workshop.workshopName);
    container.querySelector("h1").textContent = workshop.workshopName;
    document.title = workshop.workshopName + " · vCraft";
    const article = container.querySelector("article");
    article.querySelector("[data-workshop-cover]").replaceChildren(workshopCover(workshop));
    article.querySelector(".workshop-address").textContent = workshop.address;
    article.querySelector(".workshop-hours").textContent = visitorStatus(workshop);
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
      image.src = src;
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
    article.querySelector("a.button").href = sitePaths.catalog + "?" + new URLSearchParams({ mua: "1", xuong: workshop.id });
    article.hidden = false;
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

function visitorStatus(workshop) {
  if (!workshop.isOpenForVisitors) return "Chưa mở cửa tham quan";
  return workshop.openingHours ? "Đón khách · " + workshop.openingHours : "Đón khách tham quan";
}
