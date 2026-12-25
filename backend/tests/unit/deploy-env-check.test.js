import assert from "node:assert/strict";
import test from "node:test";
import { auditDeployEnv, formatDeployEnvReport } from "../../../scripts/check-deploy-env.js";
import { assertSafeRehearsalUrl, compareRowCounts } from "../../../scripts/rehearse-migration.js";

function validProductionEnv(overrides = {}) {
    return {
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://vcraft_app:super_db_password_987@db.internal:5432/vcraft_prod?schema=public",
        MIGRATION_DATABASE_URL: "postgresql://vcraft_migrator:super_mig_password_654@db.internal:5432/vcraft_prod?schema=public",
        JWT_SECRET: "k9X_secret_token_for_testing_only_at_least_32_bytes_long!",
        TRUST_PROXY: "1",
        CORS_ALLOWED_ORIGINS: "https://nhaxa.example.com",
        SITE_CSP_REPORT_ONLY: "false",
        PUBLIC_APP_URL: "https://nhaxa.example.com",
        QR_BASE_URL: "https://nhaxa.example.com/trace",
        RESEND_API_KEY: "re_test_secret_api_key_value_12345",
        PASSWORD_RESET_FROM: "Nha Xa <no-reply@nhaxa.example.com>",
        UPLOAD_DIR: "/app/storage/uploads",
        BANK_TRANSFER_BANK_BIN: "970436",
        BANK_TRANSFER_BANK_CODE: "VCB",
        BANK_TRANSFER_BANK_NAME: "Vietcombank",
        BANK_TRANSFER_ACCOUNT_NUMBER: "0123456789",
        BANK_TRANSFER_ACCOUNT_NAME: "HTX LUA NHA XA",
        BANK_TRANSFER_COLLECTION_SCOPE: "ORDER",
        PAYMENT_PROVIDER: "vnpay",
        VNP_TMN_CODE: "TESTCODE",
        VNP_HASH_SECRET: "vnp_super_secret_hash_value_99999",
        VNP_URL: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
        VNP_RETURN_URL: "https://nhaxa.example.com/thanh-toan/vnpay/return",
        VNP_IPN_URL: "https://nhaxa.example.com/api/payments/vnpay/ipn",
        ...overrides,
    };
}

function findCheck(result, key) {
    return result.checks.find((item) => item.key === key);
}

test("auditDeployEnv passes cleanly on a valid production configuration without leaking secrets", () => {
    const env = validProductionEnv();
    const result = auditDeployEnv(env);

    assert.equal(result.ok, true);
    assert.equal(result.summary.error, 0);
    assert.equal(result.summary.warn, 0);

    const serialized = JSON.stringify(result) + "\n" + formatDeployEnvReport(result);
    for (const secretValue of [
        env.DATABASE_URL,
        "super_db_password_987",
        env.MIGRATION_DATABASE_URL,
        "super_mig_password_654",
        env.JWT_SECRET,
        env.RESEND_API_KEY,
        env.VNP_HASH_SECRET,
        env.BANK_TRANSFER_ACCOUNT_NUMBER,
    ]) {
        assert.equal(serialized.includes(secretValue), false, `Output must not leak secret value for ${secretValue.slice(0, 6)}...`);
    }
});

test("auditDeployEnv flags missing core production vars, weak JWT_SECRET, and unsafe TRUST_PROXY", () => {
    const result = auditDeployEnv({
        NODE_ENV: "production",
        JWT_SECRET: "CHANGE_ME_too_short_and_placeholder_secret",
        TRUST_PROXY: "true",
        CORS_ALLOWED_ORIGINS: "*",
        SITE_CSP_REPORT_ONLY: "true",
    });

    assert.equal(result.ok, false);
    assert.equal(findCheck(result, "DATABASE_URL")?.status, "ERROR");
    assert.equal(findCheck(result, "MIGRATION_DATABASE_URL")?.status, "ERROR");
    assert.equal(findCheck(result, "JWT_SECRET")?.status, "ERROR");
    assert.equal(findCheck(result, "TRUST_PROXY")?.status, "ERROR");
    assert.equal(findCheck(result, "CORS_ALLOWED_ORIGINS")?.status, "ERROR");
    assert.equal(findCheck(result, "SITE_CSP_REPORT_ONLY")?.status, "WARN");

    const report = formatDeployEnvReport(result);
    assert.equal(report.includes("CHANGE_ME_too_short_and_placeholder_secret"), false);
});

test("auditDeployEnv enforces HTTPS and warns on localhost URLs in production", () => {
    const httpResult = auditDeployEnv(validProductionEnv({
        PUBLIC_APP_URL: "http://nhaxa.example.com",
        QR_BASE_URL: "http://nhaxa.example.com/trace",
    }));
    assert.equal(httpResult.ok, false);
    assert.equal(findCheck(httpResult, "PUBLIC_APP_URL")?.status, "ERROR");
    assert.equal(findCheck(httpResult, "QR_BASE_URL")?.status, "ERROR");

    const localResult = auditDeployEnv(validProductionEnv({
        PUBLIC_APP_URL: "https://localhost:5000",
        QR_BASE_URL: "https://127.0.0.1:5000/trace",
    }));
    assert.equal(localResult.ok, true);
    assert.equal(findCheck(localResult, "PUBLIC_APP_URL")?.status, "WARN");
    assert.equal(findCheck(localResult, "QR_BASE_URL")?.status, "WARN");
});

test("auditDeployEnv warns on partial Resend email configuration", () => {
    const missingFrom = auditDeployEnv(validProductionEnv({ PASSWORD_RESET_FROM: "" }));
    assert.equal(missingFrom.ok, true);
    assert.equal(findCheck(missingFrom, "PASSWORD_RESET_FROM")?.status, "WARN");

    const missingKey = auditDeployEnv(validProductionEnv({ RESEND_API_KEY: "" }));
    assert.equal(missingKey.ok, true);
    assert.equal(findCheck(missingKey, "RESEND_API_KEY")?.status, "WARN");

    const report = formatDeployEnvReport(missingFrom);
    assert.equal(report.includes("re_test_secret_api_key_value_12345"), false);
});

test("auditDeployEnv validates partial bank transfer, invalid BIN, and incomplete VNPay configuration", () => {
    const partialBt = auditDeployEnv(validProductionEnv({
        BANK_TRANSFER_BANK_BIN: "12345",
        BANK_TRANSFER_ACCOUNT_NAME: "",
    }));
    assert.equal(partialBt.ok, false);
    assert.equal(findCheck(partialBt, "BANK_TRANSFER_*")?.status, "ERROR");
    assert.equal(findCheck(partialBt, "BANK_TRANSFER_BANK_BIN")?.status, "ERROR");

    const partialVnp = auditDeployEnv(validProductionEnv({
        PAYMENT_PROVIDER: "vnpay",
        VNP_HASH_SECRET: "",
        VNP_IPN_URL: "http://127.0.0.1:5000/ipn",
    }));
    assert.equal(partialVnp.ok, false);
    assert.equal(findCheck(partialVnp, "VNP_*")?.status, "ERROR");
    assert.equal(findCheck(partialVnp, "VNP_IPN_URL")?.status, "ERROR");

    const mockInProd = auditDeployEnv(validProductionEnv({ PAYMENT_PROVIDER: "mock" }));
    assert.equal(mockInProd.ok, false);
    assert.equal(findCheck(mockInProd, "PAYMENT_PROVIDER")?.status, "ERROR");

    const offBtAndVnp = auditDeployEnv(validProductionEnv({
        BANK_TRANSFER_BANK_BIN: "",
        BANK_TRANSFER_BANK_CODE: "",
        BANK_TRANSFER_BANK_NAME: "",
        BANK_TRANSFER_ACCOUNT_NUMBER: "",
        BANK_TRANSFER_ACCOUNT_NAME: "",
        BANK_TRANSFER_COLLECTION_SCOPE: "ORDER",
        PAYMENT_PROVIDER: "off",
        VNP_TMN_CODE: "",
        VNP_HASH_SECRET: "",
        VNP_RETURN_URL: "",
        VNP_IPN_URL: "",
    }));
    assert.equal(offBtAndVnp.ok, true);
    assert.equal(findCheck(offBtAndVnp, "BANK_TRANSFER_*")?.status, "OK");
    assert.equal(findCheck(offBtAndVnp, "PAYMENT_PROVIDER")?.status, "OK");
});

test("auditDeployEnv never leaks secrets even when values are malformed", () => {
    const badEnv = validProductionEnv({
        DATABASE_URL: "not-a-pg-url://secret_user:secret_pass_xyz@bad",
        JWT_SECRET: "tiny_secret_xyz_123",
        RESEND_API_KEY: "re_bad key with spaces_777",
        VNP_HASH_SECRET: "vnp_secret_never_print_888",
        VNP_RETURN_URL: "ftp://user:pass_999@invalid.example",
    });
    const result = auditDeployEnv(badEnv);
    assert.equal(result.ok, false);

    const output = JSON.stringify(result) + "\n" + formatDeployEnvReport(result);
    for (const token of ["secret_pass_xyz", "tiny_secret_xyz_123", "re_bad key with spaces_777", "vnp_secret_never_print_888", "pass_999"]) {
        assert.equal(output.includes(token), false, `Malformed value leaked: ${token}`);
    }
});

test("assertSafeRehearsalUrl accepts only local rehearsal/test PostgreSQL databases", () => {
    const ok1 = assertSafeRehearsalUrl("postgresql://postgres@127.0.0.1:5432/vcraft_rehearsal_2026?schema=public");
    assert.equal(ok1.database, "vcraft_rehearsal_2026");

    const ok2 = assertSafeRehearsalUrl("postgres://postgres:pw@localhost:55439/vcraft_orm_test_phase8");
    assert.equal(ok2.database, "vcraft_orm_test_phase8");

    const rejected = [
        "",
        "mysql://localhost/vcraft_rehearsal_1",
        "postgresql://postgres:secret@prod.example.com:5432/vcraft_rehearsal_1",
        "postgresql://postgres@127.0.0.1:5432/vcraft_prod",
        "postgresql://postgres@127.0.0.1:5432/vcraft_nhaxa_dev",
        "postgresql://postgres@127.0.0.1:5432/vcraft_rehearsal_1?schema=live",
        "postgresql://postgres@127.0.0.1:5432/vcraft_rehearsal_1?host=prod.example.com",
    ];
    for (const url of rejected) {
        assert.throws(() => assertSafeRehearsalUrl(url));
    }
});

test("compareRowCounts detects dropped tables and row loss while allowing new or grown tables", () => {
    const ok = compareRowCounts(
        { users: 5, products: 12, community_news: null },
        { users: 5, products: 14, community_news: 0, audit_logs: 3 },
    );
    assert.equal(ok.ok, true);
    assert.equal(ok.errors.length, 0);

    const decreased = compareRowCounts(
        { users: 5, products: 12 },
        { users: 4, products: 12 },
    );
    assert.equal(decreased.ok, false);
    assert.equal(decreased.errors.length, 1);
    assert.match(decreased.errors[0], /users/);

    const dropped = compareRowCounts(
        { retail_orders: 3 },
        { retail_orders: null },
    );
    assert.equal(dropped.ok, false);
    assert.equal(dropped.errors.length, 1);
    assert.match(dropped.errors[0], /retail_orders/);
});
