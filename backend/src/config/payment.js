import { bankTransferConfig, bankTransferConfigured } from "./bank-transfer.js";

function isHttpUrl(value) {
    if (!value || !URL.canParse(value)) return false;
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
}

// The mock IPN endpoint and payment method only exist in isolated PostgreSQL tests.
export function mockPaymentsEnabled(settings = process.env) {
    const { NODE_ENV, PAYMENT_PROVIDER, MOCK_PAYMENT_SECRET, DATABASE_DIALECT,
        DATABASE_URL, MIGRATION_DATABASE_URL, ORM_TEST_DATABASE_URL } = settings;
    if (NODE_ENV !== "test" || PAYMENT_PROVIDER !== "mock" || Buffer.byteLength(MOCK_PAYMENT_SECRET ?? "") < 32
        || !["postgresql", "postgres"].includes(DATABASE_DIALECT ?? "postgresql")
        || !URL.canParse(DATABASE_URL) || DATABASE_URL !== MIGRATION_DATABASE_URL || DATABASE_URL !== ORM_TEST_DATABASE_URL) return false;
    const url = new URL(DATABASE_URL);
    return ["postgres:", "postgresql:"].includes(url.protocol)
        && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        && /^\/vcraft_orm_test_[a-z0-9_]+$/.test(url.pathname)
        && [...url.searchParams].every(([key, value]) => (key === "schema" && value === "public")
            || ["connection_limit", "pool_timeout", "connect_timeout", "sslmode"].includes(key));
}

export function mockPaymentConfig(settings = process.env) {
    if (!mockPaymentsEnabled(settings)) return null;
    return { secret: settings.MOCK_PAYMENT_SECRET };
}

export function paymentHoldMinutes(settings = process.env) {
    const raw = settings.PAYMENT_HOLD_MINUTES?.trim();
    if (!raw) return 15;
    if (!/^[1-9]\d*$/.test(raw)) return 15;
    const value = Number(raw);
    return value >= 1 && value <= 120 ? value : 15;
}

export function vnpayConfig(settings = process.env) {
    if (settings.PAYMENT_PROVIDER?.trim() !== "vnpay") return null;
    const tmnCode = settings.VNP_TMN_CODE?.trim() ?? "";
    const hashSecret = settings.VNP_HASH_SECRET?.trim() ?? "";
    const url = settings.VNP_URL?.trim() ?? "";
    const returnUrl = settings.VNP_RETURN_URL?.trim() ?? "";
    const rawIpnUrl = settings.VNP_IPN_URL?.trim() ?? "";

    if (!tmnCode || !hashSecret || !isHttpUrl(url) || !isHttpUrl(returnUrl)) return null;
    if (rawIpnUrl && !isHttpUrl(rawIpnUrl)) return null;

    return {
        tmnCode,
        hashSecret,
        url,
        returnUrl,
        ipnUrl: rawIpnUrl || null,
    };
}

export function vnpayPaymentsEnabled(settings = process.env) {
    return Boolean(vnpayConfig(settings));
}

export function onlinePaymentsEnabled(settings = process.env) {
    return mockPaymentsEnabled(settings) || vnpayPaymentsEnabled(settings);
}

export function paymentCapabilities(settings = process.env) {
    const btConfig = bankTransferConfig(settings);
    const vnpay = vnpayPaymentsEnabled(settings);
    const mock = mockPaymentsEnabled(settings);
    return {
        bankTransfer: {
            enabled: bankTransferConfigured(settings),
            collectionScope: btConfig?.collectionScope ?? "ORDER",
        },
        vnpay: {
            enabled: vnpay || mock,
            mode: vnpay ? "sandbox" : (mock ? "mock" : "off"),
        },
    };
}
