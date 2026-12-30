import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { assertSeparateTestDatabase, testDatabase } from "../test-env.js";
import { artisans, batches, products } from "../../../prisma/demo-data.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const require = createRequire(import.meta.url);
const prismaCli = resolve(dirname(require.resolve("prisma/package.json")), require("prisma/package.json").bin.prisma);
const seedFile = fileURLToPath(new URL("../../../prisma/seed.js", import.meta.url));
const persistenceTest = fileURLToPath(new URL("./persistence.test.js", import.meta.url));
const commerceTest = fileURLToPath(new URL("./commerce.test.js", import.meta.url));
const apiTest = fileURLToPath(new URL("./api.test.js", import.meta.url));
const featureTest = fileURLToPath(new URL("./features.test.js", import.meta.url));
const authUsernameTest = fileURLToPath(new URL("./auth-username.test.js", import.meta.url));
const privateTraceabilityTest = fileURLToPath(new URL("./traceability-private-qr.test.js", import.meta.url));
const workshopMatchingTest = fileURLToPath(new URL("./workshop-matching.test.js", import.meta.url));
const deployReadinessTest = fileURLToPath(new URL("./deploy-readiness.test.js", import.meta.url));
const adminAnalyticsSseTest = fileURLToPath(new URL("./admin-analytics-and-sse.test.js", import.meta.url));
const wholesaleBatchE2eTest = fileURLToPath(new URL("./wholesale-batch-e2e.test.js", import.meta.url));
const wholesaleMediaP2Test = fileURLToPath(new URL("./wholesale-media-p2.test.js", import.meta.url));
const edgeCasesSection15Test = fileURLToPath(new URL("./edge-cases-section-1-5.test.js", import.meta.url));
const specAuditFixesTest = fileURLToPath(new URL("./spec-audit-fixes.test.js", import.meta.url));
const batchLookup11Test = fileURLToPath(new URL("./batch-lookup-1-1.test.js", import.meta.url));
const guestPublicAccess12Test = fileURLToPath(new URL("./guest-public-access-1-2.test.js", import.meta.url));
const catalogFilter14Test = fileURLToPath(new URL("./catalog-filter-1-4.test.js", import.meta.url));
const adminArtisanFilter15Test = fileURLToPath(new URL("./admin-artisan-filter-1-5.test.js", import.meta.url));
const retailOrderFilter16Test = fileURLToPath(new URL("./retail-order-filter-1-6.test.js", import.meta.url));
const wholesaleFilter17Test = fileURLToPath(new URL("./wholesale-filter-1-7.test.js", import.meta.url));
const accountLifecycle18Test = fileURLToPath(new URL("./account-lifecycle-1-8.test.js", import.meta.url));
const retailCheckout19Test = fileURLToPath(new URL("./retail-checkout-1-9.test.js", import.meta.url));
const artisanWorkshop110Test = fileURLToPath(new URL("./artisan-workshop-1-10.test.js", import.meta.url));
const adminDashboardNews111Test = fileURLToPath(new URL("./admin-dashboard-news-1-11.test.js", import.meta.url));
const artisanMap112Test = fileURLToPath(new URL("./artisan-map-1-12.test.js", import.meta.url));
const verifiedReviews113Test = fileURLToPath(new URL("./verified-reviews-1-13.test.js", import.meta.url));
const inputValidation61Test = fileURLToPath(new URL("./input-validation-6-1.test.js", import.meta.url));

test("fresh ORM migration, idempotent seed, pricing and rating rollups", { timeout: 480_000 }, async () => {
    const { url, name } = testDatabase();
    assertSeparateTestDatabase(name);

    const prisma = new PrismaClient({ datasourceUrl: url });
    const env = {
        ...process.env,
        DATABASE_URL: url,
        MIGRATION_DATABASE_URL: url,
        NODE_ENV: "test",
        SEED_DEMO_PASSWORD: randomBytes(24).toString("base64url"),
        JWT_SECRET: randomBytes(48).toString("base64url"),
        RESEND_API_KEY: "",
        PASSWORD_RESET_FROM: "",
        PUBLIC_APP_URL: "",
        CORS_ALLOWED_ORIGINS: "http://127.0.0.1:5189",
        SITE_CSP_REPORT_ONLY: "false",
        TRUST_PROXY: "false",
        UPLOAD_DIR: resolve(tmpdir(), `vcraft-upload-test-${randomBytes(8).toString("hex")}`),
    };
    delete env.NODE_TEST_CONTEXT;
    const run = (...args) => execFileSync(process.execPath, args, {
        cwd: root,
        env,
        timeout: 60_000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
    });
    const runTestSuite = (name, file) => {
        let output;
        try {
            output = run("--test-reporter=tap", file);
        } catch (error) {
            process.stderr.write(`${name} integration suite failed:\n${error.stdout ?? ""}${error.stderr ?? ""}`);
            throw error;
        }
        const passed = output.match(/^# pass (\d+)\r?$/m);
        const failed = output.match(/^# fail (\d+)\r?$/m);
        assert.ok(passed, `${name} emitted no TAP pass summary:\n${output}`);
        assert.ok(failed, `${name} emitted no TAP failure summary:\n${output}`);
        assert.ok(Number(passed[1]) > 0, `${name} passed no tests:\n${output}`);
        assert.equal(Number(failed[1]), 0, `${name} reported failing tests:\n${output}`);
        process.stdout.write(`${name}: ${passed[1]} tests passed\n`);
    };
    const seed = () => run(seedFile);
    const productIds = () => prisma.product.findMany({ orderBy: { slug: "asc" }, select: { id: true, slug: true } });

    try {
        const [{ database, empty }] = await prisma.$queryRaw`
            SELECT current_database() AS database, NOT EXISTS (
                SELECT 1 FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
            ) AS empty
        `;
        assert.equal(database, name);
        assert.equal(empty, true, "Provide an empty ORM test database.");
        run(prismaCli, "migrate", "deploy");
        seed();
        const firstProducts = await productIds();
        const firstUsers = await prisma.user.findMany({ orderBy: { email: "asc" }, select: { id: true, passwordHash: true } });
        seed();
        assert.deepEqual(await productIds(), firstProducts);
        assert.deepEqual(await prisma.user.findMany({ orderBy: { email: "asc" }, select: { id: true, passwordHash: true } }), firstUsers);
        assert.equal(firstProducts.length, products.length);
        assert.equal(firstUsers.length, artisans.length + 2);
        assert.equal(await prisma.productBatch.count(), batches.length);
        assert.equal(await prisma.batchLog.count(), batches.length * 5);
        runTestSuite("persistence", persistenceTest);

        const fixed = await prisma.product.findUniqueOrThrow({ where: { slug: "hong-dat" } });
        const contact = await prisma.product.findUniqueOrThrow({ where: { slug: "hop-nang" } });
        assert.equal(fixed.pricingMode, "FIXED");
        assert.equal(fixed.saleUnit, "METER");
        assert.equal(fixed.price.toString(), "690000");
        assert.equal(contact.pricingMode, "CONTACT");
        assert.equal(contact.saleUnit, "BOX");
        assert.equal(contact.price, null);
        await assert.rejects(async () => {
            await prisma.product.update({ where: { id: fixed.id }, data: { price: null } });
        }, /chk_products_pricing_mode/);
        await assert.rejects(async () => {
            await prisma.product.update({ where: { id: contact.id }, data: { price: 1 } });
        }, /chk_products_pricing_mode/);

        const buyer = await prisma.user.findUniqueOrThrow({ where: { email: "buyer@nhaxa.example" } });
        const next = await prisma.product.findUniqueOrThrow({ where: { slug: "sen-hong" } });
        const otherArtisan = await prisma.artisanProfile.findFirstOrThrow({ where: { id: { not: fixed.artisanId } } });
        await assert.rejects(
            prisma.review.create({ data: { buyerId: buyer.id, productId: fixed.id, artisanId: otherArtisan.id, rating: 3, comment: "Invalid owner" } }),
            (error) => error.code === "P2003",
        );
        const review = await prisma.review.create({
            data: { buyerId: buyer.id, productId: fixed.id, artisanId: fixed.artisanId, rating: 3, comment: "ORM test" },
        });
        await prisma.review.update({ where: { id: review.id }, data: { productId: next.id, artisanId: next.artisanId } });
        for (const [target, count, rating] of [[fixed, 0, "5"], [next, 1, "3"]]) {
            const product = await prisma.product.findUniqueOrThrow({ where: { id: target.id } });
            const workshop = await prisma.artisanProfile.findUniqueOrThrow({ where: { id: target.artisanId } });
            for (const entity of [product, workshop]) {
                assert.equal(entity.totalReviews, count);
                assert.equal(entity.averageRating.toString(), rating);
            }
        }

        const collision = await prisma.product.findUniqueOrThrow({ where: { slug: "bo-cham-van" } });
        await prisma.product.delete({ where: { slug: "dao-phai" } });
        await prisma.product.update({ where: { id: collision.id }, data: { artisanId: fixed.artisanId } });
        assert.throws(seed, /Conflicting demo product owner: bo-cham-van/);
        assert.equal(await prisma.product.findUnique({ where: { slug: "dao-phai" } }), null, "Earlier seed writes must roll back.");
        await prisma.product.update({ where: { id: collision.id }, data: { artisanId: collision.artisanId } });
        seed();
        assert.equal(await prisma.product.count(), products.length);
        runTestSuite("commerce", commerceTest);
        runTestSuite("api", apiTest);
        runTestSuite("features", featureTest);
        runTestSuite("auth-username", authUsernameTest);
        runTestSuite("private-qr-traceability", privateTraceabilityTest);
        runTestSuite("workshop-matching", workshopMatchingTest);
        runTestSuite("deploy-readiness", deployReadinessTest);
        runTestSuite("admin-analytics-and-sse", adminAnalyticsSseTest);
        runTestSuite("wholesale-batch-e2e", wholesaleBatchE2eTest);
        // Replay the migration on historical data, including a public absolute URL.
        const filename = randomUUID() + ".webp";
        const unmarkedFilename = randomUUID() + ".webp";
        const oldAvatar = (await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } })).avatarUrl;
        const [, legacyQuote] = await prisma.$transaction([
            prisma.user.update({ where: { id: buyer.id }, data: {
                avatarUrl: "https://site.example/uploads/" + unmarkedFilename + "?size=small",
            } }),
            prisma.quotationRequest.create({ data: {
                buyerId: buyer.id,
                title: "Wholesale media legacy fixture",
                specifications: "Existing root uploads",
                targetQuantity: 10,
                deadline: new Date(Date.now() + 7 * 86_400_000),
                attachmentUrls: [filename, unmarkedFilename].map(name => "/uploads/" + name),
            } }),
        ]);
        env.WHOLESALE_MEDIA_LEGACY_FIXTURE = JSON.stringify({ quoteId: legacyQuote.id, filename, unmarkedFilename });
        try {
            run(prismaCli, "db", "execute", "--schema", "prisma/schema.prisma", "--file",
                "prisma/migrations/20261223000000_private_wholesale_images/migration.sql");
            const migrated = await prisma.quotationRequest.findUniqueOrThrow({ where: { id: legacyQuote.id } });
            assert.deepEqual(migrated.attachmentUrls, ["/api/media/wholesale/legacy/" + filename, "/uploads/" + unmarkedFilename]);
            assert.equal(migrated.revision, 1);
            // A malformed legacy reference without a privacy marker must not grant access.
            await prisma.quotationRequest.update({ where: { id: legacyQuote.id }, data: {
                attachmentUrls: [filename, unmarkedFilename].map(name => "/api/media/wholesale/legacy/" + name),
            } });
            runTestSuite("wholesale-media-p2", wholesaleMediaP2Test);
        } finally {
            delete env.WHOLESALE_MEDIA_LEGACY_FIXTURE;
            await prisma.$transaction([
                prisma.quotationRequest.delete({ where: { id: legacyQuote.id } }),
                prisma.privateLegacyImage.deleteMany({ where: { filename } }),
                prisma.user.update({ where: { id: buyer.id }, data: { avatarUrl: oldAvatar } }),
            ]);
        }
        runTestSuite("edge-cases-section-1-5", edgeCasesSection15Test);
        runTestSuite("spec-audit-fixes", specAuditFixesTest);
        runTestSuite("batch-lookup-1-1", batchLookup11Test);
        runTestSuite("guest-public-access-1-2", guestPublicAccess12Test);
        runTestSuite("catalog-filter-1-4", catalogFilter14Test);
        runTestSuite("admin-artisan-filter-1-5", adminArtisanFilter15Test);
        runTestSuite("retail-order-filter-1-6", retailOrderFilter16Test);
        runTestSuite("wholesale-filter-1-7", wholesaleFilter17Test);
        runTestSuite("account-lifecycle-1-8", accountLifecycle18Test);
        runTestSuite("retail-checkout-1-9", retailCheckout19Test);
        runTestSuite("artisan-workshop-1-10", artisanWorkshop110Test);
        runTestSuite("admin-dashboard-news-1-11", adminDashboardNews111Test);
        runTestSuite("artisan-map-1-12", artisanMap112Test);
        runTestSuite("verified-reviews-1-13", verifiedReviews113Test);
        runTestSuite("input-validation-6-1", inputValidation61Test);
        runTestSuite("seo-8-2", fileURLToPath(new URL("./seo.test.js", import.meta.url)));
        runTestSuite("retail-payments-p5", fileURLToPath(new URL("./retail-payments-p5.test.js", import.meta.url)));
        runTestSuite("wholesale-phase3", fileURLToPath(new URL("./wholesale-phase3.test.js", import.meta.url)));
        runTestSuite("retail-phase4", fileURLToPath(new URL("./retail-phase4.test.js", import.meta.url)));
        runTestSuite("traceability-standalone-lots", fileURLToPath(new URL("./traceability-standalone-lots.test.js", import.meta.url)));
        runTestSuite("lot-rules", fileURLToPath(new URL("./lot-rules.test.js", import.meta.url)));
        runTestSuite("phase5-reviews", fileURLToPath(new URL("./phase5-reviews.test.js", import.meta.url)));
        runTestSuite("phase5-workshop-review", fileURLToPath(new URL("./phase5-workshop-review.test.js", import.meta.url)));
        runTestSuite("workshop-approval-basis", fileURLToPath(new URL("./workshop-approval-basis.test.js", import.meta.url)));
        runTestSuite("phase5-news-draft", fileURLToPath(new URL("./phase5-news-draft.test.js", import.meta.url)));
        runTestSuite("phase5-admin-ops", fileURLToPath(new URL("./phase5-admin-ops.test.js", import.meta.url)));
        runTestSuite("bank-transfer-p7", fileURLToPath(new URL("./bank-transfer-p7.test.js", import.meta.url)));
        runTestSuite("vnpay-p7", fileURLToPath(new URL("./vnpay-p7.test.js", import.meta.url)));
        runTestSuite("auth-sessions-phase8", fileURLToPath(new URL("./auth-sessions-phase8.test.js", import.meta.url)));
        // Unit files with a case that needs a database; test:unit alone has none to give them.
        runTestSuite("traceability-suspension", fileURLToPath(new URL("../unit/traceability-suspension.test.js", import.meta.url)));
        runTestSuite("admin-news-and-suspension", fileURLToPath(new URL("../unit/admin-news-and-suspension.test.js", import.meta.url)));
    } finally {
        await prisma.$disconnect();
    }
});
