import { saleUnitLabel } from "../../data/display-labels.js";
import { confirmAction, formatPrice } from "../../components/ui.js";
import { getCatalogProduct } from "../../api/catalog.js";
import { clearFormFieldError } from "../../components/form-errors.js";
import { referenceProductPrice } from "../../components/reference-product-card.js";
import { mediaUrl } from "../../api/http.js";
import { vietnamToday } from "../../data/input-values.js";
import { productPagePath, quoteJournalPath, quotePagePath, sitePaths } from "../../site-paths.js";
import { reviewForm } from "../reviews.page.js";
import { allocationPreview, bidText, card, createAllocationMeter, get, hasQuoteJournal, markQuoteCard, paragraph, progressStatus, quoteExpired, quoteLabel, quoteMeta, quoteProgress, renderBidBadges, statusPill, summarizeBidHighlights, updateAllocationMeter, workshopName, write } from "./view.js";
import { allocatedPriceCents, decimalFromCents } from "../../data/quote-pricing.js";
import { formatUtcDateVN } from "../../data/formatters.js";
import { bidImageAudience, draftImageAudience, imageGallery, mountImageSelection, quoteImageAudience, saveDraftAttachments } from "./images.js";
import { mountDraftDetails, mountQuoteDetailFields, quoteDetails, quoteSpecificationsField } from "./buyer-draft.js";
import { weaveTypes } from "../../data/weave-types.js";
import { request } from "../../api/http.js";

const broadcastConfirmation = {
  title: "Gửi rộng yêu cầu?", message: "Tất cả xưởng đủ điều kiện có thể xem yêu cầu và ảnh đính kèm.",
  confirmLabel: "Gửi rộng", cancelLabel: "Xem lại", tone: "warning",
};

function deliveryConfirmation(routing, workshops) {
  if (routing === "broadcast") return broadcastConfirmation;
  const audience = routing === "dispatch" ? "Ban quản lý"
    : routing === "matching" ? "Các xưởng có sản phẩm cùng loại lụa"
    : [...workshops.values()].join(", ");
  return {
    title: "Gửi yêu cầu đặt sỉ?", message: audience + " sẽ xem được yêu cầu và ảnh đính kèm.",
    confirmLabel: "Xác nhận gửi", cancelLabel: "Xem lại",
  };
}

const cancellableStatuses = ["DRAFT", "PENDING_DISPATCH", "SENT_TO_ARTISANS", "ARTISANS_BIDDING"];

async function withQuoteConflict(action) {
  try {
    return await action();
  } catch (error) {
    if (error.status === 409 && !/tải lại/i.test(error.message)) {
      error.message += " Hãy tải lại yêu cầu để kiểm tra thông tin mới nhất.";
    }
    throw error;
  }
}

const workshopFields = `<fieldset class="quote-workshops">
  <legend>Chọn xưởng nhận yêu cầu</legend>
  <p role="status" data-workshop-selection></p>
  <ul class="quote-selected-workshops"></ul>
  <div data-workshop-options></div>
</fieldset>`;

const quoteImageFields = `
  <div data-image-selection></div>
  <label>Ảnh mẫu / logo đính kèm (tối đa 4 ảnh)<input name="attachments" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
  <label>Liên kết ảnh công khai<input name="attachmentUrl" type="url" maxlength="500" placeholder="https://…" pattern="https?://.+" title="Nhập liên kết bắt đầu bằng http:// hoặc https://"></label>`;

function mountQuoteImageSelection(form, options) {
  return mountImageSelection(form.querySelector("[data-image-selection]"), form.elements.namedItem("attachments"), {
    externalField: form.elements.namedItem("attachmentUrl"), ...options,
  });
}

function mountWorkshopPicker(form, list, key, selected, onChange) {
  const count = form.querySelector("[data-workshop-selection]");
  const options = form.querySelector("[data-workshop-options]");
  const summary = form.querySelector(".quote-selected-workshops");
  function updateSelection() {
    count.textContent = `Đã chọn ${selected.size} xưởng`;
    summary.hidden = !selected.size;
    for (const choice of options.querySelectorAll('input[type="checkbox"]')) choice.checked = selected.has(choice.value);
    summary.replaceChildren(...Array.from(selected, ([id, name]) => {
      const item = document.createElement("li");
      const remove = document.createElement("button");
      remove.className = "text-button";
      remove.type = "button";
      remove.textContent = "Bỏ chọn";
      remove.setAttribute("aria-label", "Bỏ chọn " + name);
      remove.addEventListener("click", () => {
        remove.dispatchEvent(new Event("change", { bubbles: true }));
        selected.delete(id);
        updateSelection();
        const next = [...options.querySelectorAll('input[type="checkbox"]')].find(choice => choice.value === id)
          || summary.querySelector("button") || form.querySelector('[type="submit"]');
        next?.focus();
      });
      item.append(document.createTextNode(name), remove);
      return item;
    }));
    onChange?.();
  }
  updateSelection();
  list(options, {
    key, path: "/artisans", auth: false, label: "xưởng nhận yêu cầu",
    empty: "Chưa có xưởng nhận yêu cầu đặt sỉ.",
    render(workshops, target) {
      for (const workshop of workshops) {
        const label = document.createElement("label");
        label.className = "trade-choice";
        const choice = document.createElement("input");
        choice.type = "checkbox";
        choice.value = workshop.id;
        choice.checked = selected.has(workshop.id);
        choice.addEventListener("change", () => {
          if (choice.checked) selected.set(workshop.id, workshop.workshopName);
          else selected.delete(workshop.id);
          updateSelection();
        });
        label.append(choice, workshop.workshopName);
        target.append(label);
      }
    },
  });
}

function selectedWorkshopIds(selected) {
  if (selected.size > 100) throw new Error("Chọn tối đa 100 xưởng cho mỗi yêu cầu.");
  return [...selected.keys()];
}

export function quoteRouting(routing, isDraft, selected, weaveType) {
  function invalid(name, message) {
    throw Object.assign(new Error(message), { fields: [{ name, message }] });
  }
  if (!["direct", "matching", "dispatch", "broadcast"].includes(routing)) {
    invalid("routing", "Chọn hình thức gửi yêu cầu.");
  }
  if (!isDraft && routing === "direct" && !selected.size) {
    invalid("routing", "Hãy chọn ít nhất một xưởng bên dưới hoặc đổi hình thức gửi.");
  }
  if (!isDraft && routing === "matching" && !weaveType) {
    invalid("preferredWeaveType", "Chọn loại lụa để tìm xưởng có sản phẩm cùng loại.");
  }
  if (!isDraft && routing === "broadcast" && weaveType) {
    invalid("preferredWeaveType", "Bỏ chọn loại lụa để gửi rộng hoặc chọn gửi xưởng có sản phẩm cùng loại lụa.");
  }
  return {
    submitMode: isDraft ? "DRAFT" : routing === "dispatch" ? "DISPATCH" : "SEND",
    ...(routing === "direct" && selected.size && { artisanIds: selectedWorkshopIds(selected) }),
  };
}

async function draftSource(query, signal) {
  const sample = query.get("mau");
  const slug = sample || query.get("san-pham");
  if (!slug) return null;
  if (slug.length > 280 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Đường dẫn mẫu lụa không hợp lệ.");
  const reference = Boolean(sample);
  const product = await getCatalogProduct(slug, reference, signal);
  return { reference, product };
}

const CUSTOM_TITLE_VALUE = "__custom__";

const quoteCreateSelectFields = `
  <div class="quote-pair">
    <label>Sản phẩm cần đặt<select name="title" required><option value="">-- Chọn sản phẩm các xưởng đang có --</option></select></label>
    <label>Loại lụa<select name="preferredWeaveType"><option value="">Chọn loại lụa</option>${Object.entries(weaveTypes).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
  </div>
  <label data-custom-title-wrap hidden>Tên sản phẩm theo yêu cầu<input name="customTitle" maxlength="255" placeholder="Ví dụ: Khăn lụa in logo Trường Đại học Công nghệ" disabled></label>
  <div class="quote-pair">
    <div class="quote-qty-cell"><label>Số lượng<input name="targetQuantity" type="number" min="1" max="2147483647" step="1" required></label></div>
    <label>Ngày cần hàng<input name="deadline" type="date" required></label>
  </div>`;

export function buildProductWorkshopIndex(products = []) {
  const byName = new Map();
  for (const product of products) {
    const name = typeof product?.name === "string" ? product.name.trim() : "";
    if (!name) continue;
    const key = name.toLocaleLowerCase("vi");
    if (!byName.has(key)) {
      byName.set(key, {
        name,
        weaveType: product.weaveType || "",
        workshops: new Map(),
      });
    }
    const entry = byName.get(key);
    if (!entry.weaveType && product.weaveType) entry.weaveType = product.weaveType;
    const artisanId = product.artisan?.id;
    const workshopName = product.artisan?.workshopName?.trim();
    if (artisanId && workshopName && !entry.workshops.has(artisanId)) {
      entry.workshops.set(artisanId, { id: artisanId, workshopName });
    }
  }
  return [...byName.values()]
    .map(entry => ({
      name: entry.name,
      weaveType: entry.weaveType,
      workshops: [...entry.workshops.values()].sort((a, b) => a.workshopName.localeCompare(b.workshopName, "vi")),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export function workshopsForProduct(index = [], selectedTitle = "") {
  const key = typeof selectedTitle === "string" ? selectedTitle.trim().toLocaleLowerCase("vi") : "";
  if (!key) return [];
  return index.find(entry => entry.name.toLocaleLowerCase("vi") === key)?.workshops ?? [];
}

export function resolveCandidateWorkshops(
  productIndex = [],
  selectedTitle = "",
  { initialTitle = "", pinnedWorkshops = [], allWorkshops = [], customMode = false } = {},
) {
  const mergeUnique = (lists) => {
    const byId = new Map();
    for (const list of lists) {
      for (const item of list ?? []) {
        if (item?.id && item?.workshopName && !byId.has(item.id)) {
          byId.set(item.id, { id: item.id, workshopName: item.workshopName });
        }
      }
    }
    return [...byId.values()].sort((a, b) => a.workshopName.localeCompare(b.workshopName, "vi"));
  };
  if (customMode) return mergeUnique([pinnedWorkshops, allWorkshops]);
  const cleanTitle = typeof selectedTitle === "string" ? selectedTitle.trim() : "";
  if (!cleanTitle) return [];
  const matches = workshopsForProduct(productIndex, cleanTitle);
  const matchesInitial = Boolean(
    initialTitle && cleanTitle.toLocaleLowerCase("vi") === initialTitle.trim().toLocaleLowerCase("vi"),
  );
  if (matchesInitial && pinnedWorkshops.length) {
    return mergeUnique([matches, pinnedWorkshops]);
  }
  return matches;
}

async function loadAllPublishedProducts(signal) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const result = await request(`/products?limit=100&page=${page}`, { signal });
    const rows = Array.isArray(result?.data) ? result.data : [];
    all.push(...rows);
    if (!result?.pagination?.hasNext || !rows.length) break;
  }
  return all;
}

function mountProductFilteredWorkshopPicker(
  form,
  productIndex,
  titleSelect,
  weaveSelect,
  selected,
  onChange,
  { initialTitle = "", pinnedWorkshops = [], allWorkshops = [] } = {},
) {
  const count = form.querySelector("[data-workshop-selection]");
  const options = form.querySelector("[data-workshop-options]");
  const summary = form.querySelector(".quote-selected-workshops");

  function updateSummary() {
    count.textContent = `Đã chọn ${selected.size} xưởng`;
    summary.hidden = !selected.size;
    for (const choice of options.querySelectorAll('input[type="checkbox"]')) {
      choice.checked = selected.has(choice.value);
    }
    summary.replaceChildren(...Array.from(selected, ([id, name]) => {
      const item = document.createElement("li");
      const remove = document.createElement("button");
      remove.className = "text-button";
      remove.type = "button";
      remove.textContent = "Bỏ chọn";
      remove.setAttribute("aria-label", "Bỏ chọn " + name);
      remove.addEventListener("click", () => {
        remove.dispatchEvent(new Event("change", { bubbles: true }));
        selected.delete(id);
        updateSummary();
        const next = [...options.querySelectorAll('input[type="checkbox"]')].find(choice => choice.value === id)
          || summary.querySelector("button") || form.querySelector('[type="submit"]');
        next?.focus();
      });
      item.append(document.createTextNode(name), remove);
      return item;
    }));
    onChange?.();
  }

  function syncBySelectedProduct({ autoFillWeave = true } = {}) {
    const rawValue = titleSelect.value;
    const customMode = rawValue === CUSTOM_TITLE_VALUE;
    const chosenTitle = customMode ? "" : rawValue.trim();
    options.replaceChildren();
    if (!customMode && !chosenTitle) {
      selected.clear();
      const hint = document.createElement("p");
      hint.className = "field-hint";
      hint.textContent = "Hãy chọn sản phẩm cần đặt ở trên để xem các xưởng đang bán mặt hàng này.";
      options.append(hint);
      updateSummary();
      return;
    }

    if (!customMode) {
      const entry = productIndex.find(item => item.name.toLocaleLowerCase("vi") === chosenTitle.toLocaleLowerCase("vi"));
      if (autoFillWeave && entry?.weaveType && weaveSelect) {
        weaveSelect.value = entry.weaveType;
        clearFormFieldError(weaveSelect);
      }
    }

    const matches = resolveCandidateWorkshops(productIndex, chosenTitle, {
      initialTitle,
      pinnedWorkshops,
      allWorkshops,
      customMode,
    });
    const allowedIds = new Set(matches.map(w => w.id));
    for (const id of [...selected.keys()]) {
      if (!allowedIds.has(id)) selected.delete(id);
    }

    if (!matches.length) {
      const hint = document.createElement("p");
      hint.className = "field-hint";
      hint.textContent = "Chưa có xưởng bán sẵn sản phẩm này trên hệ thống. Bạn có thể chọn Ban quản lý điều phối.";
      options.append(hint);
      updateSummary();
      return;
    }

    if (!customMode && matches.length === 1 && selected.size === 0) {
      selected.set(matches[0].id, matches[0].workshopName);
    }

    for (const workshop of matches) {
      const label = document.createElement("label");
      label.className = "trade-choice";
      const choice = document.createElement("input");
      choice.type = "checkbox";
      choice.value = workshop.id;
      choice.checked = selected.has(workshop.id);
      choice.addEventListener("change", () => {
        if (choice.checked) selected.set(workshop.id, workshop.workshopName);
        else selected.delete(workshop.id);
        updateSummary();
      });
      label.append(choice, workshop.workshopName);
      options.append(label);
    }
    updateSummary();
  }

  titleSelect.addEventListener("change", () => syncBySelectedProduct({ autoFillWeave: true }));
  syncBySelectedProduct({ autoFillWeave: false });
}

export async function buyerView(root, { form, query, signal }) {
  const create = card(root, "Tạo yêu cầu", "Gửi yêu cầu để nhận báo giá. Bạn sẽ chọn xưởng và chốt giá trước khi sản xuất.", "h2");
  create.classList.add("quote-create");
  const [source, publishedProducts, artisansRes] = await Promise.all([
    draftSource(query, signal).catch(error => ({ error })),
    loadAllPublishedProducts(signal).catch(() => []),
    request("/artisans", { signal }).catch(() => null),
  ]);
  if (signal.aborted) return;
  const productIndex = buildProductWorkshopIndex(publishedProducts);
  const allWorkshops = Array.isArray(artisansRes?.data)
    ? artisansRes.data.filter(w => w?.id && w?.workshopName).map(w => ({ id: w.id, workshopName: w.workshopName }))
    : [];
  const sample = source?.product;
  const listedPrice = sample?.price == null ? "" : "Giá niêm yết tham khảo · " + (
    source.reference ? referenceProductPrice(sample) : formatPrice(sample.price, saleUnitLabel(sample.saleUnit))
  );
  const priceNote = listedPrice ? `${listedPrice} (mẫu ${sample.name})\n\n` : "";
  const selectedWorkshops = new Map();
  const customName = (query.get("ten") || "").trim().slice(0, 120);
  const workshopNameParam = (query.get("xuongTen") || "").trim().slice(0, 150);
  const workshopIdParam = (query.get("xuong") || "").trim();
  if (sample?.artisan?.id) selectedWorkshops.set(sample.artisan.id, sample.artisan.workshopName);
  if (!selectedWorkshops.size && workshopIdParam && /^[0-9a-f-]{36}$/i.test(workshopIdParam)) {
    const matched = allWorkshops.find(w => w.id === workshopIdParam);
    selectedWorkshops.set(workshopIdParam, matched?.workshopName || workshopNameParam || "Xưởng đã chọn");
  }
  const initialTitle = sample?.name || customName || "";
  const pinnedWorkshops = Array.from(selectedWorkshops, ([id, workshopName]) => ({ id, workshopName }));
  const fields = form(`
    ${quoteCreateSelectFields}
    ${quoteSpecificationsField}
    <details class="quote-optional-panel">
      <summary>Đính kèm ảnh mẫu / logo (tùy chọn, tối đa 4 ảnh)</summary>
      <p>${draftImageAudience} Khi gửi, quyền xem ảnh tải lên theo nơi nhận yêu cầu. Liên kết ảnh vẫn công khai.</p>
      ${quoteImageFields}
    </details>
    <fieldset class="quote-workshops quote-routing-grid">
      <legend>Hình thức gửi yêu cầu</legend>
      <label class="trade-choice"><input type="radio" name="routing" value="direct" checked> Chọn xưởng trực tiếp</label>
      <label class="trade-choice"><input type="radio" name="routing" value="matching"> Xưởng cùng loại lụa</label>
      <label class="trade-choice"><input type="radio" name="routing" value="dispatch"> Ban quản lý điều phối</label>
      <label class="trade-choice"><input type="radio" name="routing" value="broadcast"> Gửi rộng tất cả xưởng</label>
      <p data-matching-note hidden>Chọn loại lụa ở trên để gửi. Khi lưu nháp, bạn có thể để trống.</p>
      <p>Bấm "Lưu nháp" để giữ yêu cầu riêng và chỉnh sau.</p>
    </fieldset>
    ${workshopFields}`, "Gửi yêu cầu đặt sỉ", async (values, actionMode) => {
    const routing = values.get("routing") || "direct";
    const resolvedValues = new Map(values);
    if (resolvedValues.get("title") === CUSTOM_TITLE_VALUE) {
      const enteredTitle = String(values.get("customTitle") ?? "").trim();
      if (!enteredTitle) {
        const message = "Nhập tên sản phẩm theo yêu cầu riêng.";
        throw Object.assign(new Error(message), { fields: [{ name: "customTitle", message }] });
      }
      resolvedValues.set("title", enteredTitle);
    }
    const formValues = {
      get: name => resolvedValues.get(name) ?? values.get(name),
    };
    const { maxBudget, preferredWeaveType, ...details } = quoteDetails(formValues, priceNote);
    const isDraft = actionMode === "DRAFT";
    const delivery = quoteRouting(routing, isDraft, selectedWorkshops, preferredWeaveType);
    if (!isDraft && !await confirmAction({ ...deliveryConfirmation(routing, selectedWorkshops), signal })) return false;
    if (signal.aborted) return false;
    const attachmentUrls = await attachments.collect(values);
    if (signal.aborted) return false;
    const { data } = await write("/wholesale/quotes", {
      ...details,
      ...(maxBudget && { maxBudget }),
      ...(attachmentUrls.length && { attachmentUrls }),
      ...(preferredWeaveType && { preferredWeaveType }),
      ...delivery,
    });
    return quotePagePath(data.id);
  }, { primary: true, secondary: { label: "Lưu nháp", mode: "DRAFT" } });
  const attachments = mountQuoteImageSelection(fields, { signal });
  mountQuoteDetailFields(fields);

  const titleSelect = fields.elements.namedItem("title");
  const customTitleWrap = fields.querySelector("[data-custom-title-wrap]");
  const customTitleInput = fields.elements.namedItem("customTitle");
  const weaveType = fields.elements.namedItem("preferredWeaveType");
  const byWeaveGroup = new Map();
  for (const item of productIndex) {
    const groupLabel = weaveTypes[item.weaveType] || "Sản phẩm khác";
    if (!byWeaveGroup.has(groupLabel)) byWeaveGroup.set(groupLabel, []);
    byWeaveGroup.get(groupLabel).push(item);
  }
  for (const [groupLabel, items] of byWeaveGroup.entries()) {
    const group = document.createElement("optgroup");
    group.label = groupLabel;
    for (const item of items) {
      const option = document.createElement("option");
      option.value = item.name;
      option.textContent = item.workshops.length > 1 ? `${item.name} (${item.workshops.length} xưởng)` : item.name;
      group.append(option);
    }
    titleSelect.append(group);
  }
  const customChoice = document.createElement("option");
  customChoice.value = CUSTOM_TITLE_VALUE;
  customChoice.textContent = "Khác (nhập sản phẩm theo yêu cầu riêng)";
  titleSelect.append(customChoice);

  const syncCustomTitle = () => {
    const isCustom = titleSelect.value === CUSTOM_TITLE_VALUE;
    if (customTitleWrap) customTitleWrap.hidden = !isCustom;
    if (customTitleInput) {
      customTitleInput.disabled = !isCustom;
      customTitleInput.required = isCustom;
      if (!isCustom) clearFormFieldError(customTitleInput);
    }
  };
  titleSelect.addEventListener("change", syncCustomTitle);

  const ensureTitleOption = value => {
    const clean = value.trim();
    if (!clean) return;
    const existing = [...titleSelect.options].find(opt => opt.value !== CUSTOM_TITLE_VALUE && opt.value.toLocaleLowerCase("vi") === clean.toLocaleLowerCase("vi"));
    if (existing) {
      titleSelect.value = existing.value;
    } else {
      const customOpt = document.createElement("option");
      customOpt.value = clean;
      customOpt.textContent = clean;
      titleSelect.insertBefore(customOpt, customChoice);
      titleSelect.value = clean;
    }
  };

  if (source?.error) create.append(paragraph("Chưa tải được mẫu lụa. Bạn có thể chọn sản phẩm từ danh sách để đặt sỉ."));
  if (sample) {
    ensureTitleOption(sample.name);
    if (sample.weaveType) weaveType.value = sample.weaveType;
    const specs = ["Mẫu lụa " + sample.name];
    if (sample.rawMaterial) specs.push("Chất liệu " + sample.rawMaterial);
    else if (sample.type) specs.push("Loại mẫu " + sample.type);
    const specifications = fields.elements.namedItem("specifications");
    if (listedPrice) {
      create.append(paragraph(listedPrice));
      specifications.maxLength -= priceNote.length;
    }
    specifications.value = specs.join("\n");
  } else if (customName || workshopNameParam) {
    if (customName) ensureTitleOption(customName);
    const specs = [];
    if (customName) specs.push("Sản phẩm quan tâm: " + customName);
    if (workshopNameParam) specs.push("Xưởng: " + workshopNameParam);
    fields.elements.namedItem("specifications").value = specs.join("\n");
  }
  syncCustomTitle();

  const workshopSection = fields.querySelectorAll("fieldset.quote-workshops")[1];
  const matchingNote = fields.querySelector("[data-matching-note]");
  const syncRouting = () => {
    const routing = fields.querySelector('input[name="routing"]:checked')?.value;
    const matching = routing === "matching";
    clearFormFieldError(weaveType);
    workshopSection.hidden = routing !== "direct";
    weaveType.setAttribute("aria-required", String(matching));
    matchingNote.hidden = !matching;
  };
  for (const radio of fields.querySelectorAll('input[name="routing"]')) radio.addEventListener("change", syncRouting);
  if ((sample || customName || workshopNameParam) && selectedWorkshops.size === 0) {
    const dispatchRadio = fields.querySelector('input[name="routing"][value="dispatch"]');
    if (dispatchRadio) dispatchRadio.checked = true;
  }
  syncRouting();
  mountProductFilteredWorkshopPicker(
    fields,
    productIndex,
    titleSelect,
    weaveType,
    selectedWorkshops,
    () => {
      if (selectedWorkshops.size) clearFormFieldError(fields.querySelector('[name="routing"]'));
    },
    { initialTitle, pinnedWorkshops, allWorkshops },
  );
  create.append(fields);
}

function journalLink(id) {
  const link = document.createElement("a");
  link.className = "text-link";
  link.href = quoteJournalPath(id);
  link.textContent = "Xem nhật ký đơn đặt sỉ";
  return link;
}

export async function buyerQuoteView(root, { button, form, expand, list, quoteId, signal, setBreadcrumbLabel }) {
  const path = "/wholesale/quotes/" + encodeURIComponent(quoteId);
  const quote = await get(path, signal);
  if (signal.aborted) return;
  const initialTitle = quote.title;
  setBreadcrumbLabel?.(initialTitle, quote.id);
  const panel = card(root, quote.title, quote.targetQuantity + " sản phẩm", "h2");
  panel.classList.add("quote-detail");
  if (sitePaths.myOrders) {
    const myOrdersLink = document.createElement("a");
    myOrdersLink.className = "text-link";
    myOrdersLink.href = `${sitePaths.myOrders}?loai=si`;
    myOrdersLink.textContent = "Xem trong Đơn của tôi";
    panel.append(myOrdersLink);
  }
  const heading = panel.querySelector(":scope > h2");
  const summary = panel.querySelector(":scope > p");
  const facts = document.createElement("div");
  function showDetails() {
    heading.textContent = quote.title;
    summary.textContent = quote.targetQuantity + " sản phẩm";
    markQuoteCard(panel, progressStatus(quote), quoteLabel(quote));
    const notes = paragraph(quote.specifications);
    notes.className = "quote-notes";
    facts.replaceChildren(quoteMeta(quote), quoteProgress(progressStatus(quote)), notes,
      paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
    if (quote.maxBudget != null) facts.append(paragraph("Ngân sách tối đa · " + formatPrice(quote.maxBudget)));
  }
  showDetails();
  panel.append(facts);
  const savedImages = document.createElement("div");
  let galleryController;
  function showSavedImages() {
    galleryController?.abort();
    galleryController = new AbortController();
    const audience = quoteImageAudience(quote.cancelledFromDraft ? "DRAFT" : quote.status);
    const gallery = imageGallery(quote.attachmentUrls, "Ảnh yêu cầu", audience,
      AbortSignal.any([signal, galleryController.signal]));
    savedImages.hidden = !gallery.childElementCount;
    savedImages.replaceChildren(gallery);
  }
  showSavedImages();
  panel.append(savedImages);
  const selected = new Map(quote.recipients.map(({ artisanId, artisan }) => [artisanId, artisan.workshopName]));
  if (quote.targetArtisan) selected.set(quote.targetArtisan.id, quote.targetArtisan.workshopName);
  let savedWorkshops = new Map(selected);
  const workshopSummary = paragraph("");
  function showWorkshops() {
    workshopSummary.hidden = !savedWorkshops.size;
    workshopSummary.textContent = savedWorkshops.size ? "Xưởng nhận yêu cầu · " + [...savedWorkshops.values()].join(", ") : "";
  }
  showWorkshops();
  panel.append(workshopSummary);
  if (hasQuoteJournal(quote.status)) panel.append(journalLink(quote.id));
  const changeQuote = (suffix, payload, method) => withQuoteConflict(
    () => write(path + suffix, { ...payload, expectedVersion: quote.revision }, method),
  );
  if (quote.status === "DRAFT") {
    let detailsDirty = false;
    let attachmentsDirty = false;
    let workshopsDirty = false;
    const isDirty = () => detailsDirty || attachmentsDirty || workshopsDirty;
    const draftSaved = () => quote.title === initialTitle || isDirty() ? { stay: true } : undefined;
    const actions = document.createElement("div");
    actions.className = "trade-toolbar";
    const sendOptions = {};
    const send = button("", () => isDirty() || quoteExpired(quote) ? false : changeQuote("/send"), "button", sendOptions);
    const dispatch = button("Gửi Ban quản lý điều phối",
      () => isDirty() || quoteExpired(quote) || savedWorkshops.size ? false : changeQuote("/request-dispatch"),
      "button", { confirm: deliveryConfirmation("dispatch") });
    dispatch.className = "button button-primary";
    actions.append(dispatch, send);
    const pendingSelection = paragraph("");
    pendingSelection.setAttribute("role", "status");
    function syncDraftActions() {
      const hasWorkshops = savedWorkshops.size > 0;
      const broadcast = !hasWorkshops && !quote.preferredWeaveType;
      sendOptions.confirm = deliveryConfirmation(hasWorkshops ? "direct" : broadcast ? "broadcast" : "matching", savedWorkshops);
      send.textContent = hasWorkshops ? "Gửi xưởng đã chọn"
        : broadcast ? "Gửi rộng tới các xưởng" : "Gửi xưởng có sản phẩm cùng loại lụa";
      send.className = hasWorkshops ? "button button-primary" : "button button-outline";
      dispatch.hidden = hasWorkshops;
      actions.hidden = quoteExpired(quote);
      send.disabled = dispatch.disabled = isDirty();
      const pending = [
        detailsDirty && "thông tin yêu cầu",
        attachmentsDirty && "ảnh đính kèm",
        workshopsDirty && "danh sách xưởng",
      ].filter(Boolean);
      pendingSelection.hidden = !pending.length;
      pendingSelection.textContent = pending.length ? "Lưu " + pending.join(", ") + " trước khi gửi." : "";
    }
    expand(panel, {
      key: "details-" + quoteId, label: "Sửa thông tin yêu cầu",
      mount(details) {
        details.append(mountDraftDetails(form, quote, {
          onChange(changed) {
            detailsDirty = changed;
            syncDraftActions();
          },
          async save(payload) {
            const { data } = await changeQuote("", payload, "PATCH");
            if (signal.aborted) return false;
            Object.assign(quote, payload, data);
            showDetails();
            detailsDirty = false;
            syncDraftActions();
            return draftSaved();
          },
        }));
      },
    });
    expand(panel, {
      key: "attachments-" + quoteId, label: "Sửa ảnh đính kèm",
      mount(details) {
        const editor = form(`<p>${draftImageAudience} Liên kết ảnh vẫn công khai.</p>${quoteImageFields}`, "Lưu ảnh đính kèm", async values => {
          if (!attachments.isDirty()) return false;
          const urls = await attachments.collect(values);
          if (signal.aborted) return false;
          await withQuoteConflict(() => saveDraftAttachments(quote.id, quote.revision, urls, signal));
          if (signal.aborted) return false;
          quote.revision++;
          quote.attachmentUrls = urls;
          showSavedImages();
          attachments.reset(urls);
          return draftSaved();
        }, { preserveOnConflict: true });
        const attachments = mountQuoteImageSelection(editor, {
          signal, urls: quote.attachmentUrls,
          onChange(changed) {
            attachmentsDirty = changed;
            syncDraftActions();
          },
        });
        details.append(editor);
      },
    });
    expand(panel, {
      key: "workshops-" + quoteId, label: "Đổi xưởng nhận yêu cầu",
      mount(details) {
        const picker = form(workshopFields, "Lưu danh sách xưởng", async () => {
          if (!workshopsDirty) return false;
          await changeQuote("/workshops", { artisanIds: selectedWorkshopIds(selected) }, "PATCH");
          if (signal.aborted) return false;
          quote.revision++;
          savedWorkshops = new Map(selected);
          workshopsDirty = false;
          showWorkshops();
          syncDraftActions();
          return draftSaved();
        }, { preserveOnConflict: true });
        mountWorkshopPicker(picker, list, "draft-workshops-" + quoteId, selected, () => {
          workshopsDirty = selected.size !== savedWorkshops.size || [...savedWorkshops.keys()].some(id => !selected.has(id));
          syncDraftActions();
        });
        details.append(picker);
      },
    });
    panel.append(actions, pendingSelection);
    syncDraftActions();
  }
  if (cancellableStatuses.includes(quote.status)) {
    panel.append(button("Hủy yêu cầu", async () => {
      await changeQuote("/cancel");
      return { message: "Đã hủy yêu cầu." };
    }, "button", { preserveOnConflict: quote.status === "DRAFT", confirm: {
      title: "Hủy yêu cầu đặt sỉ?",
      message: quote.status === "DRAFT" ? "Bản nháp sẽ bị hủy và các thay đổi chưa lưu sẽ bị bỏ."
        : "Yêu cầu sẽ ngừng nhận báo giá. Bạn vẫn có thể xem lại lịch sử.",
      confirmLabel: "Xác nhận hủy", cancelLabel: "Quay lại", tone: "danger",
    } }));
  }
  if (quote.status === "BUYER_ACCEPTED" && !quote.assignments.length && quote.closureProposal) {
    const proposal = paragraph("Đề xuất đóng yêu cầu · " + quote.closureProposal.reason);
    proposal.className = "quote-notes";
    const actions = document.createElement("div");
    actions.className = "trade-toolbar";
    const respond = approve => async () => {
      await changeQuote("/closure-response", { approve });
      return { message: approve ? "Đã xác nhận đóng yêu cầu." : "Đã từ chối đề xuất đóng yêu cầu." };
    };
    actions.append(button("Xác nhận đóng yêu cầu", respond(true)), button("Từ chối đóng yêu cầu", respond(false)));
    panel.append(proposal, actions);
  }
  if (quote.followUpReason) panel.append(paragraph("Ban quản lý theo dõi · " + quote.followUpReason));
  if (quote.status === "CANCELLED" && quote.closureReason) {
    const reason = paragraph("Lý do hủy · " + quote.closureReason);
    reason.className = "quote-notes";
    panel.append(reason);
  }
  if (quote.status === "PENDING_DISPATCH" && !quoteExpired(quote)) panel.append(paragraph("Ban quản lý đã nhận yêu cầu và sẽ mời các xưởng phù hợp chào giá."));
  if (quote.status === "SENT_TO_ARTISANS" && !quoteExpired(quote)) {
    panel.append(paragraph("Đang chờ xưởng chào giá. Mở lại yêu cầu này để so sánh và chọn báo giá."));
  }
  const options = quote.bids.filter(bid => bid.status === "SUBMITTED" && bid.available !== false);
  const unavailable = quote.bids.filter(bid => bid.status === "SUBMITTED" && bid.available === false);
  for (const bid of unavailable) panel.append(paragraph(bidText(bid) + " · Xưởng không còn nhận đơn mới."));
  if (options.length && quote.status === "ARTISANS_BIDDING" && !quoteExpired(quote)) {
    const due = new Date(quote.deadline).getTime();
    const today = new Date(vietnamToday() + "T00:00:00Z").getTime();
    let sumErrorField;
    async function prepareAcceptance(values, trigger) {
      const bidIds = values.getAll("bid");
      if (!bidIds.length) throw Object.assign(new Error("Chọn ít nhất một báo giá."), { fields: [{ name: "bid", message: "Chọn ít nhất một báo giá." }] });
      const limit = Math.min(quote.targetQuantity, 100);
      if (bidIds.length > limit) throw new Error(`Chỉ được chọn tối đa ${limit} báo giá.`);
      const allocations = bidIds.map(bidId => ({
        bidId, quantity: bidIds.length === 1 ? quote.targetQuantity : Number(values.get("quantity-" + bidId)),
      }));
      const exceeded = allocations.find(({ bidId, quantity }) => {
        const bid = options.find(entry => entry.id === bidId);
        return bid?.maxCapacity != null && quantity > bid.maxCapacity;
      });
      if (exceeded) {
        const bid = options.find(entry => entry.id === exceeded.bidId);
        const fieldName = bidIds.length === 1 ? "bid" : "quantity-" + exceeded.bidId;
        const message = `${workshopName(bid)} chỉ nhận tối đa ${bid.maxCapacity} sản phẩm.`;
        throw Object.assign(new Error(message), { fields: [{ name: fieldName, message }] });
      }
      if (allocations.reduce((total, item) => total + item.quantity, 0) !== quote.targetQuantity) {
        sumErrorField = bids.elements.namedItem("quantity-" + bidIds[0]);
        const message = `Tổng số lượng chia cho các xưởng phải bằng ${quote.targetQuantity}.`;
        throw Object.assign(new Error(message), { fields: [{ name: "quantity-" + bidIds[0], message }] });
      }
      const bidVersions = Object.fromEntries(options.filter(bid => bidIds.includes(bid.id)).map(bid => [bid.id, bid.revision]));
      if (!allocationPreview(preview, quote, options, allocations)) {
        throw new Error(preview.textContent);
      }
      const summary = allocations.map(({ bidId, quantity }) =>
        workshopName(options.find(bid => bid.id === bidId)) + " × " + quantity);
      if (!await confirmAction({
        title: "Chốt báo giá đã chọn?", message: summary.join(", ") + ". " + preview.textContent,
        confirmLabel: "Chốt báo giá", cancelLabel: "Xem lại", tone: "warning", signal, trigger,
      }) || signal.aborted || !bids.isConnected) return false;
      return { bidIds, allocations, bidVersions };
    }
    const bids = form("", "Chốt báo giá", async payload => {
      await write(path + "/accept", payload);
      return quoteJournalPath(quote.id);
    }, { primary: true, prepare: prepareAcceptance });
    const choices = [];
    const highlights = summarizeBidHighlights(options);
    const meter = createAllocationMeter();
    const preview = paragraph("");
    preview.className = "quote-allocation-preview";
    preview.setAttribute("aria-live", "polite");
    const compareNote = highlights.count >= 2
      ? paragraph(`So sánh ${highlights.count} báo giá · Giá tốt nhất ${formatPrice(highlights.lowestPrice)}${highlights.fastestDays != null ? ` · Giao nhanh nhất ${highlights.fastestDays} ngày` : ""}`)
      : null;
    if (compareNote) {
      compareNote.className = "quote-compare-banner";
      bids.prepend(compareNote);
    }
    bids.querySelector('button[type="submit"]').before(paragraph("Giá từng phần được tính theo tỷ lệ số lượng giao cho xưởng, làm tròn đến 0,01 ₫."), meter.box, preview);
    for (const bid of options) {
      const option = document.createElement("div");
      option.className = "quote-bid-option";
      if (highlights.bestPriceIds.has(bid.id)) option.classList.add("is-best-price");
      if (highlights.fastestIds.has(bid.id)) option.classList.add("is-fastest");
      const label = document.createElement("label");
      label.className = "trade-choice";
      const choice = document.createElement("input");
      choice.type = "checkbox";
      choice.name = "bid";
      choice.value = bid.id;
      const late = today + bid.proposedCompletionDays * 86400000 > due;
      const details = document.createElement("span");
      const head = document.createElement("span");
      head.className = "quote-bid-head";
      const name = document.createElement("strong");
      name.textContent = workshopName(bid);
      head.append(name);
      const badges = renderBidBadges(bid, highlights);
      if (badges) head.append(badges);
      const price = document.createElement("span");
      price.textContent = "Tổng giá chào · " + formatPrice(bid.proposedPrice);
      const duration = document.createElement("span");
      duration.textContent = `Thời gian hoàn thành · ${bid.proposedCompletionDays} ngày`;
      details.append(head, price);
      if (quote.targetQuantity > 0) {
        const unitPrice = document.createElement("span");
        unitPrice.className = "quote-bid-unit-price";
        unitPrice.textContent = `Đơn giá ước tính · ${formatPrice(decimalFromCents(allocatedPriceCents(bid.proposedPrice, 1, quote.targetQuantity)))} / sản phẩm`;
        details.append(unitPrice);
      }
      details.append(duration);
      if (bid.maxCapacity != null) {
        const capacity = document.createElement("span");
        capacity.className = "quote-bid-capacity";
        capacity.textContent = `Năng lực tối đa · ${bid.maxCapacity} sản phẩm`;
        details.append(capacity);
      }
      if (late) {
        const warning = document.createElement("span");
        warning.className = "quote-bid-warning";
        warning.textContent = "Thời gian sản xuất vượt ngày cần hàng";
        details.append(warning);
      }
      if (bid.note) {
        const note = document.createElement("span");
        note.className = "quote-bid-note";
        note.textContent = bid.note;
        details.append(note);
      }
      label.append(choice, details);
      option.append(label);
      if (bid.sampleImages?.length) option.append(imageGallery(bid.sampleImages, "Ảnh mẫu báo giá", bidImageAudience, signal));
      const allocation = document.createElement("label");
      const quantity = document.createElement("input");
      quantity.type = "number";
      quantity.name = "quantity-" + bid.id;
      quantity.min = "1";
      quantity.max = String(bid.maxCapacity != null ? Math.min(quote.targetQuantity, bid.maxCapacity) : quote.targetQuantity);
      quantity.required = true;
      allocation.append("Số lượng giao cho " + workshopName(bid), quantity);
      option.append(allocation);
      preview.before(option);
      choices.push({ choice, allocation, quantity });
    }
    function syncQuantities() {
      const checked = choices.filter(({ choice }) => choice.checked);
      const multiple = checked.length > 1;
      if (checked.length) clearFormFieldError(choices[0].choice);
      if (sumErrorField) {
        clearFormFieldError(sumErrorField);
        sumErrorField = undefined;
      }
      for (const { choice, allocation, quantity } of choices) {
        allocation.hidden = quantity.disabled = !(multiple && choice.checked);
        if (quantity.disabled) clearFormFieldError(quantity);
      }
      const currentAllocations = checked.map(({ choice, quantity }) => ({ bidId: choice.value, quantity: multiple ? Number(quantity.value) : quote.targetQuantity }));
      allocationPreview(preview, quote, options, currentAllocations);
      updateAllocationMeter(meter, quote, options, currentAllocations);
    }
    bids.addEventListener("input", syncQuantities);
    syncQuantities();
    panel.append(bids);
  } else {
    for (const bid of quote.bids) {
      if (unavailable.includes(bid)) continue;
      const block = document.createElement("div");
      block.className = "quote-bid-option";
      block.append(paragraph(bidText(bid)), statusPill(bid.status));
      if (bid.status !== "WITHDRAWN" && bid.sampleImages?.length) block.append(imageGallery(bid.sampleImages, "Ảnh mẫu báo giá", bidImageAudience, signal));
      panel.append(block);
    }
  }
  for (const assignment of quote.assignments) {
    panel.append(paragraph(`${workshopName(assignment)} · ${assignment.allocatedQuantity} sản phẩm · ${formatPrice(assignment.agreedPrice)}`));
  }
  if (quote.assignments.length >= 2) {
    const meter = createAllocationMeter("Phân bổ đơn hàng đã chốt");
    const assignmentBids = quote.assignments.map((assignment, index) => ({
      id: assignment.id ?? `assign-${index}`,
      artisan: assignment.artisan,
      maxCapacity: null,
    }));
    const assignmentParts = quote.assignments.map((assignment, index) => ({
      bidId: assignment.id ?? `assign-${index}`,
      quantity: assignment.allocatedQuantity,
    }));
    updateAllocationMeter(meter, quote, assignmentBids, assignmentParts);
    panel.append(meter.box);
  }
  if (quote.status === "DELIVERED") {
    const items = quote.assignments.filter(assignment => assignment.status === "COMPLETED").flatMap(assignment => {
      const target = { artisanId: assignment.artisanId, workshopName: workshopName(assignment) };
      return [target, ...assignment.batches.filter(batch => batch.status === "COMPLETED").map(batch => ({
        ...target, productId: batch.productId, productName: batch.product.name,
      }))];
    });
    const review = reviewForm(quote, "quotationRequestId", items);
    if (review) panel.append(review);
  }
}
