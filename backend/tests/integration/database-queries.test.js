// Repository queries that need a migrated database, so they run from orm.test.js and not under test:unit.
import assert from "node:assert/strict";
import test from "node:test";
import { listNews } from "../../src/repositories/news.repository.js";
import { findUploadBatch } from "../../src/repositories/traceability.repository.js";

test("listNews returns excerpt and omits full content", async () => {
    const items = await listNews({ take: 5 });
    for (const item of items) {
        assert.equal(typeof item.excerpt, "string");
        assert.equal(item.content, undefined);
    }
});

test("findUploadBatch executes nested OR filter cleanly against Prisma", async () => {
    const result = await findUploadBatch(
        "00000000-0000-4000-8000-000000000001",
        "00000000-0000-4000-8000-000000000002",
    );
    assert.equal(result, null);
});
