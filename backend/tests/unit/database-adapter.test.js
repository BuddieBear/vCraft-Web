import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { Prisma } from "@prisma/client";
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
    await assert.rejects(mysql.locks.lockBatchCode({}, "BATCH-1"), { code: "UNSUPPORTED_DATABASE_OPERATION" });
    for (const group of ["artisanSearch", "newsSearch", "retailOrderSearch", "wholesaleSearch"]) {
        for (const method of Object.values(mysql[group])) {
            await assert.rejects(method({}), { code: "UNSUPPORTED_DATABASE_OPERATION" });
        }
    }
});

test("MySQL InnoDB row locks bind parameters accurately and skip queries for empty ID lists", async () => {
    const mysql = createDatabaseAdapter({ dialect: "mysql" });
    const calls = [];
    const tx = {
        async $queryRaw(strings, ...values) {
            const sql = strings.join("?").replace(/\s+/g, " ").trim();
            calls.push({ sql, values });
            return [{ ok: true }];
        },
    };

    assert.deepEqual(await mysql.locks.lockQuotation(tx, "quote-1"), [{ ok: true }]);
    assert.deepEqual(await mysql.locks.lockArtisanAssignment(tx, "assign-1", "art-1"), [{ ok: true }]);
    assert.deepEqual(await mysql.locks.lockAssignment(tx, "assign-2"), [{ ok: true }]);
    assert.deepEqual(await mysql.locks.lockActiveUserPassword(tx, "user-1"), [{ ok: true }]);
    assert.deepEqual(await mysql.locks.lockTradingArtisan(tx, "user-2"), [{ ok: true }]);
    assert.deepEqual(await mysql.locks.lockWorkshopForUser(tx, "user-3"), [{ ok: true }]);

    assert.deepEqual(await mysql.locks.lockWorkshopStates(tx, []), []);
    assert.deepEqual(await mysql.locks.lockBidWorkshops(tx, []), []);
    assert.equal(calls.length, 6);

    assert.deepEqual(await mysql.locks.lockWorkshopStates(tx, ["w-1", "w-2"]), [{ ok: true }]);
    assert.deepEqual(await mysql.locks.lockBidWorkshops(tx, ["w-3"]), [{ ok: true }]);
    assert.equal(calls.length, 8);

    assert.match(calls[0].sql, /SELECT id FROM quotation_requests WHERE id = \? FOR UPDATE/);
    assert.deepEqual(calls[0].values, ["quote-1"]);

    assert.match(calls[1].sql, /SELECT allocated_quantity FROM order_assignments WHERE id = \? AND artisan_id = \? FOR UPDATE/);
    assert.deepEqual(calls[1].values, ["assign-1", "art-1"]);

    assert.match(calls[2].sql, /SELECT id FROM order_assignments WHERE id = \? FOR UPDATE/);
    assert.deepEqual(calls[2].values, ["assign-2"]);

    assert.match(calls[3].sql, /SELECT password_hash FROM users WHERE id = \? AND is_active FOR UPDATE/);
    assert.deepEqual(calls[3].values, ["user-1"]);

    assert.match(calls[4].sql, /FROM artisan_profiles a JOIN users u ON u\.id = a\.user_id WHERE a\.user_id = \? AND a\.verification_status = 'APPROVED' AND NOT a\.is_suspended AND u\.is_active AND u\.role = 'ARTISAN' FOR SHARE OF a/);
    assert.deepEqual(calls[4].values, ["user-2"]);

    assert.match(calls[5].sql, /FROM artisan_profiles a JOIN users u ON u\.id = a\.user_id WHERE u\.id = \? AND u\.is_active AND u\.role = 'ARTISAN' FOR UPDATE OF a/);
    assert.deepEqual(calls[5].values, ["user-3"]);

    assert.match(calls[6].sql, /FROM artisan_profiles a JOIN users u ON u\.id = a\.user_id WHERE a\.id IN \(\?\) ORDER BY a\.id FOR SHARE OF a, u/);
    assert.deepEqual(calls[6].values[0], Prisma.join(["w-1", "w-2"]));

    assert.match(calls[7].sql, /FROM artisan_profiles a JOIN users u ON u\.id = a\.user_id WHERE a\.id IN \(\?\) AND a\.verification_status = 'APPROVED' AND NOT a\.is_suspended AND u\.is_active AND u\.role = 'ARTISAN' ORDER BY a\.id FOR SHARE OF a, u/);
    assert.deepEqual(calls[7].values[0], Prisma.join(["w-3"]));
});

test("MySQL analytics reuses portable aggregation with Decimal precision and Vietnam date grouping", async () => {
    const mysql = createDatabaseAdapter({ dialect: "mysql" });
    const portable = createDatabaseAdapter({ dialect: "portable" });
    assert.equal(mysql.analytics.listDailyRetailTotals, portable.analytics.listDailyRetailTotals);
    assert.equal(mysql.analytics.listRetailTotalsByWorkshop, portable.analytics.listRetailTotalsByWorkshop);

    const orders = [
        {
            createdAt: new Date("2026-12-20T18:30:00.000Z"), // 2026-12-21 in Asia/Ho_Chi_Minh
            status: "DELIVERED",
            paymentMethod: "COD",
            paymentStatus: "PAID",
            totalAmount: new Prisma.Decimal("150000.50"),
            items: [{ artisanId: "art-1", subtotal: new Prisma.Decimal("150000.50") }],
            fulfillments: [{ artisanId: "art-1", status: "DELIVERED", paymentStatus: "PAID" }],
        },
        {
            createdAt: new Date("2026-12-20T19:00:00.000Z"),
            status: "CANCELLED",
            paymentMethod: "COD",
            paymentStatus: "UNPAID",
            totalAmount: new Prisma.Decimal("99000.00"),
            items: [],
            fulfillments: [],
        },
    ];
    const client = { retailOrder: { findMany: async () => orders } };
    const daily = await mysql.analytics.listDailyRetailTotals(client, new Date("2026-12-20T00:00:00.000Z"));
    assert.equal(daily.length, 1);
    assert.equal(daily[0].day, "2026-12-21");
    assert.equal(daily[0].order_count, 1);
    assert.equal(daily[0].delivered_count, 1);
    assert.equal(daily[0].revenue.toString(), "150000.5");

    const byWorkshop = await mysql.analytics.listRetailTotalsByWorkshop(client, new Date("2026-12-20T00:00:00.000Z"));
    assert.equal(byWorkshop.length, 1);
    assert.equal(byWorkshop[0].artisan_id, "art-1");
    assert.equal(byWorkshop[0].retail_revenue.toString(), "150000.5");
    assert.equal(byWorkshop[0].paid_revenue.toString(), "150000.5");
    assert.equal(byWorkshop[0].retail_item_count, 1);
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

test("lockProductBatch uses FOR UPDATE on PostgreSQL and MySQL and rejects on portable", async () => {
    const pg = createDatabaseAdapter({ dialect: "postgresql" });
    const mysql = createDatabaseAdapter({ dialect: "mysql" });
    const portable = createDatabaseAdapter({ dialect: "portable" });
    const pgTx = { async $queryRaw(strings, id) {
        assert.match(strings.join("?"), /FROM product_batches WHERE id = \?::uuid FOR UPDATE/);
        return [{ id }];
    } };
    const mysqlTx = { async $queryRaw(strings, id) {
        assert.match(strings.join("?"), /FROM product_batches WHERE id = \? FOR UPDATE/);
        return [{ id }];
    } };
    assert.deepEqual(await pg.locks.lockProductBatch(pgTx, "batch-1"), [{ id: "batch-1" }]);
    assert.deepEqual(await mysql.locks.lockProductBatch(mysqlTx, "batch-1"), [{ id: "batch-1" }]);
    await assert.rejects(portable.locks.lockProductBatch({}, "batch-1"), { code: "UNSUPPORTED_DATABASE_OPERATION" });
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
