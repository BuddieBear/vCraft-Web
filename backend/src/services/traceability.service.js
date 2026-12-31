import {
    findBatchTimeline, findUploadBatch, findPublishedImage, listProductLots,
    listRecentPublicLots,
    createOwnedBatch,
    listOwnedBatches,
    addOwnedLog,
    completeOwnedBatch,
    editOwnedLog,
    updateOwnedStandaloneBatch,
    cancelOwnedStandaloneBatch,
    cancelOwnedAssignmentBatch,
    updateOwnedStartDate,
} from "../repositories/traceability.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { batchLandingUrl } from "../config/trace-url.js";
import { findPublicProductBySlug } from "../repositories/products.repository.js";
import { findReferenceProduct } from "../data/workshop-references.js";
import { productProduction } from "../../../frontend/src/data/product-production.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";

export async function getPublicProductionProduct(slug, reference) {
    if (!reference) return findPublicProductBySlug(slug, { historical: true });
    if (!productProduction({ slug }, { reference }).length) return null;
    const product = findReferenceProduct(slug);
    return product && { ...product, mediaUrls: [product.image], artisan: { workshopName: product.workshopName } };
}
export function getBuyerPurchasedBatch(code, buyerId) { return findBatchTimeline(code, buyerId); }
export function getPublicBatch(code) { return findBatchTimeline(code); }
export function getProductLots(productId) { return listProductLots(productId); }
export function getRecentPublicLots() { return listRecentPublicLots(24); }
export function canUploadEvidence(userId, id) { return findUploadBatch(userId, id); }
export function isPublishedEvidence(id, filename, legacy) { return findPublishedImage(id, filename, legacy); }

export async function getMyBatches(userId, options) {
    return (await listOwnedBatches(userId, options)).map(batch => ({
        ...batch, qrCodeUrl: batchLandingUrl(batch.batchCode),
    }));
}
// A declared production day: a real calendar day in Vietnam time, today at the latest.
function pastDay(value, field, code, message) {
    const day = new Date(`${value}T00:00:00+07:00`);
    if (!Number.isFinite(day.valueOf()) || value < "0001-01-01" || vietnamToday(day) !== value || value > vietnamToday()) {
        throw new ApiError(400, code, message, [{ name: field, message }]);
    }
    return day;
}

// The DATE column keeps the UTC date part of the value.
function startDate(value) {
    pastDay(value, "startedAt", "INVALID_START_DATE", "Chọn ngày bắt đầu sản xuất hợp lệ, tối đa đến hôm nay.");
    return new Date(`${value}T00:00:00.000Z`);
}

export async function createBatch(userId, { startedAt, ...data }) {
    const result = await createOwnedBatch(userId, { ...data, ...(startedAt && { startedAt: startDate(startedAt) }), qrCodeUrl: batchLandingUrl(data.batchCode) });
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy sản phẩm hoặc phân công hợp lệ.");
    return result;
}

export async function updateBatchStartDate(userId, batchId, { startedAt }) {
    const result = await updateOwnedStartDate(userId, batchId, startDate(startedAt));
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy lô đang sản xuất.");
    return result;
}

function logDate(loggedOn) {
    return loggedOn === undefined ? undefined
        : pastDay(loggedOn, "loggedOn", "INVALID_LOG_DATE", "Chọn ngày công đoạn hợp lệ, tối đa đến hôm nay.");
}

export async function createBatchLog(userId, batchId, { loggedOn, ...data }) {
    const result = await addOwnedLog(userId, batchId, { ...data, loggedAt: logDate(loggedOn) });
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy lô đang sản xuất.");
    return result;
}
export async function finishBatch(userId, batchId) {
    const result = await completeOwnedBatch(userId, batchId);
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy lô đang sản xuất.");
    return result;
}
export async function updateStandaloneBatch(userId, batchId, data) {
    const result = await updateOwnedStandaloneBatch(userId, batchId, data);
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy lô tự sản xuất hợp lệ.");
    return result;
}
export async function cancelBatch(userId, batchId, options = {}) {
    const result = await cancelOwnedAssignmentBatch(userId, batchId);
    if (result) return result;
    const standalone = await cancelOwnedStandaloneBatch(userId, batchId, options);
    if (!standalone) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy lô sản xuất hợp lệ.");
    return standalone;
}
export async function updateBatchLog(userId, batchId, logId, { loggedOn, ...data }) {
    const result = await editOwnedLog(userId, batchId, logId, { ...data, loggedAt: logDate(loggedOn) });
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy công đoạn đang sản xuất.");
    return result;
}
