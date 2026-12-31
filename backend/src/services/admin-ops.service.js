import { listAuditLogs } from "../repositories/audit-log.repository.js";
import {
    createCategoryTransaction,
    deleteCategoryTransaction,
    listAdminBatches,
    listAdminBuyers,
    listAdminCategories,
    listAdminProducts,
    updateBatchVisibilityTransaction,
    updateBuyerStatusTransaction,
    updateCategoryTransaction,
    updateProductVisibilityTransaction,
} from "../repositories/admin-ops.repository.js";
import { publishNotificationsCreated, revokeSessionStreams } from "../realtime/notification-stream.js";

function buildPagination(page, limit, total) {
    const totalPages = total > 0 ? Math.ceil(total / limit) : 0;
    return {
        page,
        limit,
        total,
        totalPages,
        hasNext: totalPages > 0 && page < totalPages,
        hasPrev: page > 1 && totalPages > 0,
    };
}

function normalizeOptionalText(value) {
    if (value === undefined) return undefined;
    if (value === null) return null;
    const trimmed = String(value).trim();
    return trimmed.length ? trimmed : null;
}

export async function getAdminAuditLogs({ page = 1, limit = 24, action, targetTable, userId } = {}) {
    const { items, total } = await listAuditLogs({
        page,
        limit,
        action: action?.trim() || undefined,
        targetTable: targetTable?.trim() || undefined,
        userId: userId || undefined,
    });
    return {
        data: items,
        pagination: buildPagination(page, limit, total),
    };
}

export async function getAdminBuyers({ page = 1, limit = 24, q, status = "ALL" } = {}) {
    const { items, total } = await listAdminBuyers({
        page,
        limit,
        q: q?.trim() || undefined,
        status,
    });
    return {
        data: items,
        pagination: buildPagination(page, limit, total),
    };
}

export async function changeBuyerStatus(adminId, buyerId, { isActive, reason }) {
    const { buyer, revokedSessions } = await updateBuyerStatusTransaction(adminId, buyerId, {
        isActive,
        reason: normalizeOptionalText(reason) ?? undefined,
    });
    if (revokedSessions) {
        revokeSessionStreams(buyerId);
    }
    return buyer;
}

export async function getAdminProducts({ page = 1, limit = 24, q, status = "ALL" } = {}) {
    const { items, total } = await listAdminProducts({
        page,
        limit,
        q: q?.trim() || undefined,
        status,
    });
    return {
        data: items,
        pagination: buildPagination(page, limit, total),
    };
}

export async function changeProductVisibility(adminId, productId, { isPublished, reason }) {
    const { product, notification } = await updateProductVisibilityTransaction(adminId, productId, {
        isPublished,
        reason: normalizeOptionalText(reason) ?? undefined,
    });
    if (notification) {
        publishNotificationsCreated([notification]);
    }
    return product;
}

export async function getAdminCategories({ page = 1, limit = 24 } = {}) {
    const { items, total } = await listAdminCategories({ page, limit });
    return {
        data: items,
        pagination: buildPagination(page, limit, total),
    };
}

export async function createAdminCategory(adminId, { name, slug, description, thumbnailUrl }) {
    return createCategoryTransaction(adminId, {
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
        description: normalizeOptionalText(description) ?? null,
        thumbnailUrl: normalizeOptionalText(thumbnailUrl) ?? null,
    });
}

export async function updateAdminCategory(adminId, categoryId, body) {
    const patch = {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.slug !== undefined ? { slug: body.slug.trim().toLowerCase() } : {}),
        ...(body.description !== undefined ? { description: normalizeOptionalText(body.description) } : {}),
        ...(body.thumbnailUrl !== undefined ? { thumbnailUrl: normalizeOptionalText(body.thumbnailUrl) } : {}),
    };
    return updateCategoryTransaction(adminId, categoryId, patch);
}

export async function deleteAdminCategory(adminId, categoryId) {
    return deleteCategoryTransaction(adminId, categoryId);
}

export async function getAdminBatches({ page = 1, limit = 20, q, status = "ALL" } = {}) {
    const { rows, counts } = await listAdminBatches({
        skip: (page - 1) * limit,
        take: limit + 1,
        q: q?.trim() || undefined,
        status,
    });
    return {
        data: rows.slice(0, limit),
        pagination: { page, limit, hasNext: page < 10000 && rows.length > limit },
        counts,
    };
}

export async function changeBatchVisibility(adminId, batchId, { isHidden, reason }) {
    const { batch, notification } = await updateBatchVisibilityTransaction(adminId, batchId, {
        isHidden,
        reason: normalizeOptionalText(reason) ?? undefined,
    });
    if (notification) {
        publishNotificationsCreated([notification]);
    }
    return batch;
}
