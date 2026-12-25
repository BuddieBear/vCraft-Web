import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import {
    buildVnpayPaymentUrl,
    mapVnpayResponseMessage,
    signVnpayParams,
    verifyVnpayCallback,
    vnpayFormatDate,
} from "../../src/services/vnpay.service.js";
import { vnpayConfig, vnpayPaymentsEnabled } from "../../src/config/payment.js";
import { ApiError } from "../../src/middlewares/api-error.js";

const testSecret = randomBytes(24).toString("hex");
const testConfig = Object.freeze({
    tmnCode: "VCRAFT01",
    hashSecret: testSecret,
    url: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
    returnUrl: "https://example.test/thanh-toan/vnpay",
    ipnUrl: "https://example.test/api/payments/vnpay/ipn",
});

function buildSignedRawUrl(params, secret = testSecret) {
    const sorted = Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const encode = (v) => encodeURIComponent(String(v)).replace(/%20/g, "+");
    const qs = sorted.map(([k, v]) => `${encode(k)}=${encode(v)}`).join("&");
    const hash = signVnpayParams(params, secret);
    return `/api/payments/vnpay/ipn?${qs}&vnp_SecureHash=${hash}`;
}

test("vnpayFormatDate formats timestamps in Asia/Ho_Chi_Minh timezone", () => {
    // 2026-12-24 18:05:09 UTC -> 2026-12-25 01:05:09 ICT (UTC+7)
    assert.equal(vnpayFormatDate(new Date("2026-12-24T18:05:09Z")), "20261225010509");
    // Midnight ICT: 2026-12-24 17:00:00 UTC -> 2026-12-25 00:00:00 ICT (must be 00, not 24)
    assert.equal(vnpayFormatDate(new Date("2026-12-24T17:00:00Z")), "20261225000000");
    assert.throws(() => vnpayFormatDate("invalid-date"), RangeError);
});

test("signVnpayParams sorts vnp_* keys ASCII ascending and encodes spaces as +", () => {
    const params = {
        vnp_OrderInfo: "Thanh toan don hang VX 01",
        vnp_Amount: "25000000",
        vnp_SecureHash: "should-be-ignored",
        vnp_SecureHashType: "HMACSHA512",
        vnp_Empty: "",
        vnp_Null: null,
        vnp_Undef: undefined,
        nonVnp: "ignored",
    };
    const expectedSignData = "vnp_Amount=25000000&vnp_OrderInfo=Thanh+toan+don+hang+VX+01";
    const expected = createHmac("sha512", testSecret).update(expectedSignData, "utf8").digest("hex");
    assert.equal(signVnpayParams(params, testSecret), expected);
    assert.throws(() => signVnpayParams(params, ""), TypeError);
});

test("buildVnpayPaymentUrl produces valid PAY 2.1.0 URL that passes verifyVnpayCallback", () => {
    const createdAt = new Date("2026-12-24T07:00:00Z");
    const expiresAt = new Date("2026-12-24T07:15:00Z");
    const paymentUrl = buildVnpayPaymentUrl({
        reference: "11111111-1111-4111-8111-111111111111",
        amount: "250000",
        orderCode: "VC-2026-001",
        ipAddr: "::ffff:192.0.2.10",
        createdAt,
        expiresAt,
        config: testConfig,
    });
    const parsed = new URL(paymentUrl);
    assert.equal(parsed.origin + parsed.pathname, testConfig.url);
    assert.equal(parsed.searchParams.get("vnp_Version"), "2.1.0");
    assert.equal(parsed.searchParams.get("vnp_Command"), "pay");
    assert.equal(parsed.searchParams.get("vnp_TmnCode"), testConfig.tmnCode);
    assert.equal(parsed.searchParams.get("vnp_Amount"), "25000000");
    assert.equal(parsed.searchParams.get("vnp_CurrCode"), "VND");
    assert.equal(parsed.searchParams.get("vnp_Locale"), "vn");
    assert.equal(parsed.searchParams.get("vnp_IpAddr"), "192.0.2.10");
    assert.equal(parsed.searchParams.get("vnp_CreateDate"), "20261224140000");
    assert.equal(parsed.searchParams.get("vnp_ExpireDate"), "20261224141500");
    assert.equal(parsed.searchParams.get("vnp_ReturnUrl"), testConfig.returnUrl);
    assert.match(parsed.searchParams.get("vnp_SecureHash") ?? "", /^[a-f0-9]{128}$/);

    const verified = verifyVnpayCallback(undefined, { rawUrl: paymentUrl, config: testConfig });
    assert.equal(verified.valid, true);
    assert.equal(verified.txnRef, "11111111-1111-4111-8111-111111111111");
    assert.equal(verified.amountVnd, "250000");
});

test("buildVnpayPaymentUrl normalizes IPv6 loopback and rejects invalid amounts", () => {
    const url = buildVnpayPaymentUrl({
        reference: "11111111-1111-4111-8111-111111111111",
        amount: "10000",
        orderCode: "VC-1",
        ipAddr: "::1",
        config: testConfig,
    });
    assert.equal(new URL(url).searchParams.get("vnp_IpAddr"), "127.0.0.1");

    for (const badAmount of ["0", "-5", "100.5", "abc", ""]) {
        assert.throws(
            () => buildVnpayPaymentUrl({
                reference: "11111111-1111-4111-8111-111111111111",
                amount: badAmount,
                orderCode: "VC-1",
                config: testConfig,
            }),
            (error) => error instanceof ApiError && error.status === 422,
        );
    }
});

test("verifyVnpayCallback accepts valid callback (case-insensitive hex) and rejects tampering/duplicates", () => {
    const base = {
        vnp_TmnCode: testConfig.tmnCode,
        vnp_TxnRef: "22222222-2222-4222-8222-222222222222",
        vnp_Amount: "15000000",
        vnp_OrderInfo: "Thanh toan don hang VC-2",
        vnp_ResponseCode: "00",
        vnp_TransactionStatus: "00",
        vnp_TransactionNo: "14555666",
    };
    const rawUrl = buildSignedRawUrl(base);
    const ok = verifyVnpayCallback(base, { rawUrl, config: testConfig });
    assert.equal(ok.valid, true);
    assert.equal(ok.amountVnd, "150000");
    assert.equal(ok.responseCode, "00");
    assert.equal(ok.transactionStatus, "00");
    assert.equal(ok.transactionNo, "14555666");

    // Uppercase hex signature should also verify
    const upperHash = signVnpayParams(base, testSecret).toUpperCase();
    const okUpper = verifyVnpayCallback({ ...base, vnp_SecureHash: upperHash }, { config: testConfig });
    assert.equal(okUpper.valid, true);

    // Tampered amount
    const tampered = verifyVnpayCallback(undefined, {
        rawUrl: rawUrl.replace("vnp_Amount=15000000", "vnp_Amount=1000000"),
        config: testConfig,
    });
    assert.equal(tampered.valid, false);
    assert.equal(tampered.reason, "INVALID_SIGNATURE");
    assert.equal(tampered.txnRef, null);

    // Wrong secret
    assert.equal(verifyVnpayCallback(undefined, { rawUrl, config: { ...testConfig, hashSecret: "wrong" } }).valid, false);

    // Wrong TmnCode even when signed with right secret
    const wrongTmnUrl = buildSignedRawUrl({ ...base, vnp_TmnCode: "OTHER01" });
    const wrongTmn = verifyVnpayCallback(undefined, { rawUrl: wrongTmnUrl, config: testConfig });
    assert.equal(wrongTmn.valid, false);
    assert.equal(wrongTmn.reason, "INVALID_TMN_CODE");

    // Duplicate vnp_* parameter in rawUrl
    const dupUrl = rawUrl + "&vnp_Amount=15000000";
    const dupResult = verifyVnpayCallback(undefined, { rawUrl: dupUrl, config: testConfig });
    assert.equal(dupResult.valid, false);
    assert.equal(dupResult.reason, "DUPLICATE_PARAM");

    // Duplicate vnp_* parameter in Express-style query object
    const dupQuery = verifyVnpayCallback({ ...base, vnp_Amount: ["15000000", "100"], vnp_SecureHash: upperHash }, { config: testConfig });
    assert.equal(dupQuery.valid, false);
    assert.equal(dupQuery.reason, "DUPLICATE_PARAM");

    // Missing / malformed signature
    assert.equal(verifyVnpayCallback(base, { config: testConfig }).valid, false);
    assert.equal(verifyVnpayCallback({ ...base, vnp_SecureHash: "xyz" }, { config: testConfig }).valid, false);

    // Non-multiple-of-100 amount still verifies signature but sets amountVnd = null
    const oddAmountUrl = buildSignedRawUrl({ ...base, vnp_Amount: "15000050" });
    const oddAmount = verifyVnpayCallback(undefined, { rawUrl: oddAmountUrl, config: testConfig });
    assert.equal(oddAmount.valid, true);
    assert.equal(oddAmount.amountVnd, null);

    // Malformed percent encoding
    assert.equal(verifyVnpayCallback(undefined, { rawUrl: "/cb?vnp_OrderInfo=%E0%A4%A", config: testConfig }).valid, false);

    // Disabled config
    assert.equal(verifyVnpayCallback(undefined, { rawUrl, config: null }).valid, false);
});

test("mapVnpayResponseMessage covers standard VNPay codes and fallback", () => {
    for (const code of ["00", "24", "11", "07", "09", "10", "12", "13", "51", "65", "75", "79"]) {
        const message = mapVnpayResponseMessage(code);
        assert.equal(typeof message, "string");
        assert.ok(message.length > 5, `Expected non-empty Vietnamese message for code ${code}`);
    }
    const fallback = mapVnpayResponseMessage("99");
    assert.notEqual(fallback, mapVnpayResponseMessage("00"));
    assert.equal(mapVnpayResponseMessage("UNKNOWN"), fallback);
});

test("vnpayConfig requires provider=vnpay and valid http/https URLs", () => {
    const env = {
        PAYMENT_PROVIDER: "vnpay",
        VNP_TMN_CODE: "VCRAFT01",
        VNP_HASH_SECRET: testSecret,
        VNP_URL: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
        VNP_RETURN_URL: "https://example.test/return",
        VNP_IPN_URL: "https://example.test/ipn",
    };
    assert.equal(vnpayPaymentsEnabled(env), true);
    assert.deepEqual(vnpayConfig(env), {
        tmnCode: "VCRAFT01",
        hashSecret: testSecret,
        url: env.VNP_URL,
        returnUrl: env.VNP_RETURN_URL,
        ipnUrl: env.VNP_IPN_URL,
    });
    assert.equal(vnpayConfig({ ...env, VNP_IPN_URL: "" })?.ipnUrl, null);
    for (const override of [
        { PAYMENT_PROVIDER: "off" },
        { PAYMENT_PROVIDER: "mock" },
        { VNP_TMN_CODE: "" },
        { VNP_HASH_SECRET: "" },
        { VNP_URL: "ftp://example.test/pay" },
        { VNP_RETURN_URL: "javascript:alert(1)" },
        { VNP_IPN_URL: "not-a-url" },
    ]) {
        assert.equal(vnpayConfig({ ...env, ...override }), null);
        assert.equal(vnpayPaymentsEnabled({ ...env, ...override }), false);
    }
});
