import assert from "node:assert/strict";
import test from "node:test";
import { formatCoordinates, workshopPoint } from "../src/pages/artisan-map.page.js";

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
