import assert from "node:assert/strict";
import test from "node:test";
import { workshopReferences } from "../../backend/src/data/workshop-references.js";
import { locationNote } from "../src/data/location-note.js";

test("#76: each pin states how far it can be trusted and missing coordinates get contact guidance", () => {
  const note = slug => {
    const { location } = workshopReferences.find(workshop => workshop.slug === slug);
    return locationNote(location, Number.isFinite(location.latitude));
  };
  const address = note("vu-viet-silk");
  assert.match(address.text, /^Độ chính xác: địa chỉ\. Vị trí theo Google Maps, khác bản đồ trên website.*Kiểm tra ngày .*2026\.$/);
  assert.deepEqual(address.links, [{ href: "https://maps.app.goo.gl/EpQwQpiZJ8EZ3CK46", label: "Nguồn tọa độ: Google Maps" }]);
  for (const slug of ["son-thuy-silk", "htx-hong-tien"]) {
    assert.match(note(slug).text, /Vị trí chung của làng Nha Xá, không phải vị trí xưởng/);
    assert.equal(note(slug).links[0].label, "Nguồn tọa độ: idtc.moit.gov.vn");
  }
  assert.deepEqual(locationNote({ registered: true }, true), { text: "Vị trí theo hồ sơ xưởng, chưa có nguồn đối chiếu.", links: [] });
  assert.deepEqual(note("mon-silk").links, [{ href: "tel:0983348620", label: "Gọi 0983348620" }]);
  const sourceOnly = note("hong-duc-silk");
  assert.match(sourceOnly.text, /^Chưa có tọa độ công khai\./);
  assert.equal(sourceOnly.links[0].label, "Xem trang nguồn của cơ sở");
  for (const workshop of workshopReferences.filter(item => !Number.isFinite(item.location.latitude))) {
    assert.ok(note(workshop.slug).links.length, workshop.slug);
  }
});
