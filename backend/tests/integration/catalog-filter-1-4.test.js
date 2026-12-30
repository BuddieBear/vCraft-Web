import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { coveredLot } from "../lot-fixtures.js";

test("Task 1.4: catalog filters combine consistently across Prisma and PostgreSQL search", async () => {
    assertIsolatedTestDatabase();
    const runId = randomBytes(5).toString("hex");
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;

    async function request(path, { method = "GET", body, token } = {}) {
        const headers = { Accept: "application/json" };
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        return { status: response.status, body: response.status === 204 ? null : await response.json() };
    }

    async function login(email, password = process.env.SEED_DEMO_PASSWORD) {
        const result = await request("/auth/login", { method: "POST", body: { email, password } });
        assert.equal(result.status, 200, result.body?.error?.message);
        return result.body.data.accessToken;
    }

    try {
        const adminToken = await login("admin@nhaxa.example");
        const workshopEmail = `catalog-1-4-${runId}@workshop.test`;
        const workshopPassword = "Catalog-1-4-password!";
        const issued = await request("/admin/artisans", {
            method: "POST",
            token: adminToken,
            body: {
                email: workshopEmail,
                password: workshopPassword,
                fullName: `Nghệ nhân 1.4 ${runId}`,
                workshopName: `Xưởng Lụa 1.4 ${runId}`,
                address: "Làng lụa Nha Xá, Duy Tân, Ninh Bình",
                latitude: 20.614,
                longitude: 105.932,
            },
        });
        assert.equal(issued.status, 201, issued.body?.error?.message);
        const workshopId = issued.body.data.artisanProfile.id;
        const adminRes = await request("/auth/me", { token: adminToken });
        const adminUserId = adminRes.body.data.id;
        const auditLogs = await prisma.auditLog.findMany({
            where: { userId: adminUserId, action: "ARTISAN_CREATED", targetTable: "users", targetRecordId: issued.body.data.id }
        });
        assert.equal(auditLogs.length, 1);
        assert.ok(auditLogs[0].createdAt instanceof Date);
        const approved = await request(`/admin/artisans/${workshopId}/verification`, {
            method: "PATCH",
            token: adminToken,
            body: { status: "APPROVED", expectedVersion: issued.body.data.artisanProfile.reviewVersion, basis: "Checked the test workshop", exceptionReason: "Test coordinates are outside the village" },
        });
        assert.equal(approved.status, 204);
        const approvalAuditLogs = await prisma.auditLog.findMany({
            where: { userId: adminUserId, action: "ARTISAN_APPROVED", targetTable: "artisan_profiles", targetRecordId: workshopId }
        });
        assert.equal(approvalAuditLogs.length, 1);
        assert.equal(approvalAuditLogs[0].metadata.expectedVersion, issued.body.data.artisanProfile.reviewVersion);
        const artisanToken = await login(workshopEmail, workshopPassword);

        const categories = await request("/categories");
        assert.equal(categories.status, 200);
        const category = categories.body.data[0];
        assert.ok(category?.id && category?.slug, "Expected a seeded category");

        const fixture = [
            { key: "low", price: "450000", pricingMode: "FIXED", stockQuantity: 10 },
            { key: "middle", price: "1200000", pricingMode: "FIXED", stockQuantity: 5 },
            { key: "high", price: "2500000", pricingMode: "FIXED", stockQuantity: 0 },
            { key: "contact", price: null, pricingMode: "CONTACT", stockQuantity: 8 },
        ];
        const slugs = {};
        for (const item of fixture) {
            const slug = `lua-to-tam-1-4-${item.key}-${runId}`;
            const created = await request("/products", {
                method: "POST",
                token: artisanToken,
                body: {
                    name: `Lụa tơ tằm ${item.key} ${runId}`,
                    slug,
                    categoryId: category.id,
                    rawMaterial: "100% tơ tằm Nha Xá",
                    pricingMode: item.pricingMode,
                    price: item.price,
                    saleUnit: "METER",
                    stockQuantity: item.stockQuantity,
                    mediaUrls: [],
                    isPublished: true,
                },
            });
            assert.equal(created.status, 201, created.body?.error?.message);
            slugs[item.key] = slug;
            if (item.price && item.stockQuantity) await coveredLot(prisma, created.body.data.id, item.stockQuantity);
        }
        const dates = { low: "2024-01-01T00:00:00.000Z", middle: "2024-02-01T00:00:00.000Z", contact: "2024-03-01T00:00:00.000Z", high: "2024-04-01T00:00:00.000Z" };
        for (const [key, createdAt] of Object.entries(dates)) {
            await prisma.product.update({ where: { slug: slugs[key] }, data: { createdAt: new Date(createdAt) } });
        }

        const sorted = values => [...values].sort();
        const expected = (...keys) => sorted(keys.map(key => slugs[key]));
        const scope = `storefront=true&artisanId=${encodeURIComponent(workshopId)}&category=${encodeURIComponent(category.slug)}&limit=50`;
        async function list(extra = "") {
            const result = await request(`/products?${scope}${extra}`);
            assert.equal(result.status, 200, result.body?.error?.message);
            return result.body;
        }
        const names = result => result.data.map(product => product.slug);

        // A shared name can match even when neither the product nor the material does.
        for (const term of [category.name, "xuong lua 1.4 " + runId]) {
            const query = "&q=" + encodeURIComponent(term);
            assert.deepEqual(sorted(names(await list(query))), expected("low", "middle", "high", "contact"));
            assert.deepEqual(names(await list(query + "&inStock=true&sort=asc")), [slugs.low, slugs.middle]);
        }
        assert.deepEqual(sorted(names(await list())), expected("low", "middle", "high", "contact"));
        assert.deepEqual(sorted(names(await list("&minPrice=450000"))), expected("low", "middle", "high"));
        assert.deepEqual(sorted(names(await list("&maxPrice=1200000"))), expected("low", "middle"));
        assert.deepEqual(sorted(names(await list("&minPrice=450000&maxPrice=1200000"))), expected("low", "middle"));
        assert.deepEqual(names(await list("&minPrice=450000&maxPrice=450000")), [slugs.low]);
        assert.deepEqual(sorted(names(await list("&minPrice=0"))), expected("low", "middle", "high"));
        assert.deepEqual(sorted(names(await list("&inStock=true"))), expected("low", "middle"));
        assert.deepEqual(names(await list("&sort=asc")), [slugs.low, slugs.middle, slugs.high, slugs.contact]);
        assert.deepEqual(names(await list("&sort=desc")), [slugs.high, slugs.middle, slugs.low, slugs.contact]);
        assert.deepEqual(names(await list("&sort=newest")), [slugs.high, slugs.contact, slugs.middle, slugs.low]);

        for (const query of ["lua to tam", "LỤA TƠ TẰM", "Lụa tơ tằm".normalize("NFD"), "lua   to  tam", "lua\u00a0to\u202ftam"]) {
            const encoded = encodeURIComponent(query);
            assert.deepEqual(sorted(names(await list(`&q=${encoded}`))), expected("low", "middle", "high", "contact"));
            assert.deepEqual(sorted(names(await list(`&q=${encoded}&minPrice=450000&maxPrice=1200000&inStock=true`))), expected("low", "middle"));
            assert.deepEqual(names(await list(`&q=${encoded}&sort=desc`)), [slugs.high, slugs.middle, slugs.low, slugs.contact]);
        }
        assert.deepEqual(sorted(names(await list(`&q=${encodeURIComponent("100% tơ tằm")}`))), expected("low", "middle", "high", "contact"));
        assert.deepEqual(names(await list(`&q=${encodeURIComponent("lua to tam")}&sort=newest`)), [slugs.high, slugs.contact, slugs.middle, slugs.low]);

        const combined = `q=${encodeURIComponent("lua to tam")}&category=${encodeURIComponent(category.slug)}&artisanId=${encodeURIComponent(workshopId)}&minPrice=450000&maxPrice=1200000&inStock=true&sort=desc&storefront=true&limit=1`;
        const firstPage = await request(`/products?${combined}&page=1`);
        assert.equal(firstPage.status, 200, firstPage.body?.error?.message);
        assert.deepEqual(firstPage.body.data.map(product => product.slug), [slugs.middle]);
        assert.deepEqual(firstPage.body.pagination, { page: 1, limit: 1, hasNext: true });
        const secondPage = await request(`/products?${combined}&page=2`);
        assert.equal(secondPage.status, 200, secondPage.body?.error?.message);
        assert.deepEqual(secondPage.body.data.map(product => product.slug), [slugs.low]);
        assert.deepEqual(secondPage.body.pagination, { page: 2, limit: 1, hasNext: false });

        for (const query of [
            "?minPrice=-1",
            "?maxPrice=abc",
            "?minPrice=100.123",
            "?minPrice=2000000&maxPrice=500000",
            "?inStock=false",
            "?inStock=1",
            "?inStock=yes",
            "?sort=bad",
            "?q=%20%20",
        ]) {
            const result = await request(`/products${query}`);
            assert.equal(result.status, 400, `${query} should be rejected`);
            assert.equal(result.body.error.code, "INVALID_QUERY");
        }
        const reversed = await request("/products?minPrice=2000000&maxPrice=500000");
        assert.equal(reversed.body.error.message, "Giá tối thiểu không được lớn hơn giá tối đa.");

        assert.deepEqual(sorted(names(await list(`&q=${encodeURIComponent("%")}`))), expected("low", "middle", "high", "contact"));
        for (const query of ["_", "'", '"', "<script>alert(1)</script>", "\u0301"]) {
            const result = await request(`/products?q=${encodeURIComponent(query)}`);
            assert.equal(result.status, 200, `special query ${JSON.stringify(query)} should remain safe`);
            assert.deepEqual(result.body.data, []);
        }
    } finally {
        server.closeAllConnections?.();
        server.closeIdleConnections?.();
        await new Promise(resolve => server.close(resolve));
    }
});
