import {
    findBuyerTimelineByBatchCode,
    findPrivateImageBatch,
    findPrivateTimelineByBatchCode,
    findPublicTimelineByBatchCode,
    listPublicProductBatches,
    listRecentPublicBatches,
    createOwnedBatch,
    listOwnedBatches,
    addOwnedLog,
    completeOwnedBatch,
    editOwnedLog,
    cancelOwnedAssignmentBatch,
} from "../repositories/traceability.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { batchLandingUrl, privateBatchLandingUrl } from "../config/trace-url.js";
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
export function getPublicTimeline(code, options) { return findPublicTimelineByBatchCode(code, options); }
export function getProductBatches(slug) { return listPublicProductBatches(slug); }
export function getRecentPublicBatches() { return listRecentPublicBatches(); }
export function getBuyerPurchasedBatch(code, buyerId) { return findBuyerTimelineByBatchCode(code, buyerId); }

/**
 * Chỉ Buyer sở hữu đơn hoặc Artisan chủ xưởng được xem timeline/ảnh QR riêng tư;
 * route gửi các tài nguyên này với Cache-Control: private, no-store.
 * @param {string} code @param {object} user @returns {Promise<object|null>} Timeline được phân quyền.
 */
export function getPrivateBatchTimeline(code, user) { return findPrivateTimelineByBatchCode(code, user); }

/** @param {object} user @param {string} batchId @param {object} [options] @returns {Promise<object|null>} Bản ghi ảnh đã được kiểm tra quyền. */
export function canAccessPrivateBatchImage(user, batchId, options) { return findPrivateImageBatch(user, batchId, options); }
export async function getMyBatches(userId, options) {
    return (await listOwnedBatches(userId, options)).map(batch => batch.orderAssignmentId
        ? { ...batch, qrCodeUrl: privateBatchLandingUrl(batch.batchCode) }
        : batch);
}
export async function createBatch(userId, data) {
    const qrCodeUrl = batchLandingUrl(data.batchCode);
    const result = await createOwnedBatch(userId, { ...data, qrCodeUrl }, privateBatchLandingUrl(data.batchCode));
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy sản phẩm hoặc phân công hợp lệ.");
    return result;
}

function logDate(loggedOn) {
    if (loggedOn === undefined) return undefined;
    const loggedAt = new Date(`${loggedOn}T00:00:00+07:00`);
    if (!Number.isFinite(loggedAt.valueOf()) || loggedOn < "0001-01-01" || vietnamToday(loggedAt) !== loggedOn || loggedOn > vietnamToday()) {
        throw new ApiError(400, "INVALID_LOG_DATE", "Chọn ngày công đoạn hợp lệ, tối đa đến hôm nay.");
    }
    return loggedAt;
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
export async function cancelBatch(userId, batchId) {
    const result = await cancelOwnedAssignmentBatch(userId, batchId);
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy lô của phần hàng.");
    return result;
}
export async function updateBatchLog(userId, batchId, logId, { loggedOn, ...data }) {
    const result = await editOwnedLog(userId, batchId, logId, { ...data, loggedAt: logDate(loggedOn) });
    if (!result) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy công đoạn đang sản xuất.");
    return result;
}
