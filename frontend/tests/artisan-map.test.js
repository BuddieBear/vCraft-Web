import assert from "node:assert/strict";
import test from "node:test";
import { filterMapWorkshops, formatCoordinates, workshopPoint } from "../src/pages/artisan-map.page.js";

test("map search matches Vietnamese workshop names and combines with the visitor filter", () => {
  const point = { latitude: 20.66, longitude: 106.02 };
  const open = { ...point, workshopName: "Lụa Đông Hà", isOpenForVisitors: true };
  const closed = { ...point, workshopName: "Đông Sơn", isOpenForVisitors: false };
  const other = { workshopName: "Sơn Thúy", address: "Đông Hà", isOpenForVisitors: true };
  const all = [open, closed, other];
  assert.deepEqual(filterMapWorkshops(all, "  DONG   ha "), [open]);
  assert.deepEqual(filterMapWorkshops(all, "ĐÔNG".normalize("NFD")), [open, closed]);
  assert.deepEqual(filterMapWorkshops(all, "dong", true), [open]);
  assert.deepEqual(filterMapWorkshops(all, "dong son", true), []);
  assert.deepEqual(filterMapWorkshops(all, "thuy"), [other]);
  assert.deepEqual(filterMapWorkshops(all, "", true), [open, other]);
  assert.deepEqual(filterMapWorkshops(all, "  "), all);
});

test("workshop coordinates accept finite numbers within geographic bounds and format five decimal places", () => {
  for (const [latitude, longitude, expected] of [
    [20.6644888, 106.019715, [20.6644888, 106.019715]],
    [" 20.6644888 ", "106.019715", [20.6644888, 106.019715]],
    [-90, -180, [-90, -180]],
    ["90", "180", [90, 180]],
    [0, "0", [0, 0]],
  ]) assert.deepEqual(workshopPoint({ latitude, longitude }), expected);
  for (const invalid of [null, undefined, "", "   ", NaN, Infinity, true, [], "abc"]) {
    assert.equal(workshopPoint({ latitude: invalid, longitude: 106 }), null);
    assert.equal(workshopPoint({ latitude: 20, longitude: invalid }), null);
    assert.equal(formatCoordinates([invalid, 106]), "");
  }
  for (const invalid of [null, undefined, {}, { latitude: 91, longitude: 106 }, { latitude: 20, longitude: -181 }]) {
    assert.equal(workshopPoint(invalid), null);
  }
  assert.equal(formatCoordinates([20.6644888, 106.019715]), "20.66449, 106.01972");
  assert.equal(formatCoordinates(["90", "-180"]), "90.00000, -180.00000");
  assert.equal(formatCoordinates([0, 0]), "0.00000, 0.00000");
  for (const invalid of [null, undefined, "", [], [90], [91, 106], [20, -181]]) {
    assert.equal(formatCoordinates(invalid), "");
  }
});

test("storefront workshop list follows every page including an exact multiple", async t => {
  const { loadRegisteredWorkshops } = await import("../src/data/storefront-workshops.js");
  for (const total of [100, 101, 200]) {
    const rows = Array.from({ length: total }, (_, id) => ({ id }));
    let calls = 0;
    const fetchPage = async path => {
      const page = Number(new URL(path, "http://localhost").searchParams.get("page"));
      assert.equal(page, ++calls);
      return { data: rows.slice((page - 1) * 100, page * 100), pagination: { hasNext: page * 100 < total } };
    };
    assert.deepEqual(await loadRegisteredWorkshops(undefined, fetchPage), rows);
    assert.equal(calls, Math.ceil(total / 100));
  }
});
