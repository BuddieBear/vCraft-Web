import { formatPrice, icon } from "../components/ui.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { renderProductLots } from "../components/public-lots.js";
import { mediaUrl, request } from "../api/http.js";
import { applyResponsiveImage, normalizeGallery } from "../data/media-url.js";
import { getCatalogProduct } from "../api/catalog.js";
import { quoteDraftPath, referenceWorkshopPath, sitePaths, verifiedWorkshopPath } from "../site-paths.js";
import { silkSummaries } from "../data/silk-summaries.js";
import { renderProductionGuide } from "../components/production-guide.js";
import { referenceProductPrice } from "../components/reference-product-card.js";
import { mountPublicReviews } from "../components/public-reviews.js";
import { createBreadcrumb } from "../components/breadcrumb.js";
import { createErrorState, createSkeleton } from "../components/ui-states.js";
import { saleUnitLabel } from "../data/display-labels.js";
import { formatNumberVN } from "../data/formatters.js";
import { buyableLimit, loweredMessage, NO_JOURNAL_LABEL } from "../data/guest-cart.js";
import { bindPageLifecycle } from "../components/async-control.js";

const activeCleanups = new WeakMap();

export function parseSafeReferrer(referrer) {
  if (!referrer) return null;
  try {
    return new URL(referrer);
  } catch {
    return null;
  }
}

export function getDetailRoleNote({ role, reference, isContact, hasReferencePrice = false }) {
  if (reference) {
    if (role === "ARTISAN") {
      return "Tài khoản xưởng dệt không gửi yêu cầu đặt sỉ mẫu tham khảo. Vui lòng đăng nhập tài khoản người mua để tạo yêu cầu.";
    }
    if (role === "ADMIN") {
      return "Tài khoản Ban quản lý chỉ dùng để điều phối và quản trị, không gửi yêu cầu đặt sỉ mẫu tham khảo.";
    }
    if (!hasReferencePrice) {
      return role === "BUYER"
        ? "Bạn có thể gửi yêu cầu báo giá hoặc đặt sỉ để các xưởng phù hợp phản hồi."
        : "Đăng nhập tài khoản người mua để gửi yêu cầu báo giá hoặc đặt sỉ theo mẫu này.";
    }
    return "";
  }
  if (isContact) {
    if (role === "ARTISAN") {
      return "Tài khoản xưởng dệt không gửi yêu cầu báo giá hay đặt sỉ. Vui lòng đăng nhập tài khoản người mua để tạo yêu cầu.";
    }
    if (role === "ADMIN") {
      return "Tài khoản Ban quản lý chỉ dùng để điều phối và quản trị, không gửi yêu cầu báo giá hay đặt sỉ.";
    }
    return role === "BUYER"
      ? "Sản phẩm áp dụng báo giá theo yêu cầu. Gửi yêu cầu để xưởng phản hồi đơn giá và thời gian dệt."
      : "Giá sản phẩm được xác định theo yêu cầu. Đăng nhập tài khoản người mua để gửi yêu cầu báo giá hoặc đặt sỉ.";
  }
  if (role === "ARTISAN") {
    return "Tài khoản xưởng dệt không thể đặt mua lẻ sản phẩm. Vui lòng đăng nhập tài khoản người mua để mua sắm.";
  }
  if (role === "ADMIN") {
    return "Tài khoản Ban quản lý chỉ dùng để điều phối và quản trị, không đặt mua lẻ.";
  }
  return "";
}

function createImagePlaceholder() {
  const placeholder = document.createElement("div");
  placeholder.className = "detail-image-placeholder";
  placeholder.innerHTML = `${icon("thread")}<span>Chưa có ảnh sản phẩm</span>`;
  return placeholder;
}

function buildTactileProfile(product) {
  const text = `${product?.name || ""} ${product?.silkType || ""} ${product?.category?.name || ""}`.toLowerCase();
  if (text.includes("satin")) {
    return {
      gloss: 5, drape: 5, breathability: 4,
      note: "Mặt vải bóng mượt, độ rủ cao; phù hợp may áo dài, sơ mi và trang phục lễ hội.",
    };
  }
  if (text.includes("khăn") || text.includes("scarf")) {
    return {
      gloss: 4, drape: 5, breathability: 5,
      note: "Nhẹ, mềm rủ và thoáng khí; nên giặt tay nhẹ bằng nước lạnh và phơi bóng mát.",
    };
  }
  if (text.includes("hoa") || text.includes("gấm") || text.includes("brocade")) {
    return {
      gloss: 4, drape: 3, breathability: 3,
      note: "Cấu trúc sợi dày dặn hơn để giữ hoa văn dệt chìm rõ nét trên bề mặt lụa.",
    };
  }
  return {
    gloss: 4, drape: 4, breathability: 5,
    note: "Chất lụa tơ tằm thoáng nhẹ tự nhiên, giữ nếp mềm mại khi mặc hàng ngày.",
  };
}

function createTactileLedger(product) {
  const profile = buildTactileProfile(product);
  const box = document.createElement("section");
  box.className = "detail-tactile";
  box.setAttribute("aria-label", "Cảm giác mặt vải");

  const heading = document.createElement("h3");
  heading.className = "detail-tactile-title";
  heading.textContent = "Sổ mẫu & cảm giác mặt vải";

  const rows = document.createElement("div");
  rows.className = "detail-tactile-rows";
  for (const [label, score] of [
    ["Độ bóng", profile.gloss],
    ["Độ rủ", profile.drape],
    ["Độ thoáng", profile.breathability],
  ]) {
    const row = document.createElement("div");
    row.className = "detail-tactile-row";
    const name = document.createElement("span");
    name.className = "detail-tactile-label";
    name.textContent = label;
    const track = document.createElement("span");
    track.className = "tactile-track";
    track.setAttribute("aria-hidden", "true");
    const fill = document.createElement("span");
    fill.className = `tactile-fill tactile-fill--${score}`;
    track.append(fill);
    const value = document.createElement("span");
    value.className = "detail-tactile-score";
    value.textContent = `${score}/5`;
    row.append(name, track, value);
    rows.append(row);
  }

  const note = document.createElement("p");
  note.className = "detail-tactile-note";
  note.textContent = profile.note;
  box.append(heading, rows, note);
  return box;
}

export async function mountProductDetail(section, { slug, reference }, addToCart, account, notify = () => {}) {
  activeCleanups.get(section)?.();
  activeCleanups.delete(section);

  section.innerHTML = `
    <div class="detail-grid">
      <figure class="detail-visual" hidden><figcaption hidden></figcaption></figure>
      <div class="detail-copy">
        <header class="detail-heading">
          <p class="eyebrow"></p><h1 id="detail-title">Chi tiết sản phẩm</h1><p class="detail-price"></p>
        </header>
        <p class="product-description"></p>
        <dl class="detail-specs" hidden><div><dt>Chất liệu</dt><dd></dd></div></dl>
        <section class="detail-story" hidden><h3>Câu chuyện sản phẩm</h3><p></p></section>
        <div class="detail-actions"></div>
        <p class="detail-status" role="status">Đang tải chi tiết sản phẩm…</p>
      </div>
    </div>`;

  const figure = section.querySelector(".detail-visual");
  const caption = figure.querySelector("figcaption");
  const grid = section.querySelector(".detail-grid");
  const workshopName = section.querySelector(".eyebrow");
  const title = section.querySelector("h1");
  const price = section.querySelector(".detail-price");
  const status = section.querySelector("[role=status]");
  grid.classList.add("detail-no-image");
  const previous = parseSafeReferrer(document.referrer);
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
  let stale = false;
  let disposed = false;
  let unsubscribeAccount;
  let disposeLifecycle;
  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    stale = true;
    if (typeof unsubscribeAccount === "function") unsubscribeAccount();
    unsubscribeAccount = undefined;
    if (typeof disposeLifecycle === "function") disposeLifecycle();
    disposeLifecycle = undefined;
    if (activeCleanups.get(section) === cleanup) activeCleanups.delete(section);
  };
  activeCleanups.set(section, cleanup);
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    disposeLifecycle = bindPageLifecycle(persisted => {
      if (!persisted) cleanup();
    });
  }
  try {
    const product = await getCatalogProduct(slug, reference);
    if (stale) return;
    if (reference && !returnToCatalog && product.workshopSlug) {
      catalog.href = sitePaths.catalog + "?" + new URLSearchParams({ "co-so": product.workshopSlug });
      breadcrumb.update([home, catalog, { label: product.name }]);
    } else {
      breadcrumb.setCurrent(product.name);
    }
    const images = normalizeGallery(reference ? [product.image] : product.mediaUrls, mediaUrl);
    const src = images[0];
    figure.hidden = false;
    grid.classList.remove("detail-no-image");
    if (src) {
      const image = document.createElement("img");
      image.className = "detail-image";
      image.width = 414;
      image.height = 414;
      image.setAttribute("fetchpriority", "high");
      image.decoding = "async";
      image.referrerPolicy = "no-referrer";
      applyResponsiveImage(image, src, "(max-width: 900px) 100vw, 560px");
      image.alt = product.name;
      figure.insertBefore(image, caption);
      if (images.length > 1) {
        const thumbs = document.createElement("div");
        thumbs.className = "detail-gallery-thumbs";
        images.forEach((thumbSrc, index) => {
          if (!thumbSrc) return;
          const button = document.createElement("button");
          button.type = "button";
          button.className = "detail-thumb-btn";
          button.setAttribute("aria-pressed", String(index === 0));
          const thumb = document.createElement("img");
          applyResponsiveImage(thumb, thumbSrc, "80px");
          thumb.width = 64;
          thumb.height = 64;
          thumb.alt = product.name + " — ảnh " + (index + 1);
          thumb.loading = "lazy";
          thumb.decoding = "async";
          thumb.referrerPolicy = "no-referrer";
          button.append(thumb);
          button.addEventListener("click", () => {
            applyResponsiveImage(image, thumbSrc, "(max-width: 900px) 100vw, 560px");
            for (const item of thumbs.children) item.setAttribute("aria-pressed", String(item === button));
          });
          thumbs.append(button);
        });
        figure.append(thumbs);
      }
      if (product.imageCredit) {
        caption.textContent = product.imageCredit;
        caption.hidden = false;
      }
    } else {
      figure.insertBefore(createImagePlaceholder(), caption);
    }
    const isContact = !reference && (product.pricingMode === "CONTACT" || product.price === null);
    const isFixed = !reference && product.pricingMode === "FIXED" && product.price !== null;
    const wsLabel = reference ? product.workshopName : product.artisan.workshopName;
    const wsHref = reference
      ? (product.workshopSlug ? referenceWorkshopPath(product.workshopSlug) : null)
      : (product.artisan?.id ? verifiedWorkshopPath(product.artisan.id) : null);
    if (wsHref) {
      const wsLink = document.createElement("a");
      wsLink.className = "text-link";
      wsLink.href = wsHref;
      wsLink.textContent = wsLabel;
      workshopName.replaceChildren(wsLink);
    } else {
      workshopName.textContent = wsLabel;
    }
    title.textContent = product.name;
    if (!reference && product.isUniquePiece) {
      const badge = document.createElement("span");
      badge.className = "unique-badge";
      badge.textContent = "Sản phẩm độc bản";
      title.before(badge);
    }
    document.title = product.name + " · vCraft";
    price.textContent = reference
      ? referenceProductPrice(product)
      : isContact
        ? "Liên hệ báo giá"
        : formatPrice(product.price, saleUnitLabel(product.saleUnit));
    status.textContent = "";
    if (!reference) {
      const journal = document.createElement("div");
      journal.className = "detail-journal";
      journal.textContent = "Đang tải nhật ký sản xuất…";
      grid.append(journal);
      request("/traceability/product-guide/" + encodeURIComponent(product.slug) + "/lots")
        .then(async ({ data: lots }) => {
          if (stale) return;
          journal.innerHTML = renderProductLots(lots);
          const latest = lots.find(lot => lot._count.logs);
          if (!latest) return;
          const { data } = await request("/traceability/batches/" + encodeURIComponent(latest.batchCode) + "/timeline");
          if (stale) return;
          journal.innerHTML = renderProductLots(lots, data);
        }).catch(() => {
          if (stale) return;
          if (!journal.children.length) journal.textContent = "Chưa tải được nhật ký. Mở trang quy trình để xem lại.";
        });
    }
    grid.insertAdjacentHTML("beforeend", renderProductionGuide(product, { cover: src, reference, showTraceLink: true, showQr: true }));
    const description = section.querySelector(".product-description");
    const specs = section.querySelector(".detail-specs");
    specs.after(createTactileLedger(product));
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
      for (const control of actions.querySelectorAll("[data-buyer-action]")) {
        control.hidden = Boolean(profile && profile.role !== "BUYER");
      }
      roleNote.textContent = getDetailRoleNote({
        role: profile?.role,
        reference,
        isContact,
        hasReferencePrice: product.price != null,
      });
      roleNote.hidden = !roleNote.textContent;
    }
    unsubscribeAccount = account.onChange(syncBuyerActions);
    if (reference) {
      description.textContent = product.description || silkSummaries[slug] || "";
      const priceNote = document.createElement("p");
      priceNote.className = "detail-source";
      priceNote.textContent = product.price == null ? "Đơn giá được xưởng báo theo yêu cầu." : "Giá tham khảo theo niêm yết của cơ sở.";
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
    workshop.href = verifiedWorkshopPath(product.artisan.id);
    workshop.textContent = "Xem hồ sơ xưởng";
    actions.append(workshop);
    if (isFixed) {
      const onHand = Math.max(0, Math.floor(Number(product.stockQuantity)) || 0);
      // What can be ordered: stock that also belongs to a completed production journal.
      const stock = Math.max(0, Math.floor(buyableLimit(product)) || 0);
      const soldOutLabel = onHand > 0 ? NO_JOURNAL_LABEL : "Tạm hết hàng";
      const unitLabel = saleUnitLabel(product.saleUnit);
      const stockBadge = document.createElement("p");
      stockBadge.className = `detail-stock ${stock > 0 ? "is-in-stock" : "is-oos"}`;
      stockBadge.textContent = stock <= 0 ? soldOutLabel
        : stock < onHand ? `Còn mua được ${formatNumberVN(stock)} ${unitLabel} thuộc lô đã có nhật ký sản xuất`
        : `Còn ${formatNumberVN(stock)} ${unitLabel}`;
      price.after(stockBadge);

      const isLockedUnique = Boolean(product.isUniquePiece && stock === 1);
      const maxQuantity = isLockedUnique ? 1 : stock;
      const canPickQuantity = stock > 0 && !isLockedUnique;

      const qtyWrap = document.createElement("div");
      qtyWrap.className = "detail-quantity";
      qtyWrap.dataset.buyerAction = "";
      const qtyLabel = document.createElement("label");
      qtyLabel.htmlFor = "detail-quantity-input";
      qtyLabel.textContent = "Số lượng";
      const qtyControls = document.createElement("div");
      qtyControls.className = "detail-quantity-controls";
      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.setAttribute("aria-label", "Giảm số lượng");
      minusBtn.textContent = "−";
      const qtyInput = document.createElement("input");
      qtyInput.id = "detail-quantity-input";
      qtyInput.type = "number";
      qtyInput.min = "1";
      qtyInput.max = String(Math.max(1, maxQuantity));
      qtyInput.step = "1";
      qtyInput.value = "1";
      qtyInput.inputMode = "numeric";
      const plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.setAttribute("aria-label", "Tăng số lượng");
      plusBtn.textContent = "+";
      qtyControls.append(minusBtn, qtyInput, plusBtn);
      qtyWrap.append(qtyLabel, qtyControls);
      if (isLockedUnique) {
        const hint = document.createElement("p");
        hint.className = "detail-quantity-hint";
        hint.textContent = "Sản phẩm độc bản, tối đa 1 mỗi đơn.";
        qtyWrap.append(hint);
      }

      const readQuantity = () => {
        if (stock <= 0) return 0;
        const raw = Math.floor(Number(qtyInput.value));
        if (!Number.isFinite(raw) || raw < 1) return 1;
        return Math.min(raw, maxQuantity);
      };
      const syncQtyControls = () => {
        if (!canPickQuantity) {
          minusBtn.disabled = true;
          plusBtn.disabled = true;
          qtyInput.disabled = true;
          return;
        }
        const current = readQuantity();
        qtyInput.disabled = false;
        minusBtn.disabled = current <= 1;
        plusBtn.disabled = current >= maxQuantity;
      };
      minusBtn.addEventListener("click", () => {
        if (!canPickQuantity) return;
        qtyInput.value = String(Math.max(1, readQuantity() - 1));
        syncQtyControls();
        status.textContent = limitNote.textContent = "";
      });
      plusBtn.addEventListener("click", () => {
        if (!canPickQuantity) return;
        qtyInput.value = String(Math.min(maxQuantity, readQuantity() + 1));
        syncQtyControls();
        status.textContent = limitNote.textContent = "";
      });
      qtyInput.addEventListener("input", () => {
        if (!canPickQuantity) return;
        const current = readQuantity();
        minusBtn.disabled = current <= 1;
        plusBtn.disabled = current >= maxQuantity;
        status.textContent = limitNote.textContent = "";
      });
      // Say why a typed quantity was lowered, at the moment it happens. The note sits below the
      // buttons: text inserted above them on blur would move "Thêm vào giỏ" from under the pointer.
      const limitNote = document.createElement("div");
      limitNote.className = "detail-quantity-hint";
      limitNote.setAttribute("role", "status");
      actions.after(limitNote);
      const commitInput = () => {
        if (!canPickQuantity) return;
        if (Math.floor(Number(qtyInput.value)) > maxQuantity) limitNote.textContent = loweredMessage(maxQuantity, onHand, unitLabel);
        qtyInput.value = String(readQuantity());
        syncQtyControls();
      };
      qtyInput.addEventListener("change", commitInput);
      qtyInput.addEventListener("blur", commitInput);
      syncQtyControls();

      const add = document.createElement("button");
      add.type = "button";
      add.className = "button button-primary";
      add.dataset.buyerAction = "";
      if (stock > 0) {
        add.append("Thêm vào giỏ");
        add.insertAdjacentHTML("afterbegin", icon("bag"));
      } else {
        add.append(soldOutLabel);
        add.setAttribute("aria-disabled", "true");
      }
      add.disabled = stock <= 0;
      const adding = createSubmitGuard();
      add.addEventListener("click", async () => {
        if (adding.pending || add.disabled) return;
        commitInput();
        const selectedQuantity = readQuantity();
        if (selectedQuantity < 1) return;
        try {
          if (await adding.run(add, () => addToCart(product, selectedQuantity), { pendingLabel: "Đang thêm…" })) {
            status.textContent = selectedQuantity > 1
              ? `Đã thêm ${formatNumberVN(selectedQuantity)} ${unitLabel} vào giỏ.`
              : "Đã thêm sản phẩm vào giỏ.";
            notify(
              selectedQuantity > 1
                ? `Đã thêm ${formatNumberVN(selectedQuantity)} ${unitLabel} “${product.name}” vào giỏ hàng.`
                : `Đã thêm “${product.name}” vào giỏ hàng.`,
              { type: "success" },
            );
          }
        } catch (error) {
          status.textContent = error.message;
          notify(error.message, { type: "error" });
        }
      });
      actions.append(qtyWrap, add);
    } else {
      wholesale.className = "button button-primary";
      wholesale.textContent = "Yêu cầu báo giá / Đặt sỉ mẫu này";
    }
    actions.append(wholesale);
    syncBuyerActions(account.profile);
    mountPublicReviews(section, { productSlug: slug });
  } catch (error) {
    if (stale) return;
    figure.hidden = true;
    grid.classList.add("detail-no-image");
    status.textContent = "";
    section.querySelector(".detail-copy").append(createErrorState({
      error,
      onRetry: () => mountProductDetail(section, { slug, reference }, addToCart, account, notify),
      actions: [{ label: "Về danh mục lụa", href: catalog.href }],
      live: "assertive",
    }));
    return;
  } finally {
    if (!stale) {
      skeleton.remove();
      section.querySelector(".detail-copy").append(status);
      grid.hidden = false;
    }
  }
}
