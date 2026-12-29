// Điểm làng Nha Xá và bán kính Ban quản lý dùng để đối chiếu tọa độ hồ sơ xưởng khi duyệt (#74).
export const NHA_XA_VILLAGE_POINT = Object.freeze({ latitude: 20.663089, longitude: 106.015528 });
export const NHA_XA_AREA_RADIUS_KM = 5;
export const OUTSIDE_AREA_WARNING = "Ngoài khu vực Nha Xá, cần kiểm tra";

export function checkVillageArea({ latitude, longitude }) {
    const radians = degrees => Number(degrees) * Math.PI / 180;
    const { latitude: villageLatitude, longitude: villageLongitude } = NHA_XA_VILLAGE_POINT;
    const haversine = Math.sin((radians(latitude) - radians(villageLatitude)) / 2) ** 2
        + Math.cos(radians(villageLatitude)) * Math.cos(radians(latitude)) * Math.sin((radians(longitude) - radians(villageLongitude)) / 2) ** 2;
    const distanceKm = 2 * 6371 * Math.asin(Math.sqrt(haversine));
    // Shown rounded up, so a flagged profile never reads as being on the threshold; the flag uses the exact value.
    return { outsideArea: distanceKm > NHA_XA_AREA_RADIUS_KM, distanceKm: Math.ceil(distanceKm * 100) / 100 };
}
