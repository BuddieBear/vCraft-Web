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
    const long = metadata(origin, { title: "A", description: "🧵".repeat(161) });
    assert.ok(long.includes("🧵".repeat(159) + "…"));
    assert.doesNotMatch(long, /canonical/);
    assert.match(long, /noindex/);
});

test("sitemap keeps stable public URLs for empty, duplicate and malformed inputs", () => {
    const empty = { products: [], workshops: [], news: [] };
    assert.match(sitemap(origin, empty), /<urlset[^>]*>[\s\S]*<\/urlset>/);
    const products = ["z", "a", "a", "A", "a/b", "b".repeat(281)].map(slug => ({ slug }));
    const xml = sitemap(origin, { ...empty, products });
    assert.equal(xml, sitemap(origin, { ...empty, products: products.reverse() }));
    assert.equal(xml.match(/\/san-pham\//g).length, 2);
    assert.doesNotMatch(xml, /quan-tri|trace\/private|dang-nhap|dat-si|dau-thau/);
});
