import { findPublicArtisan, listPublicArtisans, listStorefrontArtisanIds, findStorefrontArtisanMeta, findOwnWorkshop, updateOwnWorkshop, addOwnCertificate, deleteOwnCertificate, resubmitWorkshop } from "../repositories/artisans.repository.js";
import { ApiError } from "../middlewares/api-error.js";

export function listArtisans(options) {
    return listPublicArtisans(options);
}

export function getArtisan(id, storefront) {
    return findPublicArtisan(id, storefront);
}

export function listStorefrontWorkshopEntries() {
    return listStorefrontArtisanIds();
}

export function getStorefrontWorkshopMeta(id) {
    return findStorefrontArtisanMeta(id);
}

export async function getMyWorkshop(userId) {
    const result = await findOwnWorkshop(userId);
    if (!result) {
        throw new ApiError(404, "NOT_FOUND", "Không tìm thấy hồ sơ xưởng.");
    }
    return result;
}

export async function updateMyWorkshop(userId, data) {
    const result = await updateOwnWorkshop(userId, data);
    if (!result) {
        throw new ApiError(404, "NOT_FOUND", "Không tìm thấy hồ sơ xưởng.");
    }
    return result;
}

export async function resubmitMyWorkshop(userId, expectedVersion) {
    const result = await resubmitWorkshop(userId, expectedVersion);
    if (!result.count) throw new ApiError(409, "CONFLICT", "Chỉ nộp lại hồ sơ sau khi hồ sơ bị từ chối.");
    return getMyWorkshop(userId);
}

export async function createCertificate(userId, data) {
    const result = await addOwnCertificate(userId, data);
    if (!result) {
        throw new ApiError(404, "NOT_FOUND", "Không tìm thấy hồ sơ xưởng.");
    }
    return result;
}
export async function removeCertificate(userId, id) {
    const result = await deleteOwnCertificate(userId, id);
    if (!result.count) {
        throw new ApiError(404, "NOT_FOUND", "Không tìm thấy chứng nhận.");
    }
}
