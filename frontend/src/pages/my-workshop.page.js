import { uploadImages } from "../api/media.js";
import { mountMoneyPreview, validMoneyInput } from "../components/money-preview.js";
import { mediaUrl, request } from "../api/http.js";
import { applyResponsiveImage } from "../data/media-url.js";
import { materialPicks, mountQuickPicks } from "../components/quick-picks.js";
import { formatPrice } from "../components/ui.js";
import { pricingModeLabels, saleUnitLabel, saleUnits } from "../data/display-labels.js";
import { weaveTypeLabel, weaveTypes } from "../data/weave-types.js";
import { validateImageFiles } from "../data/upload-validation.js";
import { productPagePath, productTraceSegment, sitePaths, verifiedWorkshopPath } from "../site-paths.js";
import { createBatchForm, renderBatch } from "./wholesale/artisan.js";
import { maxProductionSteps, productionStepKey, productionStepTitles } from "../data/production-steps.js";
import { card, get, listSection, paragraph, write } from "./wholesale/view.js";
import { renderWorkshopStatusBanner } from "../components/workshop-status.js";
import { mountCoordinatePicker } from "../components/coordinate-picker.js";
import { mountPublicReviews } from "../components/public-reviews.js";
import { createEmptyState } from "../components/ui-states.js";
import { clearFormFieldError } from "../components/form-errors.js";
import { resolveSlug } from "../data/formatters.js";
import { slugError, validVietnamLatitude, validVietnamLongitude, vietnamLatitudeError, vietnamLongitudeError,
  VIETNAM_LAT_MIN, VIETNAM_LAT_MAX, VIETNAM_LNG_MIN, VIETNAM_LNG_MAX } from "../data/input-values.js";

const imageTypes = "image/jpeg,image/png,image/webp";
const maxProductImages = 20;
const productListUpdate = { refresh: ["my-products"] };
const recentProfileFeedback = new Map();
const feedbackTtlMs = 15_000;

function consumeProfileFeedback(workshopId) {
  if (!workshopId) return null;
  const entry = recentProfileFeedback.get(workshopId);
  recentProfileFeedback.delete(workshopId);
  if (!entry || Date.now() - entry.at > feedbackTtlMs) return null;
  return entry;
}

async function selectedImages(values, name, maxCount) {
  const files = values.getAll(name).filter(file => file?.name);
  if (!files.length) return [];
  try { return await validateImageFiles(files, { maxCount }); }
  catch (error) { throw fieldError(name, error.message); }
}

function fieldError(name, message) {
  return Object.assign(new Error(message), { fields: [{ name, message }] });
}

function createImageUploader(fieldName) {
  let lastFiles = [];
  let lastUrls = [];
  return async files => {
    if (!files.length) {
      lastFiles = [];
      lastUrls = [];
      return [];
    }
    if (files.length !== lastFiles.length || files.some((file, index) => file !== lastFiles[index])) {
      try {
        lastUrls = await uploadImages(files);
      } catch (error) {
        throw error.fields?.length ? error : fieldError(fieldName, error.message);
      }
      lastFiles = files;
    }
    return lastUrls;
  };
}

function picture(url, alt) {
  const src = mediaUrl(url);
  if (!src) return null;
  const image = document.createElement("img");
  applyResponsiveImage(image, src, "(max-width: 760px) 100vw, 480px");
  image.alt = alt;
  image.width = 480;
  image.height = 360;
  image.decoding = "async";
  image.loading = "lazy";
  image.referrerPolicy = "no-referrer";
  return image;
}

function pictures(target, urls, label) {
  const gallery = document.createElement("div");
  gallery.className = "workshop-pictures";
  for (const [index, url] of urls.entries()) {
    const image = picture(url, label + " " + (index + 1));
    if (image) gallery.append(image);
  }
  if (gallery.childElementCount) target.append(gallery);
}

function mountMediaPicker(form, beforeField, urls, keepField, title, label) {
  if (!urls.length) return;
  const picker = document.createElement("fieldset");
  picker.className = "workshop-media-picker";
  const legend = document.createElement("legend");
  legend.textContent = title;
  picker.append(legend);
  const choices = document.createElement("div");
  for (const [index, url] of urls.entries()) {
    const choice = document.createElement("label");
    const keep = document.createElement("input");
    keep.type = "checkbox";
    keep.name = keepField;
    keep.value = String(index);
    keep.checked = true;
    choice.append(keep, label(index));
    const image = picture(url, "");
    if (image) choice.append(image);
    choices.append(choice);
  }
  picker.append(choices);
  form.elements.namedItem(beforeField).closest("label").before(picker);
}

function retainedImages(values, name, urls) {
  const selected = new Set(values.getAll(name));
  return urls.filter((_url, index) => selected.has(String(index)));
}

function workshopLinks(workshop) {
  const links = document.createElement("nav");
  links.className = "trade-toolbar workshop-status-links";
  links.setAttribute("aria-label", "Điều hướng quản lý xưởng");
  const publicProfile = verifiedWorkshopPath(workshop.id);
  for (const [href, text] of [
    [sitePaths.bidding, "Bảng đấu thầu"], [sitePaths.retailOrders, "Đơn bán lẻ của xưởng"],
    ["#san-pham-va-nhat-ky", "Sản phẩm và nhật ký"],
    ...(workshop.isStorefrontVisible ? [[publicProfile, "Hồ sơ xưởng công khai"]] : []),
  ]) {
    const link = document.createElement("a");
    link.href = href;
    link.className = "text-link";
    link.textContent = text;
    links.append(link);
  }
  return links;
}

export async function workshopView(root, tools) {
  const workshop = await get("/artisans/me", tools.signal);
  if (tools.signal.aborted) return;
  const banner = renderWorkshopStatusBanner(workshop);
  if (workshop.verificationStatus === "APPROVED") banner.append(workshopLinks(workshop));
  if (workshop.verificationStatus === "REJECTED") {
    let canResubmit = true;
    banner.append(tools.button("Nộp lại hồ sơ để duyệt", async () => {
      if (!canResubmit || tools.signal.aborted) return false;
      canResubmit = false;
      const body = typeof workshop.reviewVersion === "number"
        ? { expectedVersion: workshop.reviewVersion }
        : undefined;
      const { data } = await write("/artisans/me/resubmit", body).catch(error => {
        canResubmit = true;
        throw error;
      });
      if (!tools.signal.aborted) {
        workshop.reviewVersion = data.reviewVersion;
        workshop.verificationStatus = data.verificationStatus;
        banner.replaceWith(renderWorkshopStatusBanner(data));
      }
    }));
  }
  root.append(banner);
  const profile = card(root, workshop.workshopName, workshop.address, "h2");
  profile.classList.add("workshop-profile-editor");
  const savedFeedback = consumeProfileFeedback(workshop.id);
  const editor = profileForm(tools.form, workshop, savedFeedback);
  profile.append(editor);
  const certificates = listSection(root, "Chứng nhận chất lượng");
  mountCertificates(certificates, workshop, tools);
  const products = listSection(root, "Sản phẩm và nhật ký của xưởng");
  products.id = "san-pham-va-nhat-ky";
  products.tabIndex = -1;
  products.classList.add("trade-list-full", "workshop-product-list");
  if (workshop.verificationStatus !== "APPROVED") {
    const message = paragraph("Sau khi hồ sơ được duyệt, bạn có thể đăng sản phẩm, tạo lô và chào giá.");
    message.className = "workspace-note";
    products.append(message);
    return;
  }
  const reviewsSection = listSection(root, "Đánh giá từ khách hàng");
  reviewsSection.id = "danh-gia-khach-hang";
  reviewsSection.classList.add("trade-list-full", "workshop-reviews-section");
  mountPublicReviews(reviewsSection, { mine: true });
  try {
    const { data: categories } = await request("/categories", { signal: tools.signal });
    if (tools.signal.aborted) return;
    if (!workshop.isSuspended) tools.expand(products, {
      key: "new-product", label: "Đăng sản phẩm mới",
      mount: details => details.append(productForm(tools.form, categories)),
    });
    tools.list(products, {
      key: "my-products", path: "/products/mine", label: "sản phẩm của xưởng", empty: "Xưởng chưa đăng sản phẩm nào.",
      render(rows, target, pageSignal) {
        for (const product of rows) renderProduct(target, product, categories, tools, pageSignal, workshop);
      },
    });
  } catch (error) {
    if (!tools.signal.aborted) {
      const message = paragraph("Chưa tải được dữ liệu sản phẩm. Bấm Tải lại để thử lại. " + error.message);
      message.className = "workspace-note is-error";
      products.append(message);
    }
  }
}

export function profileForm(form, workshop, initialFeedback = null) {
  const uploadCover = createImageUploader("cover");
  const uploadGallery = createImageUploader("gallery");
  const rawOriginalLat = workshop.pendingIdentity?.latitude ?? workshop.latitude;
  const rawOriginalLng = workshop.pendingIdentity?.longitude ?? workshop.longitude;
  const originalLatitude = rawOriginalLat == null ? NaN : Number(rawOriginalLat);
  const originalLongitude = rawOriginalLng == null ? NaN : Number(rawOriginalLng);
  const profile = form(`
    <p class="workshop-profile-feedback" role="status" data-profile-feedback hidden></p>
    <label>Tên xưởng<input name="workshopName" maxlength="200" required></label>
    <label>Danh xưng nghệ nhân<input name="artisanTitle" maxlength="150"></label>
    <label>Số năm kinh nghiệm<input name="experienceYears" type="number" min="0" max="32767" step="1"></label>
    <label>Lịch sử gia đình và tiểu sử<textarea name="familyHistory" maxlength="20000"></textarea></label>
    <label>Địa chỉ<input name="address" maxlength="255" required></label>
    <div class="workshop-coordinates">
      <label>Vĩ độ<input name="latitude" type="number" step="any" min="${VIETNAM_LAT_MIN}" max="${VIETNAM_LAT_MAX}" data-min-message="${vietnamLatitudeError}" data-max-message="${vietnamLatitudeError}" required></label>
      <label>Kinh độ<input name="longitude" type="number" step="any" min="${VIETNAM_LNG_MIN}" max="${VIETNAM_LNG_MAX}" data-min-message="${vietnamLongitudeError}" data-max-message="${vietnamLongitudeError}" required></label>
    </div>
    <label>Giờ tham quan<input name="openingHours" maxlength="100" placeholder="Ví dụ 08:00–17:00"></label>
    <label class="trade-choice"><input type="checkbox" name="isOpenForVisitors"> Có nhận khách tham quan</label>
    <label>Ảnh bìa mới<input name="cover" type="file" accept="${imageTypes}"><span class="field-hint">Chọn ảnh từ máy (JPG, PNG, WebP)</span></label>
    <label>Thêm ảnh xưởng mới, tối đa 4 ảnh cả bộ<input name="gallery" type="file" accept="${imageTypes}" multiple><span class="field-hint">Chọn ảnh từ máy (JPG, PNG, WebP)</span></label>`, "Lưu hồ sơ xưởng", async values => {
    const workshopName = values.get("workshopName").trim();
    const address = values.get("address").trim();
    if (!workshopName) throw fieldError("workshopName", "Nhập tên xưởng.");
    if (!address) throw fieldError("address", "Nhập địa chỉ xưởng.");
    const years = values.get("experienceYears") === "" ? null : Number(values.get("experienceYears"));
    const latitude = Number(values.get("latitude"));
    const longitude = Number(values.get("longitude"));
    const changedLatitude = latitude !== originalLatitude;
    const changedLongitude = longitude !== originalLongitude;
    if (!values.get("latitude") || (changedLatitude && !validVietnamLatitude(latitude))) {
      throw fieldError("latitude", vietnamLatitudeError);
    }
    if (!values.get("longitude") || (changedLongitude && !validVietnamLongitude(longitude))) {
      throw fieldError("longitude", vietnamLongitudeError);
    }
    if (years !== null && (!Number.isInteger(years) || years < 0 || years > 32767)) {
      throw fieldError("experienceYears", "Nhập số năm kinh nghiệm nguyên từ 0 đến 32767.");
    }
    const retainedGallery = retainedImages(values, "keepGallery", workshop.galleryImages);
    const [coverFiles, galleryFiles] = await Promise.all([selectedImages(values, "cover", 1), selectedImages(values, "gallery", 4)]);
    if (retainedGallery.length + galleryFiles.length > 4) throw fieldError("gallery", "Bộ ảnh xưởng có tối đa 4 ảnh. Bỏ chọn ảnh cũ trước khi thêm ảnh mới.");
    const [coverImageUrl] = await uploadCover(coverFiles);
    const gallery = await uploadGallery(galleryFiles);
    const removedCover = workshop.coverImageUrl && !values.has("keepCover");
    const changedGallery = retainedGallery.length !== workshop.galleryImages.length || gallery.length > 0;
    const response = await write("/artisans/me", {
      expectedVersion: workshop.reviewVersion,
      ...(workshopName !== (workshop.pendingIdentity?.workshopName ?? workshop.workshopName) && { workshopName }),
      ...(address !== (workshop.pendingIdentity?.address ?? workshop.address) && { address }),
      artisanTitle: values.get("artisanTitle").trim() || null,
      experienceYears: years,
      ...(changedLatitude && { latitude }),
      ...(changedLongitude && { longitude }),
      familyHistory: values.get("familyHistory").trim() || null, openingHours: values.get("openingHours").trim(),
      isOpenForVisitors: values.has("isOpenForVisitors"),
      ...(coverImageUrl || removedCover ? { coverImageUrl: coverImageUrl ?? null } : {}),
      ...(changedGallery && { galleryImages: [...retainedGallery, ...gallery] }),
    }, "PATCH");
    const hasPendingIdentity = Boolean(response?.data?.pendingIdentity);
    const message = hasPendingIdentity
      ? "Đã lưu hồ sơ và gửi đề nghị đổi định danh để Ban quản lý duyệt."
      : "Đã lưu thông tin hồ sơ xưởng.";
    if (inlineFeedback) {
      inlineFeedback.textContent = message;
      inlineFeedback.classList?.toggle?.("is-identity", hasPendingIdentity);
      inlineFeedback.hidden = false;
    }
    if (workshop.id) {
      recentProfileFeedback.set(workshop.id, {
        message,
        hasPendingIdentity,
        at: Date.now(),
      });
    }
    return { message };
  });
  const inlineFeedback = profile.querySelector?.("[data-profile-feedback]");
  if (inlineFeedback && initialFeedback?.message) {
    inlineFeedback.textContent = initialFeedback.message;
    inlineFeedback.classList?.toggle?.("is-identity", Boolean(initialFeedback.hasPendingIdentity));
    inlineFeedback.hidden = false;
  }
  for (const name of ["workshopName", "artisanTitle", "experienceYears", "familyHistory", "address", "latitude", "longitude", "openingHours"]) {
    profile.elements.namedItem(name).value = workshop.pendingIdentity?.[name] ?? workshop[name] ?? "";
  }
  // Existing coordinates may predate the current range rules.
  for (const [name, valid] of [["latitude", validVietnamLatitude(originalLatitude)], ["longitude", validVietnamLongitude(originalLongitude)]]) {
    if (valid) continue;
    const field = profile.elements.namedItem(name);
    field.removeAttribute("min");
    field.removeAttribute("max");
  }
  profile.elements.namedItem("isOpenForVisitors").checked = workshop.isOpenForVisitors;
  const coordsRow = profile.querySelector?.(".workshop-coordinates");
  if (workshop.verificationStatus === "APPROVED" && coordsRow) {
    const note = paragraph("Thay đổi tên xưởng, địa chỉ hoặc tọa độ sẽ chuyển sang hàng đợi Ban quản lý duyệt. Trang công khai giữ nguyên thông tin cũ cho tới khi được duyệt.");
    note.className = "field-hint";
    coordsRow.after(note);
  }
  if (coordsRow) {
    mountCoordinatePicker({
      latInput: profile.elements.namedItem("latitude"),
      lngInput: profile.elements.namedItem("longitude"),
      after: coordsRow,
    });
  }
  mountMediaPicker(profile, "cover", [workshop.coverImageUrl].filter(Boolean), "keepCover", "Ảnh bìa hiện tại", () => "Giữ ảnh bìa");
  mountMediaPicker(profile, "gallery", workshop.galleryImages, "keepGallery", "Bộ ảnh xưởng hiện tại", index => "Giữ ảnh " + (index + 1));
  return profile;
}

function mountCertificates(target, workshop, { form, button, expand }) {
  if (!workshop.certificates.length) {
    target.append(createEmptyState({ title: "Xưởng chưa có chứng nhận.", compact: true }));
  }
  for (const item of workshop.certificates) {
    const entry = card(target, item.title, `${item.issuingAuthority} · ${item.issuedYear}`);
    pictures(entry, [item.certificateImageUrl], "Ảnh chứng nhận");
    entry.append(button("Gỡ chứng nhận", () => write("/artisans/me/certificates/" + encodeURIComponent(item.id), undefined, "DELETE")));
  }
  expand(target, {
    key: "new-certificate", label: "Thêm chứng nhận",
    mount: details => {
      const uploadCertificate = createImageUploader("images");
      details.append(form(`
      <label>Tên chứng nhận<input name="title" maxlength="200" required></label>
      <label>Đơn vị cấp<input name="issuingAuthority" maxlength="200" required></label>
       <label>Năm cấp<input name="issuedYear" type="number" min="1800" max="${new Date().getFullYear()}" step="1" required></label>
      <label>Ảnh chứng nhận<input name="images" type="file" accept="${imageTypes}" required><span class="field-hint">Chọn ảnh từ máy (JPG, PNG, WebP)</span></label>`, "Lưu chứng nhận", async values => {
        const title = values.get("title").trim();
        const issuingAuthority = values.get("issuingAuthority").trim();
        if (!title) throw fieldError("title", "Nhập tên chứng nhận.");
        if (!issuingAuthority) throw fieldError("issuingAuthority", "Nhập đơn vị cấp.");
        const issuedYear = Number(values.get("issuedYear"));
        if (!Number.isInteger(issuedYear) || issuedYear < 1800 || issuedYear > new Date().getFullYear()) {
          throw fieldError("issuedYear", `Nhập năm cấp từ 1800 đến ${new Date().getFullYear()}.`);
        }
        const files = await selectedImages(values, "images", 1);
        if (!files.length) throw fieldError("images", "Chọn ảnh chứng nhận.");
        const [certificateImageUrl] = await uploadCertificate(files);
        return write("/artisans/me/certificates", { title, issuingAuthority, issuedYear, certificateImageUrl });
      }));
    },
  });
}

function stepLines(text) {
  return text.split(/\r?\n/).map(title => title.trim()).filter(Boolean);
}

function productPrice(price, saleUnit) {
  const formatted = formatPrice(price);
  if (formatted === "Liên hệ") return formatted;
  const unit = saleUnitLabel(saleUnit);
  return unit ? `${formatted} / ${unit}` : formatted;
}

function saveProduct(product, data) {
  if (!product) return write("/products", data);
  return write("/products/" + encodeURIComponent(product.id), {
    ...data, expectedStockQuantity: product.stockQuantity, expectedRevision: product.revision,
  }, "PUT");
}

async function republishProduct(product) {
  const { name, slug, categoryId, weaveType, rawMaterial, description, culturalStory, productionSteps,
    pricingMode, price, saleUnit, stockQuantity, mediaUrls, isUniquePiece } = product;
  await saveProduct(product, {
    name, slug, categoryId, weaveType, rawMaterial, description, culturalStory,
    ...(productionSteps.length && { productionSteps }),
    pricingMode, price, saleUnit, stockQuantity, mediaUrls, isUniquePiece, isPublished: true,
  });
  return productListUpdate;
}

export function productForm(form, categories, product) {
  const uploadProductImages = createImageUploader("images");
  const editor = form(`
    <label>Tên sản phẩm<input name="name" maxlength="255" required></label>
    <label>Mã đường dẫn<input name="slug" maxlength="280" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" title="${slugError}" placeholder="Tự tạo từ tên nếu để trống"></label>
    <p class="field-hint" data-slug-preview></p>
    <label>Phân loại<select name="categoryId"></select></label>
    <label>Loại lụa<select name="weaveType"></select></label>
    <label>Chất liệu<input name="rawMaterial" maxlength="150" required></label>
    <label>Mô tả<textarea name="description" maxlength="20000"></textarea></label>
    <label>Câu chuyện sản phẩm<textarea name="culturalStory" maxlength="20000"></textarea></label>
    <fieldset class="production-editor">
      <legend>Quy trình cho các lô mới</legend>
      <label>Công đoạn theo thứ tự
        <textarea name="productionSteps" rows="6" maxlength="${maxProductionSteps * 151}" required></textarea>
      </label>
      <p>Mỗi dòng là một công đoạn, tối đa ${maxProductionSteps} dòng. Bạn có thể đổi thứ tự để phù hợp với mặt hàng.</p>
      <div class="trade-toolbar">
        <button class="text-button" type="button" data-reset-steps>Khôi phục 5 công đoạn mặc định</button>
        <span class="field-hint" data-step-count></span>
      </div>
    </fieldset>
    <label>Cách niêm yết<select name="pricingMode">${Object.entries(pricingModeLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
    <label>Giá bán (đồng)<input name="price" type="number" min="0" max="9999999999.99" step="0.01"></label>
    <label>Đơn vị bán<select name="saleUnit"></select></label>
     <label>Số lượng còn hàng<input name="stockQuantity" type="number" min="0" max="2147483647" step="1" required></label>
     <p class="field-hint" data-unique-stock-hint hidden></p>
    <label>Thêm ảnh sản phẩm, tối đa 4 ảnh mới<input name="images" type="file" accept="${imageTypes}" multiple><span class="field-hint">Chọn ảnh từ máy (JPG, PNG, WebP)</span></label>
    <label class="trade-choice"><input name="isUniquePiece" type="checkbox"> Sản phẩm độc bản</label>
    <label class="trade-choice"><input name="isPublished" type="checkbox"> Hiển thị trong danh mục</label>`, product ? "Lưu sản phẩm" : "Đăng sản phẩm", async values => {
    const name = values.get("name").trim();
    const slug = resolveSlug(name, values.get("slug"), product?.slug);
    const rawMaterial = values.get("rawMaterial").trim();
    if (!name) throw fieldError("name", "Nhập tên sản phẩm.");
    if (!rawMaterial) throw fieldError("rawMaterial", "Nhập chất liệu sản phẩm.");
    if (!slug || slug === "mine") throw fieldError("slug", "Nhập mã đường dẫn hợp lệ từ chữ thường không dấu, chữ số và dấu gạch nối.");
    const productionSteps = stepLines(values.get("productionSteps"));
    if (!productionSteps.length || productionSteps.length > maxProductionSteps || productionSteps.some(title => title.length > 150)) {
      throw fieldError("productionSteps", `Nhập từ 1 đến ${maxProductionSteps} công đoạn, mỗi tên tối đa 150 ký tự.`);
    }
    if (new Set(productionSteps.map(productionStepKey)).size !== productionSteps.length) throw fieldError("productionSteps", "Tên các công đoạn phải khác nhau.");
    const pricingMode = values.get("pricingMode");
    const priceValue = pricingMode === "CONTACT" ? null : values.get("price");
    const stockQuantity = Number(values.get("stockQuantity"));
    if (pricingMode === "FIXED" && !validMoneyInput(price)) {
      throw fieldError("price", "Nhập giá từ 0 đến 9.999.999.999,99 đồng, tối đa 2 chữ số thập phân, không dùng số mũ.");
    }
    if (!values.get("stockQuantity") || !Number.isInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 2147483647) {
      throw fieldError("stockQuantity", "Nhập số lượng nguyên từ 0 đến 2.147.483.647.");
    }
    if (values.has("isUniquePiece") && stockQuantity > 1) {
      throw fieldError("stockQuantity", "Sản phẩm độc bản chỉ có tồn kho tối đa là 1.");
    }
    const retained = retainedImages(values, "keepMedia", product?.mediaUrls ?? []);
    const files = await selectedImages(values, "images", 4);
    if (retained.length + files.length > maxProductImages) {
      throw fieldError("images", `Sản phẩm có tối đa ${maxProductImages} ảnh. Bỏ chọn ảnh cũ trước khi thêm ảnh mới.`);
    }
    const mediaUrls = [...retained, ...await uploadProductImages(files)];
    const data = {
      name, slug, mediaUrls, productionSteps, categoryId: values.get("categoryId") || null, weaveType: values.get("weaveType"),
      rawMaterial, description: values.get("description").trim() || null,
      culturalStory: values.get("culturalStory").trim() || null, pricingMode, price: priceValue,
      saleUnit: values.get("saleUnit"), stockQuantity, isUniquePiece: values.has("isUniquePiece"), isPublished: values.has("isPublished"),
    };
    await saveProduct(product, data);
    if (!product) {
      editor.reset();
    }
    return productListUpdate;
  });
  const fields = editor.elements;
  mountQuickPicks(fields.namedItem("rawMaterial"), "Chọn nhanh chất liệu", materialPicks);
  const productionSteps = fields.namedItem("productionSteps");
  productionSteps.defaultValue = productionStepTitles(product?.productionSteps).join("\n");
  const category = fields.namedItem("categoryId");
  category.add(new Option("Chưa chọn", ""));
  for (const item of categories) category.add(new Option(item.name, item.id));
  for (const [value, label] of Object.entries(weaveTypes)) fields.namedItem("weaveType").add(new Option(label, value));
  for (const [value, label] of Object.entries(saleUnits)) fields.namedItem("saleUnit").add(new Option(label, value));
  for (const name of ["name", "slug", "categoryId", "weaveType", "rawMaterial", "description", "culturalStory", "pricingMode", "price", "saleUnit", "stockQuantity"]) {
    if (product?.[name] == null) continue;
    const field = fields.namedItem(name);
    field.value = product[name];
    if (field.options) {
      for (const option of field.options) option.defaultSelected = option.selected;
    } else field.defaultValue = field.value;
  }
  if (!product) {
    fields.namedItem("stockQuantity").defaultValue = "0";
    fields.namedItem("rawMaterial").defaultValue = "Tơ tằm";
  }
  fields.namedItem("isUniquePiece").defaultChecked = Boolean(product?.isUniquePiece);
  fields.namedItem("isPublished").defaultChecked = product?.isPublished ?? true;
  mountMediaPicker(editor, "images", product?.mediaUrls ?? [], "keepMedia", "Ảnh hiện có · ảnh đầu là ảnh bìa", index => "Giữ ảnh " + (index + 1));
  const price = fields.namedItem("price");
  const pricing = fields.namedItem("pricingMode");
  const saleUnit = fields.namedItem("saleUnit");
  const updatePreview = mountMoneyPreview(price, {
    label: "Giá hiển thị", format: value => productPrice(value, saleUnit.value),
    disabledText: "Khách có thể gửi yêu cầu báo giá.",
  });
  function syncPrice() {
    price.required = pricing.value === "FIXED";
    price.disabled = !price.required;
    if (price.disabled) clearFormFieldError(price);
    price.closest("label").hidden = price.disabled;
    updatePreview();
  }
  const stockInput = fields.namedItem("stockQuantity");
  const isUniquePiece = fields.namedItem("isUniquePiece");
  const uniqueStockHint = editor.querySelector("[data-unique-stock-hint]");
  function syncUniquePiece() {
    const unique = Boolean(isUniquePiece.checked);
    stockInput.max = unique ? "1" : "2147483647";
    if (uniqueStockHint) {
      uniqueStockHint.hidden = !unique;
      uniqueStockHint.textContent = unique ? "Sản phẩm độc bản có tồn kho tối đa 1." : "";
    }
    if (!unique) clearFormFieldError(stockInput);
  }
  isUniquePiece.addEventListener("change", syncUniquePiece);
  pricing.addEventListener("change", syncPrice);
  saleUnit.addEventListener("change", updatePreview);
  editor.addEventListener("reset", () => queueMicrotask(() => { syncPrice(); syncSlug(); syncSteps(); syncUniquePiece(); }));
  syncPrice();
  syncUniquePiece();
  const name = fields.namedItem("name");
  const slug = fields.namedItem("slug");
  if (product) slug.placeholder = "Để trống để giữ mã hiện tại";
  const slugPreview = editor.querySelector("[data-slug-preview]");
  function syncSlug() {
    const candidate = resolveSlug(name.value, slug.value, product?.slug);
    const valid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(candidate) && candidate !== "mine" && candidate.length <= 280;
    slugPreview.textContent = valid ? "Đường dẫn dự kiến: " + productPagePath(candidate)
      : (slug.value || name.value.trim()) ? "Tên hoặc mã hiện tại không tạo được đường dẫn hợp lệ. Hãy sửa ô mã đường dẫn." : "";
  }
  name.addEventListener("input", syncSlug);
  slug.addEventListener("input", syncSlug);
  function trimSlug() {
    const trimmed = slug.value.trim();
    if (trimmed !== slug.value) {
      slug.value = trimmed;
      syncSlug();
    }
  }
  slug.addEventListener("blur", trimSlug);
  slug.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) trimSlug();
  });
  syncSlug();
  const steps = fields.namedItem("productionSteps");
  const count = editor.querySelector("[data-step-count]");
  const syncSteps = () => { count.textContent = `${stepLines(steps.value).length}/${maxProductionSteps} công đoạn`; };
  steps.addEventListener("input", syncSteps);
  editor.querySelector("[data-reset-steps]").addEventListener("click", () => {
    steps.value = productionStepTitles().join("\n");
    steps.dispatchEvent(new Event("input", { bubbles: true }));
  });
  syncSteps();
  return editor;
}

function renderProduct(target, product, categories, tools, pageSignal, { isSuspended, isStorefrontVisible }) {
  const visibility = !product.isPublished ? "Đang ẩn"
    : isSuspended ? "Tạm ẩn do xưởng bị đình chỉ"
    : isStorefrontVisible ? "Đang công bố" : "Không hiển thị trong danh mục công khai";
  const isContact = product.pricingMode === "CONTACT";
  const panel = card(target, product.name, [categories.find(item => item.id === product.categoryId)?.name,
    product.weaveType && weaveTypeLabel(product.weaveType), !isContact && productPrice(product.price, product.saleUnit)].filter(Boolean).join(" · "));
  panel.classList.add("workshop-product");
  const badges = document.createElement("div");
  badges.className = "product-status-badges";
  for (const label of [visibility, product.isUniquePiece && "Độc bản", isContact && "Báo giá liên hệ", product.pricingMode === "FIXED" && product.stockQuantity <= 0 && "Hết hàng"].filter(Boolean)) {
    const badge = document.createElement("span");
    badge.textContent = label;
    badges.append(badge);
  }
  panel.append(badges, paragraph(`Tồn kho ${product.stockQuantity} · ${productionStepTitles(product.productionSteps).length} công đoạn`));
  // Buyers can only order the part of the stock that has a completed journal.
  const recording = product.recordingQuantity ?? 0;
  const unlotted = isContact ? 0 : Math.max(0, product.stockQuantity - product.coveredQuantity - recording - (product.hiddenQuantity ?? 0));
  if (!isContact && product.stockQuantity > 0) {
    panel.append(paragraph(`Đã có nhật ký, đang mở bán ${product.coveredQuantity} · Đang ghi nhật ký ${recording} · Chưa có lô ${unlotted}`));
    if (product.hasHiddenLot) panel.append(paragraph("Có lô đang bị Ban quản lý ẩn nên hàng thuộc lô đó không mở bán."));
  }
  pictures(panel, product.mediaUrls.slice(0, 4), product.name);
  if (product.isPublished && !isSuspended) {
    const actions = document.createElement("div");
    actions.className = "trade-toolbar product-manage-actions";
    const link = document.createElement("a");
    link.href = isStorefrontVisible ? productPagePath(product.slug) : "/trace/product/" + productTraceSegment(product.slug);
    link.className = "text-link";
    link.textContent = isStorefrontVisible ? "Xem trang sản phẩm" : "Xem trang quy trình";
    actions.append(link, tools.button("Ẩn sản phẩm", async () => {
      await write("/products/" + encodeURIComponent(product.id), undefined, "DELETE");
      return productListUpdate;
    }, "button", {
      variant: "warning-outline",
      confirm: {
        title: "Ẩn sản phẩm khỏi danh mục",
        message: "Ẩn sản phẩm “" + product.name + "” khỏi danh mục công khai? Bạn có thể công bố lại sau trong mục Quản lý sản phẩm.",
        confirmLabel: "Ẩn sản phẩm",
        cancelLabel: "Giữ hiển thị",
        tone: "warning",
      },
    }));
    panel.append(actions);
  } else if (!isSuspended) panel.append(tools.button("Công bố lại", () => republishProduct(product)));
  if (!isSuspended) tools.expand(panel, {
    key: "edit-product-" + product.id, label: "Sửa sản phẩm",
    mount: details => details.append(productForm(tools.form, categories, product)),
  }, pageSignal);
  const key = "product-batches-" + product.id;
  tools.expand(panel, {
    key, label: "Quản lý nhật ký lô",
    mount(details) {
      if (!isSuspended) {
        details.append(paragraph("Nhật ký lô công khai ngay khi tạo: khách xem được trên trang sản phẩm; ai có mã lô vẫn xem được kể cả khi sản phẩm đang ẩn. Để người mua sỉ theo dõi đơn của họ, hãy tạo lô từ đơn được phân công."), createBatchForm(tools.form, { productId: product.id, quantity: unlotted || undefined }));
      }
      tools.list(details, {
        key, path: "/traceability/mine?" + new URLSearchParams({ productId: product.id }),
        label: "lô của " + product.name, empty: "Sản phẩm chưa có lô.",
        render(rows, batchTarget) {
          for (const batch of rows) {
            renderBatch(
              batchTarget,
              batch,
              tools,
              isSuspended
                ? { canCancel: false, canEditQuantity: false, readOnly: true }
                : { canCancel: true, canEditQuantity: true },
            );
          }
        },
      }, pageSignal);
    },
  }, pageSignal);
  if (unlotted > 0 && !isSuspended) {
    const lots = panel.lastElementChild;
    const shortcut = document.createElement("button");
    shortcut.type = "button";
    shortcut.className = "button button-outline";
    shortcut.textContent = `Tạo lô cho ${unlotted} sản phẩm chưa có lô`;
    const focusForm = () => lots.querySelector('[name="batchCode"]')?.focus();
    shortcut.addEventListener("click", () => {
      if (lots.open) return focusForm();
      lots.addEventListener("toggle", focusForm, { once: true });
      lots.open = true;
    });
    const hint = paragraph("Lô chỉ mở bán sau khi ghi đủ công đoạn, có ảnh minh chứng và bấm Hoàn thành lô.");
    hint.className = "field-hint";
    lots.before(shortcut, hint);
  }
}
