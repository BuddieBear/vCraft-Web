import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { groupLotsByWorkshopAndProduct } from "../src/components/lot-tree.js";
import { batchQr } from "../src/components/batch-qr.js";
import { AUDIT_ACTION_LABELS, AUDIT_TARGET_LABELS } from "../src/pages/admin-system.page.js";

test("groupLotsByWorkshopAndProduct nests multiple lots under the same product and workshop", () => {
  const lots = [
    {
      batchCode: "NX-ST38-27",
      status: "COMPLETED",
      totalQuantity: 30,
      product: { id: "p1", name: "Vải lụa satin ST38.07", slug: "st38", saleUnit: "METER", artisan: { id: "a1", workshopName: "Nhaxasilk" } },
    },
    {
      batchCode: "NX-ST38-26",
      status: "COMPLETED",
      totalQuantity: 24,
      product: { id: "p1", name: "Vải lụa satin ST38.07", slug: "st38", saleUnit: "METER", artisan: { id: "a1", workshopName: "Nhaxasilk" } },
    },
    {
      batchCode: "NX-VV01-26",
      status: "COMPLETED",
      totalQuantity: 16,
      product: { id: "p2", name: "Khăn lụa đa sắc", slug: "vv01", saleUnit: "PIECE", artisan: { id: "a2", workshopName: "Vũ Việt Silk" } },
    },
  ];
  const groups = groupLotsByWorkshopAndProduct(lots);
  assert.equal(groups.length, 2);
  const nhaxa = groups.find(g => g.workshopName === "Nhaxasilk");
  assert.equal(nhaxa.products.length, 1);
  assert.deepEqual(nhaxa.products[0].lots.map(l => l.batchCode), ["NX-ST38-26", "NX-ST38-27"]);
});

test("batchQr shows download and print buttons only to workshops", t => {
  const original = globalThis.document;
  t.after(() => { if (original) globalThis.document = original; else delete globalThis.document; });
  const makeEl = () => ({
    className: "",
    innerHTML: "",
    textContent: "",
    alt: "",
    addEventListener() {},
    querySelector(sel) {
      if (sel === "[data-qr-download]") return this.innerHTML.includes("data-qr-download") ? makeEl() : null;
      if (sel === "[data-qr-print]") return this.innerHTML.includes("data-qr-print") ? makeEl() : null;
      return makeEl();
    },
  });
  globalThis.document = { createElement: makeEl };

  const publicQr = batchQr("NX-ST38-26", { forWorkshop: false });
  assert.equal(publicQr.innerHTML.includes("data-qr-download"), false);
  assert.equal(publicQr.innerHTML.includes("data-qr-print"), false);

  const workshopQr = batchQr("NX-ST38-26", { forWorkshop: true });
  assert.equal(workshopQr.innerHTML.includes("data-qr-download"), true);
  assert.equal(workshopQr.innerHTML.includes("data-qr-print"), true);
});

test("admin audit labels cover batch moderation actions and table", () => {
  assert.equal(AUDIT_ACTION_LABELS.BATCH_HIDDEN_BY_ADMIN, "Ban quản lý ẩn lô sản xuất");
  assert.equal(AUDIT_ACTION_LABELS.BATCH_UNHIDDEN_BY_ADMIN, "Ban quản lý hiện lại lô sản xuất");
  assert.equal(AUDIT_TARGET_LABELS.product_batches, "Lô sản xuất");
});

test("the QR label window has no style block, which the CSP (style-src 'self') would drop", () => {
  assert.doesNotMatch(readFileSync(new URL("../src/components/batch-qr.js", import.meta.url), "utf8"), /<style[\s>]/);
});
