import { clearFormFieldError } from "../../components/form-errors.js";
import { batchStatusLabel, wholesaleStatusLabel } from "../../data/display-labels.js";
import { allocationPreview, bidTerms, bidText, capacityMessage, card, createAllocationMeter, deliveryText, listSection, markQuoteCard, paragraph, progressStatus, quoteExpired, quoteFilterStatuses, quoteLabel, quoteMeta, renderBidBadges, summarizeBidHighlights, updateAllocationMeter, workshopName, write } from "./view.js";
import { confirmAction, formatPrice } from "../../components/ui.js";
import { formatDateTimeVN, formatNumberVN, formatUtcDateVN } from "../../data/formatters.js";
import { sitePaths } from "../../site-paths.js";
import { shownStartDate } from "../../components/public-lots.js";
import { imageGallery, quoteImageAudience } from "./images.js";

const quoteListUpdate = { refresh: ["admin-quotes"] };
const interventionActions = {
  CLOSE: {
    label: "Đóng yêu cầu", message: "Yêu cầu sẽ được đóng và người mua sẽ nhận được lý do.", tone: "danger",
    success: "Đã đóng yêu cầu.",
  },
  PROPOSE: {
    label: "Đề nghị đóng yêu cầu", message: "Người mua sẽ nhận được đề nghị đóng và quyết định có đồng ý hay không.", tone: "warning",
    success: "Đã gửi đề nghị đóng yêu cầu.",
  },
  FOLLOW_UP: {
    label: "Ghi nhận theo dõi", message: "Lý do được lưu cùng yêu cầu. Xưởng tiếp tục xử lý phần việc đã được phân công.", tone: "warning",
    success: "Đã lưu lý do theo dõi.",
  },
};

function appendDetail(target, label, value) {
  const term = document.createElement("dt");
  term.textContent = label;
  const detail = document.createElement("dd");
  detail.textContent = value;
  target.append(term, detail);
}

function appendDetailList(target, title, entries, emptyMessage, render) {
  const heading = document.createElement("h4");
  heading.textContent = title;
  target.append(heading);
  if (!entries.length) {
    target.append(paragraph(emptyMessage));
    return;
  }
  const list = document.createElement("ul");
  list.className = "admin-quote-list";
  for (const entry of entries) {
    const item = document.createElement("li");
    render(item, entry);
    list.append(item);
  }
  target.append(list);
}

function renderAssignmentDetail(target, assignment) {
  const quantity = formatNumberVN(assignment.allocatedQuantity);
  target.append(paragraph(`${workshopName(assignment)} · ${quantity} sản phẩm · ${formatPrice(assignment.agreedPrice)} · ${wholesaleStatusLabel(assignment.status)}${deliveryText(assignment)}`));
  const batches = assignment.batches ?? [];
  if (!batches.length) {
    target.append(paragraph("Chưa tạo lô sản xuất."));
    return;
  }
  const list = document.createElement("ul");
  for (const batch of batches) {
    const item = document.createElement("li");
    const quantity = formatNumberVN(batch.totalQuantity);
    const logs = formatNumberVN(batch._count.logs);
    item.append(paragraph(`${batch.batchCode} · ${batchStatusLabel(batch.status)} · ${quantity} sản phẩm · ${logs} mục nhật ký`));
    const startedAt = shownStartDate(batch);
    const dates = [
      startedAt && "Bắt đầu " + formatDateTimeVN(startedAt),
      batch.completedAt && "Hoàn thành " + formatDateTimeVN(batch.completedAt),
    ].filter(Boolean);
    if (dates.length) item.append(paragraph(dates.join(" · ")));
    list.append(item);
  }
  target.append(list);
}

function mountIntervention(target, quote, form, signal) {
  const action = quote.intervention;
  if (!Object.hasOwn(interventionActions, action)) return;
  const { label, message, tone, success } = interventionActions[action];
  const intervention = form('<label>Lý do xử lý<textarea name="reason" maxlength="500" required></textarea></label>', label,
    async reason => {
      await write(`/wholesale/admin/quotes/${encodeURIComponent(quote.id)}/intervention`, { expectedVersion: quote.revision, action, reason });
      return { ...quoteListUpdate, message: success };
    }, {
      async prepare(values, trigger) {
        const reason = values.get("reason")?.trim();
        if (!reason || reason.length > 500) {
          const message = "Nhập lý do từ 1 đến 500 ký tự.";
          throw Object.assign(new Error(message), { fields: [{ name: "reason", message }] });
        }
        const confirmed = await confirmAction({
          title: label + "?", message: message + " Lý do: " + reason, confirmLabel: label,
          cancelLabel: "Xem lại", tone, signal, trigger,
        });
        return confirmed ? reason : false;
      },
    });
  intervention.classList.add("admin-quote-intervention");
  target.append(intervention);
}

function renderQuoteDetails(details, quote, form, signal) {
  const metadata = document.createElement("dl");
  metadata.className = "admin-quote-details";
  appendDetail(metadata, "Người mua", quote.buyer?.fullName || "—");
  appendDetail(metadata, "Quy cách", quote.specifications);
  appendDetail(metadata, "Ngày cần hàng", formatUtcDateVN(quote.deadline));
  if (quote.bidDeadline) appendDetail(metadata, "Hạn nhận báo giá", formatUtcDateVN(quote.bidDeadline));
  if (quote.maxBudget != null) appendDetail(metadata, "Ngân sách tối đa", formatPrice(quote.maxBudget));
  if (quote.targetArtisan) appendDetail(metadata, "Xưởng được yêu cầu", quote.targetArtisan.workshopName);
  if (quote.closureProposal?.reason) appendDetail(metadata, "Lý do đề nghị đóng", quote.closureProposal.reason);
  if (quote.closureReason) appendDetail(metadata, "Lý do đóng", quote.closureReason);
  if (quote.followUpReason) appendDetail(metadata, "Lý do theo dõi", quote.followUpReason);
  details.append(metadata);
  mountIntervention(details, quote, form, signal);
  const invited = quote.recipients.length || !quote.targetArtisan || quote.status === "PENDING_DISPATCH"
    ? quote.recipients : [{ artisan: quote.targetArtisan }];
  appendDetailList(details, "Xưởng đã được mời", invited, "Chưa mời xưởng chào giá.", (item, recipient) => {
    item.textContent = workshopName(recipient);
  });
  const bidHighlights = summarizeBidHighlights(quote.bids);
  appendDetailList(details, "Báo giá", quote.bids, "Chưa có báo giá.", (item, bid) => {
    const availability = bid.available === false ? " · Xưởng không còn nhận đơn mới" : "";
    const badges = renderBidBadges(bid, bidHighlights);
    if (badges) item.append(badges);
    item.append(paragraph(`${bidText(bid)} · ${wholesaleStatusLabel(bid.status)} · Lần sửa ${bid.revision}${availability}`), paragraph(bidTerms(bid)));
    if (bid.note) {
      const note = paragraph(bid.note);
      note.className = "quote-notes";
      item.append(note);
    }
  });
  appendDetailList(details, "Phân công và lô sản xuất", quote.assignments, "Chưa phân công xưởng.", renderAssignmentDetail);
}

function showQuoteImages(panel, quote, expand, signal) {
  if (!quote.attachmentUrls?.length) return;
  expand(panel, {
    key: "admin-images-" + quote.id, label: "Xem ảnh đính kèm",
    mount(details) {
      details.append(imageGallery(quote.attachmentUrls, "Ảnh yêu cầu", quoteImageAudience(quote.status), signal));
    },
  }, signal);
}

export function adminView(root, tools) {
  const section = listSection(root, "Yêu cầu và phân công");
  section.classList.add("trade-list-full");
  tools.list(section, {
    key: "admin-quotes", path: "/wholesale/admin/quotes", label: "yêu cầu của các xưởng",
    empty: "Chưa có yêu cầu đặt sỉ.",
    emptyAction: { label: "Về tổng quan quản trị", href: sitePaths.dashboard, description: "Các yêu cầu cần điều phối hoặc phân công xưởng sẽ xuất hiện tại đây." },
    filter: {
      statuses: quoteFilterStatuses.filter(status => status !== "DRAFT"),
      placeholder: "Tìm mã yêu cầu, tiêu đề, quy cách, loại lụa…",
      url: true,
    },
    render: (rows, target, pageSignal) => renderQuotes(target, rows, tools, pageSignal),
  });
}

function renderQuotes(root, allQuotes, { button, form, expand, list }, pageSignal) {
  const pending = allQuotes.filter(quote => quote.status === "PENDING_DISPATCH");
  const quotes = allQuotes.filter(quote => quote.status !== "PENDING_DISPATCH");
  for (const quote of [...pending, ...quotes]) {
    const panel = card(root, quote.title, `${quote.targetQuantity} sản phẩm`);
    markQuoteCard(panel, progressStatus(quote), quoteLabel(quote));
    panel.append(quoteMeta(quote));
    if (quote.status === "PENDING_DISPATCH") panel.append(paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
    expand(panel, {
      key: "admin-detail-" + quote.id, label: "Xem chi tiết yêu cầu",
      mount: details => renderQuoteDetails(details, quote, form, pageSignal),
    }, pageSignal);
    showQuoteImages(panel, quote, expand, pageSignal);
    if (quote.status === "PENDING_DISPATCH") {
      if (quoteExpired(quote)) {
        panel.append(button("Đóng yêu cầu đã hết hạn", async () => {
          await write(`/wholesale/quotes/${quote.id}/close-dispatch`);
          return quoteListUpdate;
        }));
      } else {
        expand(panel, {
          key: "dispatch-" + quote.id, label: "Chọn xưởng để mời chào giá",
          mount: details => mountDispatch(details, quote, { form, list }, pageSignal),
        }, pageSignal);
      }
      continue;
    }
    if (quote.assignments.length) {
      panel.append(paragraph("Đã phân công cho " + quote.assignments.length + " xưởng."));
      for (const assignment of quote.assignments) {
        panel.append(paragraph(`${workshopName(assignment)} · ${assignment.allocatedQuantity} sản phẩm · ${formatPrice(assignment.agreedPrice)} · ${wholesaleStatusLabel(assignment.status)}${deliveryText(assignment)}`));
      }
      continue;
    }
    if (quote.status !== "BUYER_ACCEPTED") {
      const available = quote.bids.filter(bid => bid.status === "SUBMITTED" && bid.available !== false);
      const withdrawn = quote.bids.filter(bid => bid.status === "WITHDRAWN");
      panel.append(paragraph(`${available.length} báo giá đang gửi` + (withdrawn.length ? ` · ${withdrawn.length} đã rút` : "")));
      continue;
    }
    if (quote.closureProposal) {
      panel.append(paragraph("Đang chờ người mua phản hồi đề nghị đóng yêu cầu."));
      continue;
    }
    const bids = quote.bids.filter(bid => bid.status === "ACCEPTED");
    if (quote.intervention === "PROPOSE" || bids.some(bid => bid.available === false)) {
      panel.append(paragraph("Chưa thể phân công vì có xưởng không còn nhận đơn mới."));
      continue;
    }
    if (quote.allocationProposal) {
      panel.append(paragraph("Đang chờ người mua xác nhận đề xuất chia số lượng."));
      for (const item of quote.allocationProposal.items) {
        panel.append(paragraph(`${item.workshopName} · ${item.quantity} sản phẩm · ${formatPrice(item.price)} · giao dự kiến ${formatUtcDateVN(item.expectedDeliveryDate)}`));
      }
      panel.append(paragraph("Tổng tiền · " + formatPrice(quote.allocationProposal.total)));
      continue;
    }
    let sumErrorField;
    const allocate = form("", "Gửi đề xuất cho người mua", async values => {
      const allocations = bids.map(bid => ({ bidId: bid.id, quantity: Number(values.get(bid.id)) }));
      if (allocations.reduce((total, allocation) => total + allocation.quantity, 0) !== quote.targetQuantity) {
        sumErrorField = allocate.elements.namedItem(bids[0]?.id);
        const message = `Tổng số lượng phân công phải bằng ${quote.targetQuantity} sản phẩm.`;
        throw Object.assign(new Error(message), { fields: [{ name: bids[0]?.id, message }] });
      }
      if (!allocationPreview(preview, quote, bids, allocations)) throw new Error(preview.textContent);
      await write("/wholesale/quotes/" + quote.id + "/assignments", { allocations });
      return { ...quoteListUpdate, message: "Đã gửi đề xuất cho người mua xác nhận." };
    }, { primary: true });
    for (const bid of bids) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "number";
      input.name = bid.id;
      input.min = 1;
       input.max = Math.min(quote.targetQuantity, bid.maxQuantity ?? quote.targetQuantity);
       input.step = "1";
      input.required = true;
      if (bids.length === 1) input.value = quote.targetQuantity;
      if (bid.maxQuantity != null) input.dataset.maxMessage = capacityMessage(bid);
      label.append(bidText(bid) + " · " + bidTerms(bid) + " · Số lượng", input);
      allocate.prepend(label);
    }
    const meter = createAllocationMeter();
    const preview = paragraph("");
    preview.className = "quote-allocation-preview";
    preview.setAttribute("aria-live", "polite");
    allocate.querySelector('button[type="submit"]').before(meter.box, preview);
    const sync = () => {
      const currentAllocations = bids.map(bid => ({ bidId: bid.id, quantity: Number(allocate.elements.namedItem(bid.id).value) }));
      allocationPreview(preview, quote, bids, currentAllocations);
      updateAllocationMeter(meter, quote, bids, currentAllocations);
    };
    allocate.addEventListener("input", () => {
      if (sumErrorField) {
        clearFormFieldError(sumErrorField);
        sumErrorField = undefined;
      }
      sync();
    });
    sync();
    panel.append(allocate);
  }
}

function mountDispatch(details, quote, { form, list }, pageSignal) {
  const { targetArtisanId, targetArtisan } = quote;
  if (targetArtisanId && (targetArtisan?.verificationStatus !== "APPROVED" || targetArtisan.isSuspended || !targetArtisan.user.isActive || targetArtisan.user.role !== "ARTISAN")) {
    details.append(paragraph("Xưởng được chọn hiện không nhận yêu cầu."));
    return;
  }
  const selected = new Set(targetArtisanId ? [targetArtisanId] : []);
  const dispatch = form('<div data-workshops></div><p data-selected aria-live="polite"></p>', "Mời xưởng chào giá", async () => {
    if (!selected.size) throw new Error("Chọn ít nhất một xưởng để mời chào giá.");
    if (selected.size > 100) throw new Error("Chỉ được mời tối đa 100 xưởng mỗi yêu cầu.");
    await write("/wholesale/quotes/" + quote.id + "/dispatch", { artisanIds: [...selected] });
    return quoteListUpdate;
  });
  const options = dispatch.querySelector("[data-workshops]");
  const submit = dispatch.querySelector('[type="submit"]');
  const count = dispatch.querySelector("[data-selected]");
  function syncSelection() {
    count.textContent = `Đã chọn ${selected.size} xưởng.`;
    submit.disabled = !selected.size || selected.size > 100;
  }
  function render(workshops, target) {
    for (const workshop of workshops) {
      const label = document.createElement("label");
      label.className = "trade-choice";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = selected.has(workshop.id);
      input.addEventListener("change", () => {
        if (input.checked) selected.add(workshop.id);
        else selected.delete(workshop.id);
        syncSelection();
      });
      label.append(input, workshop.workshopName);
      target.append(label);
    }
  }
  syncSelection();
  if (targetArtisanId) render([{ id: targetArtisanId, workshopName: targetArtisan.workshopName }], options);
  else list(options, {
    key: "workshops-" + quote.id, path: "/artisans", label: "xưởng nhận báo giá", auth: false,
    empty: "Chưa có xưởng phù hợp để mời.", render,
  }, pageSignal);
  details.append(dispatch);
}
