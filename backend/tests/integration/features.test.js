import assert from "node:assert/strict";
import test from "node:test";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { MemoryStore } from "express-rate-limit";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { quoteBudgetError, slugError, vietnamToday } from "../../../frontend/src/data/input-values.js";
import { biddingPagePath, newsArticlePath, quoteJournalPath, quotePagePath, referenceWorkshopPath, sitePaths } from "../../../frontend/src/site-paths.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { coveredLot, evidenceImage } from "../lot-fixtures.js";

function assertSecurityHeaders(headers) {
    assert.equal(headers.get("x-frame-options"), "DENY");
    assert.equal(headers.get("cross-origin-opener-policy"), "same-origin");
    assert.equal(headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.equal(headers.get("strict-transport-security"), null);
    assert.equal(headers.get("x-powered-by"), null);
}

function assertSensitive(headers) {
    const directives = (headers.get("cache-control") || "").toLowerCase().split(",").map(value => value.trim());
    assert.ok(directives.includes("no-store"));
    assert.ok(!directives.includes("public") && !directives.includes("immutable"));
}

test("security headers cover early exits and preserve public caching", async t => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once("listening", resolve));
    async function check(path, status, options) {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, options);
        await response.arrayBuffer();
        assert.equal(response.status, status, path);
        assertSecurityHeaders(response.headers);
        return response.headers;
    }
    const post = body => ({ method: "POST", headers: { "Content-Type": "application/json" }, body });
    for (const group of ["auth", "admin", "notifications", "traceability/private"]) {
        const path = "/api/" + group + "/?test=1";
        assertSensitive(await check(path, 400, post("{")));
        assertSensitive(await check(path, 413, post(JSON.stringify("a".repeat(65536)))));
        const preflight = await check(path, 204, {
            method: "OPTIONS",
            headers: { Origin: "http://127.0.0.1:5189", "Access-Control-Request-Method": "GET" },
        });
        assertSensitive(preflight);
        assert.equal(preflight.get("access-control-allow-origin"), "http://127.0.0.1:5189");
    }
    assertSensitive(await check("/api/auth/login", 400, post("{}")));
    assertSensitive(await check("/api/auth/missing", 404));
    for (const path of ["/api/admin/analytics", "/api/notifications/stream", "/api/traceability/private/qa/qr"]) {
        const expected = path.includes("traceability") ? 404 : 401;
        assertSensitive(await check(path, expected));
        assertSensitive(await check(path, expected, { method: "HEAD" }));
    }
    assert.equal((await check("/api/authors", 404)).has("cache-control"), false);
    assert.equal((await check("/api/categories", 200)).get("cache-control"), "public, max-age=60");
    const script = await check("/src/main.js", 200);
    assert.match(script.get("cache-control"), /must-revalidate/);
    assert.ok(script.get("etag"));
    await check("/src/main.js", 304, { headers: { "If-None-Match": script.get("etag"), "Cache-Control": "max-age=0" } });
    await check("/vendor/leaflet/leaflet.js", 200);
    await check("/dang-nhap", 200);
    await check("/missing-page-71", 404);
});

test("exhausted account quotas stop writes before validation, persistence and image processing", async t => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function session(email) {
        const response = await fetch(base + "/auth/login", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password: process.env.SEED_DEMO_PASSWORD }),
        });
        assert.equal(response.status, 200);
        const { data } = await response.json();
        return { Authorization: "Bearer " + data.accessToken };
    }
    const buyer = await session("buyer@nhaxa.example");
    const admin = await session("admin@nhaxa.example");
    const { artisan } = await prisma.product.findUniqueOrThrow({
        where: { slug: "hong-dat" }, select: { artisan: { select: { user: { select: { email: true } } } } },
    });
    const workshop = await session(artisan.user.email);
    const accounts = new Set();
    for (const headers of [buyer, admin, workshop]) {
        const profile = await fetch(base + "/auth/me", { headers });
        accounts.add((await profile.json()).data.id);
    }
    // Simulate a full window for the three fixture users only. IP counters stay real.
    const increment = MemoryStore.prototype.increment;
    t.mock.method(MemoryStore.prototype, "increment", async function (key) {
        if (!accounts.has(key)) return increment.call(this, key);
        return { totalHits: 100, resetTime: new Date(Date.now() + 30_000) };
    });
    const counts = () => Promise.all([prisma.retailOrder, prisma.quotationRequest, prisma.bid,
        prisma.orderAssignment, prisma.review, prisma.notification].map(model => model.count()));
    const before = await counts();
    const image = new FormData();
    image.append("images", new Blob(["fixture"], { type: "image/png" }), "fixture.png");
    const password = { currentPassword: process.env.SEED_DEMO_PASSWORD, newPassword: process.env.SEED_DEMO_PASSWORD };
    for (const [path, policy, identity, body, method = "POST"] of [
        ["/auth/password/change", "password", buyer, password],
        ["/media/images", "upload", buyer, image],
        ["/retail/checkout", "checkout", buyer],
        ["/wholesale/quotes", "quote", buyer],
        ["/wholesale/quotes/fixture/send", "wholesale", buyer],
        ["/wholesale/quotes/fixture/bids", "wholesale", workshop],
        ["/wholesale/quotes/fixture/assignments", "wholesale", admin],
        ["/wholesale/assignments/fixture", "wholesale", workshop, {}, "PATCH"],
        ["/reviews", "review", buyer],
    ]) {
        const response = await fetch(base + path, {
            method, headers: body === image ? identity : { ...identity, "Content-Type": "application/json" },
            body: body === image ? image : JSON.stringify(body ?? {}),
        });
        assert.equal(response.status, 429, path);
        assertSecurityHeaders(response.headers);
        assertSensitive(response.headers);
        const policies = response.headers.get("ratelimit-policy");
        assert.ok(policies.includes('"api"') && policies.includes('"' + policy + '"'));
        assert.ok(Number(response.headers.get("retry-after")) > 0);
        assert.equal((await response.json()).error.code, "RATE_LIMITED");
    }
    assert.deepEqual(await counts(), before);
    for (const path of ["/auth/me", "/retail/orders?page=1&limit=20", "/wholesale/quotes", "/reviews/products/hong-dat"]) {
        const response = await fetch(base + path, { headers: buyer });
        await response.arrayBuffer();
        assert.equal(response.status, 200, path);
        assert.equal(response.headers.get("ratelimit-policy").split(",").length, 1);
    }
});

async function checkPageRoutes(base) {
    const query = "?mua=1&xuong=ab%2fCd&xuong=xyz+123&empty=";
    const id = "4A156D5A-0556-4E52-9CB9-B3C1D7C96C12";
    for (const method of ["GET", "HEAD"]) {
        async function check(path, status, type = "text/html") {
            assert.equal(new URL(base + path).pathname, path.split("?")[0]);
            const response = await fetch(base + path, { method, redirect: "manual", headers: { Accept: "text/html" } });
            assert.equal(response.status, status, path);
            assert.equal(response.headers.get("content-type").split(";")[0], type, path);
            const body = await response.text();
            if (method === "HEAD") assert.equal(body, "", path);
            if (type === "text/html" && status === 404) {
                assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/, path);
                if (method === "GET") assert.match(body, /Không tìm thấy trang/, path);
            }
            if (method === "GET" && type === "application/json") {
                assert.equal(JSON.parse(body).error.code, status === 400 ? "INVALID_PATH" : "NOT_FOUND");
            }
            return response.headers;
        }
        for (const [variant, target, status = 308] of [
            ["/Danh-Muc", "/danh-muc"], ["/danh-muc/", "/danh-muc"], ["/Danh-Muc///", "/danh-muc"],
            ["/Mau-Lua/lua-hoa-sen-shd21/", "/mau-lua/lua-hoa-sen-shd21"],
            ["/TRACE/Product/Reference/lua-hoa-sen-shd21/", "/trace/product/reference/lua-hoa-sen-shd21"],
            ["/Trace/PRIVATE/Ab%43-1/", "/trace/private/Ab%43-1"],
            ["/DAT-SI/Yeu-Cau/" + id, "/dat-si/yeu-cau/" + id],
            ["/login.html", "/dang-nhap", 302],
        ]) {
            const suffix = status === 302 ? "?next=%2Fdanh-muc&x=1&x=2" : query;
            const headers = await check(variant + suffix, status);
            assert.equal(headers.get("location"), target + suffix);
            const final = await check(target + suffix, target.startsWith("/trace/private/") ? 404 : 200);
            if (target.startsWith("/trace/private/")) assert.match(final.get("cache-control"), /private, no-store/);
        }
        for (const path of ["/san-pham/khong-ton-tai", "/dat-si/yeu-cau/not-a-uuid", "/trace/private/!!!",
            "/danh-muc/thua", "/trace/product/reference/thua/phan", "/mau-lua/LUA-hoa-sen-shd21"]) {
            await check(path, 404);
        }
        for (const path of ["/san-pham/%E0%A4%A", "/tin-tuc/%ZZ", "/tin-tuc/%"]) {
            await check(path, 400, "application/json");
        }
        for (const path of ["/api/missing-81", "/src/missing.js", "/src/missing.css", "/public/missing.webp", "/public/missing.woff2"]) {
            await check(path, 404, "application/json");
        }
    }
    const post = await fetch(base + "/Danh-Muc/", { method: "POST", redirect: "manual" });
    assert.equal(post.status, 404);
}

test("artisan, production, administration, media and retail APIs", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(path, { method = "GET", body, token } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + "/api" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
        assertSecurityHeaders(response.headers);
        if (/^\/(auth|admin|notifications|traceability\/private)(?:[/?]|$)/.test(path)) assertSensitive(response.headers);
        return { status: response.status, headers: response.headers, json: response.status === 204 ? null : await response.json() };
    }
    const login = async (email, password = process.env.SEED_DEMO_PASSWORD) => {
        const result = await request("/auth/login", { method: "POST", body: { email, password } });
        assert.equal(result.status, 200);
        return result.json.data.accessToken;
    };
    let uploaded;
    const imageUrls = [];
    try {
        assert.equal(vietnamToday(new Date("2026-11-18T17:00:00Z")), "2026-11-19");
        await checkPageRoutes(base);
        const oldLogin = await fetch(base + "/login.html?returnTo=%2Fdanh-muc", { redirect: "manual" });
        assert.equal(oldLogin.status, 302);
        assert.equal(oldLogin.headers.get("location"), "/dang-nhap?returnTo=%2Fdanh-muc");
        assert.equal((await fetch(base + "/dang-nhap")).status, 200);
        const catalog = await fetch(base + "/danh-muc");
        assert.match(catalog.headers.get("content-security-policy"), /script-src 'self'/);
        assert.match(catalog.headers.get("content-security-policy"), /worker-src 'self' blob:/);
        assert.equal(catalog.headers.get("x-content-type-options"), "nosniff");
        const cssPath = base + "/src/styles/main.css";
        const encoded = await fetch(cssPath, { headers: { "Accept-Encoding": "br" } });
        const identity = await fetch(cssPath, { headers: { "Accept-Encoding": "identity" } });
        assert.equal(encoded.headers.get("content-encoding"), "br");
        assert.match(encoded.headers.get("vary"), /Accept-Encoding/i);
        assert.equal(identity.headers.get("content-encoding"), null);
        assert.equal(await encoded.text(), await identity.text());
        const cached = await fetch(cssPath, { cache: "force-cache", headers: {
            "Accept-Encoding": "br", "If-None-Match": encoded.headers.get("etag"),
        } });
        assert.equal(cached.status, 304);
        assert.match(cached.headers.get("vary"), /Accept-Encoding/i);
        assert.equal(cached.headers.get("content-encoding"), null);
        assert.equal(await cached.text(), "");
        const range = await fetch(cssPath, { headers: { Range: "bytes=0-99", "Accept-Encoding": "gzip" } });
        assert.equal(range.status, 206);
        assert.equal(range.headers.get("content-encoding"), null);
        assert.equal((await range.arrayBuffer()).byteLength, 100);
        const sample = await request("/artisans/reference/products/lua-hoa-sen-shd21");
        assert.equal(sample.json.data.workshopSlug, "nhaxasilk");
        assert.equal((await fetch(base + "/mau-lua/lua-hoa-sen-shd21")).status, 200);
        assert.equal((await fetch(base + "/mau-lua/mau-khong-ton-tai")).status, 404);
        const references = (await request("/artisans/reference")).json.data;
        for (const workshop of references) {
            assert.equal((await fetch(base + referenceWorkshopPath(workshop.slug))).status, 200);
            assert.ok(workshop.location.source);
        }
        assert.equal((await fetch(base + referenceWorkshopPath("khong-ton-tai"))).status, 404);
        assert.equal(references.find(workshop => workshop.slug === "son-thuy-silk").location.coordinatePrecision, "area");
        const admin = await login("admin@nhaxa.example");
        const product = await prisma.product.findUniqueOrThrow({ where: { slug: "hong-dat" }, include: { artisan: { include: { user: true } } } });
        const storefrontSample = await request("/products/by-slug/hong-dat?storefront=true");
        assert.equal(storefrontSample.status, 404);
        assert.equal((await request("/products/by-slug/hong-dat")).status, 200);
        const samplePage = await fetch(base + "/san-pham/hong-dat", { redirect: "manual" });
        assert.equal(samplePage.status, 302);
        assert.equal(samplePage.headers.get("location"), "/trace/product/hong-dat");
        assert.equal((await fetch(base + "/trace/product/hong-dat")).status, 200);
        for (const path of ["/trace/UNKNOWN-1", "/trace/product/khong-co", "/trace/product/reference/khong-co"]) {
            const missing = await fetch(base + path);
            assert.equal(missing.status, 404, path);
            assert.match(missing.headers.get("content-type"), /^text\/html/, path);
            assert.match(missing.headers.get("content-security-policy"), /frame-ancestors 'none'/, path);
            assert.match(await missing.text(), /<h1 class="page-title">Không tìm thấy trang<\/h1>/, path);
        }
        const artisan = await login(product.artisan.user.email);
        const buyer = await login("buyer@nhaxa.example");
        const buyerProfile = (await request("/auth/me", { token: buyer })).json.data;
        assert.equal(buyerProfile.username, "buyer");
        const invalidUsername = await request("/auth/me", { method: "PATCH", token: buyer, body: { username: ".invalid" } });
        assert.equal(invalidUsername.status, 400);
        assert.equal(invalidUsername.json.error.fields[0].name, "username");
        const username = { username: "Buyer.Feature" };
        const profileWithUsername = await request("/auth/me", { method: "PATCH", token: buyer, body: username });
        assert.equal(profileWithUsername.status, 200);
        assert.equal(profileWithUsername.json.data.username, "buyer.feature");
        const dupUsername = await request("/auth/me", { method: "PATCH", token: artisan, body: username });
        assert.equal(dupUsername.status, 409);
        assert.equal(dupUsername.json.error.code, "USERNAME_TAKEN");
        assert.equal(dupUsername.json.error.fields[0].name, "username");
        const usernameLogin = await request("/auth/login", { method: "POST", body: {
            identifier: "BUYER.FEATURE", password: process.env.SEED_DEMO_PASSWORD,
        } });
        assert.equal(usernameLogin.status, 200);
        const signedInAs = await request("/auth/me", { token: usernameLogin.json.data.accessToken });
        assert.equal(signedInAs.json.data.id, buyerProfile.id);
        assert.equal((await request("/auth/me", { method: "PATCH", token: buyer, body: { username: "buyer" } })).json.data.username, "buyer");
        const invalidQuote = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: " ", specifications: "Tơ", targetQuantity: 5, deadline: "2099-01-01" } });
        assert.equal(invalidQuote.status, 400);
        assert.equal(invalidQuote.json.error.fields[0].name, "title");
        const pastQuote = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: "Đặt lụa", specifications: "Tơ", targetQuantity: 5, deadline: "2000-01-01" } });
        assert.equal(pastQuote.status, 400);
        assert.equal(pastQuote.json.error.fields[0].name, "deadline");
        for (const maxBudget of [0, "0", -1, "1e3", "1.001", "1000000000000"]) {
            const quote = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: "Đặt lụa", specifications: "Tơ", targetQuantity: 5, deadline: "2099-01-01", maxBudget } });
            assert.equal(quote.status, 400);
            assert.deepEqual(quote.json.error.fields, [{ name: "maxBudget", message: quoteBudgetError }]);
        }
        const badProfilePhone = await request("/auth/me", { method: "PATCH", token: buyer, body: { phone: "abc" } });
        assert.equal(badProfilePhone.status, 400);
        assert.equal(badProfilePhone.json.error.fields[0].name, "phone");
        const validProfilePhone = await request("/auth/me", { method: "PATCH", token: buyer, body: { phone: "0901234567" } });
        assert.equal(validProfilePhone.json.data.phone, "0901234567");
        const shortAddress = await request("/retail/checkout", { method: "POST", token: buyer, body: { recipientName: "Test", shippingAddress: "x", recipientPhone: "0901234567" } });
        assert.equal(shortAddress.status, 400);
        assert.equal(shortAddress.json.error.fields[0].name, "shippingAddress");
        const sevenChars = await request("/retail/checkout", { method: "POST", token: buyer, body: { recipientName: "Test", shippingAddress: " 12 Lê L ", recipientPhone: "0901234567" } });
        assert.equal(sevenChars.status, 400);
        assert.equal(sevenChars.json.error.fields[0].name, "shippingAddress");
        const eightChars = await request("/retail/checkout", { method: "POST", token: buyer, body: { recipientName: "Test", shippingAddress: "12 Lê Lợ", recipientPhone: "0901234567" } });
        assert.notEqual(eightChars.json.error.fields?.[0]?.name, "shippingAddress");
        const invalidPhone = await request("/retail/checkout", { method: "POST", token: buyer, body: { recipientName: "Test", shippingAddress: "12 Test Street", recipientPhone: "abc" } });
        assert.equal(invalidPhone.status, 400);
        assert.equal(invalidPhone.json.error.fields[0].name, "recipientPhone");
        const me = await request("/artisans/me", { token: artisan });
        assert.equal(me.status, 200);
        assert.equal((await request("/artisans/me", { method: "PATCH", token: artisan, body: { expectedVersion: (await request("/artisans/me", { token: artisan })).json.data?.reviewVersion ?? 0, familyHistory: "Lịch sử kiểm thử" } })).status, 200);
        assert.equal((await request("/artisans/me", { method: "PATCH", token: buyer, body: { expectedVersion: (await request("/artisans/me", { token: buyer })).json.data?.reviewVersion ?? 0, familyHistory: "Sai quyền" } })).status, 403);
        const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer();
        const form = new FormData(); form.append("images", new Blob([image], { type: "image/png" }), "test.png");
        const upload = await fetch(base + "/api/media/images", { method: "POST", headers: { Authorization: `Bearer ${artisan}` }, body: form });
        assert.equal(upload.status, 201);
        uploaded = (await upload.json()).data.urls[0];
        assert.match(uploaded, /^\/uploads\/[a-f0-9-]+\.webp$/);
        assert.equal((await fetch(base + uploaded)).status, 200);
        const malformed = await fetch(base + "/api/media/images", { method: "POST", headers: { Authorization: `Bearer ${artisan}`, "Content-Type": "multipart/form-data" }, body: "invalid multipart" });
        assert.equal(malformed.status, 400);
        const invalidForm = new FormData(); invalidForm.append("images", new Blob(["not-an-image"], { type: "image/png" }), "fake.png");
        assert.equal((await fetch(base + "/api/media/images", { method: "POST", headers: { Authorization: `Bearer ${artisan}` }, body: invalidForm })).status, 400);
        const certificate = await request("/artisans/me/certificates", { method: "POST", token: artisan, body: { title: "Certificate", issuingAuthority: "Test", issuedYear: 2020, certificateImageUrl: uploaded } });
        assert.equal(certificate.status, 201);
        const persistedCertificates = (await request("/artisans/me", { token: artisan })).json.data.certificates;
        assert.ok(persistedCertificates.some(item => item.id === certificate.json.data.id && item.title === "Certificate" && item.certificateImageUrl === uploaded));
        assert.equal((await request(`/artisans/me/certificates/${certificate.json.data.id}`, { method: "DELETE", token: artisan })).status, 204);
        assert.equal((await request("/artisans/me", { token: artisan })).json.data.certificates.some(item => item.id === certificate.json.data.id), false);
        const newArtisan = await request("/admin/artisans", { method: "POST", token: admin, body: { email: "feature-artisan@example.test", username: "feature_artisan", password: "Strong-test-password", fullName: "New Artisan", workshopName: "New Workshop", address: "Test", latitude: 20, longitude: 106 } });
        assert.equal(newArtisan.status, 201);
        assert.equal(newArtisan.json.data.username, "feature_artisan");
        const otherLogin = await request("/auth/login", { method: "POST", body: { identifier: "FEATURE_ARTISAN", password: "Strong-test-password" } });
        assert.equal(otherLogin.status, 200);
        const other = otherLogin.json.data.accessToken;
        const workshopId = newArtisan.json.data.artisanProfile.id;
        const proofPath = "/admin/artisans/" + workshopId;
        assert.equal(newArtisan.json.data.artisanProfile.isOpenForVisitors, false);
        assert.equal((await request("/artisans/" + workshopId)).status, 404);
        assert.equal((await request(proofPath)).status, 401);
        assert.equal((await request(proofPath, { token: other })).status, 403);
        for (let index = 0; index < 5; index++) {
            const imageForm = new FormData();
            imageForm.append("images", new Blob([image], { type: "image/png" }), `profile-${index}.png`);
            const imageUpload = await fetch(base + "/api/media/images", {
                method: "POST",
                headers: { Authorization: `Bearer ${other}` },
                body: imageForm,
            });
            assert.equal(imageUpload.status, 201);
            imageUrls.push((await imageUpload.json()).data.urls[0]);
        }
        const profileUpdate = await request("/artisans/me", { method: "PATCH", token: other, body: { expectedVersion: (await request("/artisans/me", { token: other })).json.data?.reviewVersion ?? 0,
            artisanTitle: "Nghệ nhân kiểm thử",
            experienceYears: 10,
            familyHistory: "Workshop history",
            coverImageUrl: imageUrls[0],
            galleryImages: imageUrls.slice(1, 5),
            openingHours: "08:00–17:00",
            isOpenForVisitors: true,
        } });
        assert.equal(profileUpdate.status, 200);
        assert.equal(profileUpdate.json.data.familyHistory, "Workshop history");
        assert.equal(profileUpdate.json.data.coverImageUrl, imageUrls[0]);
        assert.deepEqual(profileUpdate.json.data.galleryImages, imageUrls.slice(1, 5));
        assert.equal(profileUpdate.json.data.galleryImages.length, 4);
        const persistedProfile = (await request("/artisans/me", { token: other })).json.data;
        assert.equal(persistedProfile.coverImageUrl, imageUrls[0]);
        assert.deepEqual(persistedProfile.galleryImages, imageUrls.slice(1, 5));
        assert.equal(persistedProfile.isOpenForVisitors, true);
        assert.equal(persistedProfile.openingHours, "08:00–17:00");
        const tooManyGalleryImages = await request("/artisans/me", {
            method: "PATCH",
            token: other,
            body: { galleryImages: [...imageUrls.slice(1, 5), uploaded] },
        });
        assert.equal(tooManyGalleryImages.status, 400);
        assert.equal((await request("/artisans/me/certificates", { method: "POST", token: other, body: {
            title: "Pending workshop certificate", issuedYear: 2025, issuingAuthority: "Test", certificateImageUrl: uploaded,
        } })).status, 201);
        const proof = await request(proofPath, { token: admin });
        assert.equal(proof.status, 200);
        assert.match(proof.headers.get("cache-control"), /no-store/);
        assert.equal(proof.json.data.verificationStatus, "PENDING");
        assert.equal(proof.json.data.familyHistory, "Workshop history");
        assert.equal(proof.json.data.coverImageUrl, imageUrls[0]);
        assert.deepEqual(proof.json.data.galleryImages, imageUrls.slice(1, 5));
        assert.equal(proof.json.data.certificates[0].title, "Pending workshop certificate");
        assert.equal(proof.json.data.user.username, "feature_artisan");
        assert.equal(proof.json.data.user.passwordHash, undefined);
        const suspensionPath = `/admin/artisans/${workshopId}/suspension`;
        const suspension = (isSuspended, token = admin) => request(suspensionPath, { method: "PATCH", token, body: { isSuspended } });
        assert.equal((await suspension(true)).status, 409);
        const newProduct = { name: "Test silk", slug: "feature-test-silk", pricingMode: "FIXED", price: "20.00", saleUnit: "PIECE", stockQuantity: 5, mediaUrls: [uploaded] };
        assert.equal((await request("/products", { method: "POST", token: other, body: newProduct })).status, 403);
        assert.equal((await request("/wholesale/open-quotes", { token: other })).status, 403);
        const adminWorkshopPath = `/admin/artisans/${newArtisan.json.data.artisanProfile.id}`;
        const decideWorkshop = body => request(adminWorkshopPath + "/verification", { method: "PATCH", token: admin, body });
        const currentProof = async () => (await request(adminWorkshopPath, { token: admin })).json.data;
        const approvalNotes = { basis: "Checked the test workshop", exceptionReason: "Test coordinates are outside the village" };
        assert.equal((await request("/artisans/me", { method: "PATCH", token: other, body: { expectedVersion: (await request("/artisans/me", { token: other })).json.data?.reviewVersion ?? 0, artisanTitle: "Nghệ nhân" } })).status, 200);
        assert.equal((await decideWorkshop({ status: "APPROVED", expectedVersion: proof.json.data.reviewVersion, ...approvalNotes })).json.error.code, "STALE_WORKSHOP_REVIEW");
        assert.equal((await decideWorkshop({ status: "REJECTED", expectedVersion: (await currentProof()).reviewVersion, reason: "Bổ sung chứng từ" })).status, 204);
        assert.ok((await request("/admin/artisans?status=REJECTED", { token: admin })).json.data.some(row => row.id === newArtisan.json.data.artisanProfile.id && row.rejectionReason === "Bổ sung chứng từ"));
        assert.equal((await request("/artisans/me/resubmit", { method: "POST", token: other })).json.data.verificationStatus, "PENDING");
        assert.equal((await decideWorkshop({ status: "APPROVED", expectedVersion: (await currentProof()).reviewVersion, ...approvalNotes })).status, 204);
        const publicWorkshopPath = `/artisans/${newArtisan.json.data.artisanProfile.id}`;
        const original = (await request(publicWorkshopPath)).json.data;
        assert.equal((await request("/artisans/me", { method: "PATCH", token: other, body: { expectedVersion: (await request("/artisans/me", { token: other })).json.data?.reviewVersion ?? 0, address: "New verified address" } })).status, 200);
        assert.equal((await request(publicWorkshopPath)).json.data.address, original.address);
        assert.ok((await request("/admin/artisans?status=IDENTITY_REVIEW", { token: admin })).json.data.some(row => row.id === original.id));
        const newProof = await currentProof();
        assert.equal(newProof.pendingIdentity.address, "New verified address");
        assert.equal((await decideWorkshop({ status: "APPROVED", expectedVersion: newProof.reviewVersion, ...approvalNotes })).status, 204);
        assert.equal((await request(publicWorkshopPath)).json.data.address, "New verified address");
        const openWorkshopList = await request("/artisans?storefront=true");
        assert.equal(openWorkshopList.status, 200);
        const openWorkshop = openWorkshopList.json.data.find(workshop => workshop.id === workshopId);
        assert.ok(openWorkshop);
        assert.equal(openWorkshop.isOpenForVisitors, true);
        assert.equal(openWorkshop.openingHours, "08:00–17:00");
        assert.equal((await request("/artisans/me", { method: "PATCH", token: other, body: { expectedVersion: (await request("/artisans/me", { token: other })).json.data?.reviewVersion ?? 0, isOpenForVisitors: false } })).status, 200);
        const closedWorkshopList = await request("/artisans?storefront=true");
        assert.equal(closedWorkshopList.status, 200);
        const closedWorkshop = closedWorkshopList.json.data.find(workshop => workshop.id === workshopId);
        assert.ok(closedWorkshop);
        assert.equal(closedWorkshop.isOpenForVisitors, false);
        assert.equal(closedWorkshop.openingHours, "08:00–17:00");
        const direct = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: "Gửi riêng", specifications: "Test", targetQuantity: 1, deadline: "2099-01-01", targetArtisanId: newArtisan.json.data.artisanProfile.id, maxBudget: "2500000.25" } });
        assert.equal(direct.status, 201);
        assert.equal(direct.json.data.maxBudget, "2500000.25");
        await assert.rejects(prisma.artisanProfile.delete({ where: { id: newArtisan.json.data.artisanProfile.id } }), /quotation_requests_target_artisan_id_fkey/);
        const routedQuote = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: "Gửi nhóm", specifications: "Test", targetQuantity: 5, deadline: "2099-01-01" } });
        assert.equal(routedQuote.status, 201);
        assert.equal(routedQuote.json.data.maxBudget, null);
        assert.equal(routedQuote.json.data.preferredWeaveType, null);
        const quoteId = routedQuote.json.data.id;
        const firstPage = await request("/wholesale/quotes?page=1&limit=1", { token: buyer });
        const secondPage = await request("/wholesale/quotes?page=2&limit=1", { token: buyer });
        assert.deepEqual(firstPage.json.pagination, { page: 1, limit: 1, hasNext: true });
        assert.equal(firstPage.json.data[0].id, quoteId);
        assert.equal(secondPage.json.data[0].id, direct.json.data.id);
        assert.equal(secondPage.json.pagination.hasNext, false);
        const webQuote = await fetch(base + quotePagePath(quoteId));
        assert.equal(webQuote.status, 200);
        assert.ok(!(await webQuote.text()).includes(routedQuote.json.data.title));
        assert.equal((await fetch(base + quotePagePath("invalid"))).status, 404);
        assert.equal((await fetch(base + sitePaths.workshop)).status, 200);
        assert.equal((await fetch(base + biddingPagePath(quoteId))).status, 200);
        assert.equal((await fetch(base + biddingPagePath("invalid"))).status, 404);
        const otherBuyer = { email: "quote-viewer@example.test", username: "quote_viewer", fullName: "Other buyer", password: process.env.SEED_DEMO_PASSWORD };
        assert.equal((await request("/auth/register", { method: "POST", body: otherBuyer })).status, 201);
        const viewerLogin = await request("/auth/login", { method: "POST", body: { username: "QUOTE_VIEWER", password: otherBuyer.password } });
        assert.equal(viewerLogin.status, 200);
        const viewer = viewerLogin.json.data.accessToken;
        const privateQuote = "/wholesale/quotes/" + quoteId;
        assert.equal((await request(privateQuote)).status, 401);
        assert.equal((await request(privateQuote, { token: other })).status, 403);
        assert.equal((await request(privateQuote, { token: viewer })).status, 404);
        const ownedQuote = await request(privateQuote, { token: buyer });
        assert.equal(ownedQuote.status, 200);
        assert.equal(ownedQuote.json.data.id, quoteId);
        assert.match(ownedQuote.headers.get("cache-control"), /no-store/);
        const allAdminQuotes = "/wholesale/admin/quotes?status=ALL";
        const dispatch = () => request(privateQuote + "/dispatch", { method: "POST", token: admin, body: { artisanIds: [workshopId] } });
        const handoff = (token) => request(privateQuote + "/request-dispatch", { method: "POST", token });
        assert.ok(!(await request(allAdminQuotes, { token: admin })).json.data.some(item => item.id === quoteId || item.id === direct.json.data.id));
        assert.deepEqual((await request("/wholesale/admin/quotes?status=DRAFT", { token: admin })).json.data, []);
        assert.equal((await dispatch()).status, 409);
        assert.equal((await handoff(admin)).status, 403);
        assert.equal((await handoff(viewer)).status, 409);
        assert.equal((await handoff(buyer)).json.data.status, "PENDING_DISPATCH");
        assert.equal((await handoff(buyer)).status, 409);
        assert.equal((await request(privateQuote + "/send", { method: "POST", body: { expectedVersion: 0 }, token: buyer })).status, 409);
        assert.ok((await request("/wholesale/admin/quotes?status=PENDING_DISPATCH", { token: admin })).json.data.some(item => item.id === quoteId));
        assert.equal((await request("/wholesale/open-quotes/" + quoteId, { token: other })).status, 404);
        assert.equal((await dispatch()).status, 200);
        const othersOpen = await request("/wholesale/open-quotes", { token: artisan });
        assert.equal(othersOpen.json.data.some((item) => item.id === routedQuote.json.data.id), false);
        const invitedOpen = await request("/wholesale/open-quotes", { token: other });
        assert.equal(invitedOpen.json.data.some((item) => item.id === routedQuote.json.data.id), true);
        const invitedDetail = "/wholesale/open-quotes/" + quoteId;
        assert.equal((await request(invitedDetail)).status, 401);
        assert.equal((await request(invitedDetail, { token: buyer })).status, 403);
        assert.equal((await request(invitedDetail, { token: admin })).status, 403);
        assert.equal((await request(invitedDetail, { token: artisan })).status, 404);
        assert.deepEqual((await request(invitedDetail, { token: other })).json.data.bids, []);
        assert.ok((await request("/notifications", { token: other })).json.data.some(item => item.type === "QUOTE_REQUEST" && item.linkUrl === biddingPagePath(quoteId)));
        assert.equal((await request(`/wholesale/quotes/${routedQuote.json.data.id}/bids`, { method: "POST", token: artisan, body: { proposedPrice: 100, proposedCompletionDays: 2, maxQuantity: 5, earliestStartDate: vietnamToday() } })).status, 409);
        assert.equal((await request(`/wholesale/quotes/${routedQuote.json.data.id}/bids`, { method: "POST", token: other, body: { proposedPrice: 100, proposedCompletionDays: 2, maxQuantity: 5, earliestStartDate: vietnamToday() } })).status, 201);
        const notifications = await request("/notifications", { token: buyer });
        assert.ok(notifications.json.data.some(item => item.type === "BID_RECEIVED" && item.linkUrl === quotePagePath(quoteId)));
        const revise = async (path, token, body) => request(path + "/bids", { method: "PATCH", token, body });
        const originalOffer = (await request(invitedDetail, { token: other })).json.data.bids[0];
        const renewed = await revise(privateQuote, other, { proposedPrice: "123.25", proposedCompletionDays: 3, maxQuantity: 1, earliestStartDate: vietnamToday(), expectedRevision: originalOffer.revision });
        assert.equal(renewed.status, 200);
        assert.equal((await request(privateQuote + "/accept", { method: "POST", token: buyer, body: { bidIds: [originalOffer.id], bidVersions: { [originalOffer.id]: originalOffer.revision } } })).json.error.code, "BID_STATE_CHANGED");
        const withdrawn = await request(privateQuote + "/bids/withdraw", { method: "POST", token: other, body: { expectedRevision: renewed.json.data.revision } });
        assert.equal(withdrawn.json.data.status, "WITHDRAWN");
        assert.equal((await request(privateQuote, { token: buyer })).json.data.status, "SENT_TO_ARTISANS");
        assert.equal((await request(privateQuote + "/bids", { method: "POST", token: other, body: { proposedPrice: 150, proposedCompletionDays: 3, maxQuantity: 1, earliestStartDate: vietnamToday() } })).status, 201);
        await prisma.quotationRequest.update({ where: { id: quoteId }, data: { deadline: new Date("2020-01-01") } });
        assert.equal((await request(privateQuote + "/accept", { method: "POST", token: buyer, body: { bidIds: [originalOffer.id] } })).json.error.code, "QUOTE_EXPIRED");
        const lateHandoff = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: "Hết hạn khi chờ điều phối", specifications: "Test", targetQuantity: 1, deadline: "2099-01-01", artisanIds: [] } });
        const lateId = lateHandoff.json.data.id;
        const latePath = `/wholesale/quotes/${lateId}`;
        assert.equal((await request(latePath + "/request-dispatch", { method: "POST", token: buyer })).status, 200);
        assert.equal((await request(latePath + "/close-dispatch", { method: "POST", token: admin })).status, 409);
        await prisma.quotationRequest.update({ where: { id: lateId }, data: { deadline: new Date("2020-01-01") } });
        assert.equal((await request(latePath + "/dispatch", { method: "POST", token: admin, body: { artisanIds: [workshopId] } })).json.error.code, "QUOTE_EXPIRED");
        assert.equal((await request(latePath + "/close-dispatch", { method: "POST", token: admin })).json.data.status, "CANCELLED");
        const publicQuote = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: "Chào giá mở", specifications: "Lụa satin", targetQuantity: 10, deadline: "2099-01-01" } });
        const publicId = publicQuote.json.data.id;
        const bidPath = `/wholesale/quotes/${publicId}`;
        const detailsPath = `/wholesale/open-quotes/${publicId}`;
        assert.equal((await request(detailsPath, { token: artisan })).status, 404);
        assert.equal((await request(bidPath + "/send", { method: "POST", body: { expectedVersion: 0 }, token: buyer })).status, 200);
        const offer = { method: "POST", token: artisan, body: { proposedPrice: 500, proposedCompletionDays: 4, maxQuantity: 10, earliestStartDate: vietnamToday() } };
        const firstBid = await request(bidPath + "/bids", offer);
        assert.equal(firstBid.status, 201);
        assert.equal((await request(bidPath + "/bids", offer)).status, 409);
        const secondBid = await request(bidPath + "/bids", { ...offer, token: other, body: { ...offer.body, proposedPrice: 600 } });
        assert.equal(secondBid.status, 201);
        const myOffer = await request(detailsPath, { token: artisan });
        assert.deepEqual(myOffer.json.data.bids.map(item => item.id), [firstBid.json.data.id]);
        assert.equal(myOffer.json.data.buyerId, undefined);
        assert.equal((await request(bidPath + "/accept", { method: "POST", token: buyer, body: { bidIds: [firstBid.json.data.id] } })).status, 200);
        assert.equal((await request(detailsPath, { token: artisan })).json.data.bids[0].status, "ACCEPTED");
        assert.equal((await request(detailsPath, { token: other })).json.data.bids[0].status, "REJECTED");
        assert.ok((await request("/wholesale/open-quotes?view=mine", { token: other })).json.data.some(item => item.id === publicId));
        assert.ok(!(await request("/wholesale/open-quotes", { token: artisan })).json.data.some(item => item.id === publicId));
        const created = await request("/products", { method: "POST", token: other, body: newProduct });
        const productTrace = base + "/trace/product/" + newProduct.slug;
        const productQr = base + "/api/traceability/product-guide/" + newProduct.slug + "/qr";
        const traceWithoutBatch = await fetch(productTrace);
        assert.equal(traceWithoutBatch.status, 200);
        assert.doesNotMatch(await traceWithoutBatch.text(), /product-batches-title|Nhật ký lô sản xuất/);
        const qr = await fetch(productQr);
        assert.equal(qr.status, 200);
        assert.equal(qr.headers.get("content-type"), "image/png");
        assert.equal(created.status, 201);
        assert.equal((await request("/products/by-slug/feature-test-silk?storefront=true")).status, 200);
        assert.equal((await fetch(base + "/san-pham/feature-test-silk")).status, 200);
        const replacement = { ...newProduct, expectedStockQuantity: 5, expectedRevision: created.json.data.revision };
        assert.equal((await request(`/products/${created.json.data.id}`, { method: "PUT", token: artisan, body: replacement })).status, 404);
        assert.equal((await request(`/products/${created.json.data.id}`, { method: "PUT", token: other, body: replacement })).status, 200);
        assert.equal((await request(`/products/${created.json.data.id}`, { method: "PUT", token: other, body: replacement })).json.error.code, "STALE_PRODUCT");
        assert.equal((await request("/products", { method: "POST", token: other, body: { ...newProduct, slug: "mine" } })).status, 400);
        assert.equal((await request("/products/by-slug/feature-test-silk")).json.data.stockQuantity, 5);
        assert.ok((await request("/products?q=New%20Workshop")).json.data.some((item) => item.id === created.json.data.id));
        assert.equal((await request("/products?artisanId=" + newArtisan.json.data.artisanProfile.id + "&q=%25")).json.data.length, 0);
        assert.equal((await request("/traceability/batches", { method: "POST", token: other, body: { productId: created.json.data.id, batchCode: "MINE", totalQuantity: 5 } })).status, 400);
        const batch = await request("/traceability/batches", { method: "POST", token: other, body: { productId: created.json.data.id, batchCode: "FEATURE-001", totalQuantity: 5 } });
        assert.equal(batch.status, 201);
        const productBatches = "/traceability/mine?productId=" + created.json.data.id;
        assert.equal((await request(productBatches, { token: other })).json.data[0]._count.logs, 0);
        assert.deepEqual((await request(productBatches, { token: artisan })).json.data, []);
        assert.equal((await request(`/traceability/batches/${batch.json.data.id}/complete`, { method: "POST", token: other })).status, 409);
        const stages = ["UOM_TO", "MAC_CUI", "DET_LUA", "NHUOM_MAU", "CAN_LANG"];
        for (const stage of stages) {
            const log = await request(`/traceability/batches/${batch.json.data.id}/logs`, { method: "POST", token: other, body: { stage, stageTitle: stage, description: "Example", ...(stage === "CAN_LANG" && { evidenceImageUrls: [await evidenceImage(batch.json.data.id)] }) } });
            assert.equal(log.status, 201);
            if (stage === "UOM_TO") {
                const change = { expectedRevision: 0, stageTitle: stage, description: "A < B & C", evidenceImageUrls: [] };
                assert.equal((await request(`/traceability/batches/${batch.json.data.id}/logs/${log.json.data.id}`, { method: "PUT", token: other, body: { ...change, evidenceImageUrls: [uploaded] } })).status, 400);
                assert.equal((await request(`/traceability/batches/${batch.json.data.id}/logs/${log.json.data.id}`, { method: "PUT", token: artisan, body: change })).status, 404);
                assert.equal((await request(`/traceability/batches/${batch.json.data.id}/logs/${log.json.data.id}`, { method: "PUT", token: other, body: change })).status, 200);
            }
        }
        assert.equal((await request(`/traceability/batches/${batch.json.data.id}/complete`, { method: "POST", token: other })).status, 200);
        assert.equal((await request("/traceability/FEATURE-001")).status, 404);
        assert.equal((await request("/traceability/by-code/FEATURE-001")).status, 404);
        assert.equal((await fetch(base + "/api/traceability/FEATURE-001/qr")).status, 404);
        assert.equal((await fetch(base + "/trace/FEATURE-001")).status, 404);
        const workshopLog = await request("/traceability/private/FEATURE-001/timeline", { token: other });
        assert.equal(workshopLog.json.data.logs.length, 5);
        assert.equal(workshopLog.json.data.logs[0].description, "A < B & C");
        assert.match(await (await fetch(productTrace)).text(), /FEATURE-001/);
        const stagesForProduct = ["Cắt vải", "May viền"];
        const matrixStages = ["Sợi", "Nhuộm", "Dệt", "Cắt", "May", "Hoàn thiện"];
        for (const [slug, pricingMode, price, photoCount] of [
            ["matrix-fixed", "FIXED", "125", 4],
            ["matrix-contact", "CONTACT", null, 3],
        ]) {
            const matrixProduct = await request("/products", {
                method: "POST",
                token: other,
                body: {
                    ...newProduct,
                    slug,
                    productionSteps: matrixStages,
                    mediaUrls: imageUrls.slice(0, photoCount),
                    pricingMode,
                    price,
                    isUniquePiece: true,
                    stockQuantity: 1,
                    isPublished: true,
                },
            });
            assert.equal(matrixProduct.status, 201);
            const visible = await request(`/products/by-slug/${slug}?storefront=true`);
            assert.equal(visible.status, 200);
            assert.deepEqual(visible.json.data.productionSteps, matrixStages);
            assert.deepEqual(visible.json.data.mediaUrls, imageUrls.slice(0, photoCount));
            assert.equal(visible.json.data.isUniquePiece, true);
            assert.equal(visible.json.data.pricingMode, pricingMode);
            assert.equal(visible.json.data.price, price);
            assert.equal((await request(`/products/${matrixProduct.json.data.id}`, { method: "DELETE", token: other })).status, 204);
            assert.equal((await request(`/products/by-slug/${slug}`)).status, 404);
        }
        let revision = replacement.expectedRevision + 1;
        const editProduct = async body => {
            const result = await request("/products/" + created.json.data.id, { method: "PUT", token: other, body: { ...replacement, expectedRevision: revision, ...body } });
            if (result.status === 200) revision = result.json.data.revision;
            return result;
        };
        assert.equal((await editProduct({ slug: "feature-test-silk-renamed" })).status, 200);
        assert.equal((await fetch(productTrace)).status, 200);
        assert.match(await (await fetch(productTrace)).text(), /FEATURE-001/);
        assert.equal((await fetch(productQr)).status, 200);
        assert.equal((await request("/products", { method: "POST", token: artisan, body: newProduct })).status, 409);
        assert.equal((await editProduct({ productionSteps: ["May viền", "  MAY   VIỀN  "] })).status, 400);
        assert.equal((await editProduct({ productionSteps: stagesForProduct })).status, 200);
        const newBatch = await request("/traceability/batches", { method: "POST", token: other, body: {
            productId: created.json.data.id, batchCode: "FEATURE-CUSTOM", totalQuantity: 2, startedAt: "2025-11-01",
        } });
        assert.equal(newBatch.status, 201);
        assert.deepEqual(newBatch.json.data.productionSteps, stagesForProduct);
        assert.equal((await editProduct({ productionSteps: ["Chuẩn bị", "May", "Đóng gói"] })).status, 200);
        const customPath = "/traceability/batches/" + newBatch.json.data.id;
        const recordStep = (stepOrder, stageTitle, loggedOn = "2025-11-21", evidenceImageUrls) => request(customPath + "/logs", { method: "POST", token: other, body: {
            stepOrder, stageTitle, description: "Ghi chú", loggedOn, evidenceImageUrls,
        } });
        assert.equal((await recordStep(2, "May viền")).status, 409);
        const initial = await Promise.all([recordStep(1, "Cắt vải"), recordStep(1, "Cắt vải")]);
        assert.deepEqual(initial.map(result => result.status).sort(), [201, 409]);
        const firstLog = initial.find(result => result.status === 201).json.data;
        const editLog = (token, loggedOn, expectedRevision = 0) => request(customPath + "/logs/" + firstLog.id, { method: "PUT", token, body: {
            stageTitle: "Cắt theo rập", description: "Đã kiểm tra kích thước", loggedOn, expectedRevision, evidenceImageUrls: [],
        } });
        assert.equal((await editLog(artisan, "2025-11-20")).status, 404);
        assert.equal((await editLog(other, "2099-11-20")).status, 400);
        assert.equal((await editLog(other, "2025-11-20")).status, 200);
        assert.equal((await editLog(other, "2025-11-20")).json.error.code, "LOG_CHANGED");
        assert.equal((await request(customPath + "/complete", { method: "POST", token: other })).status, 409);
        assert.equal((await recordStep(2, "May viền", "2025-11-19")).json.error.code, "LOG_DATE_ORDER");
        assert.equal((await recordStep(2, "May viền", "2025-11-21", [await evidenceImage(newBatch.json.data.id)])).status, 201);
        assert.equal((await editLog(other, "2025-11-22", 1)).json.error.code, "LOG_DATE_ORDER");
        assert.equal((await request(customPath + "/complete", { method: "POST", token: other })).status, 200);
        assert.equal((await editLog(other, "2025-11-20")).status, 404);
        const timeline = (await request("/traceability/private/FEATURE-CUSTOM/timeline", { token: other })).json.data;
        assert.deepEqual(timeline.productionSteps, stagesForProduct);
        assert.deepEqual(timeline.logs.map(log => log.stageTitle), ["Cắt theo rập", "May viền"]);
        assert.equal(vietnamToday(new Date(timeline.logs[0].loggedAt)), "2025-11-20");
        assert.deepEqual(timeline.logs[0].evidenceImageUrls, []);
        // Later wholesale checks exercise the original five-step API.
        assert.equal((await editProduct({ productionSteps: ["Ươm tơ", "Mắc cửi", "Dệt lụa", "Nhuộm màu", "Cán láng"] })).status, 200);
        const outsider = await login("nep-van@nhaxa.example");
        const selectedOffer = { ...offer, body: { ...offer.body, maxQuantity: 4 } };
        const selectedQuote = await request("/wholesale/quotes", {
            method: "POST", token: buyer,
            body: { title: "Lụa theo mẫu", specifications: "Màu xanh\nThêu logo", targetQuantity: 4, deadline: "2099-01-01", artisanIds: [product.artisanId, workshopId] },
        });
        assert.equal(selectedQuote.status, 201);
        const selectedId = selectedQuote.json.data.id;
        const selectedPath = "/wholesale/quotes/" + selectedId;
        const journalPath = selectedPath + "/journal";
        assert.equal((await request(journalPath, { token: buyer })).status, 404);
        assert.equal((await request(selectedPath + "/send", { method: "POST", body: { expectedVersion: 0 }, token: buyer })).json.data.status, "SENT_TO_ARTISANS");
        const invitePath = "/wholesale/open-quotes/" + selectedId;
        for (const token of [artisan, other]) assert.equal((await request(invitePath, { token })).status, 200);
        assert.equal((await request(invitePath, { token: outsider })).status, 404);
        assert.equal((await request(selectedPath + "/bids", { ...selectedOffer, token: outsider })).status, 409);
        const selectedBids = [];
        for (const token of [artisan, other]) {
            const bid = await request(selectedPath + "/bids", { ...selectedOffer, token });
            assert.equal(bid.status, 201);
            selectedBids.push(bid.json.data.id);
        }
        const accept = (quantity) => request(selectedPath + "/accept", {
            method: "POST", token: buyer,
            body: { bidIds: selectedBids, allocations: selectedBids.map(bidId => ({ bidId, quantity })), deliveryEstimateDate: vietnamToday() },
        });
        assert.equal((await accept(1)).status, 409);
        assert.equal((await request(selectedPath, { token: buyer })).json.data.status, "ARTISANS_BIDDING");
        assert.equal((await accept(2)).json.data.status, "BUYER_ACCEPTED");
        assert.equal((await accept(2)).status, 409);
        assert.equal((await fetch(base + quoteJournalPath(selectedId))).status, 200);
        assert.equal((await fetch(base + quoteJournalPath("invalid"))).status, 404);
        assert.equal((await request(journalPath)).status, 401);
        assert.equal((await request(journalPath, { token: viewer })).status, 404);
        const journal = await request(journalPath, { token: buyer });
        assert.equal(journal.status, 200);
        assert.equal(journal.headers.get("cache-control"), "private, no-store");
        assert.deepEqual(journal.json.data.assignments.map(({ allocatedQuantity, batches }) => [allocatedQuantity, batches.length]), [[2, 0], [2, 0]]);
        for (const [index, [token, workshopProduct]] of [[artisan, product], [other, created.json.data]].entries()) {
            const assignment = await prisma.orderAssignment.findUniqueOrThrow({ where: { bidId: selectedBids[index] } });
            const assignmentPath = "/wholesale/assignments/" + assignment.id;
            const advance = status => request(assignmentPath, { method: "PATCH", token, body: { status } });
            const batchCode = "JOURNAL-00" + (index + 1);
            const createBatch = () => request("/traceability/batches", { method: "POST", token, body: { productId: workshopProduct.id, orderAssignmentId: assignment.id, batchCode, totalQuantity: 2 } });
            assert.equal((await createBatch()).status, 404);
            assert.equal((await advance("IN_PRODUCTION")).status, 200);
            const badBatch = await request("/traceability/batches", { method: "POST", token, body: { productId: workshopProduct.id, orderAssignmentId: assignment.id, batchCode: `WRONG-${index}`, totalQuantity: 2 } });
            assert.equal(badBatch.status, 201);
            assert.equal((await createBatch()).status, 409);
            assert.equal((await request(`/traceability/batches/${badBatch.json.data.id}/cancel`, { method: "POST", token: viewer })).status, 403);
            assert.equal((await request(`/traceability/batches/${badBatch.json.data.id}/cancel`, { method: "POST", token })).json.data.status, "CANCELLED");
            const production = await createBatch();
            assert.equal(production.status, 201);
            const productionPath = "/traceability/batches/" + production.json.data.id;
            const loggedOn = vietnamToday();
            const privateUpload = await fetch(`${base}/api/media/images?batchId=${production.json.data.id}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
            assert.equal(privateUpload.status, 201);
            const [privateImage] = (await privateUpload.json()).data.urls;
            const body = { stage: stages[0], stageTitle: "Chuẩn bị tơ", description: "Tơ đã sẵn sàng", loggedOn, evidenceImageUrls: [privateImage] };
            assert.equal((await request(productionPath + "/logs", { method: "POST", token, body: { ...body, loggedOn: "2099-01-01" } })).status, 400);
            assert.equal((await request(productionPath + "/logs", { method: "POST", token, body: { ...body, evidenceImageUrls: [uploaded] } })).status, 400);
            assert.equal((await request(productionPath + "/logs", { method: "POST", token, body })).status, 201);
            const buyerTimeline = await request("/traceability/purchased/" + batchCode, { token: buyer });
            assert.equal(buyerTimeline.status, 200);
            const [update] = buyerTimeline.json.data.logs;
            assert.equal(update.description, body.description);
            assert.deepEqual(update.evidenceImageUrls, [privateImage]);
            assert.equal((await fetch(base + privateImage)).status, 200);
            assert.equal((await fetch(base + privateImage, { headers: { Authorization: `Bearer ${viewer}` } })).status, 200);
            const allowedPhoto = await fetch(base + privateImage, { headers: { Authorization: `Bearer ${buyer}` } });
            assert.equal(allowedPhoto.status, 200);
            assert.equal(allowedPhoto.headers.get("cache-control"), "private, no-store");
            assert.equal(vietnamToday(new Date(update.loggedAt)), loggedOn);
            assert.equal((await request("/traceability/purchased/" + batchCode, { token: viewer })).status, 404);
            assert.equal((await request("/traceability/by-code/" + batchCode)).status, 404);
            for (const stage of stages.slice(1)) {
                assert.equal((await request(productionPath + "/logs", { method: "POST", token, body: { ...body, stage } })).status, 201);
            }
            assert.equal((await request(productionPath + "/complete", { method: "POST", token })).status, 200);
            assert.equal((await advance("READY_FOR_DELIVERY")).status, 200);
            assert.equal((await advance("COMPLETED")).status, 200);
        }
        const finishedJournal = (await request(journalPath, { token: buyer })).json.data;
        assert.equal(finishedJournal.status, "DELIVERED");
        assert.ok(finishedJournal.assignments.every(({ batches }) => batches.length === 1 && batches[0].status === "COMPLETED"));
        const deliveredDetails = (await request(selectedPath, { token: buyer })).json.data;
        assert.ok(deliveredDetails.assignments.every(({ artisan, batches }) => artisan.workshopName && batches[0].product.name));
        const unavailabilityDraft = await request("/wholesale/quotes", {
            method: "POST", token: buyer,
            body: { title: "Thay xưởng trong bản nháp", specifications: "Tơ", targetQuantity: 2, deadline: "2099-01-01", artisanIds: [workshopId] },
        });
        assert.equal(unavailabilityDraft.status, 201);
        const recoveryPath = "/wholesale/quotes/" + unavailabilityDraft.json.data.id;
        const editWorkshops = (token, artisanIds) => request(recoveryPath + "/workshops", { method: "PATCH", token, body: { artisanIds, expectedVersion: 0 } });
        const extraOpen = await request("/wholesale/quotes", { method: "POST", token: buyer, body: { title: "Cơ hội thử đình chỉ", specifications: "Tơ", targetQuantity: 3, deadline: "2099-01-01" } });
        const extraPath = "/wholesale/quotes/" + extraOpen.json.data.id;
        assert.equal((await request(extraPath + "/send", { method: "POST", body: { expectedVersion: 0 }, token: buyer })).status, 200);
        const putCart = (quantity) => request("/retail/cart/" + created.json.data.id, { method: "PUT", token: buyer, body: { quantity } });
        assert.equal((await putCart(1)).status, 200);
        assert.equal((await suspension(true, other)).status, 403);
        assert.equal((await suspension(true)).status, 204);
        assert.equal((await suspension(true)).status, 409);
        assert.equal((await request("/auth/me", { token: other })).json.data.artisanProfile.isSuspended, true);
        const blocked = await request(recoveryPath + "/send", { method: "POST", body: { expectedVersion: 0 }, token: buyer });
        assert.equal(blocked.json.error.code, "ARTISAN_UNAVAILABLE");
        assert.equal((await editWorkshops(viewer, [product.artisanId])).status, 409);
        assert.equal((await editWorkshops(buyer, [workshopId])).json.error.code, "ARTISAN_UNAVAILABLE");
        assert.equal((await editWorkshops(buyer, [product.artisanId])).status, 204);
        assert.deepEqual((await request(recoveryPath, { token: buyer })).json.data.recipients.map(({ artisanId }) => artisanId), [product.artisanId]);
        assert.equal((await request(recoveryPath + "/send", { method: "POST", body: { expectedVersion: 1 }, token: buyer })).json.data.status, "SENT_TO_ARTISANS");
        assert.equal((await editWorkshops(buyer, [product.artisanId])).status, 409);
        assert.ok((await request("/admin/artisans?status=SUSPENDED", { token: admin })).json.data.some(item => item.id === workshopId));
        assert.deepEqual((await request("/wholesale/open-quotes", { token: other })).json.data, []);
        assert.equal((await request("/wholesale/open-quotes/" + extraOpen.json.data.id, { token: other })).status, 404);
        assert.equal((await request(extraPath + "/bids", { ...offer, body: { ...offer.body, maxQuantity: 3 }, token: other })).status, 409);
        assert.ok((await request("/wholesale/open-quotes?view=mine", { token: other })).json.data.some(item => item.id === publicId));
        assert.equal((await request(detailsPath, { token: other })).json.data.bids[0].status, "REJECTED");
        assert.equal((await request("/products", { method: "POST", token: other, body: { ...newProduct, slug: "suspended-workshop-product" } })).status, 403);
        assert.equal((await request(`/products/${created.json.data.id}`, { method: "PUT", token: other, body: replacement })).status, 404);
        assert.equal((await request("/products/by-slug/feature-test-silk?storefront=true")).status, 404);
        assert.ok(!(await request("/products?q=Test%20silk")).json.data.some(item => item.id === created.json.data.id));
        assert.equal((await request(`/artisans/${workshopId}?storefront=true`)).status, 404);
        assert.equal((await request("/products/by-slug/" + product.slug, { token: other })).status, 200);
        assert.equal((await fetch(base + "/trace/FEATURE-001")).status, 404);
        assert.equal((await request("/retail/cart", { token: buyer })).json.data[0].product.isAvailable, false);
        assert.equal((await putCart(2)).status, 409);
        assert.equal((await request("/retail/checkout", { method: "POST", token: buyer, body: { recipientName: "Buyer", recipientPhone: "0901234567", shippingAddress: "12 Test Street" } })).status, 409);
        assert.equal((await suspension(false)).status, 204);
        assert.equal((await request("/products/by-slug/feature-test-silk?storefront=true")).status, 200);
        assert.equal((await request(extraPath + "/bids", { ...offer, body: { ...offer.body, maxQuantity: 3 }, token: other })).status, 201);
        assert.equal((await request("/retail/cart", { token: buyer })).json.data[0].product.isAvailable, true);
        assert.equal((await putCart(0)).status, 200);
        const article = await request("/news", { method: "POST", token: admin, body: { title: "Test news", slug: "feature-test-news", category: "POLICY_SUPPORT", content: "Test" } });
        assert.equal(article.status, 201);
        const duplicateSlug = await request("/news", { method: "POST", token: admin, body: { title: "Again", slug: "feature-test-news", category: "POLICY_SUPPORT", content: "Test" } });
        assert.equal(duplicateSlug.status, 409);
        assert.equal(duplicateSlug.json.error.code, "CONFLICT");
        assert.equal(duplicateSlug.json.error.fields[0].name, "slug");
        assert.equal(duplicateSlug.json.error.fields[0].message, "Đường dẫn bài viết này đã được sử dụng.");
        const second = await request("/news", { method: "POST", token: admin, body: { title: "Second news", slug: "feature-test-news-second", category: "POLICY_SUPPORT", content: "Test" } });
        assert.equal(second.status, 201);
        const editConflict = await request(`/news/${second.json.data.id}`, { method: "PUT", token: admin, body: { expectedVersion: 0, title: "Second news", slug: "feature-test-news", category: "POLICY_SUPPORT", content: "Test" } });
        assert.equal(editConflict.status, 409);
        assert.equal(editConflict.json.error.fields[0].name, "slug");
        assert.equal((await request(`/news/${second.json.data.id}`, { method: "DELETE", token: admin, body: { expectedVersion: 0 } })).status, 204);
        const badSlug = await request("/news", { method: "POST", token: admin, body: { title: "Again", slug: "Slug Xấu", category: "POLICY_SUPPORT", content: "Test" } });
        assert.equal(badSlug.status, 400);
        assert.equal(badSlug.json.error.fields[0].name, "slug");
        assert.equal(badSlug.json.error.fields[0].message, slugError);
        assert.equal((await request("/news/feature-test-news")).status, 200);
        assert.equal((await fetch(base + newsArticlePath("feature-test-news"))).status, 200);
        const scheduled = await request("/news", { method: "POST", token: admin, body: {
            title: "Scheduled news", slug: "feature-scheduled-news", category: "POLICY_SUPPORT", content: "Test",
            publishedAt: new Date(Date.now() + 86400000).toISOString(),
        } });
        assert.equal(scheduled.status, 201);
        assert.equal((await fetch(base + newsArticlePath("feature-scheduled-news"))).status, 404);
        assert.equal((await request(`/news/${article.json.data.id}`, { method: "DELETE", token: buyer })).status, 403);
        assert.equal((await request(`/news/${article.json.data.id}`, { method: "DELETE", token: admin, body: { expectedVersion: 0 } })).status, 204);
        assert.equal((await fetch(base + newsArticlePath("feature-test-news"))).status, 404);
        // Retail buying needs stock that a completed lot covers.
        await coveredLot(prisma, product.id, 12);
        await coveredLot(prisma, created.json.data.id, 5);
        assert.equal((await request(`/retail/cart/${product.id}`, { method: "PUT", token: buyer, body: { quantity: 1 } })).status, 200);
        const online = await request("/retail/checkout", { method: "POST", token: buyer, body: { recipientName: "Buyer", recipientPhone: "0901234567", shippingAddress: "12 Test Street", paymentMethod: "VNPAY" } });
        assert.equal(online.status, 422);
        assert.equal(online.json.error.code, "PAYMENT_METHOD_UNAVAILABLE");
        const checkoutCart = async (details = {}) => {
            const { data } = (await request("/retail/cart", { token: buyer })).json;
            return request("/retail/checkout", { method: "POST", token: buyer, body: {
                recipientName: "Buyer", recipientPhone: "0901234567", shippingAddress: "12 Test Street", ...details,
                confirmedItems: data.map(({ product, quantity }) => ({ productId: product.id, saleUnit: product.saleUnit, unitPrice: product.price, quantity })),
            } });
        };
        const order = await checkoutCart();
        assert.equal(order.status, 201);
        const advance = (status, details = {}) => request(`/retail/orders/${order.json.data.id}/status`, { method: "PATCH", token: artisan, body: { status, ...details } });
        assert.equal((await advance("CONFIRMED", { paymentCollected: true })).status, 409);
        assert.equal((await advance("CONFIRMED")).status, 200);
        assert.equal((await advance("SHIPPING")).status, 200);
        assert.equal((await advance("DELIVERED")).status, 409);
        const delivered = await advance("DELIVERED", { paymentCollected: true });
        assert.equal(delivered.status, 200);
        assert.equal(delivered.json.data.paymentStatus, "PAID");
        const firstStock = (await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockQuantity;
        assert.equal((await request(`/retail/cart/${product.id}`, { method: "PUT", token: buyer, body: { quantity: 1 } })).status, 200);
        assert.equal((await request(`/retail/cart/${created.json.data.id}`, { method: "PUT", token: buyer, body: { quantity: 1 } })).status, 200);
        const mixed = await checkoutCart();
        assert.equal(mixed.status, 201);
        const stale = await request(`/products/${created.json.data.id}`, { method: "PUT", token: other, body: replacement });
        assert.equal(stale.status, 409);
        assert.equal(stale.json.error.code, "STALE_STOCK");
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: created.json.data.id } })).stockQuantity, 4);
        assert.equal((await request(`/retail/orders/${mixed.json.data.id}/status`, { method: "PATCH", token: artisan, body: { status: "CONFIRMED" } })).status, 404);
        assert.equal((await request(`/retail/orders/${mixed.json.data.id}/status`, { method: "PATCH", token: admin, body: { status: "CANCELLED" } })).status, 200);
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockQuantity, firstStock);
        assert.equal((await request(`/retail/orders/${mixed.json.data.id}/status`, { method: "PATCH", token: admin, body: { status: "CANCELLED" } })).status, 409);
        assert.equal((await request(`/retail/cart/${product.id}`, { method: "PUT", token: buyer, body: { quantity: 1 } })).status, 200);
        assert.equal((await putCart(2)).status, 200);
        const createdStock = (await prisma.product.findUniqueOrThrow({ where: { id: created.json.data.id } })).stockQuantity;
        const split = await checkoutCart({ recipientName: "Recipient", shippingNote: "Call before delivery" });
        assert.equal(split.status, 201);
        const splitPath = "/retail/orders/" + split.json.data.id;
        const managedOrder = (await request("/retail/admin/orders?status=PENDING", { token: admin })).json.data.find(row => row.id === split.json.data.id);
        assert.equal(managedOrder.shippingAddress, "12 Test Street");
        assert.equal(managedOrder.items.length, 2);
        const sales = await request("/retail/sales?status=PENDING&limit=1", { token: other });
        assert.equal(sales.status, 200);
        assert.equal(sales.json.data[0].recipientName, "Recipient");
        assert.equal(sales.json.data[0].shippingNote, "Call before delivery");
        assert.deepEqual(sales.json.data[0].items.map(line => line.productId), [created.json.data.id]);
        assert.equal(sales.json.data[0].totalAmount, "40");
        assert.equal(sales.json.pagination.hasNext, false);
        const advancePart = (token, artisanId, status, paymentCollected) => request(splitPath + "/workshops/" + artisanId + "/status", {
            method: "PATCH", token, body: { status, paymentCollected },
        });
        assert.equal((await advancePart(other, product.artisanId, "CONFIRMED")).status, 404);
        assert.equal((await advancePart(buyer, workshopId, "CONFIRMED")).status, 403);
        assert.equal((await advancePart(other, workshopId, "SHIPPING")).status, 409);
        assert.equal((await advancePart(other, workshopId, "CONFIRMED")).status, 200);
        assert.equal((await advancePart(other, workshopId, "SHIPPING")).status, 200);
        assert.equal((await advancePart(other, workshopId, "DELIVERED")).status, 409);
        assert.equal((await advancePart(other, workshopId, "DELIVERED", true)).status, 200);
        const partial = (await request(splitPath, { token: buyer })).json.data;
        assert.equal(partial.status, "PENDING");
        assert.equal(partial.paymentStatus, "UNPAID");
        assert.equal(partial.fulfillments.find(part => part.artisanId === workshopId).status, "DELIVERED");
        assert.equal(partial.fulfillments.find(part => part.artisanId === workshopId).paymentStatus, "PAID");
        assert.equal((await request(splitPath + "/status", { method: "PATCH", token: admin, body: { status: "CANCELLED" } })).status, 409);
        assert.equal((await advancePart(artisan, product.artisanId.toUpperCase(), "CANCELLED")).status, 200);
        assert.equal((await advancePart(artisan, product.artisanId, "CANCELLED")).status, 409);
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stockQuantity, firstStock);
        assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: created.json.data.id } })).stockQuantity, createdStock - 2);
        const completed = (await request(splitPath, { token: buyer })).json.data;
        assert.equal(completed.status, "DELIVERED");
        assert.equal(completed.paymentStatus, "PAID");
        assert.equal(completed.totalAmount, "40");
        assert.ok((await request("/retail/orders?limit=1", { token: buyer })).json.pagination.hasNext);
        assert.ok((await request("/notifications?limit=100", { token: buyer })).json.data.some(item => item.linkUrl === `/?don-hang=${completed.id}` && item.message.includes("Đã hủy")));
        assert.equal((await request("/reviews", { method: "POST", token: buyer, body: { targetType: "PRODUCT", rating: 5, comment: "Cancelled workshop order", productId: product.id, artisanId: product.artisanId, retailOrderId: completed.id } })).status, 409);

        for (const [targetType, rating] of [["ARTISAN", 3], ["PRODUCT", 5]]) {
            const review = await request("/reviews", { method: "POST", token: buyer, body: {
                targetType, rating, comment: "Split order review", artisanId: workshopId,
                retailOrderId: completed.id, ...(targetType === "PRODUCT" && { productId: created.json.data.id }),
            } });
            assert.equal(review.status, 201);
        }
        const productReviews = await request("/reviews/products/" + newProduct.slug);
        assert.deepEqual(productReviews.json.summary, { averageRating: 5, totalReviews: 1 });
        const workshopReviews = await request("/reviews/artisans/" + workshopId + "?limit=1");
        assert.deepEqual(workshopReviews.json.summary, { averageRating: 4, totalReviews: 2 });
        assert.equal(workshopReviews.json.pagination.hasNext, true);
        assert.equal((await request("/reviews/artisans/" + workshopId + "?limit=1&page=2")).json.pagination.hasNext, false);
        assert.equal((await request(`/products/${created.json.data.id}`, { method: "DELETE", token: other })).status, 204);
        assert.equal((await request("/products/feature-test-silk")).status, 404);
        assert.equal((await fetch(base + "/san-pham/feature-test-silk")).status, 404);
        assert.equal((await fetch(base + "/trace/FEATURE-001")).status, 404);
        assert.equal((await fetch(productTrace)).status, 404);
        assert.equal((await fetch(productQr)).status, 404);
        const secondSession = await login("buyer@nhaxa.example");
        assert.equal((await request("/auth/logout-all", { method: "POST", token: buyer })).status, 200);
        assert.equal((await request(privateQuote, { token: buyer })).status, 401);
        assert.equal((await request(privateQuote, { token: secondSession })).status, 401);
        assert.equal((await request("/auth/me", { token: viewer })).status, 200);
    } finally {
        if (uploaded) await unlink(join(process.env.UPLOAD_DIR, uploaded.split("/").pop()));
        for (const imageUrl of imageUrls) await unlink(join(process.env.UPLOAD_DIR, imageUrl.split("/").pop()));
        server.closeAllConnections?.();
        server.closeIdleConnections?.();
        await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
        await prisma.$disconnect();
    }
});
