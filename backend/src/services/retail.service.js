import { checkoutOrder, findBuyerOrder, listArtisanOrdersWithCounts, listAdminOrdersWithCounts, transitionOrder, transitionWorkshopOrder, listBuyerCart, listBuyerOrders, listBuyerOrdersWithCounts, setCartItem as setCartItemRecord } from "../repositories/retail.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { normalizeVietnamesePhone, shippingAddressMin, validRecipientPhone } from "../../../frontend/src/data/input-values.js";
import { retailPaymentMethods } from "../../../frontend/src/data/payment-labels.js";
import { bankTransferConfigured } from "../config/bank-transfer.js";
import { onlinePaymentsEnabled, vnpayPaymentsEnabled } from "../config/payment.js";
import { buildBankTransferSnapshot, presentBankTransferInstructions } from "./vietqr.service.js";
import { buildVnpayPaymentUrl } from "./vnpay.service.js";

async function presentOrder(order) {
    if (!order || order.paymentMethod !== "BANK_TRANSFER" || !order.paymentInstructions) return order;
    return {
        ...order,
        paymentInstructions: await presentBankTransferInstructions({
            ...order,
            totalAmount: order.orderTotalAmount ?? order.totalAmount,
        }),
    };
}

function presentOrders(orders) {
    return Promise.all(orders.map(presentOrder));
}

async function listSalesPage({ page, limit, ...filters }, list, { present = false } = {}) {
    const { rows, counts } = await list({ ...filters, skip: (page - 1) * limit, take: limit + 1 });
    const slice = rows.slice(0, limit);
    return {
        data: present ? await presentOrders(slice) : slice,
        pagination: { page, limit, hasNext: page < 10000 && rows.length > limit },
        counts,
    };
}

export const listSalesWithCounts = (userId, query) => listSalesPage(query, options => listArtisanOrdersWithCounts(userId, options), { present: true });
export const listAdminSalesWithCounts = query => listSalesPage(query, listAdminOrdersWithCounts, { present: true });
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

export async function getOrder(userId, id) {
    if (typeof userId !== "string" || !userId || typeof id !== "string" || !id) throw new Error("Invalid identifier");
    return presentOrder(await findBuyerOrder(userId, id));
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
    return presentOrders(await listBuyerOrders(userId, { skip, take }));
}

export async function listOrdersWithCounts(userId, { page = 1, limit = 24, status = "ALL", q, sort = "newest" } = {}) {
    if (typeof userId !== "string" || !userId) throw new Error("Invalid userId");
    const { rows, counts } = await listBuyerOrdersWithCounts(userId, {
        skip: (page - 1) * limit,
        take: limit + 1,
        status,
        q,
        sort,
    });
    return {
        data: await presentOrders(rows.slice(0, limit)),
        pagination: { page, limit, hasNext: page < 10000 && rows.length > limit },
        counts,
    };
}

// The caller authenticates the user; this service verifies ownership and current data again.
export async function checkout({ userId, recipientName, recipientPhone, shippingAddress, shippingNote, paymentMethod = "COD", confirmedItems, partialSelection = false, requireConfirmation = false, clientIp }) {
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
    const bankTransfer = bankTransferConfigured();
    if (paymentMethod === "BANK_TRANSFER" && !bankTransfer) {
        throw new ApiError(422, "PAYMENT_METHOD_UNAVAILABLE", "Chuyển khoản ngân hàng hiện chưa khả dụng. Hãy chọn thanh toán khi nhận hàng (COD).");
    }
    if (!retailPaymentMethods.includes(paymentMethod) && !(paymentMethod === "VNPAY" && onlinePaymentsEnabled())) {
        throw new ApiError(422, "PAYMENT_METHOD_UNAVAILABLE", `Hiện chỉ hỗ trợ thanh toán khi nhận hàng (COD)${bankTransfer ? " hoặc chuyển khoản ngân hàng" : ""}.`);
    }
    if (requireConfirmation && !confirmedItems) throw new ApiError(409, "CART_CHANGED", "Hãy tải giỏ và xác nhận giá trước khi đặt hàng.");

    try {
        const order = await checkoutOrder(
            userId,
            { recipientName: recipientName.trim(), recipientPhone: normalizedPhone, shippingAddress: shippingAddress.trim(), shippingNote, paymentMethod },
            confirmedItems,
            {
                ...(paymentMethod === "BANK_TRANSFER" ? { buildTransferSnapshot: buildBankTransferSnapshot } : {}),
                partialSelection,
            },
        );
        if (paymentMethod === "VNPAY" && vnpayPaymentsEnabled() && order?.paymentAttempt?.status === "PENDING") {
            const paymentUrl = buildVnpayPaymentUrl({
                reference: order.paymentAttempt.reference,
                amount: order.paymentAttempt.amount.toString(),
                orderCode: order.orderCode,
                ipAddr: clientIp,
                createdAt: order.paymentAttempt.createdAt ?? order.createdAt,
                expiresAt: order.paymentAttempt.expiresAt,
            });
            return { ...order, paymentUrl };
        }
        return presentOrder(order);
    } catch (error) {
        if (error.message === "ORDER_TOTAL_TOO_LARGE") throw new ApiError(422, "ORDER_TOTAL_TOO_LARGE", "Tổng đơn hàng vượt giới hạn. Hãy giảm số lượng trong giỏ.");
        if (error.code === "P2034" || error.message.startsWith("Product is unavailable,") ||
            error.message === "Cart changed during checkout" || (confirmedItems && error.message === "Cart is empty")) {
            throw new ApiError(409, "CART_CHANGED", "Giỏ hàng, giá hoặc tồn kho đã đổi. Hãy kiểm tra lại trước khi đặt hàng.");
        }
        throw error;
    }
}
