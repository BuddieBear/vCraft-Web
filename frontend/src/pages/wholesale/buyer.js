import { mountMoneyPreview } from "../../components/money-preview.js";
import { saleUnitLabel, wholesaleStatusLabel } from "../../data/display-labels.js";
import { confirmAction, formatPrice } from "../../components/ui.js";
import { mountQuickPicks, quantityPicks } from "../../components/quick-picks.js";
import { getCatalogProduct } from "../../api/catalog.js";
import { clearFormFieldError } from "../../components/form-errors.js";
import { referenceProductPrice } from "../../components/reference-product-card.js";
import { mediaUrl } from "../../api/http.js";
import { quoteBudgetError, quoteBudgetMax, quoteDeadlineError, validFutureOrTodayDate, validPositiveAmount, vietnamToday } from "../../data/input-values.js";
import { weaveTypes } from "../../data/weave-types.js";
import { productPagePath, quoteJournalPath, quotePagePath, sitePaths } from "../../site-paths.js";
import { reviewForm } from "../reviews.page.js";
import { allocationPreview, bidText, card, get, hasQuoteJournal, markQuoteCard, paragraph, progressStatus, quoteExpired, quoteFilterStatuses, quoteLabel, quoteMeta, quoteProgress, statusPill, workshopName, write } from "./view.js";
import { formatUtcDateVN } from "../../data/formatters.js";
import { bidImageAudience, draftImageAudience, imageGallery, mountImageSelection, quoteImageAudience, saveDraftAttachments } from "./images.js";

const broadcastConfirmation = {
  title: "Gửi rộng yêu cầu?", message: "Tất cả xưởng đủ điều kiện có thể xem yêu cầu và ảnh đính kèm.",
  confirmLabel: "Gửi rộng", cancelLabel: "Xem lại", tone: "warning",
};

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
    <label>Sản phẩm cần đặt<input name="title" required maxlength="255" placeholder="Ví dụ: Khăn lụa in logo"></label>
    <label>Loại lụa<select name="preferredWeaveType"><option value="">Chọn loại lụa</option>${Object.entries(weaveTypes).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
    <div class="quote-pair">
    <label>Số lượng<input name="targetQuantity" type="number" min="1" max="2147483647" step="1" required></label>
    <label>Ngày cần hàng<input name="deadline" type="date" required></label>
    </div>
    <label>Ngân sách tối đa (đồng, tùy chọn)<input name="maxBudget" type="number" min="0.01" max="999999999999.99" step="0.01" placeholder="Bỏ trống nếu không giới hạn"></label>
    <p>${draftImageAudience} Khi gửi, quyền xem ảnh tải lên theo nơi nhận yêu cầu. Liên kết ảnh vẫn công khai.</p>
    ${quoteImageFields}
    <label>Ghi chú và quy cách<textarea name="specifications" rows="6" required maxlength="10000" placeholder="Ví dụ: khăn xanh chàm, 80 × 180 cm, in logo ở góc khăn"></textarea></label>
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
    const title = values.get("title").trim();
    if (!title) {
      const message = "Nhập tên sản phẩm cần đặt.";
      throw Object.assign(new Error(message), { fields: [{ name: "title", message }] });
    }
    const notes = values.get("specifications").trim();
    if (!notes || priceNote.length + notes.length > 10000) {
      const message = notes ? "Ghi chú và thông tin mẫu không được vượt quá 10.000 ký tự." : "Nhập ghi chú hoặc quy cách của sản phẩm cần đặt.";
      throw Object.assign(new Error(message), { fields: [{ name: "specifications", message }] });
    }
    if (!validFutureOrTodayDate(values.get("deadline"))) throw Object.assign(new Error(quoteDeadlineError), { fields: [{ name: "deadline", message: quoteDeadlineError }] });
    const isDraft = actionMode === "DRAFT";
    const budgetRaw = values.get("maxBudget")?.trim();
    if (budgetRaw && !validPositiveAmount(budgetRaw, quoteBudgetMax)) {
      throw Object.assign(new Error(quoteBudgetError), { fields: [{ name: "maxBudget", message: quoteBudgetError }] });
    }
    const delivery = quoteRouting(routing, isDraft, selectedWorkshops, values.get("preferredWeaveType"));
    if (!isDraft && routing === "broadcast" && !await confirmAction({ ...broadcastConfirmation, signal })) return false;
    if (signal.aborted) return false;
    const attachmentUrls = await attachments.collect(values);
    if (signal.aborted) return false;
    const { data } = await write("/wholesale/quotes", {
      title,
      specifications: priceNote + notes,
      deadline: values.get("deadline"),
      targetQuantity: Number(values.get("targetQuantity")),
      ...(budgetRaw && { maxBudget: budgetRaw }),
      ...(attachmentUrls.length && { attachmentUrls }),
      ...(values.get("preferredWeaveType") && { preferredWeaveType: values.get("preferredWeaveType") }),
      ...delivery,
    });
    return quotePagePath(data.id);
  }, { primary: true, secondary: { label: "Lưu nháp", mode: "DRAFT" } });
  const attachments = mountQuoteImageSelection(fields, { signal });
  mountMoneyPreview(fields.elements.namedItem("maxBudget"), { label: "Ngân sách tối đa" });
  const deadline = fields.elements.namedItem("deadline");
  deadline.min = vietnamToday();
  deadline.dataset.minMessage = quoteDeadlineError;
  const workshopSection = fields.querySelectorAll("fieldset.quote-workshops")[1];
  const weaveType = fields.elements.namedItem("preferredWeaveType");
  mountQuickPicks(fields.elements.namedItem("targetQuantity"), "Chọn nhanh số lượng", quantityPicks);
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
  mountWorkshopPicker(fields, list, "buyer-workshops", selectedWorkshops, () => {
    if (selectedWorkshops.size) clearFormFieldError(fields.querySelector('[name="routing"]'));
  });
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
  }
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
  setBreadcrumbLabel?.(quote.title, quote.id);
  const panel = card(root, quote.title, quote.targetQuantity + " sản phẩm", "h2");
  markQuoteCard(panel, progressStatus(quote), quoteLabel(quote));
  panel.classList.add("quote-detail");
  const notes = paragraph(quote.specifications);
  notes.className = "quote-notes";
  panel.append(quoteMeta(quote), quoteProgress(progressStatus(quote)), notes);
  panel.append(paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
  if (quote.maxBudget != null) panel.append(paragraph("Ngân sách tối đa · " + formatPrice(quote.maxBudget)));
  const savedImages = document.createElement("div");
  let galleryController;
  function showSavedImages() {
    galleryController?.abort();
    galleryController = new AbortController();
    const gallery = imageGallery(quote.attachmentUrls, "Ảnh yêu cầu", quoteImageAudience(quote.status),
      AbortSignal.any([signal, galleryController.signal]));
    savedImages.hidden = !gallery.childElementCount;
    savedImages.replaceChildren(gallery);
  }
  showSavedImages();
  panel.append(savedImages);
  const selected = new Map(quote.recipients.map(({ artisanId, artisan }) => [artisanId, artisan.workshopName]));
  if (quote.targetArtisan) selected.set(quote.targetArtisan.id, quote.targetArtisan.workshopName);
  const workshops = [...selected.values()];
  if (workshops.length) panel.append(paragraph("Xưởng nhận yêu cầu · " + workshops.join(", ")));
  if (hasQuoteJournal(quote.status)) panel.append(journalLink(quote.id));
  let attachmentsDirty = false;
  let workshopsDirty = false;
  let send, dispatch;
  const pendingSelection = paragraph("");
  pendingSelection.hidden = true;
  pendingSelection.setAttribute("role", "status");
  function syncDraftActions() {
    if (send) send.disabled = attachmentsDirty || workshopsDirty;
    if (dispatch) dispatch.disabled = attachmentsDirty || workshopsDirty;
    pendingSelection.hidden = !attachmentsDirty && !workshopsDirty;
    pendingSelection.textContent = attachmentsDirty
      ? "Lưu ảnh đính kèm trước khi gửi."
      : "Lưu danh sách xưởng trước khi gửi.";
  }
  if (quote.status === "DRAFT") {
    expand(panel, {
      key: "attachments-" + quoteId, label: "Sửa ảnh đính kèm",
      mount(details) {
        const editor = form(`<p>${draftImageAudience} Liên kết ảnh vẫn công khai.</p>${quoteImageFields}`, "Lưu ảnh đính kèm", async values => {
          if (!attachments.isDirty()) return false;
          const urls = await attachments.collect(values);
          if (signal.aborted) return false;
          await saveDraftAttachments(quote.id, quote.revision, urls, signal);
          if (signal.aborted) return false;
          quote.revision++;
          quote.attachmentUrls = urls;
          showSavedImages();
          attachments.reset(urls);
          return { stay: true };
        });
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
  }
  if (quote.status === "DRAFT" && !quoteExpired(quote)) {
    const actions = document.createElement("div");
    actions.className = "trade-toolbar";
    const sendLabel = workshops.length ? "Gửi xưởng đã chọn"
      : quote.preferredWeaveType ? "Gửi xưởng có sản phẩm cùng loại lụa" : "Gửi rộng tới các xưởng";
    const sendDraft = suffix => () => attachmentsDirty || workshopsDirty
      ? false : write(path + suffix, { expectedVersion: quote.revision });
    send = button(sendLabel, sendDraft("/send"), "button", {
      confirm: !workshops.length && !quote.preferredWeaveType && broadcastConfirmation,
    });
    dispatch = !workshops.length && button("Gửi Ban quản lý điều phối", sendDraft("/request-dispatch"));
    if (workshops.length) {
      send.className = "button button-primary";
      actions.append(send);
    } else {
      dispatch.className = "button button-primary";
      actions.append(dispatch, send);
    }
    panel.append(actions, pendingSelection);
    syncDraftActions();
    const savedWorkshops = [...selected.keys()];
    expand(panel, {
      key: "workshops-" + quoteId, label: "Đổi xưởng nhận yêu cầu",
      mount(details) {
        const picker = form(workshopFields, "Lưu danh sách xưởng", () => {
          if (attachmentsDirty) throw new Error("Lưu ảnh đính kèm trước khi lưu danh sách xưởng.");
          return write(path + "/workshops", { expectedVersion: quote.revision, artisanIds: selectedWorkshopIds(selected) }, "PATCH");
        });
        mountWorkshopPicker(picker, list, "draft-workshops-" + quoteId, selected, () => {
          workshopsDirty = selected.size !== savedWorkshops.length || savedWorkshops.some(id => !selected.has(id));
          syncDraftActions();
        });
        details.append(picker);
      },
    });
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
    const preview = paragraph("");
    preview.className = "quote-allocation-preview";
    preview.setAttribute("aria-live", "polite");
    bids.querySelector('button[type="submit"]').before(paragraph("Giá từng phần được tính theo tỷ lệ số lượng giao cho xưởng, làm tròn đến 0,01 ₫."), preview);
    for (const bid of options) {
      const option = document.createElement("div");
      option.className = "quote-bid-option";
      const label = document.createElement("label");
      label.className = "trade-choice";
      const choice = document.createElement("input");
      choice.type = "checkbox";
      choice.name = "bid";
      choice.value = bid.id;
      const late = today + bid.proposedCompletionDays * 86400000 > due;
      const details = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = workshopName(bid);
      const price = document.createElement("span");
      price.textContent = "Tổng giá chào · " + formatPrice(bid.proposedPrice);
      const duration = document.createElement("span");
      duration.textContent = `Thời gian hoàn thành · ${bid.proposedCompletionDays} ngày`;
      details.append(name, price, duration);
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
      quantity.max = String(quote.targetQuantity);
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
      block.append(paragraph(bidText(bid)), statusPill(bid.status));
      if (bid.status !== "WITHDRAWN" && bid.sampleImages?.length) block.append(imageGallery(bid.sampleImages, "Ảnh mẫu báo giá", bidImageAudience, signal));
      panel.append(block);
    }
  }
  for (const assignment of quote.assignments) {
    panel.append(paragraph(`${workshopName(assignment)} · ${assignment.allocatedQuantity} sản phẩm · ${formatPrice(assignment.agreedPrice)}`));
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
