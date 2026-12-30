import { appendLotLinks } from "../../components/public-lots.js";
import { renderBankTransferBox } from "../../components/bank-transfer-box.js";
import { renderRetailProgressStepper } from "../../components/retail-progress-stepper.js";
import { saleUnitLabel } from "../../data/display-labels.js";
import { formatPrice } from "../../components/ui.js";
import { createEmptyState } from "../../components/ui-states.js";
import { formatDateTimeVN } from "../../data/formatters.js";
import { paymentAttemptStateLabel, paymentLabel, paymentStateLabel } from "../../data/payment-labels.js";
import { retailStatusLabel } from "../../data/retail-status.js";
import { paymentResultPath, quoteJournalPath, quotePagePath, sitePaths } from "../../site-paths.js";
import { hasQuoteJournal, progressStatus, quoteLabel, quoteMeta, quoteProgress, statusPill } from "../wholesale/view.js";
import { reviewForm } from "../reviews.page.js";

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

export function renderOrderCard(order, { page, id }) {
  const item = document.createElement("li");
  item.className = "cart-order-card";
  const header = document.createElement("div");
  header.className = "cart-order-header";
  const code = document.createElement("strong");
  code.textContent = order.orderCode;
  const badge = document.createElement("span");
  badge.className = "cart-order-badge";
  badge.dataset.state = order.status;
  badge.textContent = retailStatusLabel(order.status);
  header.append(code, badge);

  const date = document.createElement("time");
  date.dateTime = order.createdAt;
  date.textContent = "Ngày đặt · " + formatDateTimeVN(order.createdAt);
  const payment = document.createElement("p");
  payment.textContent = formatPrice(order.totalAmount) + " · " + paymentLabel(order);
  item.append(header, date, payment);
  item.append(renderRetailProgressStepper(order));

  const financeSummary = renderFinanceSummary(order);
  if (financeSummary) item.append(financeSummary);

  if (order.paymentMethod === "BANK_TRANSFER" && (order.status !== "CANCELLED" || order.transferReconciliation)) {
    item.append(renderBankTransferBox(order, { compact: !id }));
  }

  if (order.paymentMethod === "VNPAY") {
    const attempt = order.paymentAttempt ?? order.latestPaymentAttempt ?? order.paymentAttempts?.[0] ?? null;
    const statusBox = document.createElement("div");
    statusBox.className = "order-payment-status-box";
    const statusText = document.createElement("p");
    const statusParts = [
      attempt?.status ? paymentAttemptStateLabel(attempt.status) : paymentStateLabel(order.paymentStatus),
    ];
    const isPending = attempt ? attempt.status === "PENDING" : (order.status === "PENDING" && order.paymentStatus === "UNPAID");
    if (isPending && attempt?.expiresAt) {
      const expiry = formatDateTimeVN(attempt.expiresAt);
      if (expiry) statusParts.push(`Hạn giữ kho: ${expiry}`);
    }
    statusText.textContent = statusParts.join(" · ");
    statusBox.append(statusText);
    if (isPending) {
      const retryLink = document.createElement("a");
      retryLink.className = "button button-outline";
      retryLink.setAttribute("href", paymentResultPath(order.id));
      retryLink.textContent = "Xem trạng thái / Thanh toán lại";
      statusBox.append(retryLink);
    }
    item.append(statusBox);
  }

  const fulfillments = order.fulfillments ?? [];
  const orderItems = order.items ?? [];

  if (fulfillments.length > 1 || id || (financeSummary && fulfillments.length > 0)) {
    const progress = document.createElement("ul");
    progress.className = "cart-order-progress";
    for (const part of fulfillments) {
      const row = document.createElement("li");
      row.textContent = [
        part.artisan.workshopName,
        retailStatusLabel(part.status),
        paymentLabel({ ...part, paymentMethod: order.paymentMethod }),
        ...formatPartAmounts(part),
      ].join(" · ");
      progress.append(row);
    }
    item.append(progress);
  }

  const details = document.createElement("details");
  details.className = "cart-order-detail";
  details.open = Boolean(id);
  const summary = document.createElement("summary");
  summary.textContent = "Xem chi tiết món hàng & giao nhận";
  const lines = document.createElement("ul");
  for (const line of orderItems) {
    const row = document.createElement("li");
    const part = fulfillments.find(entry => entry.artisanId === line.artisanId);
    const cancelled = part?.status === "CANCELLED" || order.status === "CANCELLED";
    const unit = line.saleUnitAtPurchase ? " " + saleUnitLabel(line.saleUnitAtPurchase) : "";
    const name = line.productNameAtPurchase ?? `${line.product.name} (tên hiện tại)`;
    row.textContent = [
      line.artisan?.workshopName ?? part?.artisan.workshopName,
      `${line.quantity}${unit} × ${name}`,
      cancelled ? `Đã hủy · ${formatPrice(line.subtotal)} không tính vào tổng` : formatPrice(line.subtotal),
    ].filter(Boolean).join(" · ");
    if (!cancelled) appendLotLinks(row, line);
    lines.append(row);
  }
  const shipping = document.createElement("dl");
  for (const [label, value] of [
    ["Người nhận", order.recipientName],
    ["Số điện thoại", order.recipientPhone],
    ["Địa chỉ giao hàng", order.shippingAddress],
    ["Ghi chú", order.shippingNote],
  ]) {
    if (!value) continue;
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = value;
    shipping.append(term, description);
  }
  details.append(summary, lines, shipping);
  item.append(details);

  if (order.status === "PENDING" && order.paymentStatus === "UNPAID" && fulfillments.every(part => ["PENDING", "CANCELLED"].includes(part.status))) {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button button-danger-outline";
    cancel.dataset.action = "cancel-order";
    cancel.dataset.order = order.id;
    cancel.dataset.page = page;
    if (id) cancel.dataset.detail = id;
    cancel.textContent = "Hủy đơn";
    item.append(cancel);
  }
  const eligibleParts = fulfillments.filter(part => part.status === "DELIVERED" && part.paymentStatus === "PAID");
  if (eligibleParts.length) {
    const delivered = new Set(eligibleParts.map(part => part.artisanId));
    const review = reviewForm(order, "retailOrderId", orderItems.filter(line => delivered.has(line.artisanId)).map(line => ({
      productId: line.productId,
      productName: line.product.name,
      artisanId: line.artisanId,
      workshopName: line.artisan?.workshopName ?? eligibleParts.find(part => part.artisanId === line.artisanId)?.artisan?.workshopName ?? "",
    })));
    if (review) item.append(review);
  }
  return item;
}

function makeOrderKindBadge(kind) {
  const badge = document.createElement("span");
  badge.className = `order-kind-badge is-${kind}`;
  badge.textContent = kind === "wholesale" ? "Đặt sỉ" : "Mua lẻ";
  return badge;
}

function renderWholesaleOrderItem(quote) {
  const item = document.createElement("li");
  item.className = "cart-wholesale-item";
  const head = document.createElement("div");
  head.className = "cart-wholesale-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "buyer-order-title-wrap";
  const title = document.createElement("a");
  title.className = "cart-wholesale-title";
  title.href = quotePagePath(quote.id);
  title.textContent = quote.title;
  titleWrap.append(makeOrderKindBadge("wholesale"), title);
  head.append(titleWrap, statusPill(progressStatus(quote), quoteLabel(quote)));
  item.append(head, quoteMeta(quote), quoteProgress(progressStatus(quote)));

  const actions = document.createElement("div");
  actions.className = "cart-wholesale-actions";
  const detail = document.createElement("a");
  detail.className = "text-link";
  detail.href = quotePagePath(quote.id);
  detail.textContent = "Xem chi tiết & báo giá";
  actions.append(detail);
  if (hasQuoteJournal(quote.status)) {
    const journal = document.createElement("a");
    journal.className = "text-link";
    journal.href = quoteJournalPath(quote.id);
    journal.textContent = "Nhật ký lô";
    actions.append(journal);
  }
  item.append(actions);
  return item;
}

function orderTimestamp(value) {
  const ts = Date.parse(value || "");
  return Number.isFinite(ts) ? ts : 0;
}

export function renderOrderHistory(target, {
  rows,
  page,
  id,
  pagination,
  browseProducts,
  wholesaleRows = [],
  wholesaleTotal = wholesaleRows.length,
}) {
  let pager = null;
  if (pagination && (page > 1 || pagination.hasNext)) {
    pager = document.createElement("div");
    pager.className = "cart-orders-pagination";
    for (const [available, next, label] of [[page > 1, page - 1, "Trang trước"], [pagination.hasNext, page + 1, "Trang sau"]]) {
      if (!available) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-outline";
      button.dataset.action = "orders";
      button.dataset.page = next;
      button.textContent = label;
      pager.append(button);
    }
  }

  if (!id && (rows.length > 0 || wholesaleRows.length > 0)) {
    const totalCount = rows.length + wholesaleTotal;
    const section = document.createElement("section");
    section.className = "cart-orders-section";
    const head = document.createElement("div");
    head.className = "cart-orders-section-head";
    const heading = document.createElement("h3");
    heading.textContent = `Đơn hàng đã đặt (${totalCount})`;
    head.append(heading);
    if (sitePaths.myOrders) {
      const viewAll = document.createElement("a");
      viewAll.className = "text-link";
      viewAll.href = sitePaths.myOrders;
      viewAll.textContent = "Mở trong Tài khoản";
      head.append(viewAll);
    }

    const combined = [
      ...rows.map(order => ({ kind: "retail", ts: orderTimestamp(order.createdAt), data: order })),
      ...wholesaleRows.map(quote => ({ kind: "wholesale", ts: orderTimestamp(quote.createdAt || quote.updatedAt), data: quote })),
    ].sort((a, b) => b.ts - a.ts);

    const list = document.createElement("ul");
    list.className = "cart-unified-list";
    for (const entry of combined) {
      if (entry.kind === "wholesale") {
        list.append(renderWholesaleOrderItem(entry.data));
      } else {
        const card = renderOrderCard(entry.data, { page, id });
        card.querySelector(".cart-order-header")?.prepend(makeOrderKindBadge("retail"));
        list.append(card);
      }
    }
    section.append(head, list);
    if (pager) section.append(pager);
    target.replaceChildren(section);
    return;
  }

  const orders = document.createElement("ul");
  orders.className = "cart-order-list";
  for (const order of rows) orders.append(renderOrderCard(order, { page, id }));
  const heading = document.createElement("h3");
  heading.textContent = id ? "Chi tiết đơn hàng" : "Lịch sử đơn hàng";
  target.replaceChildren(heading, rows.length ? orders : createEmptyState({
    compact: true,
    title: "Bạn chưa có đơn hàng nào",
    description: "Các đơn mua lẻ và đặt sỉ bạn gửi sẽ được theo dõi tiến độ tại đây.",
    actions: [browseProducts],
  }));
  if (pager) target.append(pager);
}
