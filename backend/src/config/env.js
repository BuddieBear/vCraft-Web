import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { readNodeEnv } from "./runtime.js";

const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envPath)) loadEnvFile(envPath);

const databaseDialect = process.env.DATABASE_DIALECT?.trim().toLowerCase();

function readMySqlTestUrl() {
    const { NODE_ENV, DATABASE_URL, MYSQL_TEST_DATABASE_URL, MIGRATION_DATABASE_URL } = process.env;
    const url = URL.canParse(DATABASE_URL) && new URL(DATABASE_URL);
    if (NODE_ENV !== "test" || DATABASE_URL !== MYSQL_TEST_DATABASE_URL || DATABASE_URL !== MIGRATION_DATABASE_URL
        || !url || url.protocol !== "mysql:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        || !/^\/vcraft_mysql_test_p4_[a-z0-9_]+$/.test(url.pathname)
        || [...url.searchParams.keys()].some(key => !["connection_limit", "pool_timeout", "connect_timeout", "sslmode"].includes(key))) {
        throw new Error("MySQL requires NODE_ENV=test and matching local Phase 4 test database URLs.");
    }
    return DATABASE_URL;
}

export function readDatabaseUrl(name) {
    const value = process.env[name]?.trim();
    let connection;
    try {
        connection = new URL(value);
    } catch {
        throw new Error(`${name} must be a valid PostgreSQL connection URL.`);
    }
    if (connection.protocol !== "postgresql:" && connection.protocol !== "postgres:") {
        throw new Error(`${name} must be a PostgreSQL connection URL.`);
    }
    if (!connection.hostname || connection.pathname.length <= 1) {
        throw new Error(`${name} must specify a PostgreSQL host and database name.`);
    }
    return value;
}

export const env = Object.freeze({
    databaseDialect,
    databaseUrl: databaseDialect === "mysql" ? readMySqlTestUrl() : readDatabaseUrl("DATABASE_URL"),
    nodeEnv: readNodeEnv(),
});
