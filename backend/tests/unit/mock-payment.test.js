import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import test from 'node:test';
import { ApiError } from '../../src/middlewares/api-error.js';
import { reconcileMockPayments, signMockEvent, verifyMockEvent } from '../../src/services/mock-payment.js';

const secret = randomBytes(32);
const paid = Object.freeze({
    reference: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    orderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    amount: '200000', currency: 'VND', status: 'PAID', transactionId: 'pay_1-A',
});
const refund = Object.freeze({
    ...paid, amount: '80000', status: 'REFUNDED', transactionId: 'refund_1',
    refundReference: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    artisanId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
});
const httpError = status => error => error instanceof ApiError && error.status === status;

test('fixed JSON tuple uses HMAC-SHA512 independent of key order', () => {
    const tuple = [paid.reference, paid.orderId, '200000', 'VND', 'PAID', 'pay_1-A'];
    const expected = createHmac('sha512', secret).update(JSON.stringify(tuple)).digest('hex');
    assert.equal(signMockEvent(Object.fromEntries(Object.entries(paid).reverse()), secret), expected);
    for (const event of [paid, refund, { ...paid, status: 'FAILED' },
        { ...paid, status: 'CANCELLED', amount: '9999999999', transactionId: 'a'.repeat(64) }]) {
        assert.deepEqual(verifyMockEvent(event, signMockEvent(event, secret), secret), event);
    }
});

test('rejects malformed events before signature comparison', () => {
    for (const change of [
        { reference: 'x' }, { orderId: 'x' }, { currency: 'USD' }, { status: 'PENDING' },
        { extra: true }, { artisanId: refund.artisanId }, { refundReference: refund.refundReference },
        { status: 'REFUNDED' }, { ...refund, artisanId: undefined }, { ...refund, refundReference: 'x' },
        ...[0, 1, '0', '01', '-1', '1.2', '1e3', '10000000000'].map(amount => ({ amount })),
        ...['', 'a+b', 'a b', '%20', 'a'.repeat(65)].map(transactionId => ({ transactionId })),
    ]) {
        assert.throws(() => verifyMockEvent({ ...paid, ...change }, '', secret), httpError(400));
    }
});

test('rejects malformed signatures, wrong key and edits to every variable refund field', () => {
    const signature = signMockEvent(refund, secret);
    for (const bad of [null, [signature], '', signature.slice(1), signature + ' ', 'z'.repeat(128)]) {
        assert.throws(() => verifyMockEvent(refund, bad, secret), httpError(401));
    }
    assert.throws(() => verifyMockEvent(refund, signature, randomBytes(32)), httpError(401));
    for (const change of [{ reference: paid.orderId }, { orderId: paid.reference }, { amount: '1' },
        { transactionId: 'other' }, { refundReference: paid.reference }, { artisanId: paid.orderId }]) {
        assert.throws(() => verifyMockEvent({ ...refund, ...change }, signature, secret), httpError(401));
    }
    assert.throws(() => verifyMockEvent({ ...paid, status: 'FAILED' }, signMockEvent(paid, secret), secret), httpError(401));
});

test('both helpers require explicit keys of at least 32 bytes', () => {
    for (const key of [undefined, '', randomBytes(31), 'a'.repeat(31)]) {
        assert.throws(() => signMockEvent(paid, key), /32/);
        assert.throws(() => verifyMockEvent(paid, signMockEvent(paid, secret), key), /32/);
    }
    const key = 'é'.repeat(16);
    assert.equal(signMockEvent(paid, key), signMockEvent(paid, Buffer.from(key)));
});

test('unordered payments and multiple refunds reconcile without mutating input', () => {
    const other = { ...refund, refundReference: paid.orderId, transactionId: 'refund_2' };
    const rows = Object.freeze([paid, refund, other]);
    assert.deepEqual(reconcileMockPayments(rows, [...rows].reverse()), { ok: true, issues: [] });
});

test('missing and duplicate identities on either side have stable reports', () => {
    const local = [refund, refund];
    const provider = [paid, paid];
    const report = reconcileMockPayments(local, provider);
    assert.equal(report.ok, false);
    assert.deepEqual(report.issues.map(issue => issue.type).sort(),
        ['DUPLICATE_LOCAL', 'DUPLICATE_PROVIDER', 'MISSING_LOCAL', 'MISSING_PROVIDER']);
    assert.deepEqual(reconcileMockPayments([paid, refund], [refund, refund, paid]),
        reconcileMockPayments([refund, paid], [paid, refund, refund]));
});

test('offsetting amounts cannot hide field mismatches', () => {
    const other = { ...paid, reference: paid.orderId, transactionId: 'pay_2' };
    const report = reconcileMockPayments([paid, other, refund], [
        { ...refund, artisanId: paid.reference, reference: paid.orderId },
        { ...other, amount: '199999', status: 'FAILED' },
        { ...paid, amount: '200001', currency: 'USD', orderId: paid.reference, transactionId: 'new' },
    ]);
    assert.equal(report.ok, false);
    assert.equal(report.issues.length, 3);
    assert.deepEqual(report.issues.flatMap(issue => issue.fields).sort(),
        ['amount', 'amount', 'artisanId', 'currency', 'orderId', 'reference', 'status', 'transactionId']);
});
