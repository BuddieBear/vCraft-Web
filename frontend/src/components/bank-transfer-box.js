import { formatPrice } from "./ui.js";
import { formatDateTimeVN } from "../data/formatters.js";
import { isSafeQrDataUrl, reconciliationStateLabel } from "../data/payment-labels.js";

function toAmount(value) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function makeCopyButton(value, ariaLabel, statusEl, notify) {
  const button = makeEl("button", "button button-outline bank-transfer-copy-btn", "Sao chép");
  button.type = "button";
  button.setAttribute("aria-label", ariaLabel);
  button.dataset.copyValue = String(value);
  button.addEventListener?.("click", async () => {
    let copied = false;
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(String(value));
        copied = true;
      }
    } catch {
      copied = false;
    }
    const message = copied ? "Đã sao chép." : "Không sao chép tự động được, vui lòng chọn và sao chép thủ công.";
    if (statusEl) statusEl.textContent = message;
    if (notify) notify(message, copied ? "success" : "warning");
  });
  return button;
}

function appendDetailRow(dl, label, value, { copyLabel, statusEl, notify } = {}) {
  if (value === null || value === undefined || value === "") return;
  const dt = makeEl("dt", "", label);
  const dd = makeEl("dd", copyLabel ? "bank-transfer-copy-row" : "");
  const textSpan = makeEl("span", "bank-transfer-value", value);
  dd.append(textSpan);
  if (copyLabel) {
    dd.append(makeCopyButton(value, copyLabel, statusEl, notify));
  }
  dl.append(dt, dd);
}

function reconciliationTone(status) {
  if (status === "EXACT") return "is-exact";
  if (status === "UNDERPAID") return "is-underpaid";
  if (status === "OVERPAID") return "is-overpaid";
  return "";
}

function renderReconciliation(reconciliation) {
  if (!reconciliation || typeof reconciliation !== "object") return null;
  const wrap = makeEl("div", "bank-transfer-reconciliation");
  const status = reconciliation.matchStatus ?? reconciliation.status;
  const received = toAmount(reconciliation.receivedAmount);
  const expected = toAmount(reconciliation.payableAmount ?? reconciliation.expectedAmount);
  const delta = toAmount(reconciliation.deltaAmount);

  let badgeText = reconciliationStateLabel(status);
  if (status === "UNDERPAID") {
    const shortfall = toAmount(reconciliation.shortfallAmount)
      ?? (delta !== null && delta < 0 ? Math.abs(delta) : null)
      ?? (expected !== null && received !== null ? Math.max(0, expected - received) : null);
    if (shortfall !== null && shortfall > 0) badgeText += ` · Thiếu ${formatPrice(shortfall)}`;
  } else if (status === "OVERPAID") {
    const excess = toAmount(reconciliation.excessAmount)
      ?? (delta !== null && delta > 0 ? delta : null)
      ?? (expected !== null && received !== null ? Math.max(0, received - expected) : null);
    if (excess !== null && excess > 0) badgeText += ` · Thừa ${formatPrice(excess)}`;
  }

  const badge = makeEl("span", `reconcile-badge ${reconciliationTone(status)}`.trim(), badgeText);
  if (status) badge.dataset.reconciliationStatus = status;
  wrap.append(badge);

  const metaParts = [];
  if (received !== null) metaParts.push(`Thực nhận: ${formatPrice(received)}`);
  if (reconciliation.bankRef) metaParts.push(`Mã giao dịch: ${reconciliation.bankRef}`);
  if (reconciliation.reconciledAt) {
    const when = formatDateTimeVN(reconciliation.reconciledAt);
    if (when) metaParts.push(`Đối chiếu lúc ${when}`);
  }
  if (metaParts.length) {
    wrap.append(makeEl("p", "bank-transfer-reconciliation-meta", metaParts.join(" · ")));
  }
  if (reconciliation.note) {
    wrap.append(makeEl("p", "bank-transfer-reconciliation-note", `Ghi chú: ${reconciliation.note}`));
  }
  return wrap;
}

// Transfer closes once goods are on the way, except for an order placed before pay-before-ship
// that is still unpaid on the road: it has to be paid and reconciled before it can be delivered.
export function transferClosed(order) {
  const parts = order?.fulfillments ?? [];
  if (parts.some(part => part.status === "SHIPPING" && part.paymentStatus === "UNPAID")) return false;
  return ["SHIPPING", "DELIVERED"].includes(order?.status)
    || parts.some(part => ["SHIPPING", "DELIVERED"].includes(part.status));
}

export function renderBankTransferBox(order, { compact = false, notify } = {}) {
  const box = makeEl("section", compact ? "bank-transfer-box is-compact" : "bank-transfer-box");
  box.setAttribute("aria-label", "Thông tin chuyển khoản ngân hàng");

  const instructions = order?.paymentInstructions ?? null;
  const reconciliation = order?.transferReconciliation ?? null;
  if (transferClosed(order)) {
    const closedHeading = makeEl("h4", "bank-transfer-title", "Chuyển khoản ngân hàng (đã đóng)");
    box.append(closedHeading);
    box.append(makeEl(
      "p",
      "bank-transfer-closed-note",
      "Đơn hàng đã bước vào giai đoạn giao hàng nên chức năng chuyển khoản đã đóng.",
    ));
    const recNode = renderReconciliation(reconciliation);
    if (recNode) box.append(recNode);
    return box;
  }

  const heading = makeEl("h4", "bank-transfer-title", compact ? "Chuyển khoản ngân hàng" : "Hướng dẫn chuyển khoản ngân hàng");
  box.append(heading);

  if (!instructions) {
    box.append(makeEl(
      "p",
      "bank-transfer-pending-note",
      "Thông tin tài khoản chuyển khoản sẽ được Ban quản lý xác nhận.",
    ));
    const recNode = renderReconciliation(reconciliation);
    if (recNode) box.append(recNode);
    return box;
  }

  const statusEl = makeEl("p", "sr-only bank-transfer-copy-status");
  statusEl.setAttribute("role", "status");

  const payableAmount = toAmount(instructions.payableAmount ?? order.payableAmount ?? instructions.amount ?? order.totalAmount);
  const originalAmount = toAmount(order.originalTotalAmount);
  const cancelledAmount = toAmount(order.cancelledAmount);
  const reduced = (cancelledAmount !== null && cancelledAmount > 0)
    || (originalAmount !== null && payableAmount !== null && payableAmount < originalAmount);

  const layout = makeEl("div", "bank-transfer-layout");
  const fields = makeEl("dl", "bank-transfer-fields");

  appendDetailRow(fields, "Ngân hàng", instructions.bankName);
  appendDetailRow(fields, "Chủ tài khoản", instructions.accountName);
  appendDetailRow(fields, "Số tài khoản", instructions.accountNumber, {
    copyLabel: "Sao chép số tài khoản",
    statusEl,
    notify,
  });
  appendDetailRow(fields, "Nội dung chuyển khoản", instructions.transferContent || order.orderCode, {
    copyLabel: "Sao chép nội dung chuyển khoản",
    statusEl,
    notify,
  });
  if (order.paymentStatus === "PAID" || payableAmount === 0) {
    appendDetailRow(fields, "Số tiền cần chuyển", order.paymentStatus === "PAID" ? "Đã ghi nhận thanh toán, không chuyển thêm" : "Đơn đã hủy, không cần chuyển");
  } else if (payableAmount !== null) {
    appendDetailRow(fields, "Số tiền cần chuyển", formatPrice(payableAmount));
  }

  layout.append(fields);

  if (isSafeQrDataUrl(instructions.qrDataUrl)) {
    const qrWrap = makeEl("figure", "bank-transfer-qr-wrap");
    const img = makeEl("img", "bank-transfer-qr");
    img.setAttribute("src", instructions.qrDataUrl);
    img.setAttribute("alt", "Mã QR chuyển khoản VietQR");
    img.setAttribute("width", "180");
    img.setAttribute("height", "180");
    img.setAttribute("loading", "lazy");
    const caption = makeEl("figcaption", "", "Quét bằng ứng dụng ngân hàng");
    qrWrap.append(img, caption);
    layout.append(qrWrap);
  }

  box.append(layout);

  if (reduced) {
    box.append(makeEl(
      "p",
      "bank-transfer-adjusted-note",
      "Số tiền cần chuyển đã được điều chỉnh giảm do có phần hàng xưởng đã hủy.",
    ));
  }

  if (instructions.note) {
    box.append(makeEl("p", "bank-transfer-note", instructions.note));
  }

  box.append(statusEl);

  const recNode = renderReconciliation(reconciliation);
  if (recNode) box.append(recNode);

  return box;
}
