import assert from "node:assert/strict";
import test from "node:test";
import { checkVillageArea, NHA_XA_AREA_RADIUS_KM, NHA_XA_VILLAGE_POINT } from "../../src/data/village-area.js";

test("coordinates are flagged only beyond 5 km from the Nha Xa village point (#74)", () => {
    const { latitude, longitude } = NHA_XA_VILLAGE_POINT;
    assert.equal(NHA_XA_AREA_RADIUS_KM, 5);
    assert.deepEqual(checkVillageArea(NHA_XA_VILLAGE_POINT), { outsideArea: false, distanceKm: 0 });
    // One degree of latitude is about 111.195 km, so these sit either side of the line.
    assert.deepEqual(checkVillageArea({ latitude: latitude + 0.0449, longitude }), { outsideArea: false, distanceKm: 5 });
    assert.deepEqual(checkVillageArea({ latitude: latitude + 0.0451, longitude }), { outsideArea: true, distanceKm: 5.02 });
    // 4.999991 km and 5.000102 km: the second is flagged and must not read as the 5 km threshold.
    assert.deepEqual(checkVillageArea({ latitude: latitude + 0.044966, longitude }), { outsideArea: false, distanceKm: 5 });
    assert.deepEqual(checkVillageArea({ latitude: latitude + 0.044967, longitude }), { outsideArea: true, distanceKm: 5.01 });
    assert.equal(checkVillageArea({ latitude: "16.05", longitude: "108.2" }).outsideArea, true);
});
