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
