import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { Prisma } from "@prisma/client";

const root = new URL("../../../", import.meta.url);
const ddl = readFileSync(new URL("database/mysql/vcraft_mysql.sql", root), "utf8");
const tables = new Map([...ddl.matchAll(/^CREATE TABLE (\w+) \(\r?\n([\s\S]+?)^\) ENGINE=InnoDB/gm)]
    .map(([, name, body]) => [name, body]));

test("MySQL maps every Prisma scalar column and preserves nullable and array fields", () => {
    const models = Prisma.dmmf.datamodel.models;
    assert.deepEqual([...tables.keys()].sort(), models.map(model => model.dbName ?? model.name).sort());
    for (const model of models) {
        const table = model.dbName ?? model.name;
        const columns = new Map([...tables.get(table).matchAll(/^    \x60(\w+)\x60 (.+)$/gm)]
            .map(([, name, spec]) => [name, spec]));
        // The PostgreSQL migration populates this ownership key via trigger.
        if (table === "product_batches") assert.match(columns.get("artisan_id"), /NOT NULL/);
        for (const field of model.fields.filter(item => item.kind !== "object")) {
            const name = field.dbName ?? field.name;
            const spec = columns.get(name);
            assert.ok(spec, table + "." + name);
            assert.equal(spec.includes("NOT NULL"), field.isRequired, table + "." + name);
            if (field.isList) {
                assert.match(spec, /^JSON NOT NULL DEFAULT \(JSON_ARRAY\(\)\)/);
                assert.ok(tables.get(table).split("\n").some(line => line.includes("JSON_SCHEMA_VALID(") && line.includes(", " + name + "))")));
            }
            if (field.type === "Decimal") assert.match(spec, /^DECIMAL\(\d+,\d+\)/);
        }
    }
});

test("MySQL bootstrap protects existing data and retains ownership and review constraints", () => {
    assert.doesNotMatch(ddl, /^\s*(?:DROP |TRUNCATE |USE |SET (?:SESSION )?foreign_key_checks\s*=\s*0)/im);
    assert.equal(tables.size, 26);
    assert.equal([...ddl.matchAll(/FOREIGN KEY \(/g)].length, 46);
    assert.match(tables.get("retail_item_lots"), /PRIMARY KEY \(item_id, batch_id\)/);
    assert.match(tables.get("retail_fulfillments"), /PRIMARY KEY \(order_id, artisan_id\)/);
    assert.match(tables.get("order_assignments"), /FOREIGN KEY \(bid_id, quotation_request_id, artisan_id\)/);
    assert.match(tables.get("community_news"), /published_at\x60 DATETIME\(3\) NULL DEFAULT/);
    assert.match(tables.get("products"), /chk_products_pricing_mode/);
    for (const table of ["products", "product_batches"]) {
        assert.match(tables.get(table), /JSON_LENGTH\(production_steps\) <= 12/);
    }
    for (const order of ["retail", "quote"]) {
        for (const target of ["product", "artisan"]) {
            assert.ok(tables.get("reviews").includes("UNIQUE KEY uq_review_" + order + "_" + target + " "));
        }
    }
    for (const action of ["INSERT", "UPDATE", "DELETE"]) {
        assert.ok(ddl.includes("AFTER " + action + " ON reviews"));
    }
});

test("MySQL limits pending attempts and confirmed workshop refunds", () => {
    const attempts = tables.get("retail_payment_attempts");
    const refunds = tables.get("retail_payment_refunds");
    for (const body of [attempts, refunds]) {
        assert.match(body, /PRIMARY KEY \(reference\)/);
        assert.match(body, /UNIQUE KEY \w+ \(transaction_id\)/);
        assert.match(body, /CHECK \(amount > 0 AND amount = FLOOR\(amount\)\)/);
    }
    assert.match(attempts, /FOREIGN KEY \(order_id\) REFERENCES retail_orders\(id\) ON DELETE CASCADE/);
    assert.match(attempts, /pending_order_id .*GENERATED ALWAYS AS \(IF\(status = 'PENDING', order_id, NULL\)\)/);
    assert.match(attempts, /UNIQUE KEY \w+ \(pending_order_id\)/);
    assert.match(attempts, /CHECK \(currency = 'VND'\)/);
    assert.match(attempts, /CHECK \(status IN \('PENDING', 'PAID', 'CANCELLED', 'FAILED', 'EXPIRED', 'PARTIALLY_REFUNDED', 'REFUNDED'\)\)/);
    assert.match(refunds, /FOREIGN KEY \(attempt_reference\) REFERENCES retail_payment_attempts\(reference\) ON DELETE CASCADE/);
    assert.match(refunds, /UNIQUE KEY \w+ \(attempt_reference, artisan_id\)/);
    assert.doesNotMatch(refunds, /FOREIGN KEY \(artisan_id\)/);
});

test("MySQL validates UUIDs and keeps rating aggregates consistent", () => {
    for (const [name, body] of tables) {
        for (const [, field] of body.matchAll(/^    \x60(id|jti|target_record_id|reference)\x60 CHAR\(36\)/gm)) {
            const check = "REGEXP_LIKE(" + field + ", '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')";
            assert.ok(body.includes(check), name + "." + field);
        }
    }
    for (const name of ["products", "artisan_profiles"]) {
        assert.match(tables.get(name), /CHECK \(rating_sum BETWEEN total_reviews AND 5 \* total_reviews\)/);
        assert.match(tables.get(name), /CHECK \(average_rating = COALESCE\(ROUND\(CAST\(rating_sum AS DECIMAL/);
    }
});

test("persistence guide links resolve to project files", () => {
    const url = new URL("docs/persistence-layer.md", root);
    const guide = readFileSync(url, "utf8");
    for (const [, path] of guide.matchAll(/\]\((\.\.?\/[^)#]+)/g)) {
        assert.ok(existsSync(new URL(path, url)), path);
    }
});
