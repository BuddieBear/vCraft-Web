import { mountMoneyPreview } from "../../components/money-preview.js";
import { wholesaleStatusLabel } from "../../data/display-labels.js";
import { formatPrice } from "../../components/ui.js";
import { batchQr } from "../../components/batch-qr.js";
import { mediaUrl, setEvidenceImage } from "../../api/http.js";
import { bidPriceError, bidPriceMax, validPositiveAmount, vietnamToday } from "../../data/input-values.js";
import { validateImageFiles } from "../../data/upload-validation.js";
import { biddingPagePath, privateBatchTracePath, sitePaths } from "../../site-paths.js";
import { card, get, listSection, paragraph, quoteExpired, quoteFilterStatuses, quoteLabel, quoteMeta, write } from "./view.js";
import { formatDateVN, formatNumberVN, formatUtcDateVN } from "../../data/formatters.js";
import { productionStepTitles } from "../../data/production-steps.js";
import { renderWorkshopStatusBanner } from "../../components/workshop-status.js";

const openWorkshop = { label: "Mở Xưởng của tôi", href: sitePaths.workshop };

async function uploadBidImages(files) {
  const selected = files.filter(file => file?.name);
  if (!selected.length) return [];
  try {
    await validateImageFiles(selected);
    const body = new FormData();
    selected.forEach(file => body.append("images", file));
    const { data } = await write("/media/images", body);
    return data.urls;
  } catch (error) {
    throw Object.assign(error, { fields: [{ name: "sampleImages", message: error.message }] });
  }
}

function bidImageGallery(urls) {
  const gallery = document.createElement("div");
  gallery.className = "bid-sample-gallery";
  urls.forEach((url, index) => {
    const address = mediaUrl(url);
    if (!address) return;
    const link = document.createElement("a");
    link.href = address;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const image = document.createElement("img");
    image.src = address;
    image.width = 150;
    image.height = 113;
    image.alt = `Ảnh mẫu ${index + 1}`;
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    link.append(image);
    gallery.append(link);
  });
  return gallery;
}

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
  tools.list(history, {
    key: "artisan-bids", path: "/wholesale/open-quotes?view=mine", label: "báo giá của tôi", empty: "Bạn chưa gửi báo giá nào.",
    emptyAction: { ...openWorkshop, description: "Các báo giá bạn gửi sẽ xuất hiện ở đây." },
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
    emptyAction: { ...openWorkshop, description: "Khi được phân công sản xuất, bạn có thể theo dõi đơn tại đây." },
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
  const panel = card(root, quote.title, [quoteLabel(quote), `${formatNumberVN(quote.targetQuantity)} sản phẩm`].join(" · "));
  panel.append(quoteMeta(quote), paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
  if (quote.bids.length) panel.append(paragraph("Báo giá của bạn · " + wholesaleStatusLabel(quote.bids[0].status)));
  const link = document.createElement("a");
  link.className = "text-link";
  link.href = biddingPagePath(quote.id);
  link.textContent = quote.bids.length ? "Xem báo giá của bạn" : "Xem yêu cầu và chào giá";
  panel.append(link);
}

export async function artisanBidView(root, tools) {
  if (showBiddingRestriction(root, tools)) return;
  const { bidQuoteId, button, form, signal, isSuspended, setBreadcrumbLabel } = tools;
  const quote = await get("/wholesale/open-quotes/" + encodeURIComponent(bidQuoteId), signal);
  if (signal.aborted) return;
  setBreadcrumbLabel?.(quote.title);
  const panel = card(root, quote.title, `${quoteLabel(quote)} · ${formatNumberVN(quote.targetQuantity)} sản phẩm`);
  panel.classList.add("quote-detail");
  const notes = paragraph(quote.specifications);
  notes.className = "quote-notes";
  panel.append(quoteMeta(quote), notes, paragraph("Ngày cần hàng · " + formatUtcDateVN(quote.deadline)));
  if (quote.maxBudget != null) panel.append(paragraph("Ngân sách tối đa · " + formatPrice(quote.maxBudget)));
  for (const [index, url] of quote.attachmentUrls.entries()) {
    const address = mediaUrl(url);
    if (!address) continue;
    const attachment = document.createElement("a");
    attachment.className = "text-link";
    attachment.href = address;
    attachment.target = "_blank";
    attachment.rel = "noopener noreferrer";
    attachment.textContent = `Tệp yêu cầu ${index + 1}`;
    const p = document.createElement("p");
    p.append(attachment);
    panel.append(p);
  }
  const [bid] = quote.bids;
  if (bid) {
    panel.append(paragraph(`Báo giá của bạn · ${formatPrice(bid.proposedPrice)} · ${bid.proposedCompletionDays} ngày · ${wholesaleStatusLabel(bid.status)}`));
    if (bid.note) panel.append(paragraph(bid.note));
    if (bid.sampleImages?.length) panel.append(bidImageGallery(bid.sampleImages));
    if (bid.status === "ACCEPTED") {
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = sitePaths.bidding + "#don-phan-cong";
      link.textContent = "Xem đơn được phân công";
      panel.append(link);
    }
  }
  if (isSuspended || quoteExpired(quote) || !["SENT_TO_ARTISANS", "ARTISANS_BIDDING"].includes(quote.status)) return;
  const editing = bid?.status === "SUBMITTED";
  const path = `/wholesale/quotes/${quote.id}/bids`;
  const bidForm = form(`
    <p>Chào giá cho đủ ${formatNumberVN(quote.targetQuantity)} sản phẩm. Nếu được giao một phần, tiền phần hàng tính theo tỷ lệ số lượng và làm tròn đến 0,01 ₫.</p>
    <label>Tổng giá chào (đồng)<input name="proposedPrice" type="number" min="0.01" max="${bidPriceMax}" step="0.01" required></label>
    <label>Thời gian hoàn thành (ngày)<input name="proposedCompletionDays" type="number" min="1" max="2147483647" step="1" required></label>
    <label>Ảnh mẫu chào giá (tối đa 4 ảnh)<input name="sampleImages" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
    <label>Ghi chú<textarea name="note" maxlength="10000"></textarea></label>`, editing ? "Lưu báo giá đã sửa" : "Gửi báo giá", async values => {
    const proposedPrice = values.get("proposedPrice");
    if (!validPositiveAmount(proposedPrice, bidPriceMax)) {
      throw Object.assign(new Error(bidPriceError), { fields: [{ name: "proposedPrice", message: bidPriceError }] });
    }
    const uploadedImages = await uploadBidImages(values.getAll("sampleImages"));
    const sampleImages = uploadedImages.length ? uploadedImages : (bid?.sampleImages || []);
    await write(path, {
      proposedPrice, proposedCompletionDays: Number(values.get("proposedCompletionDays")), note: values.get("note")?.trim() || null,
      ...(sampleImages.length && { sampleImages }),
      ...(editing && { expectedRevision: bid.revision }),
    }, editing ? "PATCH" : "POST");
    return { refresh: ["artisan-quotes", "artisan-bids"] };
  });
  if (bid) {
    bidForm.elements.namedItem("proposedPrice").value = bid.proposedPrice;
    bidForm.elements.namedItem("proposedCompletionDays").value = bid.proposedCompletionDays;
    bidForm.elements.namedItem("note").value = bid.note || "";
  }
  mountMoneyPreview(bidForm.elements.namedItem("proposedPrice"), { label: "Tổng giá chào" });
  panel.append(bidForm);
  if (editing) panel.append(button("Rút báo giá", async () => {
    await write(path + "/withdraw", { expectedRevision: bid.revision });
    return { refresh: ["artisan-quotes", "artisan-bids"] };
  }));
}

function renderAssignment(root, assignment, tools, pageSignal) {
  const { button, expand, list } = tools;
  const panel = card(root, assignment.quotationRequest.title, assignment.allocatedQuantity + " sản phẩm · " + wholesaleStatusLabel(assignment.status));
  panel.append(quoteMeta(assignment), paragraph("Giá phần hàng · " + formatPrice(assignment.agreedPrice)));
  const remaining = assignment.allocatedQuantity - assignment.batchedQuantity;
  const completed = assignment.completedQuantity;
  const canShip = completed === assignment.allocatedQuantity && completed === assignment.batchedQuantity;
  panel.append(paragraph(`Đã hoàn thành ${completed}/${assignment.allocatedQuantity} sản phẩm.`));
  const next = { ASSIGNED: "IN_PRODUCTION", IN_PRODUCTION: "READY_FOR_DELIVERY", READY_FOR_DELIVERY: "COMPLETED" }[assignment.status];
  if (next && (next !== "READY_FOR_DELIVERY" || canShip)) {
    panel.append(button(next === "COMPLETED" ? "Xác nhận đã giao" : next === "IN_PRODUCTION" ? "Bắt đầu sản xuất" : wholesaleStatusLabel(next),
      async () => {
        await write("/wholesale/assignments/" + assignment.id, { status: next }, "PATCH");
        return { refresh: ["assignments"] };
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

export function createBatchForm(form, { productId, assignmentId, maximum = 2147483647 }) {
  const node = form(`
    ${productId ? "" : "<div data-product-options></div>"}
    <label>Mã lô<input name="batchCode" pattern="[a-zA-Z0-9_\\-]+" title="Dùng chữ không dấu, số, dấu gạch ngang hoặc gạch dưới." maxlength="50" required></label>
     <label>Số lượng lô<input name="totalQuantity" type="number" min="1" max="2147483647" step="1" required></label>`, "Tạo lô", async values => {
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
      productId: selectedProduct, batchCode: values.get("batchCode"), totalQuantity: Number(values.get("totalQuantity")), orderAssignmentId: assignmentId,
    });
    return { refresh: [assignmentId ? "assignments" : "my-products"] };
  });
  node.elements.namedItem("totalQuantity").max = maximum;
  return node;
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
  const block = document.createElement("div");
  block.className = "trade-batch";
  const stages = productionStepTitles(batch.productionSteps);
  const step = batch.logs.length;
  block.append(paragraph(`Lô ${batch.batchCode} · ${batch.totalQuantity} sản phẩm · ${step}/${stages.length} công đoạn`));
  if ((batch.orderAssignmentId || batch.product.isPublished) && ["IN_PROGRESS", "COMPLETED"].includes(batch.status)) {
    const privateBatch = Boolean(batch.orderAssignmentId);
    block.append(batchQr(batch.batchCode, { private: privateBatch, label: privateBatch ? `Mã QR lô ${batch.batchCode}` : undefined }));
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = privateBatch ? privateBatchTracePath(batch.batchCode) : "/trace/" + encodeURIComponent(batch.batchCode);
    link.textContent = "Xem nhật ký lô";
    block.append(link);
  }
  const path = "/traceability/batches/" + batch.id;
  async function saveBatch(suffix, body, method) {
    await write(path + suffix, body, method);
    return { refresh: [batch.orderAssignmentId ? "assignments" : "my-products"] };
  }
  const uploadPath = "/media/images" + (batch.orderAssignmentId ? `?batchId=${encodeURIComponent(batch.id)}` : "");
  const editable = batch.status === "IN_PROGRESS";
  const timeline = document.createElement("ol");
  timeline.className = "production-log-list";
  for (const entry of batch.logs) {
    const row = document.createElement("li");
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = entry.stageTitle + " · " + formatDateVN(entry.loggedAt);
    details.append(summary);
    if (editable) {
      details.append(logForm(form, uploadPath, entry.stageTitle, body => saveBatch("/logs/" + encodeURIComponent(entry.id), body, "PUT"), entry));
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
    block.append(logForm(form, uploadPath, stages[step], body => saveBatch("/logs", { ...body, stepOrder: step + 1 })));
  } else if (editable) block.append(button("Hoàn thành lô", () => saveBatch("/complete")));
  if (canCancel && ["IN_PROGRESS", "COMPLETED"].includes(batch.status)) {
    const cancel = button("Hủy lô nhập sai");
    const action = button("Xác nhận hủy lô", () => saveBatch("/cancel"));
    action.hidden = true;
    cancel.addEventListener("click", () => {
      action.hidden = !action.hidden;
      cancel.textContent = action.hidden ? "Hủy lô nhập sai" : "Giữ lô";
    });
    block.append(cancel, action);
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

function logForm(form, uploadPath, title, submit, entry) {
  const images = entry?.evidenceImageUrls ?? [];
  let uploadedFiles = [];
  let imageUrls = [];
  const editor = form(`
    <label>Ngày công đoạn<input name="loggedOn" type="date" required></label>
    <label>Tên công đoạn<input name="stageTitle" maxlength="150" required></label>
    <label>Ghi chú công đoạn<textarea name="description" required maxlength="10000"></textarea></label>
    <label>Ảnh minh chứng mới (tối đa 4 ảnh)<input name="evidence" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>`,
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
    if (files.length && (files.length !== uploadedFiles.length || files.some((file, index) => file !== uploadedFiles[index]))) {
      try {
        await validateImageFiles(files);
        const body = new FormData();
        for (const file of files) body.append("images", file);
        const { data } = await write(uploadPath, body);
        imageUrls = data.urls;
        uploadedFiles = files;
      } catch (error) {
        throw Object.assign(error, { fields: [{ name: "evidence", message: error.message }] });
      }
    }
    try {
      await submit({ stageTitle, description, loggedOn: values.get("loggedOn"), evidenceImageUrls: [...retained, ...(files.length ? imageUrls : [])] });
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
