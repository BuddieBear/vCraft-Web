import assert from "node:assert/strict";
import test from "node:test";
import { publicOrigin } from "../../src/config/site-pages.js";
import { detailInfo, metadata, pageInfo, robots, sitemap } from "../../src/presenters/seo.js";

const origin = "https://shop.example";

test("SEO origin prefers configured HTTPS and uses only the local socket for development", () => {
    assert.equal(publicOrigin(1234, origin + "/", "production"), origin);
    assert.equal(publicOrigin(1234, "", "test"), "http://127.0.0.1:1234");
    for (const value of ["", "invalid", "http://shop.example", origin + "/path", origin + "?x=1", origin + "#part", "https://user@shop.example"]) {
        assert.equal(publicOrigin(1234, value, "production"), null);
    }
    assert.doesNotMatch(robots(null), /Sitemap:/);
});

test("catalog canonical follows the displayed catalog and drops tracking and filters", () => {
    for (const [query, path] of [
        ["mua=1&utm_source=test", "/danh-muc?mua=1"], ["xuong=123", "/danh-muc?mua=1"],
        ["mua=1&co-so=abc", "/danh-muc"], ["q=lua&page=2", "/danh-muc"],
    ]) assert.equal(pageInfo("/danh-muc", new URLSearchParams(query)).path, path);
});

test("metadata escapes HTML, preserves Unicode, handles blanks and caps long descriptions", () => {
    const item = { slug: "lua", title: 'Lụa "A" & <B>', content: "  Đỏ    &   xanh  " };
    const tags = metadata(origin, detailInfo("news", item));
    assert.match(tags, /Lụa &quot;A&quot; &amp; &lt;B&gt; · vCraft/);
    assert.match(tags, /content="Đỏ &amp; xanh"/);
    assert.match(metadata(origin, detailInfo("news", { ...item, content: " " })), /Tin cộng đồng/);
    assert.match(metadata(origin, detailInfo("product", { name: "A", slug: "a" })), /Sản phẩm lụa/);
    const workshopId = "550e8400-e29b-41d4-a716-446655440000";
    const verified = detailInfo("verifiedWorkshop", {
        id: workshopId.toUpperCase(),
        workshopName: 'Xưởng "Lụa" & <Tơ>',
        artisanTitle: "Nghệ nhân ưu tú",
        address: "Làng lụa Nha Xá",
    });
    assert.equal(verified.path, "/ho-so-xuong/" + workshopId);
    const verifiedTags = metadata(origin, verified);
    assert.match(verifiedTags, /<title>Xưởng &quot;Lụa&quot; &amp; &lt;Tơ&gt; · vCraft<\/title>/);
    assert.match(verifiedTags, /content="Hồ sơ xưởng Xưởng &quot;Lụa&quot; &amp; &lt;Tơ&gt; — Nghệ nhân ưu tú · Làng lụa Nha Xá"/);
    assert.match(verifiedTags, new RegExp(`<link rel="canonical" href="${origin}/ho-so-xuong/${workshopId}">`));
    const verifiedNoDetails = metadata(origin, detailInfo("verifiedWorkshop", { id: workshopId, workshopName: "Xưởng Mới" }));
    assert.match(verifiedNoDetails, /content="Hồ sơ xưởng dệt lụa đã xác minh Xưởng Mới"/);
    const long = metadata(origin, { title: "A", description: "🧵".repeat(161) });
    assert.ok(long.includes("🧵".repeat(159) + "…"));
    assert.doesNotMatch(long, /canonical/);
    assert.match(long, /noindex/);
});

test("sitemap keeps stable public URLs for empty, duplicate and malformed inputs", () => {
    const empty = { products: [], workshops: [], news: [] };
    assert.match(sitemap(origin, empty), /<urlset[^>]*>[\s\S]*<\/urlset>/);
    const products = ["z", "a", "a", "A", "a/b", "b".repeat(281)].map(slug => ({ slug }));
    const idA = "550e8400-e29b-41d4-a716-446655440001";
    const idB = "550e8400-e29b-41d4-a716-446655440002";
    const verifiedWorkshops = [
        { id: idB },
        { id: idA },
        { id: idA.toUpperCase() },
        { id: "not-a-uuid" },
        { id: "co-so" },
        { id: "" },
    ];
    const xml = sitemap(origin, { ...empty, products, verifiedWorkshops });
    assert.equal(xml, sitemap(origin, { ...empty, products: products.reverse(), verifiedWorkshops: verifiedWorkshops.reverse() }));
    assert.equal(xml.match(/\/san-pham\//g).length, 2);
    assert.equal(xml.match(/\/ho-so-xuong\/[0-9a-f-]+/g).length, 2);
    assert.ok(xml.includes(`<loc>${origin}/ho-so-xuong/${idA}</loc>`));
    assert.ok(xml.includes(`<loc>${origin}/ho-so-xuong/${idB}</loc>`));
    assert.doesNotMatch(xml, /not-a-uuid|co-so</);
    assert.doesNotMatch(xml, /quan-tri|trace\/private|dang-nhap|dat-si|dau-thau/);
});
