import {
    mockPaymentsEnabled,
    onlinePaymentsEnabled,
    paymentCapabilities,
    vnpayConfig,
    vnpayPaymentsEnabled,
} from "../config/payment.js";
import { ApiError } from "../middlewares/api-error.js";
import { reconcileBankTransferTransaction } from "../repositories/bank-transfer.repository.js";
import {
    buyerPayment,
    findPaymentByReference,
    overdueAttempts,
    paymentLedger,
    settlePayment,
    settleVnpayIpn,
} from "../repositories/payment.repository.js";
import { reconcileMockPayments, verifyMockEvent } from "./mock-payment.js";
import { buildVnpayPaymentUrl, mapVnpayResponseMessage, verifyVnpayCallback } from "./vnpay.service.js";
import { presentBankTransferInstructions } from "./vietqr.service.js";

function requireMock() {
    if (!mockPaymentsEnabled()) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy cổng thanh toán.");
}

function requireVnpay() {
    if (!vnpayPaymentsEnabled()) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy cổng thanh toán VNPay.");
}

function requireOnline() {
    if (!onlinePaymentsEnabled()) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy cổng thanh toán.");
}

export function getPaymentCapabilities() {
    return paymentCapabilities();
}

export async function receiveMockPayment(body, signature) {
    requireMock();
    const event = verifyMockEvent(body, signature, process.env.MOCK_PAYMENT_SECRET);
    return settlePayment(event.reference, event);
}

export function readPayment(buyerId, reference) {
    requireOnline();
    return buyerPayment(buyerId, { reference });
}

export function readPendingPayment(buyerId, orderId) {
    requireOnline();
    return buyerPayment(buyerId, { orderId, status: "PENDING" });
}

export async function buildVnpayPaymentSession({ orderId, userId, clientIp }) {
    requireVnpay();
    const config = vnpayConfig();
    const attempt = await buyerPayment(userId, { orderId, status: "PENDING" });
    const amount = attempt.amount.toString();
    const paymentUrl = buildVnpayPaymentUrl({
        reference: attempt.reference,
        amount,
        orderCode: attempt.orderCode,
        ipAddr: clientIp,
        createdAt: new Date(),
        expiresAt: attempt.expiresAt,
        config,
    });
    return {
        paymentUrl,
        reference: attempt.reference,
        amount,
        expiresAt: attempt.expiresAt,
        orderId: attempt.orderId,
        orderCode: attempt.orderCode,
    };
}

export async function handleVnpayReturn(query, rawUrl) {
    requireVnpay();
    const config = vnpayConfig();
    const verification = verifyVnpayCallback(query, { rawUrl, config });
    if (!verification.valid) {
        return {
            signatureValid: false,
            responseCode: null,
            message: "Chữ ký phản hồi từ VNPay không hợp lệ.",
            reference: null,
            status: null,
            orderId: null,
            orderCode: null,
            amount: null,
            expiresAt: null,
        };
    }

    const attempt = await findPaymentByReference(verification.txnRef);
    const expired = attempt && attempt.status === "PENDING" && attempt.expiresAt.getTime() <= Date.now();
    return {
        signatureValid: true,
        responseCode: verification.responseCode,
        message: mapVnpayResponseMessage(verification.responseCode),
        reference: attempt ? attempt.reference : verification.txnRef,
        status: attempt ? (expired ? "EXPIRED" : attempt.status) : null,
        orderId: attempt ? attempt.orderId : null,
        orderCode: attempt ? attempt.order.orderCode : null,
        amount: attempt ? attempt.amount.toString() : null,
        expiresAt: attempt ? attempt.expiresAt : null,
    };
}

export async function receiveVnpayIpn(query, rawUrl) {
    requireVnpay();
    const config = vnpayConfig();
    const verification = verifyVnpayCallback(query, { rawUrl, config });
    if (!verification.valid) {
        return { RspCode: "97", Message: "Invalid signature" };
    }
    if (!verification.txnRef) {
        return { RspCode: "01", Message: "Order not found" };
    }
    if (!verification.amountVnd) {
        return { RspCode: "04", Message: "Invalid amount" };
    }
    return settleVnpayIpn({
        reference: verification.txnRef,
        amountVnd: verification.amountVnd,
        transactionId: verification.transactionNo,
        responseCode: verification.responseCode,
        transactionStatus: verification.transactionStatus,
    });
}

export async function reconcileBankTransfer({ orderId, actorId, receivedAmount, bankRef, note }) {
    const result = await reconcileBankTransferTransaction({ orderId, actorId, receivedAmount, bankRef, note });
    if (result?.paymentInstructions) {
        return { ...result, paymentInstructions: await presentBankTransferInstructions(result) };
    }
    return result;
}

export async function expirePendingPayments(now = new Date()) {
    requireOnline();
    const pending = await overdueAttempts(now);
    const failures = [];
    for (const { reference } of pending) {
        try {
            await settlePayment(reference);
        } catch (error) {
            // Each order has its own transaction. A failed hold stays pending for the next sweep.
            failures.push(error);
        }
    }
    if (failures.length) throw new AggregateError(failures, "Could not expire every pending payment.");
}

export function expireMockPayments(now = new Date()) {
    return expirePendingPayments(now);
}

// The input statement is supplied independently by the simulated provider for this Vietnam calendar day.
export async function reconcileMockDay(day, statement) {
    requireMock();
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day))
        || new Date(day).toISOString().slice(0, 10) !== day) throw new RangeError("Invalid settlement date");
    const gte = new Date(day + "T00:00:00+07:00");
    const ledger = await paymentLedger({ gte, lt: new Date(gte.getTime() + 86_400_000) });
    return reconcileMockPayments(ledger, statement);
}
