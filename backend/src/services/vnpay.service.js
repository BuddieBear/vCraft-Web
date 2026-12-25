import { createHmac, timingSafeEqual } from "node:crypto";
import { vnpayConfig } from "../config/payment.js";
import { ApiError } from "../middlewares/api-error.js";

const HEX_SHA512 = /^[a-fA-F0-9]{128}$/;
const INTEGER_VND = /^[1-9][0-9]{0,11}$/;
const INTEGER_MINOR = /^[1-9][0-9]{0,13}$/;
const IPV4_MAPPED_PREFIX = /^::ffff:/i;
const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const vietnamFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
});

const RESPONSE_MESSAGES = new Map([
    ["00", "Giao dịch thành công."],
    ["07", "Trừ tiền thành công. Giao dịch bị nghi ngờ (liên quan tới lừa đảo, giao dịch bất thường)."],
    ["09", "Giao dịch không thành công do thẻ/tài khoản chưa đăng ký dịch vụ InternetBanking tại ngân hàng."],
    ["10", "Giao dịch không thành công do xác thực thông tin thẻ/tài khoản không đúng quá 3 lần."],
    ["11", "Giao dịch không thành công do đã hết hạn chờ thanh toán. Vui lòng thực hiện lại giao dịch."],
    ["12", "Giao dịch không thành công do thẻ/tài khoản bị khóa."],
    ["13", "Giao dịch không thành công do nhập sai mật khẩu xác thực giao dịch (OTP)."],
    ["24", "Giao dịch không thành công do khách hàng hủy giao dịch."],
    ["51", "Giao dịch không thành công do tài khoản không đủ số dư để thực hiện giao dịch."],
    ["65", "Giao dịch không thành công do tài khoản đã vượt quá hạn mức giao dịch trong ngày."],
    ["75", "Ngân hàng thanh toán đang bảo trì."],
    ["79", "Giao dịch không thành công do nhập sai mật khẩu thanh toán quá số lần quy định."],
]);

function vnpayEncode(value) {
    return encodeURIComponent(String(value)).replace(/%20/g, "+");
}

function asciiCompare(a, b) {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
}

function normalizeIpAddr(ipAddr) {
    const raw = typeof ipAddr === "string" ? ipAddr.trim().replace(IPV4_MAPPED_PREFIX, "") : "";
    if (IPV4_PATTERN.test(raw)) {
        const octets = raw.split(".").map(Number);
        if (octets.every((octet) => octet >= 0 && octet <= 255)) return raw;
    }
    return "127.0.0.1";
}

function signedEntries(params) {
    const keys = Object.keys(params ?? {})
        .filter((key) => key.startsWith("vnp_")
            && key !== "vnp_SecureHash"
            && key !== "vnp_SecureHashType"
            && !UNSAFE_KEYS.has(key))
        .sort(asciiCompare);
    const out = [];
    for (const key of keys) {
        const value = params[key];
        if (value === undefined || value === null || value === "") continue;
        out.push([key, String(value)]);
    }
    return out;
}

function buildSignData(params) {
    return signedEntries(params)
        .map(([key, value]) => `${vnpayEncode(key)}=${vnpayEncode(value)}`)
        .join("&");
}

function invalidResult(reason) {
    return {
        valid: false,
        reason,
        params: {},
        txnRef: null,
        amountVnd: null,
        responseCode: null,
        transactionStatus: null,
        transactionNo: null,
    };
}

function parseRawVnpayParams(rawUrl) {
    const queryIndex = rawUrl.indexOf("?");
    if (queryIndex === -1) return { ok: true, params: {} };
    const hashIndex = rawUrl.indexOf("#", queryIndex);
    const queryString = hashIndex === -1 ? rawUrl.slice(queryIndex + 1) : rawUrl.slice(queryIndex + 1, hashIndex);
    if (!queryString) return { ok: true, params: {} };

    const seen = new Set();
    const params = Object.create(null);
    for (const segment of queryString.split("&")) {
        if (!segment) continue;
        const eqIndex = segment.indexOf("=");
        const rawKey = eqIndex === -1 ? segment : segment.slice(0, eqIndex);
        const rawValue = eqIndex === -1 ? "" : segment.slice(eqIndex + 1);
        let key;
        let value;
        try {
            key = decodeURIComponent(rawKey.replace(/\+/g, " "));
            value = decodeURIComponent(rawValue.replace(/\+/g, " "));
        } catch {
            return { ok: false, reason: "MALFORMED_QUERY" };
        }
        if (!key.startsWith("vnp_")) continue;
        if (UNSAFE_KEYS.has(key) || key.includes("[") || key.includes("]")) {
            return { ok: false, reason: "INVALID_PARAM_KEY" };
        }
        if (seen.has(key)) return { ok: false, reason: "DUPLICATE_PARAM" };
        seen.add(key);
        params[key] = value;
    }
    return { ok: true, params: { ...params } };
}

function extractQueryVnpayParams(query) {
    if (!query || typeof query !== "object") return { ok: false, reason: "INVALID_QUERY" };
    const params = Object.create(null);
    for (const [key, value] of Object.entries(query)) {
        if (!key.startsWith("vnp_")) continue;
        if (UNSAFE_KEYS.has(key) || key.includes("[") || key.includes("]")) {
            return { ok: false, reason: "INVALID_PARAM_KEY" };
        }
        if (Array.isArray(value)) return { ok: false, reason: "DUPLICATE_PARAM" };
        if (typeof value !== "string") return { ok: false, reason: "INVALID_PARAM_VALUE" };
        params[key] = value;
    }
    return { ok: true, params: { ...params } };
}

export function vnpayFormatDate(date = new Date()) {
    const value = date instanceof Date ? date : new Date(date);
    if (!Number.isFinite(value.getTime())) {
        throw new RangeError("Invalid date for VNPay formatting.");
    }
    const parts = Object.fromEntries(vietnamFormatter.formatToParts(value).map((part) => [part.type, part.value]));
    return `${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}${parts.second}`;
}

export function signVnpayParams(params, secret) {
    if (typeof secret !== "string" || !secret.trim()) {
        throw new TypeError("VNPay hash secret must be a non-empty string.");
    }
    return createHmac("sha512", secret).update(buildSignData(params), "utf8").digest("hex");
}

export function buildVnpayPaymentUrl({
    reference,
    amount,
    orderCode,
    ipAddr,
    createdAt,
    expiresAt,
    config,
} = {}) {
    const cfg = config ?? vnpayConfig();
    if (!cfg) {
        throw new ApiError(404, "NOT_FOUND", "Không tìm thấy cổng thanh toán VNPay.");
    }
    const amountVnd = String(amount ?? "").trim();
    if (!INTEGER_VND.test(amountVnd)) {
        throw new ApiError(422, "INVALID_PAYMENT_AMOUNT", "Số tiền thanh toán phải là số nguyên đồng lớn hơn 0.");
    }
    const ref = String(reference ?? "").trim();
    if (!ref) {
        throw new ApiError(400, "INVALID_PAYMENT_REFERENCE", "Thiếu mã tham chiếu giao dịch.");
    }

    const start = createdAt instanceof Date ? createdAt : (createdAt ? new Date(createdAt) : new Date());
    const end = expiresAt instanceof Date ? expiresAt : (expiresAt ? new Date(expiresAt) : new Date(start.getTime() + 15 * 60_000));
    const safeOrderCode = String(orderCode ?? ref).replace(/[^A-Za-z0-9_-]/g, "");

    const params = {
        vnp_Version: "2.1.0",
        vnp_Command: "pay",
        vnp_TmnCode: cfg.tmnCode,
        vnp_Locale: "vn",
        vnp_CurrCode: "VND",
        vnp_TxnRef: ref,
        vnp_OrderInfo: `Thanh toan don hang ${safeOrderCode}`,
        vnp_OrderType: "other",
        vnp_Amount: (BigInt(amountVnd) * 100n).toString(),
        vnp_ReturnUrl: cfg.returnUrl,
        vnp_IpAddr: normalizeIpAddr(ipAddr),
        vnp_CreateDate: vnpayFormatDate(start),
        vnp_ExpireDate: vnpayFormatDate(end),
    };

    const queryString = buildSignData(params);
    const secureHash = signVnpayParams(params, cfg.hashSecret);
    const separator = cfg.url.includes("?") ? "&" : "?";
    return `${cfg.url}${separator}${queryString}&vnp_SecureHash=${secureHash}`;
}

export function verifyVnpayCallback(query, { rawUrl, config } = {}) {
    const cfg = config ?? vnpayConfig();
    if (!cfg) return invalidResult("VNPAY_DISABLED");

    const parsed = typeof rawUrl === "string"
        ? parseRawVnpayParams(rawUrl)
        : extractQueryVnpayParams(query);
    if (!parsed.ok) return invalidResult(parsed.reason);

    const params = parsed.params;
    const receivedHash = params.vnp_SecureHash;
    if (typeof receivedHash !== "string" || !HEX_SHA512.test(receivedHash)) {
        return invalidResult("MISSING_OR_MALFORMED_SIGNATURE");
    }

    const expectedHash = signVnpayParams(params, cfg.hashSecret);
    const matched = timingSafeEqual(
        Buffer.from(expectedHash, "hex"),
        Buffer.from(receivedHash.toLowerCase(), "hex"),
    );
    if (!matched) return invalidResult("INVALID_SIGNATURE");

    if (params.vnp_TmnCode !== cfg.tmnCode) {
        return invalidResult("INVALID_TMN_CODE");
    }

    const rawAmount = params.vnp_Amount;
    const amountVnd = typeof rawAmount === "string" && INTEGER_MINOR.test(rawAmount) && BigInt(rawAmount) % 100n === 0n
        ? (BigInt(rawAmount) / 100n).toString()
        : null;

    return {
        valid: true,
        reason: null,
        params,
        txnRef: params.vnp_TxnRef ?? null,
        amountVnd,
        responseCode: params.vnp_ResponseCode ?? null,
        transactionStatus: params.vnp_TransactionStatus ?? null,
        transactionNo: params.vnp_TransactionNo ?? null,
    };
}

export function mapVnpayResponseMessage(code) {
    return RESPONSE_MESSAGES.get(String(code ?? ""))
        ?? "Giao dịch không thành công. Vui lòng thử lại hoặc liên hệ hỗ trợ.";
}
