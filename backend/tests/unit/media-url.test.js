import test from "node:test";
import assert from "node:assert/strict";
import { mediaUrl, catalogMediaUrl } from "../../src/routes/schemas.js";
import { catalogImageUrl } from "../../../frontend/src/data/media-url.js";

test("media schemas agree with rendering and reserve bundled images for catalog fields", () => {
    const base = "https://example.test/";
    for (const value of ["/uploads/a.webp", "http://example.test/b", base.padEnd(500, "x")]) {
        assert.equal(mediaUrl.parse(value), value);
        assert.equal(catalogMediaUrl.parse(value), value);
        assert.ok(catalogImageUrl(value));
    }
    const local = "/public/images/production/test.webp";
    assert.equal(mediaUrl.safeParse(local).success, false);
    assert.equal(catalogMediaUrl.parse(local), local);
    for (const value of [base.padEnd(501, "x"), null, [], "http:", "javascript:", "data:text/html,fixture",
        "/api/media/batches/test", "https://user@example.test/a", "/public/images/a.txt", "//example.test/a"]) {
        assert.equal(mediaUrl.safeParse(value).success, false);
        assert.equal(catalogMediaUrl.safeParse(value).success, false);
        assert.equal(catalogImageUrl(value), null);
    }
});
