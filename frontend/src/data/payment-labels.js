import { labelFor } from "./display-labels.js";

export const retailPaymentMethods = Object.freeze(["COD", "BANK_TRANSFER"]);
export const paymentMethods = Object.freeze({
  COD: "Thanh toán khi nhận hàng", BANK_TRANSFER: "Chuyển khoản", VNPAY: "VNPay", MOMO: "MoMo",
});
export const paymentStates = Object.freeze({
  UNPAID: "Chưa thu tiền", PAID: "Đã thu tiền", FAILED: "Thanh toán thất bại", REFUNDED: "Đã hoàn tiền",
});
export const paymentMethodLabel = code => labelFor(paymentMethods, code, "Phương thức chưa xác định");
export const paymentStateLabel = code => labelFor(paymentStates, code, "Chưa rõ trạng thái thanh toán");

export function paymentLabel(order) {
  const active = order.fulfillments?.filter(part => part.status !== "CANCELLED") ?? [];
  const partial = active.some(part => part.paymentStatus === "PAID") && active.some(part => part.paymentStatus === "UNPAID");
  return paymentMethodLabel(order.paymentMethod) + " · " + (partial ? "Đã thu một phần" : paymentStateLabel(order.paymentStatus));
}
