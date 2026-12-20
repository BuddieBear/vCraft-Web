import { checkoutOrder, findBuyerOrder, listArtisanOrdersWithCounts, listAdminOrdersWithCounts, transitionOrder, transitionWorkshopOrder, listBuyerCart, listBuyerOrders, setCartItem as setCartItemRecord } from "../repositories/retail.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { normalizeVietnamesePhone, shippingAddressMin, validRecipientPhone } from "../../../frontend/src/data/input-values.js";
import { retailPaymentMethods } from "../../../frontend/src/data/payment-labels.js";
import { mockPaymentsEnabled } from "../config/payment.js";

async function listSalesPage({ page, limit, ...filters }, list) {
    const { rows, counts } = await list({ ...filters, skip: (page - 1) * limit, take: limit + 1 });
    return { data: rows.slice(0, limit), pagination: { page, limit, hasNext: page < 10000 && rows.length > limit }, counts };
}

export const listSalesWithCounts = (userId, query) => listSalesPage(query, options => listArtisanOrdersWithCounts(userId, options));
export const listAdminSalesWithCounts = query => listSalesPage(query, listAdminOrdersWithCounts);
export async function changeOrderStatus(actor, id, status, paymentCollected = false) {
    const result = await transitionOrder(actor, id, status, paymentCollected);
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy đơn hàng.");
    return result;
}
export async function changeWorkshopOrderStatus(actor, id, artisanId, status, paymentCollected = false) {
    const result = await transitionWorkshopOrder(actor, id, artisanId, status, paymentCollected);
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy phần đơn của xưởng.");
    return result;
}

export function getOrder(userId, id) {
    if (typeof userId !== "string" || !userId || typeof id !== "string" || !id) throw new Error("Invalid identifier");
    return findBuyerOrder(userId, id);
}

export async function setCartItem({ userId, productId, quantity }) {
    if (typeof userId !== "string" || !userId || typeof productId !== "string" || !productId || !Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) throw new Error("Invalid cart item");
    return setCartItemRecord(userId, productId, quantity);
}

export async function listCart(userId) {
    if (typeof userId !== "string" || !userId) throw new Error("Invalid userId");
    return listBuyerCart(userId);
}

export async function listOrders(userId, { skip = 0, take = 24 } = {}) {
    if (typeof userId !== "string" || !userId) throw new Error("Invalid userId");
    return listBuyerOrders(userId, { skip, take });
}

// The caller authenticates the user; this service verifies ownership and current data again.
export async function checkout({ userId, recipientName, recipientPhone, shippingAddress, shippingNote, paymentMethod = "COD", confirmedItems, requireConfirmation = false }) {
    if (typeof userId !== "string" || !userId.trim()) throw new Error("Invalid userId");
    const normalizedPhone = typeof recipientPhone === "string" ? normalizeVietnamesePhone(recipientPhone) : recipientPhone;
    if (typeof normalizedPhone !== "string" || !normalizedPhone.trim() || normalizedPhone.length > 20 || !validRecipientPhone(normalizedPhone)) {
        throw new Error("Invalid recipientPhone");
    }
    for (const [name, value, max] of [["recipientName", recipientName, 120], ["shippingAddress", shippingAddress, 2000]]) {
        if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`Invalid ${name}`);
    }
    if (shippingAddress.trim().length < shippingAddressMin) throw new Error("Invalid shippingAddress");
    if (shippingNote != null && (typeof shippingNote !== "string" || shippingNote.length > 2000)) throw new Error("Invalid shippingNote");
    if (!["COD", "BANK_TRANSFER", "VNPAY", "MOMO"].includes(paymentMethod)) throw new Error("Invalid paymentMethod");
    if (!retailPaymentMethods.includes(paymentMethod) && !(paymentMethod === "VNPAY" && mockPaymentsEnabled())) {
        throw new ApiError(422, "PAYMENT_METHOD_UNAVAILABLE", "Hiện chỉ hỗ trợ thanh toán khi nhận hàng (COD) hoặc chuyển khoản ngân hàng.");
    }
    if (requireConfirmation && !confirmedItems) throw new ApiError(409, "CART_CHANGED", "Hãy tải giỏ và xác nhận giá trước khi đặt hàng.");

    try {
        return await checkoutOrder(userId, { recipientName: recipientName.trim(), recipientPhone: normalizedPhone, shippingAddress: shippingAddress.trim(), shippingNote, paymentMethod }, confirmedItems);
    } catch (error) {
        if (error.message === "ORDER_TOTAL_TOO_LARGE") throw new ApiError(422, "ORDER_TOTAL_TOO_LARGE", "Tổng đơn hàng vượt giới hạn. Hãy giảm số lượng trong giỏ.");
        if (error.code === "P2034" || error.message.startsWith("Product is unavailable,") ||
            error.message === "Cart changed during checkout" || (confirmedItems && error.message === "Cart is empty")) {
            throw new ApiError(409, "CART_CHANGED", "Giỏ hàng, giá hoặc tồn kho đã đổi. Hãy kiểm tra lại trước khi đặt hàng.");
        }
        throw error;
    }
}
