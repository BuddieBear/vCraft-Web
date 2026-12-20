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
