import { clearFormFieldError } from "../../components/form-errors.js";
import { wholesaleStatusLabel } from "../../data/display-labels.js";
import { allocationPreview, bidText, card, listSection, markQuoteCard, paragraph, progressStatus, quoteExpired, quoteFilterStatuses, quoteLabel, quoteMeta, workshopName, write } from "./view.js";
import { formatPrice } from "../../components/ui.js";
import { formatUtcDateVN } from "../../data/formatters.js";
import { sitePaths } from "../../site-paths.js";
import { imageGallery, quoteImageAudience } from "./images.js";

const quoteListUpdate = { refresh: ["admin-quotes"] };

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
  for (const quote of pending) {
    const panel = card(root, quote.title, `${quote.targetQuantity} sản phẩm`);
    markQuoteCard(panel, progressStatus(quote), quoteLabel(quote));
    panel.append(quoteMeta(quote), paragraph(quote.specifications), paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
    showQuoteImages(panel, quote, expand, pageSignal);
    if (quoteExpired(quote)) {
      panel.append(button("Đóng yêu cầu đã hết hạn", async () => {
        await write(`/wholesale/quotes/${quote.id}/close-dispatch`);
        return quoteListUpdate;
      }));
      continue;
    }
    expand(panel, {
      key: "dispatch-" + quote.id, label: "Chọn xưởng để mời chào giá",
      mount: (details) => mountDispatch(details, quote, { form, list }, pageSignal),
    }, pageSignal);
  }
  for (const quote of quotes) {
    const panel = card(root, quote.title, `${quote.targetQuantity} sản phẩm`);
    markQuoteCard(panel, progressStatus(quote), quoteLabel(quote));
    panel.append(quoteMeta(quote));
    showQuoteImages(panel, quote, expand, pageSignal);
    if (quote.assignments.length) {
      panel.append(paragraph("Đã phân công cho " + quote.assignments.length + " xưởng."));
      for (const assignment of quote.assignments) {
        panel.append(paragraph(`${workshopName(assignment)} · ${assignment.allocatedQuantity} sản phẩm · ${formatPrice(assignment.agreedPrice)} · ${wholesaleStatusLabel(assignment.status)}`));
      }
      continue;
    }
    if (quote.status !== "BUYER_ACCEPTED") {
      const available = quote.bids.filter(bid => bid.status === "SUBMITTED" && bid.available !== false);
      const withdrawn = quote.bids.filter(bid => bid.status === "WITHDRAWN");
      panel.append(paragraph(`${available.length} báo giá đang gửi` + (withdrawn.length ? ` · ${withdrawn.length} đã rút` : "")));
      continue;
    }
    const bids = quote.bids.filter(bid => bid.status === "ACCEPTED");
    if (bids.some(bid => bid.available === false)) {
      panel.append(paragraph("Chưa thể phân công vì có xưởng không còn nhận đơn mới."));
      continue;
    }
    let sumErrorField;
    const allocate = form("", "Lưu phân công", async values => {
      const allocations = bids.map(bid => ({ bidId: bid.id, quantity: Number(values.get(bid.id)) }));
      if (allocations.reduce((total, allocation) => total + allocation.quantity, 0) !== quote.targetQuantity) {
        sumErrorField = allocate.elements.namedItem(bids[0]?.id);
        const message = `Tổng số lượng phân công phải bằng ${quote.targetQuantity} sản phẩm.`;
        throw Object.assign(new Error(message), { fields: [{ name: bids[0]?.id, message }] });
      }
      if (!allocationPreview(preview, quote, bids, allocations)) throw new Error(preview.textContent);
      await write("/wholesale/quotes/" + quote.id + "/assignments", { allocations });
      return quoteListUpdate;
    }, { primary: true });
    for (const bid of bids) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "number";
      input.name = bid.id;
      input.min = 1;
       input.max = quote.targetQuantity;
       input.step = "1";
      input.required = true;
      if (bids.length === 1) input.value = quote.targetQuantity;
      label.append(bidText(bid) + " · Số lượng", input);
      allocate.prepend(label);
    }
    const preview = paragraph("");
    preview.className = "quote-allocation-preview";
    preview.setAttribute("aria-live", "polite");
    allocate.querySelector('button[type="submit"]').before(preview);
    const sync = () => allocationPreview(preview, quote, bids, bids.map(bid => ({ bidId: bid.id, quantity: Number(allocate.elements.namedItem(bid.id).value) })));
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
