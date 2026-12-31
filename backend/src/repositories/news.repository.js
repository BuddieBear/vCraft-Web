import { ApiError } from "../middlewares/api-error.js";
import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";

const summaryFields = { id: true, slug: true, title: true, category: true, thumbnailUrl: true, isPinned: true, publishedAt: true };
const listSelect = { ...summaryFields, content: true };

export function buildNewsExcerpt(content, maxLength = 200) {
    const clean = String(content ?? "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    if (clean.length <= maxLength) return clean;
    return clean.slice(0, Math.max(0, maxLength - 1)).trimEnd() + "…";
}

function toNewsSummary({ content, ...item }) {
    return { ...item, excerpt: buildNewsExcerpt(content) };
}

function searchPage(findIds, options, select) {
    return prisma.$transaction(async tx => {
        const ids = (await findIds(tx, options)).map(row => row.id);
        if (!ids.length) return [];
        const items = await tx.communityNews.findMany({ where: { id: { in: ids } }, select });
        const byId = new Map(items.map(item => [item.id, item]));
        return ids.map(id => byId.get(id));
    }, { isolationLevel: "RepeatableRead" });
}

function omitUndefined(data = {}) {
    return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
}

export async function listNews({ skip = 0, take = 24, category, q } = {}) {
    const now = new Date();
    const rows = q
        ? await searchPage(db.newsSearch.findMatchingPublicNewsIds, { skip, take, category, q, now }, listSelect)
        : await prisma.communityNews.findMany({
            where: { publishedAt: { not: null, lte: now }, category },
            select: listSelect,
            orderBy: [{ isPinned: "desc" }, { publishedAt: "desc" }, { id: "desc" }], skip, take,
        });
    return rows.map(toNewsSummary);
}

export function listPublishedSlugs() {
    return prisma.communityNews.findMany({ where: { publishedAt: { not: null, lte: new Date() } }, select: { slug: true } });
}

export function findNewsBySlug(slug) {
    return prisma.communityNews.findFirst({
        where: { slug, publishedAt: { not: null, lte: new Date() } },
        select: { ...summaryFields, content: true },
    });
}

export function listAdminNews({ skip = 0, take = 24, category, status = "ALL", q } = {}) {
    const now = new Date();
    if (q) return searchPage(db.newsSearch.findMatchingAdminNewsIds, { skip, take, category, status, q, now });
    const publishedAt = { PUBLISHED: { not: null, lte: now }, DRAFT: null, SCHEDULED: { not: null, gt: now } };
    return prisma.communityNews.findMany({
        where: { category, publishedAt: publishedAt[status] },
        orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }, { id: "desc" }], skip, take,
    });
}
export function createNews(adminId, data) {
    const record = omitUndefined(data);
    return prisma.$transaction(async (tx) => {
        const item = await tx.communityNews.create({ data: { ...record, authorAdminId: adminId } });
        await tx.auditLog.create({ data: { userId: adminId, action: "NEWS_CREATED", targetTable: "community_news", targetRecordId: item.id } });
        return item;
    });
}
export function updateNews(adminId, id, { expectedVersion, ...data }) {
    const patch = omitUndefined(data);
    return prisma.$transaction(async (tx) => {
        const result = await tx.communityNews.updateMany({
            where: { id, revision: expectedVersion }, data: { ...patch, revision: { increment: 1 } },
        });
        if (!result.count) {
            if (!await tx.communityNews.count({ where: { id } })) return null;
            throw new ApiError(409, "NEWS_CHANGED", "Bài viết đã thay đổi. Hãy tải lại và kiểm tra nội dung, thời điểm đăng trước khi lưu.");
        }
        await tx.auditLog.create({ data: { userId: adminId, action: "NEWS_UPDATED", targetTable: "community_news", targetRecordId: id } });
        return tx.communityNews.findUnique({ where: { id } });
    });
}
export function deleteNews(adminId, id, expectedVersion) {
    return prisma.$transaction(async (tx) => {
        const result = await tx.communityNews.deleteMany({ where: { id, revision: expectedVersion } });
        if (!result.count && await tx.communityNews.count({ where: { id } })) {
            throw new ApiError(409, "NEWS_CHANGED", "Bài viết đã thay đổi. Hãy tải lại và kiểm tra nội dung trước khi xóa.");
        }
        if (result.count) await tx.auditLog.create({ data: { userId: adminId, action: "NEWS_DELETED", targetTable: "community_news", targetRecordId: id } });
        return result;
    });
}
