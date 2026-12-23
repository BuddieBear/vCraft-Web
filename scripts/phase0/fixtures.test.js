import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const fixtureFile = fileURLToPath(new URL("./fixtures.js", import.meta.url));
const runFixture = (env) => spawnSync(process.execPath, [fixtureFile], {
    env, encoding: "utf8", timeout: 15_000,
});

test("Phase 0 fixtures reject different PostgreSQL migration and runtime targets before connecting", () => {
    const target = "postgresql://qa:example-only@127.0.0.1:1/vcraft_orm_test_phase0_ui_check";
    for (const migration of [
        "",
        target.replace("ui_check", "ui_other"),
        target.replace(":1/", ":2/"),
        target + "?schema=other",
        target + "#fragment",
    ]) {
        const result = runFixture({
            ...process.env, NODE_ENV: "test", DATABASE_URL: target, MIGRATION_DATABASE_URL: migration,
        });
        assert.ifError(result.error);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /DATABASE_URL and MIGRATION_DATABASE_URL must target the same local Phase 0 UI PostgreSQL database/);
        assert.doesNotMatch(result.stderr, /example-only/);
    }
});

test("Phase 0 PostgreSQL fixtures persist completed lots, retail allocation and cancellation states", async () => {
    const result = runFixture(process.env);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);

    const db = new PrismaClient();
    try {
        const batches = await db.productBatch.findMany({
            where: { batchCode: { in: ["QA-FREE", "QA-LINKED"] } },
            orderBy: { batchCode: "asc" },
            include: { retailLots: { include: { item: { include: { order: true } } } } },
        });
        assert.deepEqual(batches.map(batch => batch.batchCode), ["QA-FREE", "QA-LINKED"]);
        for (const batch of batches) {
            assert.equal(batch.status, "COMPLETED");
            assert.deepEqual(batch.completedAt, batch.startedAt, batch.batchCode + " should start and finish on the same date");
            assert.equal(batch.orderAssignmentId, null);
        }
        const [free, linked] = batches;
        assert.equal(free.retailLots.length, 0);
        assert.equal(linked.retailLots.length, 1);
        const [allocation] = linked.retailLots;
        assert.equal(allocation.item.productId, linked.productId);
        assert.equal(allocation.item.order.orderCode, "QA-DONE");
        assert.equal(allocation.item.quantity, 2);
        assert.equal(allocation.quantity, 1);

        for (const [orderCode, status, paymentStatus, total, fulfillmentStatuses] of [
            ["QA-FULL", "CANCELLED", "UNPAID", "0", ["CANCELLED", "CANCELLED"]],
            ["QA-PART", "PENDING", "UNPAID", "200000", ["CANCELLED", "PENDING"]],
            ["QA-DONE", "DELIVERED", "PAID", "400000", ["DELIVERED", "DELIVERED"]],
        ]) {
            const order = await db.retailOrder.findUniqueOrThrow({
                where: { orderCode },
                include: { items: true, fulfillments: true },
            });
            assert.equal(order.status, status, orderCode);
            assert.equal(order.paymentStatus, paymentStatus, orderCode);
            assert.equal(order.totalAmount.toString(), total, orderCode);
            assert.deepEqual(order.items.map(item => item.subtotal.toString()), ["200000", "200000"], orderCode);
            assert.deepEqual(order.fulfillments.map(fulfillment => fulfillment.status).sort(), fulfillmentStatuses, orderCode);
            assert.deepEqual(order.fulfillments.map(fulfillment => fulfillment.artisanId).sort(),
                order.items.map(item => item.artisanId).sort(), orderCode);
        }
    } finally {
        await db.$disconnect();
    }
});
