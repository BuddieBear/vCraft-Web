import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("catalog presets share their 500,000 and 1,500,000 boundaries and accept two decimals", () => {
  const page = readFileSync(new URL("../src/pages/catalog.page.js", import.meta.url), "utf8");
  const ranges = Array.from(page.matchAll(/data-min="([^"]*)" data-max="([^"]*)"/g),
    ([, min, max]) => [Number(min), max ? Number(max) : Infinity]);
  assert.equal(ranges.length, 3);
  // The API filters with >= and <=, and the chips read "≤" and "≥": a boundary price is in both neighbours.
  for (const [price, matching] of [[0, [0]], [499999.99, [0]], [500000, [0, 1]], [500000.01, [1]],
    [1499999.99, [1]], [1500000, [1, 2]], [1500000.01, [2]]]) {
    assert.deepEqual(ranges.flatMap(([min, max], index) => min <= price && price <= max ? [index] : []), matching, String(price));
  }
  assert.equal(page.match(/id="catalog-(?:min|max)-price"[^>]*step="0\.01"/g)?.length, 2);
});
