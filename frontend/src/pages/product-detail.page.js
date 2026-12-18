import { formatPrice, icon } from "../components/ui.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { mediaUrl, request } from "../api/http.js";
import { normalizeGallery } from "../data/media-url.js";
import { getCatalogProduct } from "../api/catalog.js";
import { quoteDraftPath, referenceWorkshopPath, sitePaths } from "../site-paths.js";
import { silkSummaries } from "../data/silk-summaries.js";
import { renderProductionGuide } from "../components/production-guide.js";
import { batchQr } from "../components/batch-qr.js";
import { referenceProductPrice } from "../components/reference-product-card.js";
import { mountPublicReviews } from "../components/public-reviews.js";
import { createBreadcrumb } from "../components/breadcrumb.js";
import { createErrorState, createSkeleton } from "../components/ui-states.js";
import { saleUnitLabel } from "../data/display-labels.js";

export async function mountProductDetail(section, { slug, reference }, addToCart, account, notify = () => {}) {
  section.innerHTML = `
    <div class="detail-grid">
      <figure class="detail-visual" hidden><img class="detail-image" width="414" height="414" fetchpriority="high" decoding="async" alt="" referrerpolicy="no-referrer"><figcaption hidden></figcaption></figure>
      <div class="detail-copy">
        <header class="detail-heading">
          <p class="eyebrow"></p><h1 id="detail-title">Chi tiết sản phẩm</h1><p class="detail-price"></p>
        </header>
        <p class="product-description"></p>
        <dl class="detail-specs" hidden><div><dt>Chất liệu</dt><dd></dd></div></dl>
        <section class="detail-story" hidden><h3>Câu chuyện sản phẩm</h3><p></p></section>
        <div class="detail-actions"></div>
        <p class="detail-status" role="status">Đang tải chi tiết sản phẩm…</p>
        <div class="detail-batches" aria-live="polite"></div>
      </div>
    </div>`;

  const image = section.querySelector("img");
  const grid = section.querySelector(".detail-grid");
  const workshopName = section.querySelector(".eyebrow");
  const title = section.querySelector("h1");
  const price = section.querySelector(".detail-price");
  const status = section.querySelector("[role=status]");
  grid.classList.add("detail-no-image");
  const param = encodeURIComponent(slug);
  const previous = document.referrer && new URL(document.referrer);
  const returnToCatalog = previous?.origin === location.origin && previous.pathname === sitePaths.catalog;
  const home = { label: "Trang chủ", href: sitePaths.home };
  const catalog = {
    label: reference ? "Mẫu lụa tham khảo" : "Sản phẩm đang bán",
    href: returnToCatalog ? previous.href : sitePaths.catalog + (reference ? "" : "?mua=1"),
  };
  const breadcrumb = createBreadcrumb([home, catalog, { label: "Chi tiết sản phẩm" }]);
  section.prepend(breadcrumb.element);
  const skeleton = createSkeleton("detail");
  grid.before(status, skeleton);
  grid.hidden = true;
  try {
    const product = await getCatalogProduct(slug, reference);
    if (reference && !returnToCatalog && product.workshopSlug) {
      catalog.href = sitePaths.catalog + "?" + new URLSearchParams({ "co-so": product.workshopSlug });
      breadcrumb.update([home, catalog, { label: product.name }]);
    } else {
      breadcrumb.setCurrent(product.name);
    }
    const images = normalizeGallery(reference ? [product.image] : product.mediaUrls, mediaUrl);
    const src = images[0];
    if (src) image.src = src;
    image.parentElement.hidden = !src;
    grid.classList.toggle("detail-no-image", !src);
    image.alt = product.name;
    if (images.length > 1) {
      const thumbs = document.createElement("div");
      thumbs.className = "detail-gallery-thumbs";
      images.forEach((thumbSrc, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "detail-thumb-btn";
        button.setAttribute("aria-pressed", String(index === 0));
        const thumb = document.createElement("img");
        thumb.src = thumbSrc;
        thumb.width = 64;
        thumb.height = 64;
        thumb.alt = product.name + " — ảnh " + (index + 1);
        thumb.loading = "lazy";
        thumb.decoding = "async";
        thumb.referrerPolicy = "no-referrer";
        button.append(thumb);
        button.addEventListener("click", () => {
          image.src = thumbSrc;
          for (const item of thumbs.children) item.setAttribute("aria-pressed", String(item === button));
        });
        thumbs.append(button);
      });
      image.parentElement.append(thumbs);
    }
    if (src && product.imageCredit) {
      const caption = image.parentElement.querySelector("figcaption");
      caption.textContent = product.imageCredit;
      caption.hidden = false;
    }
    workshopName.textContent = reference ? product.workshopName : product.artisan.workshopName;
    title.textContent = product.name;
    if (!reference && product.isUniquePiece) {
      const badge = document.createElement("span");
      badge.className = "unique-badge";
      badge.textContent = "Sản phẩm độc bản";
      title.before(badge);
    }
    document.title = product.name + " · vCraft";
    price.textContent = reference ? referenceProductPrice(product) : formatPrice(product.price, saleUnitLabel(product.saleUnit));
    status.textContent = "";
    grid.insertAdjacentHTML("beforeend", renderProductionGuide(product, { cover: src, reference, showTraceLink: true }));
    const description = section.querySelector(".product-description");
    const specs = section.querySelector(".detail-specs");
    const actions = section.querySelector(".detail-actions");
    const wholesale = document.createElement("a");
    wholesale.className = "button button-outline";
    wholesale.href = quoteDraftPath(slug, reference);
    wholesale.textContent = "Đặt sỉ theo mẫu";
    wholesale.dataset.buyerAction = "";
    const roleNote = document.createElement("p");
    roleNote.className = "detail-role-note";
    roleNote.hidden = true;
    actions.after(roleNote);
    function syncBuyerActions(profile) {
      for (const control of actions.querySelectorAll("[data-buyer-action]")) control.hidden = Boolean(profile && profile.role !== "BUYER");
      roleNote.textContent = profile?.role === "ARTISAN"
        ? reference
          ? "Tài khoản xưởng dệt không gửi yêu cầu đặt sỉ mẫu tham khảo. Vui lòng đăng nhập tài khoản người mua để tạo yêu cầu."
          : "Tài khoản xưởng dệt không thể đặt mua lẻ sản phẩm. Vui lòng đăng nhập tài khoản người mua để mua sắm."
        : profile?.role === "ADMIN"
          ? reference
            ? "Tài khoản Ban quản lý chỉ dùng để điều phối và quản trị, không gửi yêu cầu đặt sỉ."
            : "Tài khoản Ban quản lý chỉ dùng để điều phối và quản trị, không đặt mua lẻ."
          : "";
      roleNote.hidden = !roleNote.textContent;
    }
    account.onChange(syncBuyerActions);
    if (reference) {
      description.textContent = product.description || silkSummaries[slug] || "";
      const priceNote = document.createElement("p");
      priceNote.className = "detail-source";
      priceNote.textContent = product.price == null ? "Liên hệ xưởng để hỏi giá." : "Giá tham khảo theo niêm yết của cơ sở.";
      price.after(priceNote);
      const workshop = document.createElement("a");
      workshop.className = "button button-outline";
      workshop.href = referenceWorkshopPath(product.workshopSlug);
      workshop.textContent = "Xem hồ sơ xưởng";
      actions.append(workshop);
      specs.querySelector("dt").textContent = "Loại sản phẩm";
      specs.querySelector("dd").textContent = product.type;
      specs.hidden = false;
      wholesale.className = "button button-primary";
      wholesale.textContent = "Yêu cầu báo giá / Đặt sỉ mẫu này";
      actions.append(wholesale);
      syncBuyerActions(account.profile);
      return;
    }
    description.textContent = product.description ?? "";
    if (product.culturalStory && product.culturalStory !== product.description) {
      const story = section.querySelector(".detail-story");
      story.querySelector("p").textContent = product.culturalStory;
      story.hidden = false;
    }
    if (product.rawMaterial) {
      specs.querySelector("dd").textContent = product.rawMaterial;
      specs.hidden = false;
    }
    const workshop = document.createElement("a");
    workshop.className = "button button-outline";
    workshop.href = sitePaths.artisans + "?" + new URLSearchParams({ xuong: product.artisan.id });
    workshop.textContent = "Xem hồ sơ xưởng";
    actions.append(workshop);
    if (product.price === null) {
      wholesale.className = "button button-primary";
      wholesale.textContent = "Yêu cầu báo giá / Đặt sỉ mẫu này";
    } else {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "button button-primary";
      add.dataset.buyerAction = "";
      if (product.stockQuantity) {
        add.append("Thêm vào giỏ");
        add.insertAdjacentHTML("afterbegin", icon("bag"));
      } else {
        add.append("Tạm hết hàng");
        add.setAttribute("aria-disabled", "true");
      }
      add.disabled = !product.stockQuantity;
      const adding = createSubmitGuard();
      add.addEventListener("click", async () => {
        if (adding.pending || add.disabled) return;
        try {
          if (await adding.run(add, () => addToCart(product), { pendingLabel: "Đang thêm…" })) {
            status.textContent = "Đã thêm sản phẩm vào giỏ.";
            notify("Đã thêm “" + product.name + "” vào giỏ hàng.", { type: "success" });
          }
        } catch (error) {
          status.textContent = error.message;
          notify(error.message, { type: "error" });
        }
      });
      actions.append(add);
    }
    actions.append(wholesale);
    syncBuyerActions(account.profile);
    mountPublicReviews(section, { productSlug: slug });
  } catch (error) {
    status.textContent = "";
    section.querySelector(".detail-copy").append(createErrorState({
      error,
      onRetry: () => mountProductDetail(section, { slug, reference }, addToCart, account, notify),
      actions: [{ label: "Về danh mục lụa", href: catalog.href }],
      live: "assertive",
    }));
    return;
  } finally {
    skeleton.remove();
    section.querySelector(".detail-batches").before(status);
    grid.hidden = false;
  }

  const target = section.querySelector(".detail-batches");
  async function loadBatches() {
    target.textContent = "Đang tải lô sản xuất…";
    try {
      const { data } = await request("/traceability/products/" + param);
      if (!data.length) {
        target.textContent = "Sản phẩm chưa có lô công khai.";
        return;
      }
      const select = document.createElement("select");
      const label = document.createElement("label");
      label.className = "batch-field";
      label.append("Lô sản xuất", select);
      for (const { batchCode } of data) select.add(new Option(batchCode));
      const links = document.createElement("div");
      links.className = "detail-batch-links";
      links.innerHTML = `<a class="text-link">Xem nhật ký lô ${icon("arrow")}</a><a class="text-link">Mở mã QR</a>`;
      const [log, qr] = links.querySelectorAll("a");
      const updateLinks = () => {
        log.href = "/trace/" + encodeURIComponent(select.value);
        qr.href = sitePaths.journal + "?" + new URLSearchParams({ lo: select.value });
      };
      const qrTarget = document.createElement("div");
      qrTarget.className = "detail-batch-qr";
      const updateQr = () => qrTarget.replaceChildren(batchQr(select.value, { initiallyOpen: false }));
      select.addEventListener("change", () => {
        updateLinks();
        updateQr();
      });
      updateLinks();
      updateQr();
      target.replaceChildren(label, links, qrTarget);
    } catch {
      const retry = document.createElement("button");
      retry.className = "text-button";
      retry.type = "button";
      retry.textContent = "Thử lại";
      retry.addEventListener("click", loadBatches);
      target.replaceChildren("Chưa tải được lô sản xuất. ", retry);
    }
  }
  loadBatches();
}
