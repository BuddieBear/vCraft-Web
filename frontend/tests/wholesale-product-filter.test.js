import assert from "node:assert/strict";
import test from "node:test";
import { buildProductWorkshopIndex, workshopsForProduct } from "../src/pages/wholesale/buyer.js";

test("buildProductWorkshopIndex groups duplicate product names and deduplicates workshops", () => {
  const index = buildProductWorkshopIndex([
    { name: "Vải lụa satin ST38.07", weaveType: "LUA_SATIN", artisan: { id: "a1", workshopName: "Nhaxasilk" } },
    { name: "Vải lụa satin ST38.07", weaveType: "LUA_SATIN", artisan: { id: "a1", workshopName: "Nhaxasilk" } },
    { name: "vải lụa satin ST38.07", weaveType: "LUA_SATIN", artisan: { id: "a2", workshopName: "Vũ Việt Silk" } },
    { name: "Khăn lụa Mây Lam", weaveType: "PHU_KIEN_LUA", artisan: { id: "a3", workshopName: "Xưởng Lượm Tơ" } },
  ]);
  assert.equal(index.length, 2);
  assert.deepEqual(
    workshopsForProduct(index, "Vải lụa satin ST38.07").map(w => w.workshopName),
    ["Nhaxasilk", "Vũ Việt Silk"],
  );
  assert.deepEqual(
    workshopsForProduct(index, "Khăn lụa Mây Lam").map(w => w.workshopName),
    ["Xưởng Lượm Tơ"],
  );
  assert.deepEqual(workshopsForProduct(index, ""), []);
  assert.deepEqual(workshopsForProduct(index, "Không tồn tại"), []);
});
