import assert from "node:assert/strict";
import test from "node:test";
import { buildNewsExcerpt, listNews } from "../../src/repositories/news.repository.js";
import { newsPatchBody } from "../../src/routes/news.routes.js";

test("buildNewsExcerpt normalizes whitespace and truncates with ellipsis", () => {
    assert.equal(buildNewsExcerpt(null), "");
    assert.equal(buildNewsExcerpt("   "), "");
    assert.equal(buildNewsExcerpt("Giá  tơ\n tằm\t tháng 12"), "Giá tơ tằm tháng 12");

    const longText = "a ".repeat(150).trim();
    const excerpt = buildNewsExcerpt(longText, 80);
    assert.ok(excerpt.endsWith("…"));
    assert.ok(excerpt.length <= 80);
});

test("newsPatchBody rejects empty payload with only expectedVersion", () => {
    const empty = newsPatchBody.safeParse({ expectedVersion: 0 });
    assert.equal(empty.success, false);

    const valid = newsPatchBody.safeParse({ expectedVersion: 0, isPinned: true });
    assert.equal(valid.success, true);
});

test("listNews returns excerpt and omits full content when DATABASE_URL is configured", async () => {
    if (!process.env.DATABASE_URL) return;
    const items = await listNews({ take: 5 });
    for (const item of items) {
        assert.equal(typeof item.excerpt, "string");
        assert.equal(item.content, undefined);
    }
});
