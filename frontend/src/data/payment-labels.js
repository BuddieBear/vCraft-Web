import { labelFor } from "./display-labels.js";

export const retailPaymentMethods = Object.freeze(["COD", "BANK_TRANSFER"]);
export const paymentMethods = Object.freeze({
  COD: "Thanh toán khi nhận hàng", BANK_TRANSFER: "Chuyển khoản", VNPAY: "VNPay", MOMO: "MoMo",
});
export const paymentStates = Object.freeze({
  UNPAID: "Chưa thu tiền", PAID: "Đã thu tiền", FAILED: "Thanh toán thất bại", REFUNDED: "Đã hoàn tiền",
});
export const paymentAttemptStates = Object.freeze({
  PENDING: "Đang chờ thanh toán",
  PAID: "Đã thanh toán",
  FAILED: "Thanh toán thất bại",
  EXPIRED: "Hết hạn giữ kho",
  REFUNDED: "Đã hoàn tiền",
  PARTIALLY_REFUNDED: "Hoàn tiền một phần",
});
export const reconciliationStates = Object.freeze({
  EXACT: "Khớp đủ số tiền",
  UNDERPAID: "Chuyển thiếu tiền",
  OVERPAID: "Chuyển thừa tiền",
});
export const paymentMethodLabel = code => labelFor(paymentMethods, code, "Phương thức chưa xác định");
export const paymentStateLabel = code => labelFor(paymentStates, code, "Chưa rõ trạng thái thanh toán");
export const paymentAttemptStateLabel = code => labelFor(paymentAttemptStates, code, "Chưa rõ trạng thái giao dịch");
export const reconciliationStateLabel = code => labelFor(reconciliationStates, code, "Chưa đối chiếu chuyển khoản");

export function isSafeQrDataUrl(value) {
  return typeof value === "string"
    && value.startsWith("data:image/png;base64,")
    && value.length > "data:image/png;base64,".length
    && !/[\s"'<>]/.test(value);
}

export function isSafeExternalPaymentUrl(value) {
  if (typeof value !== "string" || /[\\\x00-\x1f\x7f]/.test(value)) return false;
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function paymentLabel(order) {
  const active = order.fulfillments?.filter(part => part.status !== "CANCELLED") ?? [];
  const partial = active.some(part => part.paymentStatus === "PAID") && active.some(part => part.paymentStatus === "UNPAID");
  return paymentMethodLabel(order.paymentMethod) + " · " + (partial ? "Đã thu một phần" : paymentStateLabel(order.paymentStatus));
}
