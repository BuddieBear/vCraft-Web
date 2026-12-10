import assert from "node:assert/strict";
import test from "node:test";
import { createTableScrollRegion } from "../src/components/charts.js";

test("dashboard table regions identify their content and are reachable by keyboard", t => {
  globalThis.document = {
    createElement: tag => ({
      tag,
      attributes: new Map(),
      setAttribute(name, value) { this.attributes.set(name, value); },
    }),
  };
  t.after(() => { delete globalThis.document; });
  for (const label of ["Bảng số liệu doanh thu", "Bảng xếp hạng xưởng"]) {
    const region = createTableScrollRegion(label);
    assert.equal(region.tag, "div");
    assert.equal(region.className, "dashboard-table-wrap");
    assert.equal(region.tabIndex, 0);
    assert.equal(region.attributes.get("role"), "region");
    assert.equal(region.attributes.get("aria-label"), label);
  }
});
