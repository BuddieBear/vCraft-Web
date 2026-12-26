import assert from "node:assert/strict";
import test from "node:test";
import { workshopReferences, findReferenceWorkshop } from "../../src/data/workshop-references.js";

test("reference workshops have unique names, reliable links and no invented coordinates", () => {
  const slugs = workshopReferences.map(workshop => workshop.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  assert.equal(findReferenceWorkshop("tran-gia-silk"), undefined);
  for (const slug of ["ngoc-tam-silk", "hai-huyen-silk", "hoat-ha-silk", "moc-tra-silk"]) {
    const workshop = findReferenceWorkshop(slug);
    assert.ok(workshop);
    assert.equal(workshop.visitorStatusUnknown, true);
    assert.equal(workshop.location.latitude, undefined);
    assert.equal(workshop.location.longitude, undefined);
    assert.equal(new URL(workshop.location.source).protocol, "https:");
  }
});

test("phase 6 fixes scarf units, Thuc Lien URLs, and unverified visitor statuses", () => {
  const vuViet = findReferenceWorkshop("vu-viet-silk");
  assert.ok(vuViet);
  for (const slug of [
    "khan-lua-da-sac-xanh-den-vu-viet",
    "khan-lua-tron-mot-mau-vu-viet",
    "khan-dui-choang-co-mau-xanh-navy",
  ]) {
    const item = vuViet.products.find(product => product.slug === slug);
    assert.ok(item, `Missing ${slug}`);
    assert.equal(item.unit, "chiếc");
  }

  const thucLien = findReferenceWorkshop("thuc-lien-silk");
  assert.ok(thucLien);
  assert.equal(
    thucLien.products[0].image,
    "https://image.vietnamnews.vn/uploadvnnews/Article/2024/1/25/328497_luag.jpg",
  );
  assert.doesNotMatch(thucLien.products[0].image, /\/\/uploadvnnews/);
  assert.equal(
    thucLien.productionPhotos[0].source,
    "https://vietnamnews.vn/sunday-features/1639800/silk-village-preserves-ancient-weaving-craft.html",
  );

  for (const slug of ["nhaxasilk", "son-thuy-silk", "thuc-lien-silk"]) {
    const workshop = findReferenceWorkshop(slug);
    assert.ok(workshop);
    assert.equal(workshop.visitorStatusUnknown, true);
  }
  assert.equal(findReferenceWorkshop("nhaxasilk").location.latitude, undefined);
  assert.equal(findReferenceWorkshop("thuc-lien-silk").location.latitude, undefined);
});
