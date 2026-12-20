import { appendLotLinks } from "../../components/public-lots.js";
import { saleUnitLabel } from "../../data/display-labels.js";
import { formatPrice } from "../../components/ui.js";
import { formatDateTimeVN } from "../../data/formatters.js";
import { paymentLabel } from "../../data/payment-labels.js";
import { retailStatusLabel } from "../../data/retail-status.js";

function renderOrderDetails(items, order, key, label) {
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
    value.textContent = `${item.quantity}${unit} × ${formatPrice(item.unitPrice)} · ${formatPrice(item.subtotal)}`;
    row.append(name, value);
    if (order?.status !== "CANCELLED") appendLotLinks(row, item);
    lines.append(row);
  }
  if (items.length) body.append(lines);
  if (!order) return details;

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

export function renderOrderCard(order, { seller, appendAction }) {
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

  if (seller) {
    card.append(renderOrderDetails(order.items, order, order.id, "Xem chi tiết đơn hàng"));
    appendAction(card, order, order);
  } else {
    for (const part of order.fulfillments) {
      const workshop = document.createElement("section");
      workshop.className = "retail-order-part";
      const partHeading = document.createElement("h3");
      partHeading.textContent = part.artisan.workshopName;
      const partSummary = document.createElement("p");
      partSummary.textContent = retailStatusLabel(part.status) + " · " + paymentLabel({ ...part, paymentMethod: order.paymentMethod });
      workshop.append(
        partHeading,
        partSummary,
        renderOrderDetails(
          order.items.filter(item => item.artisanId === part.artisanId),
          null,
          order.id + ":" + part.artisanId,
          "Xem sản phẩm của xưởng",
        ),
      );
      appendAction(workshop, order, part);
      card.append(workshop);
    }
    card.append(renderOrderDetails([], order, order.id, "Xem thông tin giao nhận"));
  }
  return card;
}
