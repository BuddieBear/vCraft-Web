import { mountMoneyPreview } from "../../components/money-preview.js";
import { wholesaleStatusLabel } from "../../data/display-labels.js";
import { confirmAction, formatPrice } from "../../components/ui.js";
import { batchQr } from "../../components/batch-qr.js";
import { mediaUrl, setEvidenceImage } from "../../api/http.js";
import { bidCapacityError, bidPriceError, bidPriceMax, bidStartDateError, validPositiveAmount, vietnamToday } from "../../data/input-values.js";
import { createAttachmentUploader } from "../../api/media.js";
import { batchPath, shownStartDate } from "../../components/public-lots.js";
import { biddingPagePath, sitePaths } from "../../site-paths.js";
import { biddingClosed, bidTerms, card, get, listSection, markQuoteCard, paragraph, progressStatus, quoteFilterStatuses, quoteLabel, quoteMeta, statusPill, write } from "./view.js";
import { formatDateVN, formatNumberVN, formatUtcDateVN } from "../../data/formatters.js";
import { productionStepTitles } from "../../data/production-steps.js";
import { renderWorkshopStatusBanner } from "../../components/workshop-status.js";
import { bidImageAudience, imageGallery, mountImageSelection, quoteImageAudience } from "./images.js";

const openWorkshop = { label: "Mở Xưởng của tôi", href: sitePaths.workshop };
const openQuotesAction = { label: "Xem yêu cầu đang mở", href: sitePaths.bidding + "#dau-thau" };

function showBiddingRestriction(root, workshop) {
  if (workshop.verificationStatus === "APPROVED" && !workshop.isSuspended) return false;
  const banner = renderWorkshopStatusBanner(workshop);
  if (workshop.verificationStatus !== "APPROVED") {
    const link = document.createElement("a");
    link.className = "button button-outline";
    link.href = sitePaths.workshop;
    link.textContent = "Mở Xưởng của tôi để hoàn thiện hồ sơ";
    banner.append(link);
  }
  root.append(banner);
  return workshop.verificationStatus !== "APPROVED";
}

export function artisanView(root, tools) {
  if (showBiddingRestriction(root, tools)) return;
  if (!tools.isSuspended) {
    const quotes = listSection(root, "Đang mời chào giá");
    quotes.id = "dau-thau";
    tools.list(quotes, {
      key: "artisan-quotes", path: "/wholesale/open-quotes", label: "yêu cầu chào giá", empty: "Chưa có yêu cầu chào giá phù hợp đang mở.",
      emptyAction: { ...openWorkshop, description: "Trong lúc chờ yêu cầu mới, bạn có thể cập nhật hồ sơ hoặc sản phẩm của xưởng." },
      filter: { statuses: ["ALL", "SENT_TO_ARTISANS", "ARTISANS_BIDDING"], placeholder: "Tìm mã yêu cầu, tiêu đề, loại lụa…" },
      render(rows, target) {
        for (const quote of rows) renderQuoteSummary(target, quote);
      },
    });
  }
  const history = listSection(root, "Báo giá của tôi");
  const assignments = listSection(root, "Đơn được phân công");
  assignments.id = "don-phan-cong";
  assignments.classList.add("trade-list-full");
  tools.list(history, {
    key: "artisan-bids", path: "/wholesale/open-quotes?view=mine", label: "báo giá của tôi", empty: "Bạn chưa gửi báo giá nào.",
    emptyAction: tools.isSuspended ? undefined : { ...openQuotesAction, description: "Các báo giá bạn gửi sẽ xuất hiện ở đây." },
    filter: {
      statuses: quoteFilterStatuses.filter(status => status !== "DRAFT" && status !== "PENDING_DISPATCH"),
      placeholder: "Tìm mã yêu cầu, tiêu đề, loại lụa…",
    },
    render(rows, target) {
      for (const quote of rows) renderQuoteSummary(target, quote);
    },
  });
  tools.list(assignments, {
    key: "assignments", path: "/wholesale/assignments", label: "đơn được phân công", empty: "Chưa có đơn được phân công.",
    emptyAction: tools.isSuspended ? undefined : { ...openQuotesAction, description: "Khi được phân công sản xuất, bạn có thể theo dõi đơn tại đây." },
    filter: {
      statuses: ["ALL", "ASSIGNED", "IN_PRODUCTION", "READY_FOR_DELIVERY", "COMPLETED", "CANCELLED"],
      placeholder: "Tìm mã yêu cầu, tiêu đề, loại lụa…", emptyLabel: "đơn",
    },
    render(rows, target, pageSignal) {
      for (const assignment of rows) renderAssignment(target, assignment, tools, pageSignal);
    },
  });
}

function renderQuoteSummary(root, quote) {
  const panel = card(root, quote.title, `${formatNumberVN(quote.targetQuantity)} sản phẩm`);
  markQuoteCard(panel, progressStatus(quote), quoteLabel(quote));
  panel.append(quoteMeta(quote), paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
  appendCutoff(panel, quote);
  if (quote.bids.length) panel.append(paragraph("Báo giá của bạn · " + wholesaleStatusLabel(quote.bids[0].status)));
  const link = document.createElement("a");
  link.className = "text-link";
  link.href = biddingPagePath(quote.id);
  link.textContent = quote.bids.length ? "Xem báo giá của bạn" : "Xem yêu cầu và chào giá";
  panel.append(link);
}

export function describeBidPricing({ proposedPrice, targetQuantity, maxQuantity } = {}) {
  const priceText = String(proposedPrice ?? "").trim();
  if (!validPositiveAmount(priceText, bidPriceMax)) return "";
  if (!Number.isInteger(targetQuantity) || targetQuantity <= 0) return "";
  const total = Number(priceText);
  if (!Number.isFinite(total) || total <= 0) return "";
  const unitPrice = Math.round((total / targetQuantity) * 100) / 100;
  let text = `Đơn giá quy đổi: ~${formatPrice(unitPrice)} / sản phẩm`;
  const rawCap = maxQuantity === null || maxQuantity === undefined ? "" : String(maxQuantity).trim();
  if (rawCap !== "") {
    const cap = Number(rawCap);
    if (Number.isInteger(cap) && cap > 0) {
      if (cap < targetQuantity) {
        const capTotal = Math.round((total * cap / targetQuantity) * 100) / 100;
        text += ` · Nếu được giao đủ năng lực tối đa (${formatNumberVN(cap)} sản phẩm): ${formatPrice(capTotal)}`;
      } else if (cap > targetQuantity) {
        text += ` · Năng lực vượt số lượng đơn (tối đa giao ${formatNumberVN(targetQuantity)} sản phẩm).`;
      }
    }
  }
  return text;
}

/** A new bid starts from "all of it, from today"; a stored bid shows only what it holds. */
export function bidTermDefaults(quote, bid) {
  return bid
    ? { maxQuantity: bid.maxQuantity ?? "", earliestStartDate: bid.earliestStartDate?.slice(0, 10) ?? "" }
    : { maxQuantity: quote.targetQuantity, earliestStartDate: vietnamToday() };
}

function appendCutoff(panel, quote) {
  if (quote.bidDeadline) panel.append(paragraph("Hạn nhận báo giá · " + formatUtcDateVN(quote.bidDeadline)));
  if (["SENT_TO_ARTISANS", "ARTISANS_BIDDING"].includes(quote.status) && biddingClosed(quote)) {
    panel.append(paragraph("Đã hết hạn nhận báo giá."));
  }
}

export async function artisanBidView(root, tools) {
  if (showBiddingRestriction(root, tools)) return;
  const { bidQuoteId, button, form, signal, isSuspended, setBreadcrumbLabel } = tools;
  const quote = await get("/wholesale/open-quotes/" + encodeURIComponent(bidQuoteId), signal);
  if (signal.aborted) return;
  setBreadcrumbLabel?.(quote.title, quote.id);
  const panel = card(root, quote.title, `${formatNumberVN(quote.targetQuantity)} sản phẩm`, "h2");
  markQuoteCard(panel, progressStatus(quote), quoteLabel(quote));
  panel.classList.add("quote-detail");
  const notes = paragraph(quote.specifications);
  notes.className = "quote-notes";
  panel.append(quoteMeta(quote), notes, paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
  appendCutoff(panel, quote);
  if (quote.maxBudget != null) panel.append(paragraph("Ngân sách tối đa · " + formatPrice(quote.maxBudget)));
  const attachments = imageGallery(quote.attachmentUrls, "Ảnh yêu cầu", quoteImageAudience(quote.status), signal);
  if (attachments.childElementCount) panel.append(attachments);
  const [bid] = quote.bids;
  if (bid) {
    const offer = document.createElement("div");
    offer.className = "quote-bid-option";
    const unitRate = quote.targetQuantity > 0
      ? ` (~${formatPrice(Math.round((Number(bid.proposedPrice) / quote.targetQuantity) * 100) / 100)}/sp)`
      : "";
    offer.append(paragraph(`Báo giá của bạn · ${formatPrice(bid.proposedPrice)}${unitRate} · ${bid.proposedCompletionDays} ngày`), paragraph(bidTerms(bid)), statusPill(bid.status));
    if (bid.note) offer.append(paragraph(bid.note));
    const audience = bid.status === "WITHDRAWN" ? "Chỉ xưởng xem được ảnh tải lên của báo giá đã rút." : bidImageAudience;
    if (bid.sampleImages?.length) offer.append(imageGallery(bid.sampleImages, "Ảnh mẫu báo giá", audience, signal));
    panel.append(offer);
    if (bid.status === "ACCEPTED" && quote.status !== "CANCELLED" && quote.assignments?.length) {
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = sitePaths.bidding + "#don-phan-cong";
      link.textContent = "Xem đơn được phân công";
      panel.append(link);
    }
  }
  if (isSuspended || biddingClosed(quote) || !["SENT_TO_ARTISANS", "ARTISANS_BIDDING"].includes(quote.status)) return;
  const editing = bid?.status === "SUBMITTED";
  const path = `/wholesale/quotes/${quote.id}/bids`;
  const bidForm = form(`
    <p>Nhập tổng giá chào cho toàn bộ ${formatNumberVN(quote.targetQuantity)} sản phẩm. Nếu được phân bổ một phần (ví dụ theo năng lực tối đa), hệ thống tự tính tiền theo đúng đơn giá × số lượng được giao (làm tròn đến 0,01 ₫).</p>
    <label>Tổng giá chào (đồng)<input name="proposedPrice" type="number" min="0.01" max="${bidPriceMax}" step="0.01" required></label>
    <label>Thời gian hoàn thành (ngày)<input name="proposedCompletionDays" type="number" min="1" max="2147483647" step="1" required></label>
    <label>Số lượng làm được tối đa<input name="maxQuantity" type="number" min="1" max="${quote.targetQuantity}" step="1" required></label>
    <label>Ngày có thể bắt đầu<input name="earliestStartDate" type="date" required></label>
    <p class="product-price-preview bid-pricing-preview" aria-live="polite" data-bid-pricing-preview hidden></p>
    <p>${bidImageAudience}</p>
    <div data-image-selection></div>
    <label>Ảnh mẫu chào giá (tối đa 4 ảnh)<input name="sampleImages" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
    <label>Ghi chú<textarea name="note" maxlength="10000"></textarea></label>`, editing ? "Lưu báo giá đã sửa" : "Gửi báo giá", async values => {
    const proposedPrice = values.get("proposedPrice");
    if (!validPositiveAmount(proposedPrice, bidPriceMax)) {
      throw Object.assign(new Error(bidPriceError), { fields: [{ name: "proposedPrice", message: bidPriceError }] });
    }
    const sampleImages = await samples.collect(values);
    if (signal.aborted) return false;
    await write(path, {
      proposedPrice, proposedCompletionDays: Number(values.get("proposedCompletionDays")),
      maxQuantity: Number(values.get("maxQuantity")), earliestStartDate: values.get("earliestStartDate"), note: values.get("note")?.trim() || null,
      sampleImages,
      ...(editing && { expectedRevision: bid.revision }),
    }, editing ? "PATCH" : "POST");
    return { refresh: ["artisan-quotes", "artisan-bids"] };
  }, { primary: true, preserveOnConflict: true });
  const samples = mountImageSelection(bidForm.querySelector("[data-image-selection]"), bidForm.elements.namedItem("sampleImages"), {
    urls: bid?.sampleImages, signal,
  });
  const capacity = bidForm.elements.namedItem("maxQuantity");
  capacity.dataset.minMessage = capacity.dataset.maxMessage = bidCapacityError;
  const startDate = bidForm.elements.namedItem("earliestStartDate");
  startDate.min = vietnamToday();
  startDate.dataset.minMessage = bidStartDateError;
  const terms = bidTermDefaults(quote, bid);
  capacity.value = terms.maxQuantity;
  startDate.value = terms.earliestStartDate;
  if (bid) {
    bidForm.elements.namedItem("proposedPrice").value = bid.proposedPrice;
    bidForm.elements.namedItem("proposedCompletionDays").value = bid.proposedCompletionDays;
    bidForm.elements.namedItem("note").value = bid.note || "";
  }
  mountMoneyPreview(bidForm.elements.namedItem("proposedPrice"), { label: "Tổng giá chào" });
  const priceInput = bidForm.elements.namedItem("proposedPrice");
  const pricingPreview = bidForm.querySelector("[data-bid-pricing-preview]");
  const syncBidPricingPreview = () => {
    if (!pricingPreview) return;
    const text = describeBidPricing({
      proposedPrice: priceInput.value,
      targetQuantity: quote.targetQuantity,
      maxQuantity: capacity.value,
    });
    pricingPreview.textContent = text;
    pricingPreview.hidden = !text;
  };
  priceInput.addEventListener("input", syncBidPricingPreview);
  priceInput.addEventListener("change", syncBidPricingPreview);
  capacity.addEventListener("input", syncBidPricingPreview);
  capacity.addEventListener("change", syncBidPricingPreview);
  bidForm.addEventListener("reset", () => queueMicrotask(syncBidPricingPreview));
  syncBidPricingPreview();
  panel.append(bidForm);
  if (editing) panel.append(button("Rút báo giá", async () => {
    await write(path + "/withdraw", { expectedRevision: bid.revision });
    return { refresh: ["artisan-quotes", "artisan-bids"] };
  }, "button", { confirm: {
    title: "Rút báo giá?", message: "Người mua sẽ không thể chọn báo giá này. Các thay đổi chưa lưu sẽ bị bỏ.",
    confirmLabel: "Rút báo giá", cancelLabel: "Giữ báo giá", tone: "warning",
  } }));
}

function renderAssignment(root, assignment, tools, pageSignal) {
  const { button, expand, list } = tools;
  const panel = card(root, assignment.quotationRequest.title, assignment.allocatedQuantity + " sản phẩm");
  markQuoteCard(panel, assignment.status);
  panel.append(quoteMeta(assignment), paragraph("Giá phần hàng · " + formatPrice(assignment.agreedPrice)));
  if (assignment.expectedDeliveryDate) panel.append(paragraph("Giao dự kiến · " + formatUtcDateVN(assignment.expectedDeliveryDate)));
  const remaining = assignment.allocatedQuantity - assignment.batchedQuantity;
  const completed = assignment.completedQuantity;
  const canShip = completed === assignment.allocatedQuantity && completed === assignment.batchedQuantity;
  panel.append(paragraph(`Đã hoàn thành ${completed}/${assignment.allocatedQuantity} sản phẩm.`));
  const next = { ASSIGNED: "IN_PRODUCTION", IN_PRODUCTION: "READY_FOR_DELIVERY", READY_FOR_DELIVERY: "COMPLETED" }[assignment.status];
  if (next && (next !== "READY_FOR_DELIVERY" || canShip)) {
    panel.append(button(next === "COMPLETED" ? "Xác nhận đã giao" : next === "IN_PRODUCTION" ? "Bắt đầu sản xuất" : wholesaleStatusLabel(next),
      async () => {
        await write("/wholesale/assignments/" + assignment.id, { status: next }, "PATCH");
        return { refresh: ["assignments", "artisan-bids"] };
      }));
  }
  if (next === "READY_FOR_DELIVERY" && !canShip) panel.append(paragraph("Hoàn thành đủ số lượng theo lô để sẵn sàng giao."));
  if (assignment.status === "IN_PRODUCTION" && remaining > 0) {
    expand(panel, {
      key: "create-" + assignment.id, label: "Tạo lô sản xuất",
      mount: (details) => mountBatchForm(details, assignment.id, remaining, tools, pageSignal),
    }, pageSignal);
  }
  if (assignment.batchedQuantity > 0) {
    const key = "batches-" + assignment.id;
    expand(panel, {
      key, label: "Xem các lô sản xuất",
      mount: (details) => list(details, {
        key, path: "/traceability/mine?" + new URLSearchParams({ assignmentId: assignment.id }),
        label: "lô của " + assignment.quotationRequest.title, empty: "Chưa có lô sản xuất.",
        render(rows, target) {
          for (const batch of rows) renderBatch(target, batch, tools, assignment.status === "IN_PRODUCTION");
        },
      }, pageSignal),
    }, pageSignal);
  }
}

export function createBatchForm(form, { productId, assignmentId, maximum = 2147483647, quantity }) {
  const node = form(`
    ${productId ? "" : "<div data-product-options></div>"}
    <label>Mã lô<input name="batchCode" pattern="[a-zA-Z0-9_\\-]+" title="Dùng chữ không dấu, số, dấu gạch ngang hoặc gạch dưới." maxlength="50" required></label>
     <label>Số lượng lô<input name="totalQuantity" type="number" min="1" max="2147483647" step="1" required></label>
      <label>Ngày bắt đầu sản xuất thực tế · hàng làm từ trước thì chọn đúng ngày đã làm<input name="startedAt" type="date" required></label>`, "Tạo lô", async values => {
    if (values.get("batchCode").toLowerCase() === "mine") {
      const message = "Hãy dùng mã lô khác.";
      throw Object.assign(new Error(message), { fields: [{ name: "batchCode", message }] });
    }
    const selectedProduct = productId || values.get("productId");
    if (!selectedProduct) {
      const message = "Chọn sản phẩm để tạo lô.";
      throw Object.assign(new Error(message), { fields: [{ name: "productId", message }] });
    }
    await write("/traceability/batches", {
      productId: selectedProduct, batchCode: values.get("batchCode"), totalQuantity: Number(values.get("totalQuantity")), orderAssignmentId: assignmentId, startedAt: values.get("startedAt"),
    });
    return { refresh: [assignmentId ? "assignments" : "my-products"] };
  });
  node.elements.namedItem("totalQuantity").max = maximum;
  if (quantity) node.elements.namedItem("totalQuantity").value = quantity;
  pastDateInput(node.elements.namedItem("startedAt"), vietnamToday());
  return node;
}

function pastDateInput(input, value) {
  input.max = vietnamToday();
  input.value = value;
}

function mountBatchForm(details, assignmentId, remaining, { form, list }, pageSignal) {
  const create = createBatchForm(form, { assignmentId, maximum: remaining });
  const submit = create.querySelector('[type="submit"]');
  submit.disabled = true;
  let selection;
  list(create.querySelector("[data-product-options]"), {
    key: "products-" + assignmentId, path: "/products/mine", label: "sản phẩm của xưởng", empty: "Xưởng chưa có sản phẩm để tạo lô.",
    render(products, target) {
      const label = document.createElement("label");
      const select = document.createElement("select");
      select.name = "productId";
      select.required = true;
      select.add(new Option("Chọn sản phẩm", ""));
      if (selection && !products.some((product) => product.id === selection.id)) {
        select.add(new Option(selection.name, selection.id));
      }
      for (const product of products) select.add(new Option(product.name, product.id));
      select.value = selection?.id || "";
      select.addEventListener("change", () => {
        selection = select.value ? { id: select.value, name: select.selectedOptions[0].textContent } : null;
        submit.disabled = !selection;
      });
      label.append("Sản phẩm", select);
      target.append(label);
    },
  }, pageSignal);
  details.append(create);
}

export function renderBatch(target, batch, { button, form }, canCancel = false) {
  const options = typeof canCancel === "object" && canCancel !== null
    ? {
      canCancel: Boolean(canCancel.canCancel),
      canEditQuantity: Boolean(canCancel.canEditQuantity),
      readOnly: Boolean(canCancel.readOnly),
    }
    : { canCancel: Boolean(canCancel), canEditQuantity: false, readOnly: false };
  const isStandalone = batch.orderAssignmentId == null;
  const allocated = Number(batch.allocatedQuantity ?? 0);
  const block = document.createElement("div");
  block.className = "trade-batch";
  const stages = productionStepTitles(batch.productionSteps);
  const step = batch.logs.length;
  block.append(paragraph(`Lô ${batch.batchCode} · ${batch.totalQuantity} sản phẩm · ${step}/${stages.length} công đoạn`));
  if (isStandalone && allocated > 0) {
    block.append(paragraph(`Đã phân bổ bán lẻ: ${allocated}/${batch.totalQuantity}`));
  }
  const startedOn = batch.startedAt?.slice(0, 10);
  const startShown = shownStartDate(batch);
  if (startedOn) block.append(paragraph(`${startShown ? `Bắt đầu sản xuất · ${formatUtcDateVN(startShown)} · ` : ""}Lập lô · ${formatDateVN(batch.createdAt)}`));
  // The server refuses edits and cancellation of a hidden lot (BATCH_HIDDEN); only appending stays.
  const locked = Boolean(batch.isHidden);
  if (locked) {
    const notice = paragraph(`Lô này đang bị Ban quản lý tạm ẩn khỏi trang công khai.${batch.hiddenReason ? " Lý do: " + batch.hiddenReason : ""} Chưa thể sửa hoặc hủy lô; hãy liên hệ Ban quản lý để được hiển thị lại.`);
    notice.className = "batch-hidden-banner";
    block.append(notice);
  }
  if (batch.status === "CANCELLED") block.append(paragraph("Đã hủy lô · Không tính vào số lượng sản xuất."));
  if (["IN_PROGRESS", "COMPLETED"].includes(batch.status) && !batch.isHidden) {
    block.append(batchQr(batch.batchCode, { label: `Mã QR lô ${batch.batchCode}`, forWorkshop: true }));
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = batchPath(batch.batchCode);
    link.textContent = "Xem nhật ký lô";
    block.append(link);
  }
  const path = "/traceability/batches/" + batch.id;
  async function saveBatch(suffix, body, method) {
    await write(path + suffix, body, method);
    return { refresh: [batch.orderAssignmentId ? "assignments" : "my-products"] };
  }
  const batchId = batch.id;
  const editable = batch.status === "IN_PROGRESS" && !options.readOnly;
  if (options.readOnly && batch.status === "IN_PROGRESS") {
    const note = paragraph("Xưởng đang tạm đình chỉ nên không thể chỉnh sửa nhật ký lô tự sản xuất.");
    note.className = "field-hint";
    block.append(note);
  }
  if (editable && !locked && startedOn) {
    if (!startShown) {
      block.append(paragraph("Có công đoạn ghi trước ngày bắt đầu sản xuất. Sửa ngày bắt đầu của lô trước khi lưu công đoạn đó hoặc hoàn thành lô."));
    }
    const dateDetails = document.createElement("details");
    const dateSummary = document.createElement("summary");
    dateSummary.textContent = "Sửa ngày bắt đầu sản xuất";
    const dateForm = form(`<label>Ngày bắt đầu sản xuất thực tế<input name="startedAt" type="date" required></label>`,
      "Lưu ngày bắt đầu", values => saveBatch("/start-date", { startedAt: values.get("startedAt") }, "PATCH"));
    pastDateInput(dateForm.elements.namedItem("startedAt"), startedOn);
    dateDetails.append(dateSummary, dateForm);
    block.append(dateDetails);
  }
  const timeline = document.createElement("ol");
  timeline.className = "production-log-list";
  for (const entry of batch.logs) {
    const row = document.createElement("li");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = entry.stageTitle + " · " + formatDateVN(entry.loggedAt);
    details.append(summary);
    if (editable && !locked) {
      details.append(logForm(form, batchId, entry.stageTitle, body => saveBatch("/logs/" + encodeURIComponent(entry.id), body, "PUT"), entry));
    } else {
      details.append(paragraph(entry.description));
      const gallery = document.createElement("div");
      gallery.className = "workshop-pictures";
      entry.evidenceImageUrls.forEach((url, index) => {
        const photo = evidenceThumbnail(url, index);
        if (photo) gallery.append(photo);
      });
      if (gallery.childElementCount) details.append(gallery);
    }
    row.append(details);
    timeline.append(row);
  }
  if (step) block.append(timeline);
  if (editable && step < stages.length) {
    block.append(logForm(form, batchId, stages[step], body => saveBatch("/logs", { ...body, stepOrder: step + 1 })));
  } else if (editable) {
    if (!batch.logs.some(entry => entry.evidenceImageUrls?.length)) {
      block.append(paragraph(`Cần ít nhất một ảnh minh chứng trước khi hoàn thành lô. ${locked ? "Liên hệ Ban quản lý để được hiển thị lại rồi tải ảnh." : "Mở một công đoạn ở trên để tải ảnh."}`));
    }
    // A form keeps the refusal (e.g. missing evidence image) next to the button, not at the page top.
    // No lot can grow once finished (order lots never could), so the maker confirms the quantity first.
    block.append(form("", "Hoàn thành lô", () => saveBatch("/complete"), {
      prepare: (_values, trigger) => confirmAction({
        title: "Hoàn thành lô?",
        message: `Số lượng ${batch.totalQuantity} sẽ không tăng được sau khi hoàn thành.`,
        confirmLabel: "Xác nhận hoàn thành",
        cancelLabel: "Quay lại",
        tone: "warning",
        trigger,
      }),
    }));
  }
  const isActiveBatch = ["IN_PROGRESS", "COMPLETED"].includes(batch.status);
  if (isStandalone && options.canEditQuantity && isActiveBatch && !locked) {
    const isCompleted = batch.status === "COMPLETED";
    const minQuantity = Math.max(1, allocated);
    // A finished lot can only shrink: more goods need their own lot and journal.
    const maxQuantity = isCompleted ? batch.totalQuantity : 2147483647;
    const editDetails = document.createElement("details");
    editDetails.className = "trade-batch";
    const editSummary = document.createElement("summary");
    editSummary.textContent = "Điều chỉnh số lượng lô";
    editDetails.append(editSummary);
    const editForm = form(`
      <label>Số lượng lô mới<input name="totalQuantity" type="number" min="${minQuantity}" max="${maxQuantity}" step="1" required></label>
      ${isCompleted ? `<p class="field-hint">Lô đã hoàn thành chỉ giảm được số lượng, tối đa ${maxQuantity}. Làm thêm hàng thì tạo lô mới.</p>
      <label>Lý do đính chính (ghi nhật ký kiểm toán)<textarea name="reason" minlength="5" maxlength="500" required></textarea></label>` : ""}`,
    "Lưu số lượng", async values => {
      const totalQuantity = Number(values.get("totalQuantity"));
      if (isCompleted && totalQuantity > maxQuantity) {
        const message = "Lô đã hoàn thành không tăng được số lượng. Hãy tạo lô mới.";
        throw Object.assign(new Error(message), { fields: [{ name: "totalQuantity", message }] });
      }
      if (!Number.isInteger(totalQuantity) || totalQuantity < minQuantity || totalQuantity > 2147483647) {
        const message = allocated > 0
          ? `Nhập số nguyên từ ${minQuantity} (không thấp hơn số đã phân bổ) đến 2.147.483.647.`
          : "Nhập số nguyên từ 1 đến 2.147.483.647.";
        throw Object.assign(new Error(message), { fields: [{ name: "totalQuantity", message }] });
      }
      const reason = isCompleted ? String(values.get("reason") ?? "").trim() : "";
      if (isCompleted && (reason.length < 5 || reason.length > 500)) {
        const message = "Nhập lý do đính chính từ 5 đến 500 ký tự.";
        throw Object.assign(new Error(message), { fields: [{ name: "reason", message }] });
      }
      return saveBatch("", { totalQuantity, ...(reason && { reason }) }, "PATCH");
    });
    const quantityInput = editForm.elements.namedItem("totalQuantity");
    if (quantityInput) quantityInput.value = String(batch.totalQuantity);
    editDetails.append(editForm);
    block.append(editDetails);
  }
  if (options.canCancel && isActiveBatch && !locked) {
    if (isStandalone) {
      if (allocated > 0) {
        const note = paragraph("Lô đã phân bổ cho đơn bán lẻ, không thể hủy.");
        note.className = "field-hint";
        block.append(note);
      } else if (batch.status === "IN_PROGRESS") {
        block.append(button("Hủy lô", () => saveBatch("/cancel"), "button", {
          variant: "warning-outline",
          confirm: {
            title: "Hủy lô sản xuất?",
            message: `Hủy lô ${batch.batchCode}? Lô đã hủy sẽ không còn được tính vào sản xuất.`,
            confirmLabel: "Xác nhận hủy lô",
            cancelLabel: "Giữ lô",
            tone: "warning",
          },
        }));
      } else {
        const cancelDetails = document.createElement("details");
        cancelDetails.className = "trade-batch";
        const cancelSummary = document.createElement("summary");
        cancelSummary.textContent = "Hủy lô đã hoàn thành";
        cancelDetails.append(cancelSummary);
        const cancelForm = form(
          `<label>Lý do hủy lô (tối thiểu 5 ký tự)<textarea name="reason" minlength="5" maxlength="500" required></textarea></label>`,
          "Hủy lô",
          payload => saveBatch("/cancel", payload),
          {
            prepare: async (values, activeControl) => {
              const reason = String(values.get("reason") ?? "").trim();
              if (reason.length < 5 || reason.length > 500) {
                const message = "Nhập lý do hủy lô từ 5 đến 500 ký tự.";
                throw Object.assign(new Error(message), { fields: [{ name: "reason", message }] });
              }
              const accepted = await confirmAction({
                title: "Hủy lô đã hoàn thành?",
                message: `Hủy lô ${batch.batchCode} sẽ được ghi vào nhật ký kiểm toán với lý do đã nhập.`,
                confirmLabel: "Xác nhận hủy lô",
                cancelLabel: "Giữ lô",
                tone: "warning",
                trigger: activeControl,
              });
              return accepted ? { reason } : null;
            },
          },
        );
        cancelDetails.append(cancelForm);
        block.append(cancelDetails);
      }
    } else {
      const cancel = button("Hủy lô nhập sai");
      const action = button("Xác nhận hủy lô", () => saveBatch("/cancel"));
      action.hidden = true;
      cancel.addEventListener("click", () => {
        action.hidden = !action.hidden;
        cancel.textContent = action.hidden ? "Hủy lô nhập sai" : "Giữ lô";
      });
      block.append(cancel, action);
    }
  }
  target.append(block);
}

function evidenceThumbnail(url, index) {
  const photo = document.createElement("img");
  photo.width = 100;
  photo.height = 75;
  photo.loading = "lazy";
  photo.decoding = "async";
  photo.alt = "Ảnh minh chứng " + (index + 1);
  photo.referrerPolicy = "no-referrer";
  return setEvidenceImage(photo, url) ? photo : null;
}

function logForm(form, batchId, title, submit, entry) {
  const images = entry?.evidenceImageUrls ?? [];
  const uploadEvidence = createAttachmentUploader("evidence", { batchId });
  const editor = form(`
    <label>Ngày công đoạn<input name="loggedOn" type="date" required></label>
    <label>Tên công đoạn<input name="stageTitle" maxlength="150" required></label>
    <label>Ghi chú công đoạn<textarea name="description" required maxlength="10000"></textarea></label>
    <label>Ảnh minh chứng mới (tối đa 4 ảnh) · Nội dung và ảnh đã lưu sẽ hiển thị công khai<input name="evidence" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>`,
  entry ? "Lưu công đoạn" : "Ghi công đoạn " + title, async values => {
    const description = values.get("description").trim();
    const stageTitle = values.get("stageTitle").trim();
    const fieldErrors = [];
    if (!stageTitle) fieldErrors.push({ name: "stageTitle", message: "Nhập tên công đoạn trước khi lưu." });
    if (!description) fieldErrors.push({ name: "description", message: "Nhập ghi chú công đoạn trước khi lưu." });
    if (fieldErrors.length) throw Object.assign(new Error(fieldErrors[0].message), { fields: fieldErrors });
    const retained = values.getAll("keepEvidence").map(index => images[Number(index)]);
    const files = [...editor.elements.namedItem("evidence").files];
    if (files.length > 4 || retained.length + files.length > 20) {
      const message = "Chọn tối đa 4 ảnh mới và 20 ảnh tổng cộng.";
      throw Object.assign(new Error(message), { fields: [{ name: "evidence", message }] });
    }
    const imageUrls = await uploadEvidence(files);
    try {
      await submit({ ...(entry && { expectedRevision: entry.revision }), stageTitle, description, loggedOn: values.get("loggedOn"), evidenceImageUrls: [...retained, ...imageUrls] });
    } catch (error) {
      if (Array.isArray(error.fields)) {
        error.fields = error.fields.map(field => field.name === "evidenceImageUrls" || field.name.startsWith("evidenceImageUrls.") ? { ...field, name: "evidence" } : field);
      }
      throw error;
    }
  });
  editor.elements.namedItem("stageTitle").value = title;
  editor.elements.namedItem("description").value = entry?.description ?? "";
  const loggedOn = editor.elements.namedItem("loggedOn");
  loggedOn.max = vietnamToday();
  loggedOn.value = entry ? vietnamToday(new Date(entry.loggedAt)) : loggedOn.max;
  if (images.length) {
    const gallery = document.createElement("fieldset");
    gallery.className = "production-evidence";
    const legend = document.createElement("legend");
    legend.textContent = "Ảnh hiện có · bỏ chọn ảnh muốn gỡ";
    gallery.append(legend);
    images.forEach((url, index) => {
      const label = document.createElement("label");
      label.className = "trade-choice";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.name = "keepEvidence";
      checkbox.value = index;
      checkbox.checked = true;
      label.append(checkbox, "Ảnh " + (index + 1));
      const photo = evidenceThumbnail(url, index);
      if (photo) label.append(photo);
      gallery.append(label);
    });
    editor.elements.namedItem("evidence").closest("label").before(gallery);
  }
  return editor;
}
