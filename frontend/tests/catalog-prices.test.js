import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("catalog presets use clean integer VND cutoffs with 1000 VND step", () => {
  const page = readFileSync(new URL("../src/pages/catalog.page.js", import.meta.url), "utf8");
  const ranges = Array.from(page.matchAll(/data-min="([^"]*)" data-max="([^"]*)"/g),
    ([, min, max]) => [Number(min), max ? Number(max) : Infinity]);
  assert.deepEqual(ranges, [
    [0, 500000],
    [500000, 1500000],
    [1500000, Infinity],
  ]);
  assert.equal(page.match(/id="catalog-(?:min|max)-price"[^>]*step="1000"/g)?.length, 2);
});
