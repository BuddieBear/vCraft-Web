import assert from "node:assert/strict";
import test from "node:test";
import { mockPaymentsEnabled } from "../../src/config/payment.js";

test("online checkout stays disabled outside explicit, isolated mock tests", () => {
    const url = "postgresql://localhost/vcraft_orm_test_example";
    const settings = {
        NODE_ENV: "test", PAYMENT_PROVIDER: "mock", MOCK_PAYMENT_SECRET: "s".repeat(48),
        DATABASE_URL: url, MIGRATION_DATABASE_URL: url, ORM_TEST_DATABASE_URL: url,
    };
    assert.equal(mockPaymentsEnabled(settings), true);
    for (const override of [
        { PAYMENT_PROVIDER: "" }, { PAYMENT_PROVIDER: "vnpay" }, { NODE_ENV: "development" },
        { NODE_ENV: "production" }, { MOCK_PAYMENT_SECRET: "short" }, { DATABASE_DIALECT: "mysql" },
        { ORM_TEST_DATABASE_URL: "" }, { MIGRATION_DATABASE_URL: url + "2" },
    ]) assert.equal(mockPaymentsEnabled({ ...settings, ...override }), false);
    for (const db of ["bad", "postgresql://localhost/vcraft", url.replace("localhost", "example.test"), url + "?schema=live", url + "?host=elsewhere"]) {
        assert.equal(mockPaymentsEnabled({ ...settings, DATABASE_URL: db, MIGRATION_DATABASE_URL: db, ORM_TEST_DATABASE_URL: db }), false);
    }
});
