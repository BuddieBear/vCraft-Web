import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from '../middlewares/api-error.js';

const common = {
    reference: z.uuid(),
    orderId: z.uuid(),
    amount: z.string().regex(/^[1-9][0-9]{0,9}$/),
    currency: z.literal('VND'),
    transactionId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
};
const eventSchema = z.discriminatedUnion('status', [
    z.strictObject({ ...common, status: z.enum(['PAID', 'CANCELLED', 'FAILED']) }),
    z.strictObject({ ...common, status: z.literal('REFUNDED'), refundReference: z.uuid(), artisanId: z.uuid() }),
]);
const fields = ['reference', 'orderId', 'amount', 'currency', 'status', 'transactionId'];
const refundFields = [...fields, 'refundReference', 'artisanId'];

function parseEvent(event) {
    const result = eventSchema.safeParse(event);
    if (!result.success) {
        throw new ApiError(400, 'INVALID_MOCK_EVENT', 'Invalid mock payment event.');
    }
    return result.data;
}

function digest(event, secret) {
    if ((typeof secret !== 'string' && !Buffer.isBuffer(secret)) || Buffer.byteLength(secret) < 32) {
        throw new TypeError('Mock payment secret must contain at least 32 bytes.');
    }
    const keys = event.status === 'REFUNDED' ? refundFields : fields;
    const tuple = keys.map(key => event[key]);
    return createHmac('sha512', secret).update(JSON.stringify(tuple)).digest();
}

export function signMockEvent(event, secret) {
    return digest(parseEvent(event), secret).toString('hex');
}

export function verifyMockEvent(event, signature, secret) {
    const parsed = parseEvent(event);
    const expected = digest(parsed, secret);
    if (typeof signature !== 'string' || !/^[a-f0-9]{128}$/.test(signature)
        || !timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
        throw new ApiError(401, 'INVALID_MOCK_SIGNATURE', 'Invalid mock payment signature.');
    }
    return parsed;
}

function groupRows(rows) {
    const groups = new Map();
    for (const row of rows) {
        const key = row.refundReference ? 'refund:' + row.refundReference : 'payment:' + row.reference;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
    }
    return groups;
}

// Compare ledger values as supplied so discrepancies such as non-VND currency are reportable.
export function reconcileMockPayments(localRows, providerRows) {
    const local = groupRows(localRows);
    const provider = groupRows(providerRows);
    const keys = new Set([...local.keys(), ...provider.keys()]);
    const issues = [];
    for (const key of [...keys].sort()) {
        const left = local.get(key) ?? [];
        const right = provider.get(key) ?? [];
        if (!left.length) issues.push({ type: 'MISSING_LOCAL', key });
        if (!right.length) issues.push({ type: 'MISSING_PROVIDER', key });
        if (left.length > 1) issues.push({ type: 'DUPLICATE_LOCAL', key, count: left.length });
        if (right.length > 1) issues.push({ type: 'DUPLICATE_PROVIDER', key, count: right.length });
        if (!left.length || !right.length) continue;

        const rows = [...left, ...right];
        const differences = refundFields.filter(field => rows.some(row => row[field] !== rows[0][field]));
        if (differences.length) issues.push({ type: 'MISMATCH', key, fields: differences });
    }
    return { ok: issues.length === 0, issues };
}
