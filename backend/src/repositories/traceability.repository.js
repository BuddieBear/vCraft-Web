import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { defaultStageCodes, productionStepTitles, usesDefaultProductionSteps } from "../../../frontend/src/data/production-steps.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { batchImageParts, batchImagePath, publicImageFilename } from "../../../frontend/src/data/batch-media.js";
import { ApiError } from "../middlewares/api-error.js";
import { legacyImageExists, privateImageExists } from "../config/media-storage.js";

const timelineFields = {
    batchCode: true,
    status: true,
    startedAt: true,
    createdAt: true,
    productionSteps: true,
    product: { select: { slug: true, name: true, description: true, culturalStory: true, artisan: { select: { workshopName: true } } } },
    logs: {
        orderBy: [{ stepOrder: "asc" }, { loggedAt: "asc" }, { id: "asc" }],
        select: { stage: true, stageTitle: true, description: true, evidenceImageUrls: true, loggedAt: true, createdAt: true, stepOrder: true },
    },
};

const buyerBatchScope = buyerId => ({ quotationRequest: { buyerId, status: { in: ["BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED"] } } });

const editableOwner = userId => ({
    product: { artisan: { userId, verificationStatus: "APPROVED", user: { isActive: true, role: "ARTISAN" } } },
});

export const editableStandaloneOwner = userId => ({
    product: { artisan: { userId, verificationStatus: "APPROVED", isSuspended: false, user: { isActive: true, role: "ARTISAN" } } },
});

export const editableBatchOwner = userId => ({
    OR: [
        { orderAssignmentId: null, ...editableStandaloneOwner(userId) },
        { orderAssignmentId: { not: null }, ...editableOwner(userId) },
    ],
});

function privateLog(batchId, log) {
    return { ...log, evidenceImageUrls: log.evidenceImageUrls.flatMap(url => {
        const filename = publicImageFilename(url);
        if (filename) return [batchImagePath(batchId, filename, true)];
        return batchImageParts(url)?.batchId === batchId ? [url] : [];
    }) };
}

const activeBatch = { status: { in: ["IN_PROGRESS", "COMPLETED"] }, isHidden: false };

export async function listRecentPublicLots(limit = 24) {
    const rows = await prisma.productBatch.findMany({
        where: {
            ...activeBatch,
            logs: { some: {} },
            product: {
                isPublished: true,
                artisan: {
                    verificationStatus: "APPROVED",
                    isSuspended: false,
                    user: { isActive: true, role: "ARTISAN" },
                },
            },
        },
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }, { id: "asc" }],
        take: limit,
        select: {
            batchCode: true,
            status: true,
            totalQuantity: true,
            startedAt: true,
            createdAt: true,
            productionSteps: true,
            product: {
                select: {
                    id: true,
                    name: true,
                    slug: true,
                    saleUnit: true,
                    artisan: { select: { id: true, workshopName: true } },
                },
            },
            logs: {
                orderBy: [{ stepOrder: "asc" }, { loggedAt: "asc" }, { id: "asc" }],
                select: { stepOrder: true, stageTitle: true, loggedAt: true },
            },
            _count: { select: { logs: true } },
        },
    });
    return rows.map(({ batchCode, status, totalQuantity, startedAt, createdAt, productionSteps, product, logs, _count }) => ({
        batchCode,
        status,
        totalQuantity,
        startedAt,
        createdAt,
        productionSteps,
        product,
        logs,
        logCount: _count.logs,
    }));
}

export function listProductLots(productId) {
    return prisma.productBatch.findMany({
        where: { productId, ...activeBatch },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: { batchCode: true, status: true, _count: { select: { logs: true } } },
    });
}

export async function findBatchTimeline(batchCode, buyerId) {
    const normalized = batchCode.trim();
    const scope = buyerId ? {
        OR: [
            { orderAssignment: buyerBatchScope(buyerId) },
            { retailLots: { some: { item: { order: { buyerId } } } } },
        ],
    } : {};
    const filter = { ...activeBatch, ...scope };
    const select = {
        ...timelineFields,
        id: true,
        product: { select: { ...timelineFields.product.select, mediaUrls: true } },
    };
    const exact = await prisma.productBatch.findFirst({
        where: { batchCode: normalized, ...filter },
        select,
    });
    const batch = exact || await prisma.productBatch.findFirst({
        where: { batchCode: { equals: normalized, mode: "insensitive" }, ...filter },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select,
    });
    if (!batch) return null;
    const { id, ...timeline } = batch;
    return { ...timeline, logs: timeline.logs.map(log => privateLog(id, log)) };
}

export function isLegacyPrivateImage(filename) {
    return prisma.privateLegacyImage.findUnique({ where: { filename }, select: { filename: true } });
}

export function findUploadBatch(userId, id) {
    return prisma.productBatch.findFirst({
        where: { id, status: "IN_PROGRESS", ...editableBatchOwner(userId) },
        select: { id: true },
    });
}

// An uploaded file becomes public only once attached to a visible log.
export function findPublishedImage(id, filename, legacy) {
    const url = legacy ? `/uploads/${filename}` : batchImagePath(id, filename);
    return prisma.productBatch.findFirst({
        where: { id, ...activeBatch, logs: { some: { evidenceImageUrls: { has: url } } } },
        select: { id: true },
    });
}

// Prisma ghi cột DATE bằng phần ngày UTC của Date.
function productionDate() {
    return new Date(vietnamToday() + "T00:00:00.000Z");
}

export function createOwnedBatch(userId, data) {
    return prisma.$transaction(async (tx) => {
        if (!data.orderAssignmentId && !(await db.locks.lockTradingArtisan(tx, userId)).length) return null;
        const product = await tx.product.findFirst({ where: { id: data.productId, artisan: { userId, verificationStatus: "APPROVED", user: { isActive: true, role: "ARTISAN" } } }, select: { artisanId: true, productionSteps: true } });
        if (!product) return null;
        await db.locks.lockBatchCode(tx, data.batchCode);
        const duplicate = await tx.productBatch.findFirst({
            where: { batchCode: { equals: data.batchCode, mode: "insensitive" } },
            select: { id: true },
        });
        if (duplicate) throw new ApiError(409, "BATCH_CODE_TAKEN", "Mã lô này đã tồn tại (không phân biệt chữ hoa/thường).");
        const batch = { ...data, startedAt: data.startedAt ?? productionDate(), productionSteps: productionStepTitles(product.productionSteps) };
        if (data.orderAssignmentId) {
            await db.locks.lockAssignment(tx, data.orderAssignmentId);
            const assignment = await tx.orderAssignment.findFirst({
                where: { id: data.orderAssignmentId, artisanId: product.artisanId, status: "IN_PRODUCTION" },
                select: { id: true, allocatedQuantity: true },
            });
            if (!assignment) return null;
            const existing = await tx.productBatch.aggregate({ where: { orderAssignmentId: assignment.id, status: { not: "CANCELLED" } }, _sum: { totalQuantity: true } });
            if ((existing._sum.totalQuantity ?? 0) + data.totalQuantity > assignment.allocatedQuantity) throw new Error("Batch exceeds allocated quantity");
        }
        return tx.productBatch.create({ data: batch });
    });
}
export async function listOwnedBatches(userId, { skip, take, assignmentId, productId }) {
    const batches = await prisma.productBatch.findMany({
        where: {
            product: { artisan: { userId, user: { isActive: true, role: "ARTISAN" } } },
            ...(productId && { productId }),
            ...(assignmentId && { orderAssignmentId: assignmentId, status: { not: "CANCELLED" } }),
        },
        include: {
            logs: { orderBy: { stepOrder: "asc" } },
            ...((assignmentId || productId) && { product: { select: { isPublished: true } }, _count: { select: { logs: true } } }),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take,
    });
    const batchIds = batches.map(batch => batch.id);
    const allocations = batchIds.length
        ? await prisma.retailItemLot.groupBy({
            by: ["batchId"],
            where: { batchId: { in: batchIds } },
            _sum: { quantity: true },
        })
        : [];
    const allocatedByBatch = new Map(allocations.map(row => [row.batchId, row._sum.quantity ?? 0]));
    return batches.map(batch => ({
        ...batch,
        allocatedQuantity: allocatedByBatch.get(batch.id) ?? 0,
        logs: batch.logs.map(log => privateLog(batch.id, log)),
    }));
}
const editableBatch = userId => ({ ...editableBatchOwner(userId), status: "IN_PROGRESS" });

async function logImages(batch, urls = [], previous = []) {
    const checked = [];
    for (const url of urls) {
        const privateImage = batchImageParts(url);
        if (privateImage?.batchId === batch.id) {
            const path = privateImage.legacy ? `/uploads/${privateImage.filename}` : url;
            if ((privateImage.legacy && previous.includes(path)) || (!privateImage.legacy && await privateImageExists(batch.id, privateImage.filename))) {
                checked.push(path);
                continue;
            }
            throw new ApiError(400, "INVALID_BATCH_IMAGE", "Chọn ảnh đã tải lên cho công đoạn của chính lô này.");
        } else {
            throw new ApiError(400, "INVALID_BATCH_IMAGE", "Chọn ảnh đã tải lên từ nhật ký của lô này.");
        }
    }
    return checked;
}

const dayText = day => day.split("-").reverse().join("/");

// Start date ≤ first stage ≤ later stages, compared as Vietnam calendar days. Completion is
// always "today", and no date can be in the future, so it needs no separate check.
function checkLogOrder(date, startedAt, previous, next) {
    const day = vietnamToday(date);
    const start = vietnamToday(startedAt);
    if (day < start) {
        const message = `Công đoạn ngày ${dayText(day)} trước ngày bắt đầu sản xuất ${dayText(start)}. Nếu việc làm bắt đầu sớm hơn, hãy sửa ngày bắt đầu của lô trước.`;
        throw new ApiError(409, "LOG_BEFORE_START", message, [{ name: "loggedOn", message }]);
    }
    if ((previous && day < vietnamToday(previous.loggedAt)) || (next && day > vietnamToday(next.loggedAt))) {
        const message = "Ngày công đoạn phải theo thứ tự sản xuất. Kiểm tra ngày bước trước và bước sau.";
        throw new ApiError(409, "LOG_DATE_ORDER", message, [{ name: "loggedOn", message }]);
    }
}

// A hidden lot is evidence the board is looking at: it cannot be altered or cancelled by the
// workshop. Adding a stage and completing stay open, they only append and the lot stays hidden.
// Call with a row read after lockProductBatch, which makes a hide in flight finish first.
function refuseHidden(batch) {
    if (batch?.isHidden) throw new ApiError(409, "BATCH_HIDDEN", "Lô này đang bị Ban quản lý ẩn nên chưa thể sửa hoặc hủy. Hãy liên hệ Ban quản lý để được hiển thị lại.");
}

export function updateOwnedStartDate(userId, batchId, startedAt) {
    return prisma.$transaction(async tx => {
        await db.locks.lockProductBatch(tx, batchId);
        const batch = await tx.productBatch.findFirst({ where: { id: batchId, ...editableBatch(userId) }, select: { isHidden: true } });
        if (!batch) return null;
        refuseHidden(batch);
        const first = await tx.batchLog.findFirst({ where: { batchId }, orderBy: { loggedAt: "asc" }, select: { loggedAt: true } });
        if (first && vietnamToday(startedAt) > vietnamToday(first.loggedAt)) {
            const message = `Ngày bắt đầu không được sau ngày công đoạn sớm nhất (${dayText(vietnamToday(first.loggedAt))}).`;
            throw new ApiError(409, "LOG_DATE_ORDER", message, [{ name: "startedAt", message }]);
        }
        return tx.productBatch.update({ where: { id: batchId }, data: { startedAt } });
    });
}

export function addOwnedLog(userId, batchId, { stage, stepOrder, ...data }) {
    return prisma.$transaction(async (tx) => {
        await db.locks.lockProductBatch(tx, batchId);
        const batch = await tx.productBatch.findFirst({ where: { id: batchId, ...editableBatch(userId) }, select: { id: true, orderAssignmentId: true, productionSteps: true, startedAt: true } });
        if (!batch) return null;
        const count = await tx.batchLog.count({ where: { batchId } });
        const next = count + 1;
        const nextStage = usesDefaultProductionSteps(batch.productionSteps) ? defaultStageCodes[count] : "CUSTOM";
        if (next > productionStepTitles(batch.productionSteps).length ||
            (stage !== undefined && stage !== nextStage) ||
            (stepOrder !== undefined && stepOrder !== next)) throw new Error("Invalid production step");
        const previous = count ? await tx.batchLog.findUnique({ where: { batchId_stepOrder: { batchId, stepOrder: count } }, select: { loggedAt: true } }) : null;
        const loggedAt = data.loggedAt ?? new Date();
        checkLogOrder(loggedAt, batch.startedAt, previous);
        const evidenceImageUrls = await logImages(batch, data.evidenceImageUrls);
        const log = await tx.batchLog.create({ data: { ...data, loggedAt, evidenceImageUrls, batchId, stage: nextStage, stepOrder: next } });
        return privateLog(batchId, log);
    });
}
// A lot needs at least one of its own evidence images still on disk before it can be completed.
async function hasEvidenceImage(batchId, logs) {
    for (const url of logs.flatMap(log => log.evidenceImageUrls)) {
        const legacy = publicImageFilename(url);
        const own = batchImageParts(url);
        if (legacy ? await legacyImageExists(legacy)
            : own?.batchId === batchId && !own.legacy && await privateImageExists(batchId, own.filename)) return true;
    }
    return false;
}

export function completeOwnedBatch(userId, batchId) {
    return prisma.$transaction(async (tx) => {
        await db.locks.lockProductBatch(tx, batchId);
        const batch = await tx.productBatch.findFirst({ where: { id: batchId, ...editableBatch(userId) }, select: { productionSteps: true, startedAt: true } });
        if (!batch) return null;
        const logs = await tx.batchLog.findMany({ where: { batchId }, orderBy: { stepOrder: "asc" }, select: { loggedAt: true, evidenceImageUrls: true } });
        if (logs.length !== productionStepTitles(batch.productionSteps).length) throw new Error("Incomplete production timeline");
        logs.forEach((log, index) => checkLogOrder(log.loggedAt, batch.startedAt, logs[index - 1]));
        if (!await hasEvidenceImage(batchId, logs)) {
            throw new ApiError(409, "EVIDENCE_IMAGE_REQUIRED", "Chưa thể hoàn thành: lô cần ít nhất một ảnh minh chứng còn xem được. Mở một công đoạn, tải ảnh lên, lưu lại rồi hoàn thành lô.");
        }
        return tx.productBatch.update({ where: { id: batchId }, data: { status: "COMPLETED", completedAt: productionDate() } });
    });
}
export function editOwnedLog(userId, batchId, logId, { expectedRevision, ...data }) {
    return prisma.$transaction(async (tx) => {
        await db.locks.lockProductBatch(tx, batchId);
        const record = await tx.batchLog.findFirst({ where: { id: logId, batchId, batch: editableBatch(userId) }, include: { batch: { select: { id: true, orderAssignmentId: true, startedAt: true, isHidden: true } } } });
        if (!record) return null;
        refuseHidden(record.batch);
        if (record.revision !== expectedRevision) throw new ApiError(409, "LOG_CHANGED", "Công đoạn đã được sửa. Hãy tải lại nhật ký và đối chiếu trước khi lưu.");
        const neighbors = await tx.batchLog.findMany({ where: { batchId, stepOrder: { in: [record.stepOrder - 1, record.stepOrder + 1] } }, select: { loggedAt: true, stepOrder: true } });
        checkLogOrder(data.loggedAt ?? record.loggedAt, record.batch.startedAt, neighbors.find(log => log.stepOrder < record.stepOrder), neighbors.find(log => log.stepOrder > record.stepOrder));
        const evidenceImageUrls = await logImages(record.batch, data.evidenceImageUrls, record.evidenceImageUrls);
        const log = await tx.batchLog.update({ where: { id: logId }, data: { ...data, evidenceImageUrls, revision: { increment: 1 } } });
        return privateLog(batchId, log);
    });
}

function requireCompletedBatchReason(reason) {
    const cleanReason = reason?.trim();
    if (!cleanReason || cleanReason.length < 5) {
        throw new ApiError(
            400,
            "VALIDATION_ERROR",
            "Cần nhập lý do đính chính (tối thiểu 5 ký tự) cho lô đã hoàn thành.",
            [{ name: "reason", message: "Nhập lý do đính chính tối thiểu 5 ký tự." }],
        );
    }
    return cleanReason;
}

export function updateOwnedStandaloneBatch(userId, batchId, { totalQuantity, reason }) {
    return prisma.$transaction(async tx => {
        await db.locks.lockProductBatch(tx, batchId);
        const batch = await tx.productBatch.findFirst({
            where: {
                id: batchId,
                ...editableStandaloneOwner(userId),
                orderAssignmentId: null,
                status: { in: ["IN_PROGRESS", "COMPLETED"] },
            },
            select: { id: true, batchCode: true, totalQuantity: true, status: true, isHidden: true },
        });
        if (!batch) return null;
        refuseHidden(batch);
        const allocation = await tx.retailItemLot.aggregate({
            where: { batchId },
            _sum: { quantity: true },
        });
        const allocated = allocation._sum.quantity ?? 0;
        if (totalQuantity < allocated) {
            throw new ApiError(
                409,
                "BATCH_QUANTITY_BELOW_ALLOCATED",
                `Số lượng lô không được nhỏ hơn số lượng đã phân bổ cho đơn bán lẻ (${allocated}).`,
            );
        }
        if (batch.status === "COMPLETED") {
            // More units would become sellable with no new stage or photo behind them.
            if (totalQuantity > batch.totalQuantity) {
                const message = "Lô đã hoàn thành không thể tăng số lượng. Nếu làm thêm hàng, hãy tạo lô mới và ghi nhật ký cho lô đó.";
                throw new ApiError(409, "BATCH_COMPLETED_NO_INCREASE", message, [{ name: "totalQuantity", message }]);
            }
            const cleanReason = requireCompletedBatchReason(reason);
            await tx.auditLog.create({
                data: {
                    userId,
                    action: "BATCH_CORRECTED",
                    targetTable: "product_batches",
                    targetRecordId: batchId,
                    metadata: {
                        batchCode: batch.batchCode,
                        previousQuantity: batch.totalQuantity,
                        newQuantity: totalQuantity,
                        allocatedQuantity: allocated,
                        reason: cleanReason,
                    },
                },
            });
        }
        const updated = await tx.productBatch.update({
            where: { id: batchId },
            data: { totalQuantity },
        });
        return { ...updated, allocatedQuantity: allocated };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export function cancelOwnedStandaloneBatch(userId, batchId, { reason } = {}) {
    return prisma.$transaction(async tx => {
        await db.locks.lockProductBatch(tx, batchId);
        const batch = await tx.productBatch.findFirst({
            where: {
                id: batchId,
                ...editableStandaloneOwner(userId),
                orderAssignmentId: null,
            },
            select: { id: true, batchCode: true, status: true, isHidden: true },
        });
        if (!batch) return null;
        refuseHidden(batch);
        if (!["IN_PROGRESS", "COMPLETED"].includes(batch.status)) {
            throw new ApiError(409, "BATCH_CANNOT_CANCEL", "Lô này đã bị hủy hoặc không thể hủy.");
        }
        const allocation = await tx.retailItemLot.aggregate({
            where: { batchId },
            _sum: { quantity: true },
        });
        const allocated = allocation._sum.quantity ?? 0;
        if (allocated > 0) {
            throw new ApiError(409, "BATCH_ALLOCATED_TO_ORDERS", "Không thể hủy lô đã được phân bổ cho đơn bán lẻ.");
        }
        if (batch.status === "COMPLETED") {
            const cleanReason = requireCompletedBatchReason(reason);
            await tx.auditLog.create({
                data: {
                    userId,
                    action: "BATCH_CANCELLED",
                    targetTable: "product_batches",
                    targetRecordId: batchId,
                    metadata: {
                        batchCode: batch.batchCode,
                        previousStatus: batch.status,
                        reason: cleanReason,
                    },
                },
            });
        }
        return tx.productBatch.update({
            where: { id: batchId },
            data: { status: "CANCELLED", completedAt: null },
        });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export function cancelOwnedAssignmentBatch(userId, batchId) {
    return prisma.$transaction(async tx => {
        const reference = await tx.productBatch.findFirst({ where: { id: batchId, ...editableOwner(userId) }, select: { orderAssignmentId: true } });
        if (!reference?.orderAssignmentId) return null;
        await db.locks.lockAssignment(tx, reference.orderAssignmentId);
        await db.locks.lockProductBatch(tx, batchId);
        refuseHidden(await tx.productBatch.findFirst({ where: { id: batchId, ...editableOwner(userId) }, select: { isHidden: true } }));
        const updated = await tx.productBatch.updateMany({
            where: { id: batchId, ...editableOwner(userId), status: { in: ["IN_PROGRESS", "COMPLETED"] }, orderAssignment: { status: "IN_PRODUCTION" } },
            data: { status: "CANCELLED", completedAt: null },
        });
        if (!updated.count) throw new ApiError(409, "BATCH_CANNOT_CANCEL", "Chỉ hủy lô khi phần hàng vẫn đang sản xuất.");
        return tx.productBatch.findUnique({ where: { id: batchId } });
    });
}
