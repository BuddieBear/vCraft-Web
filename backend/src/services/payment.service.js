import { mockPaymentsEnabled } from "../config/payment.js";
import { ApiError } from "../middlewares/api-error.js";
import { buyerPayment, overdueAttempts, paymentLedger, settlePayment } from "../repositories/payment.repository.js";
import { reconcileMockPayments, verifyMockEvent } from "./mock-payment.js";

function requireMock() {
    if (!mockPaymentsEnabled()) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy cổng thanh toán.");
}

export async function receiveMockPayment(body, signature) {
    requireMock();
    const event = verifyMockEvent(body, signature, process.env.MOCK_PAYMENT_SECRET);
    return settlePayment(event.reference, event);
}

export function readPayment(buyerId, reference) {
    requireMock();
    return buyerPayment(buyerId, { reference });
}

export function readPendingPayment(buyerId, orderId) {
    requireMock();
    return buyerPayment(buyerId, { orderId, status: "PENDING" });
}

export async function expireMockPayments() {
    requireMock();
    const pending = await overdueAttempts();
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

// The input statement is supplied independently by the simulated provider for this Vietnam calendar day.
export async function reconcileMockDay(day, statement) {
    requireMock();
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day))
        || new Date(day).toISOString().slice(0, 10) !== day) throw new RangeError("Invalid settlement date");
    const gte = new Date(day + "T00:00:00+07:00");
    const ledger = await paymentLedger({ gte, lt: new Date(gte.getTime() + 86_400_000) });
    return reconcileMockPayments(ledger, statement);
}
