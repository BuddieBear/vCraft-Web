import assert from "node:assert/strict";
import test from "node:test";
import {
  buildProductWorkshopIndex,
  resolveCandidateWorkshops,
  workshopsForProduct,
} from "../src/pages/wholesale/buyer.js";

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

test("resolveCandidateWorkshops preserves pinned workshop for initial reference/custom line", () => {
  const index = buildProductWorkshopIndex([
    { name: "Vải lụa satin ST38.07", weaveType: "LUA_SATIN", artisan: { id: "a1", workshopName: "Nhaxasilk" } },
    { name: "Khăn lụa Mây Lam", weaveType: "PHU_KIEN_LUA", artisan: { id: "a3", workshopName: "Xưởng Lượm Tơ" } },
  ]);
  const pinned = [{ id: "a2", workshopName: "Vũ Việt Silk" }];
  const all = [
    { id: "a1", workshopName: "Nhaxasilk" },
    { id: "a2", workshopName: "Vũ Việt Silk" },
    { id: "a3", workshopName: "Xưởng Lượm Tơ" },
  ];

  assert.deepEqual(
    resolveCandidateWorkshops(index, "Mẫu tham khảo riêng", {
      initialTitle: "mẫu tham khảo riêng",
      pinnedWorkshops: pinned,
      allWorkshops: all,
    }),
    pinned,
  );

  // Switching to a different catalog product drops the old pinned workshop.
  assert.deepEqual(
    resolveCandidateWorkshops(index, "Khăn lụa Mây Lam", {
      initialTitle: "Mẫu tham khảo riêng",
      pinnedWorkshops: pinned,
      allWorkshops: all,
    }).map(w => w.id),
    ["a3"],
  );

  // Custom mode merges pinned and all workshops deduplicated.
  assert.deepEqual(
    resolveCandidateWorkshops(index, "", {
      pinnedWorkshops: pinned,
      allWorkshops: all,
      customMode: true,
    }).map(w => w.workshopName),
    ["Nhaxasilk", "Vũ Việt Silk", "Xưởng Lượm Tơ"],
  );
});
