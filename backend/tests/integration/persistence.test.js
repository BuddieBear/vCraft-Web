import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabaseAdapter, db } from "../../src/database/adapter.js";
import { prisma } from "../../src/database/prisma.js";
import { toProductDetailJson } from "../../src/presenters/product.presenter.js";
import { pingDatabase } from "../../src/repositories/health.repository.js";
import { recordProductHidden } from "../../src/repositories/audit-log.repository.js";
import { hideProductOwnedByUser } from "../../src/repositories/products.repository.js";
import { addOwnedLog, completeOwnedBatch, createOwnedBatch, findBatchTimeline } from "../../src/repositories/traceability.repository.js";
import { findActiveCredentialsByEmail, findActiveUserProfile } from "../../src/repositories/users.repository.js";
import { getCatalogProduct, hideCatalogProduct } from "../../src/services/products.service.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { evidenceImage } from "../lot-fixtures.js";

test("batch start and completion use Vietnam dates just after local midnight", async t => {
    assertIsolatedTestDatabase();
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2032-01-01T17:05:00Z") });
    let batch;
    try {
        const product = await prisma.product.findFirstOrThrow({
            where: { pricingMode: "FIXED", isPublished: true, artisan: { verificationStatus: "APPROVED", isSuspended: false } },
            select: { id: true, artisan: { select: { userId: true } } },
        });
        const { userId } = product.artisan;
        batch = await createOwnedBatch(userId, {
            productId: product.id, batchCode: randomUUID(), qrCodeUrl: "/qa", totalQuantity: 1,
        });
        assert.equal(batch.startedAt.toISOString().slice(0, 10), "2032-01-02");
        for (const title of batch.productionSteps) {
            await addOwnedLog(userId, batch.id, { stageTitle: title, description: "QA", evidenceImageUrls: [await evidenceImage(batch.id)] });
        }
        t.mock.timers.setTime(Date.parse("2032-01-02T17:05:00Z"));
        const completed = await completeOwnedBatch(userId, batch.id);
        assert.equal(completed.completedAt.toISOString().slice(0, 10), "2032-01-03");
    } finally {
        if (batch) {
            await prisma.batchLog.deleteMany({ where: { batchId: batch.id } });
            await prisma.productBatch.delete({ where: { id: batch.id } });
        }
        await prisma.$disconnect();
    }
});

test("portable reads match PostgreSQL and workshop locks are scoped to their transaction", async () => {
    assertIsolatedTestDatabase();
    const portable = createDatabaseAdapter({ dialect: "portable" });
    try {
        await pingDatabase(portable);
        const workshop = await prisma.artisanProfile.findFirstOrThrow({
            where: { verificationStatus: "APPROVED", isSuspended: false, user: { isActive: true, role: "ARTISAN" } },
            select: { id: true, userId: true },
        });
        await prisma.$transaction(async tx => {
            for (const options of [
                { q: "lụa", sort: "asc" },
                { q: "LUA", sort: "desc", minPrice: 0, inStock: true },
                { q: "lụa".normalize("NFD"), sort: "newest", storefront: true },
                { q: "tơ    tằm", skip: 1, take: 2 },
            ]) {
                const filters = { skip: 0, take: 20, ...options };
                const expected = await db.productSearch.findMatchingProductIds(tx, filters);
                if (options.q === "lụa") assert.ok(expected.length > 0);
                assert.deepEqual(await portable.productSearch.findMatchingProductIds(tx, filters), expected);
            }
        }, { isolationLevel: "RepeatableRead" });

        const tryLock = client => client.$queryRaw`SELECT id FROM artisan_profiles WHERE id = ${workshop.id}::uuid FOR UPDATE NOWAIT`;
        await prisma.$transaction(async tx => {
            assert.deepEqual(await db.locks.lockWorkshopForUser(tx, workshop.userId), [{ id: workshop.id }]);
            await assert.rejects(tryLock(prisma), error => error.code === "P2010" && error.meta?.code === "55P03");
        });
        assert.deepEqual(await tryLock(prisma), [{ id: workshop.id }]);
    } finally {
        await prisma.$disconnect();
    }
});

test("repositories, public DTO and product audit transaction", async () => {
    assertIsolatedTestDatabase();

    const id = randomUUID();
    const slug = `persistence-test-${id}`;
    const fixtureBatchCode = `PERSIST-${id}`;
    const auditFilter = { targetTable: "products", targetRecordId: id, action: "PRODUCT_HIDDEN" };
    let created = false;
    let fixtureBatch;

    try {
        const credentials = await findActiveCredentialsByEmail("buyer@nhaxa.example");
        assert.equal(credentials.role, "BUYER");
        assert.ok(credentials.passwordHash);
        const profile = await findActiveUserProfile(credentials.id);
        assert.equal(profile.id, credentials.id);
        assert.ok(!Object.hasOwn(profile, "passwordHash"));

        assert.equal(toProductDetailJson(await getCatalogProduct("hong-dat")).data.price, "690000");
        assert.equal(toProductDetailJson(await getCatalogProduct("hop-nang")).data.price, null);

        const reference = await prisma.product.findUniqueOrThrow({
            where: { slug: "hong-dat" },
            select: { id: true, artisanId: true, artisan: { select: { userId: true } } },
        });
        const owner = { productId: id, userId: reference.artisan.userId };
        fixtureBatch = await createOwnedBatch(owner.userId, {
            productId: reference.id,
            batchCode: fixtureBatchCode,
            qrCodeUrl: `/trace/batch/${fixtureBatchCode}`,
            totalQuantity: 12,
        });
        for (const title of fixtureBatch.productionSteps) {
            await addOwnedLog(owner.userId, fixtureBatch.id, {
                stageTitle: title,
                description: "Persistence fixture stage log",
                evidenceImageUrls: [await evidenceImage(fixtureBatch.id)],
            });
        }
        await completeOwnedBatch(owner.userId, fixtureBatch.id);

        assert.equal(await findBatchTimeline(fixtureBatchCode, credentials.id), null);
        const timeline = await findBatchTimeline(fixtureBatchCode);
        assert.equal(timeline.product.slug, "hong-dat");
        assert.deepEqual(timeline.logs.map(({ stepOrder }) => stepOrder), [1, 2, 3, 4, 5]);
        assert.ok(!Object.hasOwn(timeline, "orderAssignmentId"));
        assert.equal(await findBatchTimeline(slug), null);
        try {
            await prisma.user.update({ where: { id: owner.userId }, data: { isActive: false } });
            assert.equal(await getCatalogProduct("hong-dat"), null);
            assert.equal((await findBatchTimeline(fixtureBatchCode)).batchCode, fixtureBatchCode);
        } finally {
            await prisma.user.update({ where: { id: owner.userId }, data: { isActive: true } });
        }
        await prisma.product.create({
            data: { id, slug, name: "Persistence test", artisanId: reference.artisanId, price: 1 },
        });
        created = true;

        assert.equal(await hideCatalogProduct({ productId: id, userId: credentials.id }), false);
        assert.equal(await prisma.auditLog.count({ where: auditFilter }), 0);

        const rollback = new Error("Abort fixture transaction");
        await assert.rejects(prisma.$transaction(async (transaction) => {
            assert.equal((await hideProductOwnedByUser(transaction, owner)).count, 1);
            await recordProductHidden(transaction, owner);
            throw rollback;
        }), (error) => error === rollback);
        assert.ok(await getCatalogProduct(slug));
        assert.equal(await prisma.auditLog.count({ where: auditFilter }), 0);

        const results = await Promise.all([hideCatalogProduct(owner), hideCatalogProduct(owner)]);
        assert.deepEqual(results.sort(), [false, true]);
        assert.equal(await getCatalogProduct(slug), null);
        const audit = await prisma.auditLog.findMany({ where: auditFilter });
        assert.equal(audit.length, 1);
        assert.equal(audit[0].userId, owner.userId);
        assert.deepEqual(audit[0].metadata, { isPublished: false });
    } finally {
        try {
            if (fixtureBatch) {
                await prisma.batchLog.deleteMany({ where: { batchId: fixtureBatch.id } });
                await prisma.productBatch.deleteMany({ where: { id: fixtureBatch.id } });
            }
            if (created) {
                await prisma.$transaction([
                    prisma.auditLog.deleteMany({ where: auditFilter }),
                    prisma.product.deleteMany({ where: { id, slug } }),
                ]);
            }
        } finally {
            await prisma.$disconnect();
        }
    }
});
