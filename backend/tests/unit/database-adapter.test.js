import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createDatabaseAdapter, db, getDatabaseDialect } from "../../src/database/adapter.js";
import { prisma } from "../../src/database/prisma.js";
import { pingDatabase } from "../../src/repositories/health.repository.js";

test("dialect selection normalizes aliases and rejects unsupported or blank values", () => {
    for (const value of ["postgresql", " POSTGRES ", "PostgreSQL"]) {
        assert.equal(getDatabaseDialect(value), "postgresql");
    }
    for (const value of ["PRISMA", " portable "]) assert.equal(getDatabaseDialect(value), "portable");
    for (const dialect of ["", "  ", null, 0, "oracle", "sqlite3", "constructor"]) {
        assert.throws(() => createDatabaseAdapter({ dialect }), /DATABASE_DIALECT/);
    }
});

test("application startup selects one dialect per process and redacts invalid input", () => {
    const url = new URL("../../src/database/adapter.js", import.meta.url);
    const source = `import { db } from "${url.href}"; process.stdout.write(db.dialect);`;
    for (const [value, expected] of [[undefined, "postgresql"], [" PrIsMa ", "portable"], ["bad-provider-test", null]]) {
        const env = { ...process.env, DATABASE_URL: "postgresql://localhost/vcraft_orm_test_config" };
        if (value === undefined) delete env.DATABASE_DIALECT;
        else env.DATABASE_DIALECT = value;
        const result = spawnSync(process.execPath, ["--input-type=module", "-e", source], { env, encoding: "utf8" });
        assert.ifError(result.error);
        if (expected) {
            assert.equal(result.status, 0);
            assert.equal(result.stdout, expected);
        } else {
            assert.notEqual(result.status, 0);
            assert.match(result.stderr, /DATABASE_DIALECT/);
            assert.doesNotMatch(result.stderr, /bad-provider-test|vcraft_orm_test_config/);
        }
    }
});

test("MySQL startup requires matching, local, test-only URLs without leaking credentials", () => {
    const url = new URL("../../src/database/adapter.js", import.meta.url);
    const source = `import { db } from "${url.href}"; process.stdout.write(db.dialect);`;
    const local = "mysql://test:private-p4@127.0.0.1:13347/vcraft_mysql_test_p4_unit";
    function start(target, overrides) {
        const env = { ...process.env, NODE_ENV: "test", DATABASE_DIALECT: "mysql",
            DATABASE_URL: target, MYSQL_TEST_DATABASE_URL: target, MIGRATION_DATABASE_URL: target, ...overrides };
        const result = spawnSync(process.execPath, ["--input-type=module", "-e", source], { env, encoding: "utf8" });
        assert.ifError(result.error);
        assert.doesNotMatch(result.stderr, /private-p4|vcraft_mysql_test_p4_unit/);
        return result;
    }
    assert.equal(start(local).stdout, "mysql");
    for (const overrides of [{ NODE_ENV: "production" }, { MYSQL_TEST_DATABASE_URL: "" },
        { MIGRATION_DATABASE_URL: local + "2" }, { DATABASE_DIALECT: "postgresql" }]) {
        assert.notEqual(start(local, overrides).status, 0);
    }
    for (const invalid of [local.replace("127.0.0.1", "example.test"), local.replace("mysql:", "postgresql:"),
        local.replace("test_p4", "demo"), local + "?socket=/tmp/mysql.sock"]) {
        assert.notEqual(start(invalid).status, 0);
    }
});

test("MySQL locks the order in the caller transaction and rejects unimplemented operations", async () => {
    const mysql = createDatabaseAdapter({ dialect: "mysql" });
    const tx = { $queryRaw(strings, id) {
        assert.match(strings.join("?"), /FROM retail_orders WHERE id = \? FOR UPDATE/);
        return id;
    } };
    assert.equal(await mysql.locks.lockRetailOrder(tx, "order"), "order");
    for (const method of Object.values(mysql.analytics)) {
        await assert.rejects(method({}), { code: "UNSUPPORTED_DATABASE_OPERATION" });
    }
});

test("health repository can use an isolated provider with the shared Prisma client", async () => {
    const clients = [];
    const provider = { ...db, health: { probeDatabase: async client => clients.push(client) } };
    const fake = createDatabaseAdapter({ provider });
    await Promise.all([pingDatabase(fake), pingDatabase(fake)]);
    assert.equal(clients.length, 2);
    for (const client of clients) assert.equal(client, prisma);
    assert.notEqual(fake.health.probeDatabase, db.health.probeDatabase);
    assert.ok(Object.isFrozen(fake) && Object.isFrozen(fake.health));
    assert.throws(() => createDatabaseAdapter({ provider: { ...db, locks: {} } }), /Missing database operation: locks/);
    const failure = new Error("test failure");
    const failing = createDatabaseAdapter({ provider: { ...db, health: { probeDatabase() { throw failure; } } } });
    await assert.rejects(pingDatabase(failing), error => error === failure);
});

test("concurrent PostgreSQL locks retain the caller transaction and tagged parameters", async () => {
    const pg = createDatabaseAdapter({ dialect: "postgresql" });
    function transaction(expectedId) {
        return {
            async $queryRaw(strings, id) {
                assert.equal(id, expectedId);
                assert.match(strings.join("?"), /FOR UPDATE/);
                return [{ id }];
            },
        };
    }
    const ids = ["tx-a", "tx-b"];
    const results = await Promise.all(ids.map(id => pg.locks.lockRetailOrder(transaction(id), id)));
    assert.deepEqual(results, ids.map(id => [{ id }]));
});

test("portable operations reject unsupported locks and scoped searches before accessing data", async () => {
    const portable = createDatabaseAdapter({ dialect: "portable" });
    for (const group of ["locks", "newsSearch", "retailOrderSearch", "artisanSearch", "wholesaleSearch"]) {
        for (const operation of Object.values(portable[group])) {
            await assert.rejects(operation({}), { code: "UNSUPPORTED_DATABASE_OPERATION" });
        }
    }
});

test("portable search filters before pagination, including matches in later batches", async () => {
    const portable = createDatabaseAdapter({ dialect: "portable" });
    const row = { id: "skip", name: "Đũi   tơ", artisan: { user: { email: "qa@example.test" } } };
    const demo = { ...row, id: "demo", artisan: { user: { email: "qa@NHAXA.EXAMPLE" } } };
    const rows = [demo, ...Array(98).fill({ ...row, name: "Khăn" }), row, { ...row, id: "match" }];
    const offsets = [];
    const tx = { product: { findMany({ skip, take }) {
        offsets.push(skip);
        return rows.slice(skip, skip + take);
    } } };
    const options = { q: "DUI tO", storefront: true, skip: 1, take: 1 };
    assert.deepEqual(await portable.productSearch.findMatchingProductIds(tx, options), [{ id: "match" }]);
    assert.deepEqual(offsets, [0, 100]);
    assert.deepEqual(await portable.productSearch.findMatchingProductIds(tx, { ...options, q: "   " }), []);
});

test("portable analytics returns empty groups for an empty reporting period", async () => {
    const portable = createDatabaseAdapter({ dialect: "portable" });
    const client = { retailOrder: { findMany: async () => [] } };
    for (const operation of Object.values(portable.analytics)) assert.deepEqual(await operation(client, new Date()), []);
});
