import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { ApiError } from "../middlewares/api-error.js";

function parseReceivedAmount(value) {
    if (typeof value === "number") return value;
    if (typeof value === "string" && value.trim() !== "") return Number(value);
    return NaN;
}

export async function reconcileBankTransferTransaction({ orderId, actorId, receivedAmount, bankRef = null, note = null }) {
    const numericReceived = parseReceivedAmount(receivedAmount);
    if (!Number.isFinite(numericReceived) || numericReceived <= 0) {
        throw new ApiError(400, "VALIDATION_ERROR", "Số tiền nhận được phải là số hữu hạn lớn hơn 0.");
    }

    return prisma.$transaction(async (tx) => {
        await db.locks.lockRetailOrder(tx, orderId);
        const order = await tx.retailOrder.findUnique({
            where: { id: orderId },
            include: { fulfillments: true },
        });
        if (!order) {
            throw new ApiError(404, "ORDER_NOT_FOUND", "Không tìm thấy đơn hàng.");
        }
        if (order.paymentMethod !== "BANK_TRANSFER") {
            throw new ApiError(400, "INVALID_PAYMENT_METHOD", "Đơn hàng không sử dụng phương thức chuyển khoản ngân hàng.");
        }
        if (order.status === "CANCELLED") {
            throw new ApiError(409, "ORDER_CANCELLED", "Không thể đối chiếu đơn hàng đã hủy.");
        }
        // An order placed before pay-before-ship can be on the way and still unpaid. Delivery waits
        // for the payment, so reconciling is its only way out.
        const unpaidOnTheRoad = order.fulfillments.some(part => part.status === "SHIPPING" && part.paymentStatus === "UNPAID");
        if (!unpaidOnTheRoad && (["SHIPPING", "DELIVERED"].includes(order.status) || order.fulfillments.some(part => ["SHIPPING", "DELIVERED"].includes(part.status)))) {
            throw new ApiError(409, "TRANSFER_CLOSED_FOR_SHIPPING", "Đơn hàng đã bước vào giai đoạn giao hàng, chức năng chuyển khoản đã đóng.");
        }

        const expectedAmount = Number(order.totalAmount);
        const received = Number(numericReceived.toFixed(2));
        const deltaAmount = Number((received - expectedAmount).toFixed(2));
        const matchStatus = deltaAmount === 0 ? "EXACT" : deltaAmount < 0 ? "UNDERPAID" : "OVERPAID";

        const previous = order.transferReconciliation && typeof order.transferReconciliation === "object"
            ? order.transferReconciliation
            : {};
        const previousHistory = Array.isArray(previous.history) ? previous.history : [];
        const entry = {
            matchStatus,
            expectedAmount,
            receivedAmount: received,
            deltaAmount,
            bankRef: bankRef ?? null,
            note: note ?? null,
            reconciledBy: actorId,
            reconciledAt: new Date().toISOString(),
        };
        const transferReconciliation = {
            ...entry,
            history: [...previousHistory, entry],
        };

        const markPaid = matchStatus === "EXACT" || matchStatus === "OVERPAID";
        const nextPaymentStatus = markPaid ? "PAID" : "UNPAID";

        const updatedOrder = await tx.retailOrder.update({
            where: { id: orderId },
            data: {
                paymentStatus: nextPaymentStatus,
                transferReconciliation,
            },
        });

        if (markPaid) {
            await tx.retailFulfillment.updateMany({
                where: { orderId, status: { not: "CANCELLED" } },
                data: { paymentStatus: "PAID" },
            });
        }

        await tx.auditLog.create({
            data: {
                userId: actorId,
                action: "BANK_TRANSFER_RECONCILED",
                targetTable: "retail_orders",
                targetRecordId: orderId,
                metadata: {
                    matchStatus,
                    expectedAmount,
                    receivedAmount: received,
                    deltaAmount,
                    bankRef: entry.bankRef,
                    note: entry.note,
                },
            },
        });

        return {
            id: updatedOrder.id,
            orderCode: updatedOrder.orderCode,
            status: updatedOrder.status,
            paymentStatus: updatedOrder.paymentStatus,
            totalAmount: Number(updatedOrder.totalAmount),
            paymentInstructions: updatedOrder.paymentInstructions,
            transferReconciliation,
        };
    });
}
