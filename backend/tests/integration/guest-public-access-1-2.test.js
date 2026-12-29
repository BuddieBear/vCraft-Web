import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { app } from "../../src/app.js";
import { workshopReferences } from "../../src/data/workshop-references.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { prisma } from "../../src/database/prisma.js";
import { coveredLot } from "../lot-fixtures.js";

test("Task 1.2: guests can access public pages and APIs while retail mutations remain protected", async () => {
    assertIsolatedTestDatabase();

    const runId = randomBytes(5).toString("hex");
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    async function request(path, { method = "GET", body, token, accept } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        if (accept) headers.Accept = accept;

        const response = await fetch(base + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        });

        const contentType = response.headers.get("content-type") || "";
        const bytes = Buffer.from(await response.arrayBuffer());

        let parsed;
        if (bytes.length > 0 && /json/i.test(contentType)) {
            parsed = JSON.parse(bytes.toString("utf8"));
        }

        return {
            status: response.status,
            headers: response.headers,
            bytes,
            json: parsed,
        };
    }

    async function api(path, options = {}) {
        return request(`/api${path}`, options);
    }

    function records(payload) {
        const data = payload?.data;
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.items)) return data.items;
        if (Array.isArray(data?.results)) return data.results;
        if (Array.isArray(payload?.items)) return payload.items;
        if (Array.isArray(payload?.results)) return payload.results;
        return [];
    }

    async function login(email, password = process.env.SEED_DEMO_PASSWORD) {
        const result = await api("/auth/login", {
            method: "POST",
            body: { email, password },
        });
        assert.equal(result.status, 200, result.json?.error?.code);
        assert.ok(result.json?.data?.accessToken);
        return result.json.data.accessToken;
    }

    try {
        const adminToken = await login("admin@nhaxa.example");
        const buyerToken = await login("buyer@nhaxa.example");

        // Provision a live non-demo approved workshop so storefront=true routes/APIs resolve real catalog items
        const workshopEmail = `storefront-1-2-${runId}@workshop.test`;
        const workshopPassword = "Storefront-1-2-password!";
        const issued = await api("/admin/artisans", {
            method: "POST",
            token: adminToken,
            body: {
                email: workshopEmail,
                password: workshopPassword,
                fullName: `Nghệ nhân 1.2 ${runId}`,
                workshopName: `Xưởng Lụa 1.2 ${runId}`,
                address: "Làng lụa Nha Xá, Duy Tân, Ninh Bình",
                latitude: 20.614,
                longitude: 105.932,
            },
        });
        assert.equal(issued.status, 201, issued.json?.error?.message);
        const workshopId = issued.json.data.artisanProfile.id;

        const approved = await api(`/admin/artisans/${workshopId}/verification`, {
            method: "PATCH",
            token: adminToken,
            body: { status: "APPROVED", expectedVersion: issued.json.data.artisanProfile.reviewVersion, basis: "Checked the test workshop", exceptionReason: "Test coordinates are outside the village" },
        });
        assert.equal(approved.status, 204);

        const artisanToken = await login(workshopEmail, workshopPassword);
        const fixedSlug = `lua-ban-le-${runId}`;
        const contactSlug = `lua-lien-he-${runId}`;
        const oosSlug = `lua-het-hang-${runId}`;

        const createFixed = await api("/products", {
            method: "POST",
            token: artisanToken,
            body: {
                name: `Lụa Bán Lẻ ${runId}`,
                slug: fixedSlug,
                pricingMode: "FIXED",
                price: "690000",
                saleUnit: "METER",
                stockQuantity: 10,
                mediaUrls: [],
                isPublished: true,
            },
        });
        assert.equal(createFixed.status, 201, createFixed.json?.error?.message);
        const fixedProduct = createFixed.json.data;
        await coveredLot(prisma, fixedProduct.id, 10);

        const createContact = await api("/products", {
            method: "POST",
            token: artisanToken,
            body: {
                name: `Lụa Liên Hệ ${runId}`,
                slug: contactSlug,
                pricingMode: "CONTACT",
                price: null,
                saleUnit: "SET",
                stockQuantity: 5,
                mediaUrls: [],
                isPublished: true,
            },
        });
        assert.equal(createContact.status, 201, createContact.json?.error?.message);
        const contactProduct = createContact.json.data;

        const createOos = await api("/products", {
            method: "POST",
            token: artisanToken,
            body: {
                name: `Lụa Hết Hàng ${runId}`,
                slug: oosSlug,
                pricingMode: "FIXED",
                price: "420000",
                saleUnit: "PIECE",
                stockQuantity: 0,
                mediaUrls: [],
                isPublished: true,
            },
        });
        assert.equal(createOos.status, 201, createOos.json?.error?.message);
        const oosProduct = createOos.json.data;

        // 1. Public APIs accessible to guests (no Authorization header)
        const productsResponse = await api(`/products?storefront=true&artisanId=${encodeURIComponent(workshopId)}&limit=50`);
        assert.equal(productsResponse.status, 200);
        assert.match(productsResponse.headers.get("content-type") || "", /json/i);
        const products = records(productsResponse.json);
        assert.ok(products.find(product => product.slug === fixedSlug), "published FIXED storefront product missing");
        assert.ok(products.find(product => product.slug === contactSlug), "published CONTACT storefront product missing");

        const fixedProductResponse = await api(`/products/by-slug/${encodeURIComponent(fixedSlug)}?storefront=true`);
        assert.equal(fixedProductResponse.status, 200);
        assert.equal(fixedProductResponse.json?.data?.pricingMode, "FIXED");

        const contactProductResponse = await api(`/products/by-slug/${encodeURIComponent(contactSlug)}?storefront=true`);
        assert.equal(contactProductResponse.status, 200);
        assert.equal(contactProductResponse.json?.data?.price, null);
        assert.equal(contactProductResponse.json?.data?.pricingMode, "CONTACT");

        const categoriesResponse = await api("/categories");
        assert.equal(categoriesResponse.status, 200);

        const artisansResponse = await api("/artisans?storefront=true");
        assert.equal(artisansResponse.status, 200);
        assert.ok(records(artisansResponse.json).find(a => a.id === workshopId));

        const artisanResponse = await api(`/artisans/${encodeURIComponent(workshopId)}?storefront=true`);
        assert.equal(artisanResponse.status, 200);

        const recentPublicLotsResponse = await api("/traceability/public/recent");
        assert.equal(recentPublicLotsResponse.status, 200);
        assert.ok(Array.isArray(recentPublicLotsResponse.json?.data));

        for (const path of ["/traceability/by-code/NX-001", "/traceability/NX-001", "/traceability/NX-001/qr", "/traceability/products/" + fixedSlug]) {
            assert.equal((await api(path)).status, 404);
        }
        assert.equal((await api("/wholesale/journals")).status, 401);

        const newsResponse = await api("/news");
        assert.equal(newsResponse.status, 200);
        const news = records(newsResponse.json);

        assert.equal((await api(`/reviews/products/${encodeURIComponent(fixedSlug)}`)).status, 200);
        assert.equal((await api(`/reviews/artisans/${encodeURIComponent(workshopId)}`)).status, 200);

        // 2. Public HTML pages return 200 text/html for guests without forcing login
        const referenceSlug = workshopReferences.flatMap(shop => shop.products ?? []).find(product => product.slug)?.slug;
        assert.ok(referenceSlug, "Expected seeded reference product slug");

        const htmlPaths = [
            "/",
            "/gioi-thieu",
            "/danh-muc",
            "/danh-muc?mua=1",
            "/nhat-ky-lo",
            "/ho-so-xuong",
            "/ban-do",
            "/tin-tuc",
            `/san-pham/${encodeURIComponent(fixedSlug)}`,
            `/san-pham/${encodeURIComponent(contactSlug)}`,
            `/mau-lua/${encodeURIComponent(referenceSlug)}`,
        ];
        if (news.length > 0 && news[0].slug) {
            htmlPaths.push(`/tin-tuc/${encodeURIComponent(news[0].slug)}`);
        }

        for (const path of htmlPaths) {
            const response = await request(path, { accept: "text/html" });
            assert.equal(response.status, 200, `expected ${path} to return HTTP 200`);
            assert.match(response.headers.get("content-type") || "", /^text\/html(?:;|$)/i);
        }

        // 3. Unauthenticated guest cannot mutate/read protected retail endpoints
        for (const [method, path, body] of [
            ["GET", "/retail/cart"],
            ["PUT", `/retail/cart/${fixedProduct.id}`, { quantity: 1 }],
            ["POST", "/retail/checkout", {}],
        ]) {
            const response = await api(path, { method, body });
            assert.equal(response.status, 401, `${method} ${path} should reject unauthenticated guests`);
        }

        // 4. BUYER cannot add CONTACT or out-of-stock products, CAN add/remove in-stock FIXED product
        const contactCartResponse = await api(`/retail/cart/${contactProduct.id}`, {
            method: "PUT",
            token: buyerToken,
            body: { quantity: 1 },
        });
        assert.ok(contactCartResponse.status === 400 || contactCartResponse.status === 409);

        const oosCartResponse = await api(`/retail/cart/${oosProduct.id}`, {
            method: "PUT",
            token: buyerToken,
            body: { quantity: 1 },
        });
        assert.equal(oosCartResponse.status, 409);

        const addFixedResponse = await api(`/retail/cart/${fixedProduct.id}`, {
            method: "PUT",
            token: buyerToken,
            body: { quantity: 2 },
        });
        assert.equal(addFixedResponse.status, 200);

        const clearCartResponse = await api(`/retail/cart/${fixedProduct.id}`, {
            method: "PUT",
            token: buyerToken,
            body: { quantity: 0 },
        });
        assert.equal(clearCartResponse.status, 200);
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});
