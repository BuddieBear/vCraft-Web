import { findNewsBySlug, listNews, listAdminNews, createNews, updateNews, deleteNews } from "../repositories/news.repository.js";
import { ApiError } from "../middlewares/api-error.js";

function invalidPublishedAtError() {
    return new ApiError(400, "VALIDATION_ERROR", "Thời điểm đăng không hợp lệ.", [
        { name: "publishedAt", message: "Thời điểm đăng không hợp lệ." },
    ]);
}

function normalizePublishedAt(value) {
    if (value === undefined || value === null) return value;
    if (value instanceof Date) {
        if (!Number.isFinite(value.getTime())) throw invalidPublishedAtError();
        return value;
    }
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (!trimmed || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed)) throw invalidPublishedAtError();
        const parsed = new Date(trimmed);
        if (!Number.isFinite(parsed.getTime())) throw invalidPublishedAtError();
        return parsed;
    }
    throw invalidPublishedAtError();
}

function normalizeNewsData(data = {}) {
    const normalized = {};
    for (const [key, value] of Object.entries(data)) {
        if (value === undefined) continue;
        normalized[key] = key === "publishedAt" ? normalizePublishedAt(value) : value;
    }
    return normalized;
}

export function getNews(slug) {
    return findNewsBySlug(slug);
}
export function listPublishedNews(options) {
    return listNews(options);
}
export function getAdminNews(options) {
    return listAdminNews(options);
}
export function publishNews(userId, data) {
    return createNews(userId, normalizeNewsData(data));
}
export async function editNews(userId, id, data) {
    const item = await updateNews(userId, id, normalizeNewsData(data));
    if (!item) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy tin tức.");
    return item;
}
export async function removeNews(userId, id, expectedVersion) {
    if (!(await deleteNews(userId, id, expectedVersion)).count) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy tin tức.");
}
