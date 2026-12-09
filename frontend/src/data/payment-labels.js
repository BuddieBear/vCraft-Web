export const retailPaymentMethods = Object.freeze(["COD", "BANK_TRANSFER"]);
const paymentMethods = { COD: "COD", BANK_TRANSFER: "Chuyển khoản", VNPAY: "VNPay", MOMO: "MoMo" };
const paymentStates = { UNPAID: "Chưa thu tiền", PAID: "Đã thu tiền", FAILED: "Thất bại", REFUNDED: "Đã hoàn tiền" };

export function paymentLabel(order) {
  const method = paymentMethods[order.paymentMethod] || "Phương thức chưa xác định";
  return method + " · " + (paymentStates[order.paymentStatus] || "Chưa rõ trạng thái thanh toán");
}
