import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { ApiError } from "../middlewares/api-error.js";
import { restoreStock } from "./retail-stock.js";
import { publishRetailChange } from "../realtime/notification-stream.js";

const summary = { reference: true, orderId: true, amount: true, currency: true, status: true, expiresAt: true };
const buyerSummary = {
    ...summary,
    refunds: {
        select: {
            reference: true,
            artisanId: true,
            amount: true,
            transactionId: true,
            createdAt: true,
        },
        orderBy: { createdAt: "asc" },
    },
    order: {
        select: {
            orderCode: true,
            paymentMethod: true,
            status: true,
            paymentStatus: true,
        },
    },
};
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const captured = ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"];
const conflict = () => new ApiError(409, "PAYMENT_CONFLICT", "Thông báo không khớp với giao dịch hiện tại.");
const notFound = () => new ApiError(404, "PAYMENT_NOT_FOUND", "Không tìm thấy giao dịch.");

function formatBuyerAttempt(attempt, expired) {
    const { order, refunds, ...rest } = attempt;
    return {
        ...rest,
        status: expired ? "EXPIRED" : rest.status,
        orderCode: order.orderCode,
        paymentMethod: order.paymentMethod,
        orderStatus: order.status,
        orderPaymentStatus: order.paymentStatus,
        refunds: (refunds ?? []).map((row) => ({
            ...row,
            amount: row.amount.toString(),
        })),
    };
}

export function openPaymentAttempt(tx, order, expiresAt = new Date(Date.now() + 15 * 60_000)) {
    // Each workshop may be refunded separately, even when fractions cancel in the grand total.
    const totals = new Map();
    for (const item of order.items ?? []) {
        const previous = totals.get(item.artisanId) ?? new Prisma.Decimal(0);
        totals.set(item.artisanId, previous.add(item.subtotal));
    }
    if ([order.totalAmount, ...totals.values()].some(amount => !amount.isInteger() || amount.lte(0))) {
        throw new ApiError(422, "INVALID_PAYMENT_AMOUNT", "Số tiền của mỗi xưởng phải là số nguyên đồng lớn hơn 0.");
    }
    return tx.retailPaymentAttempt.create({
        data: { reference: randomUUID(), orderId: order.id, amount: order.totalAmount, expiresAt },
        select: summary,
    });
}

// Called with the order locked. A smaller basket needs a new reference, never a longer hold.
export async function invalidatePaymentAttempt(tx, order) {
    const pending = await tx.retailPaymentAttempt.findFirst({ where: { orderId: order.id, status: "PENDING" } });
    if (!pending) return;
    await tx.retailPaymentAttempt.update({ where: { reference: pending.reference }, data: { status: "CANCELLED" } });
    if (order.status !== "CANCELLED") await openPaymentAttempt(tx, order, pending.expiresAt);
}

export async function buyerPayment(buyerId, filter) {
    const attempt = await prisma.retailPaymentAttempt.findFirst({
        where: { ...filter, order: { buyerId, paymentMethod: "VNPAY" } }, select: buyerSummary,
    });
    if (!attempt) throw notFound();
    // Reads must not settle the order or release stock ahead of the expiry job.
    const expired = attempt.status === "PENDING" && attempt.expiresAt.getTime() <= Date.now();
    if (expired && filter.status === "PENDING") throw notFound();
    return formatBuyerAttempt(attempt, expired);
}

export function buyerOrderPayment(buyerId, orderId) {
    return buyerPayment(buyerId, { orderId, status: "PENDING" });
}

export async function findPaymentByReference(reference) {
    if (typeof reference !== "string" || !UUID_PATTERN.test(reference)) return null;
    const attempt = await prisma.retailPaymentAttempt.findUnique({
        where: { reference },
        select: buyerSummary,
    });
    if (!attempt || attempt.order.paymentMethod !== "VNPAY") return null;
    return attempt;
}

async function closeUnpaid(tx, order, status, transactionId) {
    const active = order.fulfillments.filter(part => part.status !== "CANCELLED");
    if (order.status !== "PENDING" || order.paymentStatus !== "UNPAID" || !active.length
        || active.some(part => part.status !== "PENDING" || part.paymentStatus !== "UNPAID")) throw conflict();
    const ids = new Set(active.map(part => part.artisanId));
    await restoreStock(tx, order.items.filter(item => ids.has(item.artisanId)));
    await tx.retailFulfillment.updateMany({ where: { orderId: order.id, status: "PENDING" }, data: { status: "CANCELLED" } });
    await tx.retailOrder.update({ where: { id: order.id }, data: { status: "CANCELLED", totalAmount: 0 } });
    await tx.retailPaymentAttempt.updateMany({
        where: { orderId: order.id, status: "PENDING" }, data: { status, transactionId },
    });
}

async function markPaid(tx, attempt, transactionId) {
    const { order } = attempt;
    const active = order.fulfillments.filter(part => part.status !== "CANCELLED");
    if (!active.length || active.some(part => part.status !== "PENDING" || part.paymentStatus !== "UNPAID")) throw conflict();
    await tx.retailPaymentAttempt.update({ where: { reference: attempt.reference },
        data: { status: "PAID", transactionId, settledAt: new Date() } });
    await tx.retailOrder.update({ where: { id: order.id }, data: { paymentStatus: "PAID" } });
    await tx.retailFulfillment.updateMany({ where: { orderId: order.id, status: "PENDING" }, data: { paymentStatus: "PAID" } });
}

// Mock REFUNDED confirms both the cancellation of an unshipped workshop and its full refund.
async function refundWorkshop(tx, attempt, event) {
    const { order, refunds } = attempt;
    const old = refunds.find(row => row.reference === event.refundReference);
    if (old) {
        if (old.transactionId !== event.transactionId || old.artisanId !== event.artisanId || !old.amount.eq(event.amount)) throw conflict();
        return false;
    }
    const part = order.fulfillments.find(row => row.artisanId === event.artisanId);
    const items = order.items.filter(row => row.artisanId === event.artisanId);
    const remaining = refunds.reduce((value, row) => value.sub(row.amount), attempt.amount);
    const workshopAmount = items.reduce((total, item) => total.add(item.subtotal), new Prisma.Decimal(0));
    if (!["PAID", "PARTIALLY_REFUNDED"].includes(attempt.status) || order.paymentStatus !== "PAID"
        || !part || part.paymentStatus !== "PAID" || !["PENDING", "CONFIRMED"].includes(part.status)
        || !remaining.eq(order.totalAmount) || remaining.lt(event.amount)
        || !workshopAmount.eq(event.amount)) throw conflict();
    await tx.retailPaymentRefund.create({ data: {
        reference: event.refundReference, attemptReference: attempt.reference,
        artisanId: event.artisanId, transactionId: event.transactionId, amount: event.amount,
    } });
    await restoreStock(tx, items);
    await tx.retailFulfillment.update({
        where: { orderId_artisanId: { orderId: order.id, artisanId: part.artisanId } },
        data: { status: "CANCELLED", paymentStatus: "REFUNDED" },
    });
    const active = order.fulfillments.filter(row => row.status !== "CANCELLED" && row.artisanId !== part.artisanId);
    const status = ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED"].find(s => active.some(row => row.status === s));
    await tx.retailOrder.update({ where: { id: order.id }, data: {
        status: status ?? "CANCELLED", totalAmount: remaining.sub(event.amount), paymentStatus: status ? "PAID" : "REFUNDED",
    } });
    await tx.retailPaymentAttempt.update({ where: { reference: attempt.reference },
        data: { status: status ? "PARTIALLY_REFUNDED" : "REFUNDED" } });
    return true;
}

async function applyEvent(tx, attempt, event) {
    if (attempt.currency !== event.currency || attempt.orderId !== event.orderId) throw conflict();
    if (event.status === "REFUNDED") return refundWorkshop(tx, attempt, event);
    if (!attempt.amount.eq(event.amount)) throw conflict();
    const { order } = attempt;
    if (attempt.status !== "PENDING") {
        const original = captured.includes(attempt.status) ? "PAID" : attempt.status;
        if (original === event.status && attempt.transactionId === event.transactionId) return false;
        throw conflict();
    }
    if (order.status !== "PENDING" || order.paymentStatus !== "UNPAID" || !order.totalAmount.eq(attempt.amount)) throw conflict();
    if (event.status !== "PAID") {
        await closeUnpaid(tx, order, event.status, event.transactionId);
        return true;
    }
    await markPaid(tx, attempt, event.transactionId);
    return true;
}

// Both the timeout job and signed callbacks serialize with ordinary order changes.
export async function settlePayment(reference, event) {
    const result = await prisma.$transaction(async tx => {
        const key = await tx.retailPaymentAttempt.findUnique({ where: { reference }, select: { orderId: true } });
        if (!key) throw notFound();
        await db.locks.lockRetailOrder(tx, key.orderId);
        const attempt = await tx.retailPaymentAttempt.findUnique({ where: { reference }, include: {
            refunds: true, order: { include: {
                items: { orderBy: { productId: "asc" } },
                fulfillments: { include: { artisan: { select: { userId: true } } } },
            } },
        } });
        if (!attempt || attempt.order.paymentMethod !== "VNPAY") throw notFound();
        const expired = attempt.status === "PENDING" && attempt.expiresAt.getTime() <= Date.now();
        if (expired) await closeUnpaid(tx, attempt.order, "EXPIRED");
        const changed = expired || (event && await applyEvent(tx, attempt, event));
        const users = changed ? attempt.order.fulfillments.map(part => part.artisan.userId) : [];
        return { expired, applied: Boolean(changed), users };
    });
    if (result.applied) publishRetailChange(result.users);
    // Commit the expiry before rejecting the late callback.
    if (event && result.expired) throw conflict();
    return { applied: result.applied };
}

function normalizeVnpayTransactionId(transactionNo) {
    if (typeof transactionNo !== "string") return null;
    const trimmed = transactionNo.trim();
    if (!trimmed || trimmed === "0" || !/^[A-Za-z0-9_-]{1,64}$/.test(trimmed)) return null;
    return trimmed;
}

export async function settleVnpayIpn({ reference, amountVnd, transactionId, responseCode, transactionStatus }) {
    if (typeof reference !== "string" || !UUID_PATTERN.test(reference)) {
        return { RspCode: "01", Message: "Order not found" };
    }
    const txId = normalizeVnpayTransactionId(transactionId);
    const result = await prisma.$transaction(async (tx) => {
        const key = await tx.retailPaymentAttempt.findUnique({ where: { reference }, select: { orderId: true } });
        if (!key) return { applied: false, users: [], response: { RspCode: "01", Message: "Order not found" } };
        await db.locks.lockRetailOrder(tx, key.orderId);
        const attempt = await tx.retailPaymentAttempt.findUnique({
            where: { reference },
            include: {
                refunds: true,
                order: {
                    include: {
                        items: { orderBy: { productId: "asc" } },
                        fulfillments: { include: { artisan: { select: { userId: true } } } },
                    },
                },
            },
        });
        if (!attempt || attempt.order.paymentMethod !== "VNPAY") {
            return { applied: false, users: [], response: { RspCode: "01", Message: "Order not found" } };
        }
        if (!attempt.amount.eq(new Prisma.Decimal(amountVnd))) {
            return { applied: false, users: [], response: { RspCode: "04", Message: "Invalid amount" } };
        }
        if (attempt.status !== "PENDING") {
            return { applied: false, users: [], response: { RspCode: "02", Message: "Order already confirmed" } };
        }
        const users = attempt.order.fulfillments.map((part) => part.artisan.userId);
        if (attempt.expiresAt.getTime() <= Date.now()) {
            await closeUnpaid(tx, attempt.order, "EXPIRED");
            await tx.auditLog.create({
                data: {
                    userId: null,
                    action: "VNPAY_PAYMENT_EXPIRED",
                    targetTable: "retail_orders",
                    targetRecordId: attempt.orderId,
                    metadata: { reference, amount: attempt.amount.toString(), responseCode, transactionStatus },
                },
            });
            return { applied: true, users, response: { RspCode: "02", Message: "Order already confirmed" } };
        }
        if (attempt.order.status !== "PENDING"
            || attempt.order.paymentStatus !== "UNPAID"
            || !attempt.order.totalAmount.eq(attempt.amount)) {
            return { applied: false, users: [], response: { RspCode: "02", Message: "Order already confirmed" } };
        }
        if (txId) {
            const duplicate = await tx.retailPaymentAttempt.findUnique({
                where: { transactionId: txId },
                select: { reference: true },
            });
            if (duplicate && duplicate.reference !== attempt.reference) {
                return { applied: false, users: [], response: { RspCode: "99", Message: "Unknown error" } };
            }
        }
        if (responseCode === "00" && transactionStatus === "00") {
            await markPaid(tx, attempt, txId);
            await tx.auditLog.create({
                data: {
                    userId: null,
                    action: "VNPAY_PAYMENT_CONFIRMED",
                    targetTable: "retail_orders",
                    targetRecordId: attempt.orderId,
                    metadata: {
                        reference,
                        transactionId: txId,
                        amount: attempt.amount.toString(),
                        responseCode,
                        transactionStatus,
                    },
                },
            });
        } else {
            await closeUnpaid(tx, attempt.order, "FAILED", txId);
            await tx.auditLog.create({
                data: {
                    userId: null,
                    action: "VNPAY_PAYMENT_FAILED",
                    targetTable: "retail_orders",
                    targetRecordId: attempt.orderId,
                    metadata: {
                        reference,
                        transactionId: txId,
                        amount: attempt.amount.toString(),
                        responseCode,
                        transactionStatus,
                    },
                },
            });
        }
        return { applied: true, users, response: { RspCode: "00", Message: "Confirm Success" } };
    });
    if (result.applied) publishRetailChange(result.users);
    return result.response;
}

export function overdueAttempts(now = new Date()) {
    return prisma.retailPaymentAttempt.findMany({
        where: { status: "PENDING", expiresAt: { lte: now } }, select: { reference: true },
        orderBy: { expiresAt: "asc" },
    });
}

export async function paymentLedger(period) {
    const [charges, refunds] = await prisma.$transaction([
        prisma.retailPaymentAttempt.findMany({ where: { settledAt: period, status: { in: captured } } }),
        prisma.retailPaymentRefund.findMany({ where: { createdAt: period }, include: { attempt: true } }),
    ], { isolationLevel: "RepeatableRead" });
    return [
        ...charges.map(row => ({ reference: row.reference, orderId: row.orderId, transactionId: row.transactionId,
            amount: row.amount.toString(), currency: row.currency, status: "PAID" })),
        ...refunds.map(row => ({ reference: row.attemptReference, orderId: row.attempt.orderId, transactionId: row.transactionId,
            amount: row.amount.toString(), currency: row.attempt.currency, status: "REFUNDED",
            refundReference: row.reference, artisanId: row.artisanId })),
    ];
}
