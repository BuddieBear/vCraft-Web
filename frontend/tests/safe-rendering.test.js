import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml } from "../src/data/formatters.js";
import { mediaUrl } from "../src/api/http.js";
import { catalogImageUrl, normalizeGallery } from "../src/data/media-url.js";
import { renderProductionGuide } from "../src/components/production-guide.js";
import { internalHref } from "../src/site-paths.js";

test("HTML text encoding preserves Vietnamese, literal entities, empty values and numbers", () => {
  for (const text of ["Lụa Nha Xá", "Đũi".normalize("NFD"), "🌿\nDệt", ""]) {
    assert.equal(escapeHtml(text), text);
  }
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
  assert.equal(escapeHtml("&amp;"), "&amp;amp;");
  assert.equal(escapeHtml(0), "0");
  for (const value of [undefined, null]) assert.equal(escapeHtml(value), "");
});

test("production guide encodes step text and QR alt text once", () => {
  const name = `Đũi "Hoa" & <mẫu>`;
  const html = renderProductionGuide({ name, slug: "dui", productionSteps: [name] }, { showQr: true });
  assert.ok(html.includes("<li>Đũi &quot;Hoa&quot; &amp; &lt;mẫu&gt;</li>"));
  assert.ok(html.includes('Đũi &quot;Hoa&quot; &amp; &lt;mẫu&gt;"'));
  assert.ok(!html.includes("<mẫu>"));
});

test("media rendering omits invalid input without coercion and preserves catalog and upload paths", () => {
  for (const value of [null, undefined, "", 0, {}, ["/uploads/a.webp"], "/api/auth/me",
    "x.webp", "//example.test/image", "blob:fixture", "javascript:", "data:text/html,fixture",
    "https://example.test/\n", "https://name@example.test/a", "https://", "https://example.test/" + "a".repeat(500)]) {
    assert.equal(mediaUrl(value), null);
  }
  for (const value of ["/public/images/a/b.png", "/uploads/a.webp", "http://example.test/a", "https://example.test/b"]) {
    assert.equal(mediaUrl(value), value);
  }
});

test("bundled catalog images require nonempty path segments", () => {
  for (const value of ["/public/images/x.webp", "/public/images/a/b.png"]) {
    assert.equal(catalogImageUrl(value), value);
  }
  for (const value of ["/public/images//x.webp", "/public/images/a//x.webp"]) {
    assert.equal(catalogImageUrl(value), null);
  }
});

test("navigation stays internal and does not share the media allowlist", () => {
  assert.equal(internalHref("/tin-tuc?trang=2"), "/tin-tuc?trang=2");
  for (const value of ["//example.test", "https://example.test/b", "data:text/html,fixture", "javascript:", null]) {
    assert.equal(internalHref(value), undefined);
  }
});

test("normalizeGallery handles missing/null/non-array inputs safely", () => {
  assert.deepEqual(normalizeGallery(null), []);
  assert.deepEqual(normalizeGallery(undefined), []);
  assert.deepEqual(normalizeGallery({}), []);
  assert.deepEqual(normalizeGallery(""), []);
  assert.deepEqual(normalizeGallery([]), []);
});

test("normalizeGallery filters invalid URLs but keeps valid ones including unicode percent-encoded", () => {
  const mixed = [null, {}, "invalid", "https://example.test/lụa%20nha%20xá.webp"];
  const result = normalizeGallery(mixed, mediaUrl);
  assert.equal(result.length, 1);
  assert.equal(new URL(result[0]).href, new URL("https://example.test/lụa nha xá.webp").href);
});

test("a new SKU displays the five default stages on both detail and trace pages", () => {
  const productionSteps = ["Ươm tơ", "Mắc cửi", "Dệt lụa", "Nhuộm màu", "Cán láng"];
  for (const options of [{ showQr: true }, { showTraceLink: true }]) {
    const html = renderProductionGuide({ name: "QA", slug: "qa-new", productionSteps }, options);
    assert.ok(html.includes(productionSteps.map(title => "<li>" + title + "</li>").join("")));
  }
});
