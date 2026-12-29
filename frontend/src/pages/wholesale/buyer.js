import { saleUnitLabel } from "../../data/display-labels.js";
import { confirmAction, formatPrice } from "../../components/ui.js";
import { getCatalogProduct } from "../../api/catalog.js";
import { clearFormFieldError } from "../../components/form-errors.js";
import { referenceProductPrice } from "../../components/reference-product-card.js";
import { mediaUrl } from "../../api/http.js";
import { declineReasonError } from "../../data/input-values.js";
import { daysLate, expectedDeliveryDate } from "../../data/quote-pricing.js";
import { weaveMatchReason, weaveTypeLabel } from "../../data/weave-types.js";
import { productPagePath, quoteJournalPath, quotePagePath, sitePaths } from "../../site-paths.js";
import { reviewForm } from "../reviews.page.js";
import { allocationPreview, bidTerms, bidText, capacityMessage, card, deliveryText, get, hasQuoteJournal, markQuoteCard, paragraph, progressStatus, quoteExpired, quoteFilterStatuses, quoteLabel, quoteMeta, quoteProgress, statusPill, workshopName, write } from "./view.js";
import { formatUtcDateVN } from "../../data/formatters.js";
import { bidImageAudience, draftImageAudience, imageGallery, mountImageSelection, quoteImageAudience, saveDraftAttachments } from "./images.js";
import { mountDraftDetails, mountQuoteDetailFields, quoteDetailFields, quoteDetails, quoteSpecificationsField } from "./buyer-draft.js";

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
    // QUOTE_CHANGED reloads the page by itself, so asking for another reload would mislead.
    if (error.status === 409 && error.code !== "QUOTE_CHANGED" && !/tải lại/i.test(error.message)) {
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

function mountWorkshopPicker(form, list, key, selected, onChange, weaveType) {
  const known = new Map();
  const matches = id => known.get(id).weaveTypes.includes(weaveType());
  const reasonFor = id => known.has(id) && weaveType() ? weaveMatchReason(matches(id), weaveType()) : undefined;
  function showReason(id) {
    const { note } = known.get(id);
    note.textContent = reasonFor(id) ?? "";
    note.hidden = !weaveType();
  }
  const count = form.querySelector("[data-workshop-selection]");
  const options = form.querySelector("[data-workshop-options]");
  const summary = form.querySelector(".quote-selected-workshops");
  function updateSelection() {
    // Warn, never block: the buyer may hand-pick any workshop.
    const others = weaveType() ? [...selected].filter(([id]) => known.has(id) && !matches(id)).map(([, name]) => name) : [];
    count.textContent = `Đã chọn ${selected.size} xưởng` + (others.length
      ? `. Lưu ý: ${others.join(", ")} chưa có sản phẩm ${weaveTypeLabel(weaveType())} đang đăng bán. Bạn vẫn có thể gửi.` : "");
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
        const text = document.createElement("span");
        text.className = "quote-choice-text";
        const name = document.createElement("span");
        name.textContent = workshop.workshopName;
        const note = document.createElement("small");
        known.set(workshop.id, { weaveTypes: workshop.weaveTypes ?? [], note });
        showReason(workshop.id);
        text.append(name, note);
        label.append(choice, text);
        target.append(label);
      }
      updateSelection();
    },
  });
  return { reasonFor, refresh() { for (const id of known.keys()) showReason(id); updateSelection(); } };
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

export async function buyerView(root, { form, query, list, signal }) {
  const create = card(root, "Tạo yêu cầu", "Gửi yêu cầu để nhận báo giá. Bạn sẽ chọn xưởng và chốt giá trước khi sản xuất.", "h2");
  create.classList.add("quote-create");
  const history = card(root, "Yêu cầu của bạn", "Mở yêu cầu để theo dõi báo giá và tiến độ.", "h2");
  const shortcut = document.createElement("a");
  shortcut.className = "text-link";
  shortcut.href = "#yeu-cau-cua-ban";
  shortcut.textContent = "Xem yêu cầu đã tạo và báo giá";
  history.id = "yeu-cau-cua-ban";
  history.tabIndex = -1;
  create.append(shortcut);
  list(history, {
    key: "buyer-quotes", path: "/wholesale/quotes", label: "yêu cầu của bạn", empty: "Bạn chưa có yêu cầu đặt sỉ.",
    emptyAction: { label: "Khám phá mẫu lụa tham khảo", href: sitePaths.catalog, description: "Bạn có thể chọn một mẫu lụa để bắt đầu yêu cầu báo giá." },
    filter: { statuses: quoteFilterStatuses, placeholder: "Tìm mã yêu cầu, tiêu đề, loại lụa…" },
    render(quotes, target) {
      const items = document.createElement("ul");
      items.className = "quote-links";
      for (const quote of quotes) {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.className = "text-link";
        link.href = quotePagePath(quote.id);
        link.textContent = quote.title;
        item.append(link, statusPill(progressStatus(quote), quoteLabel(quote)), quoteMeta(quote));
        if (hasQuoteJournal(quote.status)) item.append(journalLink(quote.id));
        items.append(item);
      }
      target.append(items);
    },
  });
  const source = await draftSource(query, signal).catch(error => ({ error }));
  if (signal.aborted) return;
  const sample = source?.product;
  const listedPrice = sample?.price == null ? "" : "Giá niêm yết tham khảo · " + (
    source.reference ? referenceProductPrice(sample) : formatPrice(sample.price, saleUnitLabel(sample.saleUnit))
  );
  const priceNote = listedPrice ? `${listedPrice} (mẫu ${sample.name})\n\n` : "";
  const selectedWorkshops = new Map();
  if (sample?.artisan?.id) selectedWorkshops.set(sample.artisan.id, sample.artisan.workshopName);
  const fields = form(`
    ${quoteDetailFields}
    <p>${draftImageAudience} Khi gửi, quyền xem ảnh tải lên theo nơi nhận yêu cầu. Liên kết ảnh vẫn công khai.</p>
    ${quoteImageFields}
    ${quoteSpecificationsField}
    <fieldset class="quote-workshops">
      <legend>Hình thức gửi yêu cầu</legend>
      <label class="trade-choice"><input type="radio" name="routing" value="direct" checked> Chọn xưởng nhận trực tiếp</label>
      <label class="trade-choice"><input type="radio" name="routing" value="matching"> Gửi xưởng có sản phẩm cùng loại lụa</label>
      <p data-matching-note hidden>Chọn loại lụa ở trên để gửi. Khi lưu nháp, bạn có thể để trống.</p>
      <label class="trade-choice"><input type="radio" name="routing" value="dispatch"> Nhờ Ban quản lý điều phối xưởng phù hợp</label>
      <label class="trade-choice"><input type="radio" name="routing" value="broadcast"> Gửi rộng tới tất cả xưởng đủ điều kiện (không chọn loại lụa)</label>
      <p>Lưu nháp để giữ yêu cầu riêng. Khi mở lại, bạn chọn cách gửi trước khi mời chào giá.</p>
    </fieldset>
    ${workshopFields}`, "Gửi yêu cầu đặt sỉ", async (values, actionMode) => {
    const routing = values.get("routing") || "direct";
    const { maxBudget, preferredWeaveType, bidDeadline, ...details } = quoteDetails(values, priceNote);
    const isDraft = actionMode === "DRAFT";
    const delivery = quoteRouting(routing, isDraft, selectedWorkshops, preferredWeaveType);
    if (!isDraft && !await confirmAction({ ...deliveryConfirmation(routing, selectedWorkshops), signal })) return false;
    if (signal.aborted) return false;
    const attachmentUrls = await attachments.collect(values);
    if (signal.aborted) return false;
    const { data } = await write("/wholesale/quotes", {
      ...details,
      ...(maxBudget && { maxBudget }),
      ...(bidDeadline && { bidDeadline }),
      ...(attachmentUrls.length && { attachmentUrls }),
      ...(preferredWeaveType && { preferredWeaveType }),
      ...delivery,
    });
    return quotePagePath(data.id);
  }, { primary: true, secondary: { label: "Lưu nháp", mode: "DRAFT" } });
  const attachments = mountQuoteImageSelection(fields, { signal });
  mountQuoteDetailFields(fields);
  const workshopSection = fields.querySelectorAll("fieldset.quote-workshops")[1];
  const weaveType = fields.elements.namedItem("preferredWeaveType");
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
  syncRouting();
  const picker = mountWorkshopPicker(fields, list, "buyer-workshops", selectedWorkshops, () => {
    if (selectedWorkshops.size) clearFormFieldError(fields.querySelector('[name="routing"]'));
  }, () => weaveType.value);
  weaveType.addEventListener("change", picker.refresh);
  if (source?.error) create.append(paragraph("Chưa tải được mẫu lụa. Bạn có thể nhập thông tin để đặt sỉ."));
  const link = document.createElement("a");
  link.className = "text-link";
  link.href = sample ? productPagePath(sample.slug, source.reference) : sitePaths.catalog;
  link.textContent = sample ? "Xem mẫu " + sample.name : "Chọn mẫu từ danh mục";
  create.append(link);
  if (sample) {
    const src = mediaUrl(source.reference ? sample.image : sample.mediaUrls?.[0]);
    if (src) {
      const thumbnail = document.createElement("img");
      thumbnail.alt = "";
      thumbnail.referrerPolicy = "no-referrer";
      thumbnail.decoding = "async";
      thumbnail.loading = "lazy";
      thumbnail.src = src;
      thumbnail.width = thumbnail.height = 64;
      link.classList.add("quote-sample");
      link.prepend(thumbnail);
    }
    fields.elements.namedItem("title").value = sample.name;
    if (sample.weaveType) fields.elements.namedItem("preferredWeaveType").value = sample.weaveType;
    const specs = ["Mẫu lụa " + sample.name];
    if (sample.rawMaterial) specs.push("Chất liệu " + sample.rawMaterial);
    else if (sample.type) specs.push("Loại mẫu " + sample.type);
    const specifications = fields.elements.namedItem("specifications");
    if (listedPrice) {
      create.append(paragraph(listedPrice));
      specifications.maxLength -= priceNote.length;
    }
    specifications.value = specs.join("\n");
    picker.refresh();
  }
  create.append(fields);
}

/** BQL's split waits here until the buyer confirms it or declines with a reason. */
function allocationProposalView(quote, { form, changeQuote, signal }) {
  const { items, total } = quote.allocationProposal;
  const section = document.createElement("section");
  section.className = "quote-proposal";
  const heading = document.createElement("h3");
  heading.textContent = "Đề xuất chia số lượng của Ban quản lý";
  let late = false;
  const lines = items.map(item => {
    const days = daysLate(item.expectedDeliveryDate, quote.deadline);
    late ||= days > 0;
    return `${item.workshopName} · ${item.quantity} sản phẩm · ${formatPrice(item.price)} · giao dự kiến ${formatUtcDateVN(item.expectedDeliveryDate)}`
      + (days ? ` (trễ ${days} ngày)` : "");
  });
  const list = document.createElement("ul");
  list.append(...lines.map(line => {
    const item = document.createElement("li");
    item.textContent = line;
    return item;
  }));
  const totalText = "Tổng tiền · " + formatPrice(total);
  const respond = async payload => {
    await changeQuote("/allocation-response", payload);
    return { message: payload.approve ? "Đã xác nhận phân công." : "Đã từ chối đề xuất. Ban quản lý sẽ nhận được lý do." };
  };
  const confirm = form("", "Xác nhận phân công", respond, { primary: true, async prepare(_values, trigger) {
    const confirmed = await confirmAction({
      title: late ? "Xác nhận dù có phần giao trễ?" : "Xác nhận phân công?",
      message: [...lines, "Ngày cần hàng · " + formatUtcDateVN(quote.deadline), totalText].join("\n"),
      confirmLabel: late ? "Chấp nhận giao trễ và xác nhận" : "Xác nhận", cancelLabel: "Xem lại", tone: "warning", signal, trigger,
    });
    return confirmed && !signal.aborted
      ? { approve: true, deliveryEstimateDate: quote.deliveryEstimateDate, ...(late && { acknowledgeLateDelivery: true }) } : false;
  } });
  const decline = form('<label>Lý do từ chối đề xuất<textarea name="reason" maxlength="500" required></textarea></label>', "Từ chối đề xuất", respond, {
    async prepare(values) {
      const reason = values.get("reason")?.trim();
      if (!reason) throw Object.assign(new Error(declineReasonError), { fields: [{ name: "reason", message: declineReasonError }] });
      return { approve: false, reason };
    },
  });
  section.append(heading, list, paragraph(totalText), confirm, decline);
  return section;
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
    if (quote.bidDeadline) facts.append(paragraph("Hạn nhận báo giá · " + formatUtcDateVN(quote.bidDeadline)));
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
  const serverReasons = new Map(quote.recipients.map(({ artisanId, matchReason }) => [artisanId, matchReason]));
  if (quote.targetArtisan) serverReasons.set(quote.targetArtisan.id, quote.targetArtisan.matchReason);
  const matchList = document.createElement("ul");
  matchList.className = "quote-match-reasons";
  let draftPicker;
  function showWorkshops() {
    workshopSummary.hidden = !savedWorkshops.size;
    workshopSummary.textContent = savedWorkshops.size ? "Xưởng nhận yêu cầu · " + [...savedWorkshops.values()].join(", ") : "";
    const rows = quote.preferredWeaveType ? [...savedWorkshops].flatMap(([id, name]) => {
      const reason = draftPicker?.reasonFor(id) ?? serverReasons.get(id);
      if (!reason) return [];
      const item = document.createElement("li");
      item.textContent = name + " · " + reason;
      return [item];
    }) : [];
    matchList.hidden = !rows.length;
    matchList.replaceChildren(...rows);
  }
  showWorkshops();
  panel.append(workshopSummary, matchList);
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
            if (payload.preferredWeaveType !== quote.preferredWeaveType) serverReasons.clear();
            Object.assign(quote, payload, data);
            showDetails();
            draftPicker?.refresh();
            showWorkshops();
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
        draftPicker = mountWorkshopPicker(picker, list, "draft-workshops-" + quoteId, selected, () => {
          workshopsDirty = selected.size !== savedWorkshops.size || [...savedWorkshops.keys()].some(id => !selected.has(id));
          syncDraftActions();
        }, () => quote.preferredWeaveType);
        details.append(picker);
      },
    });
    panel.append(actions, pendingSelection);
    syncDraftActions();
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
  if (quote.status === "BUYER_ACCEPTED" && !quote.assignments.length && !quote.closureProposal) {
    if (quote.allocationProposal) panel.append(allocationProposalView(quote, { form, changeQuote, signal }));
    else panel.append(paragraph("Đã chốt xưởng. Đang chờ Ban quản lý đề xuất chia số lượng."));
  }
  // With a closure proposal open, "Xác nhận đóng yêu cầu" above already cancels.
  const awaitingSplit = quote.status === "BUYER_ACCEPTED" && !quote.assignments.length && !quote.closureProposal;
  if (cancellableStatuses.includes(quote.status) || awaitingSplit) {
    panel.append(button("Hủy yêu cầu", async () => {
      await changeQuote("/cancel");
      return { message: "Đã hủy yêu cầu." };
    }, "button", { preserveOnConflict: quote.status === "DRAFT", confirm: {
      title: "Hủy yêu cầu đặt sỉ?",
      message: quote.status === "DRAFT" ? "Bản nháp sẽ bị hủy và các thay đổi chưa lưu sẽ bị bỏ."
        : awaitingSplit ? "Các xưởng đã chốt và đề xuất chia số lượng (nếu có) sẽ bị hủy. Muốn đặt lại, bạn cần tạo yêu cầu mới."
          : "Yêu cầu sẽ ngừng nhận báo giá. Bạn vẫn có thể xem lại lịch sử.",
      confirmLabel: "Xác nhận hủy", cancelLabel: "Quay lại", tone: "danger",
    } }));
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
    let sumErrorField;
    async function prepareAcceptance(values, trigger) {
      const bidIds = values.getAll("bid");
      if (!bidIds.length) throw Object.assign(new Error("Chọn ít nhất một báo giá."), { fields: [{ name: "bid", message: "Chọn ít nhất một báo giá." }] });
      const limit = Math.min(quote.targetQuantity, 100);
      if (bidIds.length > limit) throw new Error(`Chỉ được chọn tối đa ${limit} báo giá.`);
      const chosen = bidIds.map(bidId => options.find(bid => bid.id === bidId));
      const bidVersions = Object.fromEntries(chosen.map(bid => [bid.id, bid.revision]));
      if (trigger?.dataset.submitMode === "PROPOSE") {
        const confirmed = await confirmAction({
          title: "Nhờ Ban quản lý chia số lượng?",
          message: "Bạn chốt " + chosen.map(workshopName).join(", ") + " và từ chối các báo giá khác. Ban quản lý đề xuất số lượng, giá từng phần; bạn xác nhận rồi mới phân công.",
          confirmLabel: "Chốt xưởng và gửi", cancelLabel: "Xem lại", tone: "warning", signal, trigger,
        });
        return confirmed && !signal.aborted && bids.isConnected ? { bidIds, bidVersions } : false;
      }
      const allocations = bidIds.map(bidId => ({
        bidId, quantity: bidIds.length === 1 ? quote.targetQuantity : Number(values.get("quantity-" + bidId)),
      }));
      if (allocations.reduce((total, item) => total + item.quantity, 0) !== quote.targetQuantity) {
        sumErrorField = bids.elements.namedItem("quantity-" + bidIds[0]);
        const message = `Tổng số lượng chia cho các xưởng phải bằng ${quote.targetQuantity}.`;
        throw Object.assign(new Error(message), { fields: [{ name: "quantity-" + bidIds[0], message }] });
      }
      if (!allocationPreview(preview, quote, options, allocations)) {
        throw new Error(preview.textContent);
      }
      let late = false;
      const parts = allocations.map(({ bidId, quantity }, index) => {
        const delivery = expectedDeliveryDate(quote.deliveryEstimateDate, chosen[index]);
        const days = daysLate(delivery, quote.deadline);
        late ||= days > 0;
        return `${workshopName(chosen[index])} × ${quantity} · giao dự kiến ${formatUtcDateVN(delivery)}` + (days ? ` (trễ ${days} ngày)` : "");
      });
      if (!await confirmAction({
        title: late ? "Chốt dù có phần giao trễ?" : "Chốt báo giá đã chọn?",
        message: [...parts, "Ngày cần hàng · " + formatUtcDateVN(quote.deadline), preview.textContent].join("\n"),
        confirmLabel: late ? "Chấp nhận giao trễ và chốt" : "Chốt báo giá", cancelLabel: "Xem lại", tone: "warning", signal, trigger,
      }) || signal.aborted || !bids.isConnected) return false;
      return { bidIds, allocations, bidVersions, deliveryEstimateDate: quote.deliveryEstimateDate, ...(late && { acknowledgeLateDelivery: true }) };
    }
    const bids = form("", "Chốt báo giá", async payload => {
      await write(path + "/accept", payload);
      return payload.allocations ? quoteJournalPath(quote.id) : { message: "Đã chốt xưởng. Chờ Ban quản lý đề xuất chia số lượng." };
    }, { primary: true, prepare: prepareAcceptance, secondary: { label: "Nhờ Ban quản lý chia số lượng", mode: "PROPOSE" } });
    // Asking for a proposal needs no quantities.
    const propose = bids.querySelector('[data-submit-mode="PROPOSE"]');
    if (propose) propose.formNoValidate = true;
    const choices = [];
    const preview = paragraph("");
    preview.className = "quote-allocation-preview";
    preview.setAttribute("aria-live", "polite");
    const submit = bids.querySelector('button[type="submit"]');
    (submit.closest(".trade-toolbar") ?? submit).before(
      paragraph("Giá từng phần được tính theo tỷ lệ số lượng giao cho xưởng, làm tròn đến 0,01 ₫. Bạn có thể tự chia, hoặc chọn xưởng rồi nhờ Ban quản lý đề xuất và xác nhận sau."), preview);
    for (const bid of options) {
      const option = document.createElement("div");
      option.className = "quote-bid-option";
      const label = document.createElement("label");
      label.className = "trade-choice";
      const choice = document.createElement("input");
      choice.type = "checkbox";
      choice.name = "bid";
      choice.value = bid.id;
      const delivery = expectedDeliveryDate(quote.deliveryEstimateDate, bid);
      const lateDays = daysLate(delivery, quote.deadline);
      const details = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = workshopName(bid);
      const price = document.createElement("span");
      price.textContent = "Tổng giá chào · " + formatPrice(bid.proposedPrice);
      const duration = document.createElement("span");
      duration.textContent = `Thời gian hoàn thành · ${bid.proposedCompletionDays} ngày`;
      details.append(name, price, duration);
      for (const text of [bidTerms(bid), bid.matchReason, "Giao dự kiến nếu chốt hôm nay · " + formatUtcDateVN(delivery)]) {
        if (!text) continue;
        const line = document.createElement("span");
        line.textContent = text;
        details.append(line);
      }
      if (lateDays) {
        const warning = document.createElement("span");
        warning.className = "quote-bid-warning";
        warning.textContent = `Dự kiến giao trễ ${lateDays} ngày so với ngày cần hàng`;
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
      quantity.max = String(Math.min(quote.targetQuantity, bid.maxQuantity ?? quote.targetQuantity));
      if (bid.maxQuantity != null) quantity.dataset.maxMessage = capacityMessage(bid);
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
      allocationPreview(preview, quote, options, checked.map(({ choice, quantity }) => ({ bidId: choice.value, quantity: multiple ? Number(quantity.value) : quote.targetQuantity })));
    }
    bids.addEventListener("input", syncQuantities);
    syncQuantities();
    panel.append(bids);
  } else {
    for (const bid of quote.bids) {
      if (unavailable.includes(bid)) continue;
      const block = document.createElement("div");
      block.className = "quote-bid-option";
      block.append(paragraph(bidText(bid)), paragraph(bidTerms(bid)), statusPill(bid.status));
      if (bid.matchReason) block.append(paragraph(bid.matchReason));
      if (bid.status !== "WITHDRAWN" && bid.sampleImages?.length) block.append(imageGallery(bid.sampleImages, "Ảnh mẫu báo giá", bidImageAudience, signal));
      panel.append(block);
    }
  }
  for (const assignment of quote.assignments) {
    panel.append(paragraph(`${workshopName(assignment)} · ${assignment.allocatedQuantity} sản phẩm · ${formatPrice(assignment.agreedPrice)}${deliveryText(assignment)}`));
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
