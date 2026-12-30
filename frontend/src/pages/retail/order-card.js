import { appendLotLinks } from "../../components/public-lots.js";
import { renderBankTransferBox } from "../../components/bank-transfer-box.js";
import { renderRetailProgressStepper } from "../../components/retail-progress-stepper.js";
import { saleUnitLabel } from "../../data/display-labels.js";
import { formatPrice } from "../../components/ui.js";
import { formatDateTimeVN } from "../../data/formatters.js";
import { paymentLabel } from "../../data/payment-labels.js";
import { retailStatusLabel } from "../../data/retail-status.js";

function hasPositiveAmount(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0;
}

function renderFinanceSummary(order) {
  const cancelled = hasPositiveAmount(order.cancelledAmount);
  const refunded = hasPositiveAmount(order.refundedAmount);
  if (!cancelled && !refunded) return null;

  const box = document.createElement("p");
  box.className = "order-finance-summary";
  const parts = [];
  if (order.originalTotalAmount !== undefined && order.originalTotalAmount !== null) {
    parts.push(`Tổng ban đầu: ${formatPrice(order.originalTotalAmount)}`);
  }
  if (cancelled) {
    parts.push(`Đã hủy: ${formatPrice(order.cancelledAmount)}`);
  }
  parts.push(`Còn hiệu lực: ${formatPrice(order.totalAmount)}`);
  if (refunded) {
    parts.push(`Đã hoàn tiền: ${formatPrice(order.refundedAmount)}`);
  }
  box.textContent = parts.join(" · ");
  return box;
}

function formatPartAmounts(part) {
  const parts = [];
  if (part.originalAmount !== undefined && part.originalAmount !== null) {
    if (part.status === "CANCELLED") {
      parts.push(`Ban đầu: ${formatPrice(part.originalAmount)}`);
      parts.push(`Còn hiệu lực: ${formatPrice(part.activeAmount ?? 0)}`);
    } else {
      parts.push(formatPrice(part.activeAmount ?? part.originalAmount));
    }
  } else if (part.activeAmount !== undefined && part.activeAmount !== null) {
    parts.push(formatPrice(part.activeAmount));
  }
  if (hasPositiveAmount(part.refundedAmount)) {
    parts.push(`Đã hoàn tiền: ${formatPrice(part.refundedAmount)}`);
  }
  return parts;
}

function renderOrderDetails(items, order, key, label, { showShipping = true, fulfillment = null } = {}) {
  const details = document.createElement("details");
  details.className = "retail-order-disclosure";
  details.dataset.contextKey = key;
  const summary = document.createElement("summary");
  summary.textContent = label;
  const body = document.createElement("div");
  body.className = "retail-order-details";
  details.append(summary, body);

  const lines = document.createElement("ul");
  lines.className = "retail-order-items";
  for (const item of items) {
    const row = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = item.productNameAtPurchase ?? `${item.product.name} (tên hiện tại)`;
    const value = document.createElement("span");
    const unit = item.saleUnitAtPurchase ? " " + saleUnitLabel(item.saleUnitAtPurchase) : "";
    const matchedPart = fulfillment ?? order?.fulfillments?.find(part => part.artisanId === item.artisanId);
    const cancelled = matchedPart?.status === "CANCELLED" || order?.status === "CANCELLED";
    value.textContent = cancelled
      ? `${item.quantity}${unit} × ${formatPrice(item.unitPrice)} · Đã hủy · ${formatPrice(item.subtotal)} không tính vào tổng`
      : `${item.quantity}${unit} × ${formatPrice(item.unitPrice)} · ${formatPrice(item.subtotal)}`;
    row.append(name, value);
    if (!cancelled) appendLotLinks(row, item);
    lines.append(row);
  }
  if (items.length) body.append(lines);
  if (!showShipping || !order) return details;

  // Chỉ hiển thị thông tin giao nhận; không hiển thị email tài khoản người mua.
  const shipping = document.createElement("dl");
  for (const [termLabel, value] of [
    ["Người nhận", order.recipientName],
    ["Điện thoại", order.recipientPhone],
    ["Địa chỉ giao", order.shippingAddress],
    ["Ghi chú giao hàng", order.shippingNote],
  ]) {
    if (!value) continue;
    const term = document.createElement("dt");
    term.textContent = termLabel;
    const detail = document.createElement("dd");
    detail.textContent = value;
    shipping.append(term, detail);
  }
  body.append(shipping);
  return details;
}

function renderReconcileForm(order, onReconcile) {
  const form = document.createElement("form");
  form.className = "account-form reconcile-form";
  form.setAttribute("aria-label", "Đối chiếu chuyển khoản");

  const heading = document.createElement("h3");
  heading.className = "reconcile-form-title";
  heading.textContent = "Đối chiếu chuyển khoản";

  const amountLabel = document.createElement("label");
  const amountText = document.createElement("span");
  amountText.textContent = "Số tiền thực nhận (đ)";
  const amountInput = document.createElement("input");
  amountInput.type = "number";
  amountInput.name = "receivedAmount";
  amountInput.required = true;
  amountInput.setAttribute("min", "0");
  amountInput.setAttribute("step", "1000");
  amountInput.setAttribute("inputmode", "numeric");
  const defaultAmount = order.transferReconciliation?.receivedAmount
    ?? order.totalAmount
    ?? order.paymentInstructions?.payableAmount;
  if (defaultAmount !== undefined && defaultAmount !== null && defaultAmount !== "") {
    amountInput.value = String(defaultAmount);
  }
  amountLabel.append(amountText, amountInput);

  const bankRefLabel = document.createElement("label");
  const bankRefText = document.createElement("span");
  bankRefText.textContent = "Mã giao dịch ngân hàng (tùy chọn)";
  const bankRefInput = document.createElement("input");
  bankRefInput.type = "text";
  bankRefInput.name = "bankRef";
  bankRefInput.setAttribute("maxlength", "120");
  bankRefInput.value = order.transferReconciliation?.bankRef ?? "";
  bankRefLabel.append(bankRefText, bankRefInput);

  const noteLabel = document.createElement("label");
  const noteText = document.createElement("span");
  noteText.textContent = "Ghi chú";
  const noteInput = document.createElement("input");
  noteInput.type = "text";
  noteInput.name = "note";
  noteInput.setAttribute("maxlength", "500");
  noteInput.value = order.transferReconciliation?.note ?? "";
  noteLabel.append(noteText, noteInput);

  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "button button-primary";
  submitBtn.textContent = "Ghi nhận đối chiếu";

  const feedback = document.createElement("p");
  feedback.className = "trade-feedback reconcile-feedback";
  feedback.setAttribute("role", "status");

  form.append(heading, amountLabel, bankRefLabel, noteLabel, submitBtn, feedback);
  form.addEventListener?.("submit", event => {
    event.preventDefault();
    const receivedAmount = Number(amountInput.value);
    const bankRef = bankRefInput.value.trim();
    const note = noteInput.value.trim();
    onReconcile({
      order,
      form,
      button: submitBtn,
      feedback,
      payload: {
        receivedAmount,
        ...(bankRef ? { bankRef } : {}),
        ...(note ? { note } : {}),
      },
    });
  });
  return form;
}

export function renderOrderCard(order, { seller, appendAction, onReconcile }) {
  const card = document.createElement("article");
  card.className = "trade-card retail-order";
  card.dataset.orderId = order.id;

  const header = document.createElement("header");
  const heading = document.createElement("h2");
  heading.textContent = order.orderCode;
  const badge = document.createElement("span");
  badge.className = "retail-order-badge";
  badge.dataset.state = order.status;
  badge.textContent = retailStatusLabel(order.status);
  header.append(heading, badge);

  const summary = document.createElement("p");
  summary.className = "retail-order-meta";
  summary.textContent = [formatDateTimeVN(order.createdAt), formatPrice(order.totalAmount), paymentLabel(order)].join(" · ");
  card.append(header, summary);
  card.append(renderRetailProgressStepper(order));
  const financeSummary = renderFinanceSummary(order);
  if (financeSummary) card.append(financeSummary);

  if (order.paymentMethod === "BANK_TRANSFER" && (order.status !== "CANCELLED" || order.transferReconciliation)) {
    card.append(renderBankTransferBox(order, { compact: true }));
  }

  if (seller) {
    card.append(renderOrderDetails(order.items, order, order.id, "Xem chi tiết đơn hàng"));
    appendAction(card, order, order);
  } else {
    for (const part of order.fulfillments ?? []) {
      const workshop = document.createElement("section");
      workshop.className = "retail-order-part";
      const partHeading = document.createElement("h3");
      partHeading.textContent = part.artisan.workshopName;
      const partSummary = document.createElement("p");
      partSummary.textContent = [
        retailStatusLabel(part.status),
        paymentLabel({ ...part, paymentMethod: order.paymentMethod }),
        ...formatPartAmounts(part),
      ].join(" · ");
      workshop.append(
        partHeading,
        partSummary,
        renderOrderDetails(
          (order.items ?? []).filter(item => item.artisanId === part.artisanId),
          order,
          order.id + ":" + part.artisanId,
          "Xem sản phẩm của xưởng",
          { showShipping: false, fulfillment: part },
        ),
      );
      appendAction(workshop, order, part);
      card.append(workshop);
    }
    card.append(renderOrderDetails([], order, order.id, "Xem thông tin giao nhận"));
    const transferClosed = ["SHIPPING", "DELIVERED", "CANCELLED"].includes(order.status)
      || (order.fulfillments ?? []).some(part => ["SHIPPING", "DELIVERED"].includes(part.status));
    if (order.paymentMethod === "BANK_TRANSFER" && !transferClosed && typeof onReconcile === "function") {
      card.append(renderReconcileForm(order, onReconcile));
    }
  }
  return card;
}
