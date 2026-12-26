import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("catalog presets cover each supported price at the two cutoffs exactly once", () => {
  const page = readFileSync(new URL("../src/pages/catalog.page.js", import.meta.url), "utf8");
  const ranges = Array.from(page.matchAll(/data-min="([^"]*)" data-max="([^"]*)"/g),
    ([, min, max]) => [Number(min), max ? Number(max) : Infinity]);
  assert.equal(ranges.length, 3);
  for (const [price, index] of [[0, 0], [499999.99, 0], [500000, 1], [1500000, 1], [1500000.01, 2]]) {
    assert.deepEqual(ranges.filter(([min, max]) => min <= price && price <= max), [ranges[index]], String(price));
  }
  assert.equal(page.match(/id="catalog-(?:min|max)-price"[^>]*step="0\.01"/g)?.length, 2);
});
