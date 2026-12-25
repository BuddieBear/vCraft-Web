import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("SEO documents follow publication, storefront and private access rules", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port;
    async function read(path, type = "text/html", method = "GET", status = 200) {
        const response = await fetch(base + path, {
            method, redirect: "manual", headers: { "X-Forwarded-Host": "other.example", "X-Forwarded-Proto": "https" },
        });
        assert.equal(response.status, status, path);
        assert.equal(response.headers.get("content-type").split(";")[0], type);
        const body = await response.text();
        if (method === "HEAD") assert.equal(body, "");
        return body;
    }
    const xml = () => read("/sitemap.xml", "application/xml");
    const original = process.env.PUBLIC_APP_URL;
    try {
        const robots = await read("/robots.txt", "text/plain");
        for (const route of ["/api/", "/trace/private/", "/quan-tri", "/quan-ly-xuong"]) {
            assert.ok(robots.includes("Disallow: " + route));
        }
        assert.ok(robots.includes("Sitemap: " + base + "/sitemap.xml"));
        await read("/robots.txt", "text/plain", "HEAD");
        await read("/sitemap.xml", "application/xml", "HEAD");
        const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
        assert.doesNotMatch(await xml(), /\/san-pham\/hong-dat</);
        const artisan = await prisma.artisanProfile.create({ data: {
            workshopName: "Xưởng QA", address: "Nha Xá", latitude: 20.614, longitude: 105.932, verificationStatus: "APPROVED",
            user: { create: { fullName: "QA", email: "seo82@example.invalid", role: "ARTISAN", passwordHash: "disabled" } },
        } });
        const demoArtisan = await prisma.artisanProfile.create({ data: {
            workshopName: "Xưởng Demo Nội Bộ", address: "Nha Xá", latitude: 20.614, longitude: 105.932, verificationStatus: "APPROVED",
            user: { create: { fullName: "Demo", email: "seo82-demo@nhaxa.example", role: "ARTISAN", passwordHash: "disabled" } },
        } });
        const product = await prisma.product.create({ data: {
            artisanId: artisan.id, slug: "seo82-product", name: "Lụa", price: "12000", stockQuantity: 1,
        } });
        const demoDetail = await fetch(base + "/san-pham/hong-dat", { redirect: "manual" });
        assert.equal(demoDetail.status, 302);
        assert.equal(demoDetail.headers.get("location"), "/trace/product/hong-dat");
        const demoGuide = await read("/trace/product/hong-dat");
        assert.match(demoGuide, /href="\/danh-muc"/);
        assert.doesNotMatch(demoGuide, /href="\/san-pham\/hong-dat"/);
        await read("/danh-muc");
        const referenceGuide = await read("/trace/product/reference/lua-hoa-sen-shd21");
        assert.match(referenceGuide, /href="\/mau-lua\/lua-hoa-sen-shd21"/);
        assert.match(await read("/trace/product/seo82-product"), /href="\/san-pham\/seo82-product"/);
        await read("/trace/product/missing-82", "text/html", "GET", 404);
        const article = { authorAdminId: admin.id, category: "POLICY_SUPPORT", title: 'Lụa & "gấm"', content: "  Tin <mới>  $&  " };
        await prisma.communityNews.createMany({ data: [
            ...Array.from({ length: 26 }, (_, i) => ({ ...article, slug: "seo82-" + i })),
            { ...article, slug: "seo82-draft", publishedAt: null },
            { ...article, slug: "seo82-later", publishedAt: new Date(Date.now() + 86400000) },
        ] });
        const document = await xml();
        assert.equal(document.match(/\/tin-tuc\/seo82-/g).length, 26);
        assert.doesNotMatch(document, /seo82-draft|seo82-later|\/api\/|\/trace\/private\/|\/quan-tri/);
        assert.match(document, /xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9"/);
        for (const path of ["/san-pham/seo82-product", "/ho-so-xuong/" + artisan.id, "/ho-so-xuong/co-so/nhaxasilk", "/mau-lua/lua-hoa-sen-shd21", "/tin-tuc/seo82-25"]) {
            assert.ok(document.includes("<loc>" + base + path + "</loc>"), path);
            const html = await read(path + "?utm_source=x");
            assert.ok(html.includes('rel="canonical" href="' + base + path + '"'));
            for (const tag of ["<title>", 'name="description"', 'rel="canonical"']) assert.equal(html.split(tag).length, 2);
        }
        assert.ok(!document.includes("/ho-so-xuong/" + demoArtisan.id));
        const legacyRedirect = await fetch(base + "/ho-so-xuong?xuong=" + artisan.id + "&utm_source=x", { redirect: "manual" });
        assert.equal(legacyRedirect.status, 308);
        assert.equal(legacyRedirect.headers.get("location"), "/ho-so-xuong/" + artisan.id);
        const upperRedirect = await fetch(base + "/ho-so-xuong?xuong=" + artisan.id.toUpperCase(), { redirect: "manual" });
        assert.equal(upperRedirect.status, 308);
        assert.equal(upperRedirect.headers.get("location"), "/ho-so-xuong/" + artisan.id);
        await read("/ho-so-xuong?xuong=" + demoArtisan.id);
        await read("/ho-so-xuong?xuong=not-a-uuid");
        const workshopHtml = await read("/ho-so-xuong/" + artisan.id);
        assert.match(workshopHtml, /<title>Xưởng QA · vCraft<\/title>/);
        const demoWorkshopHtml = await read("/ho-so-xuong/" + demoArtisan.id, "text/html", "GET", 404);
        assert.match(demoWorkshopHtml, /name="robots" content="noindex"/);
        assert.doesNotMatch(demoWorkshopHtml, /rel="canonical"/);
        const invalidWorkshopHtml = await read("/ho-so-xuong/not-a-uuid", "text/html", "GET", 404);
        assert.match(invalidWorkshopHtml, /name="robots" content="noindex"/);
        assert.doesNotMatch(invalidWorkshopHtml, /rel="canonical"/);
        const html = await read("/tin-tuc/seo82-0");
        assert.match(html, /Lụa &amp; &quot;gấm&quot;/);
        assert.ok(html.includes("Tin &lt;mới&gt; $&amp;"));
        const secret = "PRIVATE-QA82";
        const privateHtml = await read("/trace/private/" + secret, "text/html", "GET", 404);
        assert.ok(!privateHtml.includes(secret));
        for (const body of [privateHtml, await read("/dang-nhap"), await read("/quan-tri"), await read("/san-pham/missing-82", "text/html", "GET", 404)]) {
            assert.match(body, /name="robots" content="noindex"/);
            assert.doesNotMatch(body, /rel="canonical"/);
        }
        await prisma.communityNews.update({ where: { slug: "seo82-draft" }, data: { publishedAt: new Date(0), slug: "seo82-published" } });
        await prisma.product.update({ where: { id: product.id }, data: { slug: "seo82-renamed-product" } });
        assert.match(await read("/trace/product/seo82-product"), /href="\/san-pham\/seo82-renamed-product"/);
        await read("/san-pham/seo82-renamed-product");
        await prisma.product.update({ where: { id: product.id }, data: { isPublished: false } });
        const after = await xml();
        assert.match(after, /\/tin-tuc\/seo82-published</);
        assert.ok(after.includes("<loc>" + base + "/ho-so-xuong/" + artisan.id + "</loc>"));
        assert.ok(!after.includes("/ho-so-xuong/" + demoArtisan.id));
        assert.doesNotMatch(after, /\/san-pham\/seo82-(?:renamed-)?product</);
        process.env.PUBLIC_APP_URL = "https://public.example/";
        assert.ok((await xml()).includes("<loc>https://public.example/</loc>"));
        assert.ok((await read("/")).includes('href="https://public.example/"'));
        assert.match(await read("/robots.txt", "text/plain"), /Sitemap: https:\/\/public.example\/sitemap.xml/);
        process.env.PUBLIC_APP_URL = "invalid";
        await read("/sitemap.xml", "application/json", "GET", 503);
        assert.doesNotMatch(await read("/"), /rel="canonical"/);
    } finally {
        if (original === undefined) delete process.env.PUBLIC_APP_URL;
        else process.env.PUBLIC_APP_URL = original;
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await prisma.$disconnect();
    }
});
