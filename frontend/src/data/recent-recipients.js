import { foldVietnamese } from "./formatters.js";
import { normalizeVietnamesePhone, shippingAddressMin, validRecipientPhone } from "./input-values.js";

const text = value => typeof value === "string" ? value.trim() : "";
const key = value => value.normalize("NFC").toLowerCase().replace(/\s+/g, " ");

export function recentRecipients(orders) {
  const seen = new Set();
  const recipients = [];
  if (!Array.isArray(orders)) return recipients;
  for (const order of orders.slice(0, 20)) {
    if (!order || order.status === "CANCELLED") continue;
    const recipientName = text(order.recipientName);
    const recipientPhone = text(order.recipientPhone);
    const shippingAddress = text(order.shippingAddress);
    if (!recipientName || recipientName.length > 120 || recipientPhone.length > 20 ||
        !validRecipientPhone(recipientPhone) || shippingAddress.length < shippingAddressMin ||
        shippingAddress.length > 2000) continue;
    const id = JSON.stringify([key(recipientName), normalizeVietnamesePhone(recipientPhone), key(shippingAddress)]);
    if (seen.has(id)) continue;
    seen.add(id);
    recipients.push({ recipientName, recipientPhone, shippingAddress });
  }
  return recipients;
}

export function findRecipients(recipients, query) {
  const term = foldVietnamese(query);
  return recipients.filter(({ recipientName, shippingAddress }) =>
    !term || foldVietnamese(recipientName).includes(term) || foldVietnamese(shippingAddress).includes(term)
  ).slice(0, 5);
}
