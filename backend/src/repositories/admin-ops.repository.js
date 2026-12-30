import { prisma } from "../database/prisma.js";
import { ApiError } from "../middlewares/api-error.js";
import { notificationSelect } from "./notifications.repository.js";
import { sitePaths } from "../../../frontend/src/site-paths.js";

const buyerSelect = {
    id: true,
    email: true,
    username: true,
    fullName: true,
    phone: true,
    isActive: true,
    createdAt: true,
    updatedAt: true,
    _count: {
        select: {
            retailOrders: true,
            quotationRequests: true,
        },
    },
};

const adminProductSelect = {
    id: true,
    name: true,
    slug: true,
    weaveType: true,
    price: true,
    pricingMode: true,
    saleUnit: true,
    stockQuantity: true,
    revision: true,
    isPublished: true,
    createdAt: true,
    updatedAt: true,
    artisan: {
        select: {
            id: true,
            userId: true,
            workshopName: true,
        },
    },
    category: {
        select: {
            id: true,
            name: true,
            slug: true,
        },
    },
};

const categorySelect = {
    id: true,
    name: true,
    slug: true,
    description: true,
    thumbnailUrl: true,
    createdAt: true,
    _count: {
        select: {
            products: true,
        },
    },
};

function isUniqueConstraintFor(error, field) {
    if (error?.code !== "P2002") return false;
    const target = error.meta?.target;
    if (Array.isArray(target)) return target.some(item => String(item).toLowerCase().includes(field));
    if (typeof target === "string") return target.toLowerCase().includes(field);
    return false;
}

function mapCategoryPersistenceError(error) {
    if (isUniqueConstraintFor(error, "slug")) {
        return new ApiError(409, "CATEGORY_SLUG_EXISTS", "Mã đường dẫn danh mục này đã tồn tại.", [
            { name: "slug", message: "Mã đường dẫn danh mục này đã tồn tại." },
        ]);
    }
    if (isUniqueConstraintFor(error, "name")) {
        return new ApiError(409, "CATEGORY_NAME_EXISTS", "Tên danh mục này đã tồn tại.", [
            { name: "name", message: "Tên danh mục này đã tồn tại." },
        ]);
    }
    if (error?.code === "P2003") {
        return new ApiError(409, "CATEGORY_IN_USE", "Không thể xóa danh mục vì vẫn còn sản phẩm đang sử dụng danh mục này.");
    }
    return error;
}

export async function listAdminBuyers({ page = 1, limit = 24, q, status = "ALL" } = {}) {
    const where = {
        role: "BUYER",
        ...(status === "ACTIVE" ? { isActive: true } : status === "LOCKED" ? { isActive: false } : {}),
        ...(q ? {
            OR: [
                { email: { contains: q, mode: "insensitive" } },
                { fullName: { contains: q, mode: "insensitive" } },
                { username: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
            ],
        } : {}),
    };
    const skip = (page - 1) * limit;
    const [total, items] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
            where,
            select: buyerSelect,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip,
            take: limit,
        }),
    ]);
    return {
        items: items.map(({ _count, ...row }) => ({
            ...row,
            retailOrderCount: _count.retailOrders,
            quoteRequestCount: _count.quotationRequests,
            _count,
        })),
        total,
    };
}

export async function updateBuyerStatusTransaction(adminId, buyerId, { isActive, reason }) {
    return prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({
            where: { id: buyerId },
            select: { id: true, role: true, isActive: true, email: true, fullName: true },
        });
        if (!existing) {
            throw new ApiError(404, "BUYER_NOT_FOUND", "Không tìm thấy tài khoản người mua.");
        }
        if (existing.role !== "BUYER") {
            throw new ApiError(400, "INVALID_USER_ROLE", "Chỉ được khóa hoặc mở khóa tài khoản người mua qua chức năng này.");
        }
        const now = new Date();
        const updated = await tx.user.update({
            where: { id: buyerId },
            data: { isActive },
            select: buyerSelect,
        });
        if (!isActive) {
            await tx.authSession.updateMany({
                where: { userId: buyerId, revokedAt: null },
                data: { revokedAt: now },
            });
            await tx.passwordResetToken.updateMany({
                where: { userId: buyerId, usedAt: null },
                data: { usedAt: now },
            });
        }
        await tx.auditLog.create({
            data: {
                userId: adminId,
                action: isActive ? "BUYER_UNLOCKED" : "BUYER_LOCKED",
                targetTable: "users",
                targetRecordId: buyerId,
                metadata: {
                    oldValues: { isActive: existing.isActive },
                    newValues: { isActive },
                    ...(reason ? { reason } : {}),
                },
            },
        });
        const { _count, ...row } = updated;
        return {
            buyer: {
                ...row,
                retailOrderCount: _count.retailOrders,
                quoteRequestCount: _count.quotationRequests,
                _count,
            },
            revokedSessions: !isActive,
        };
    });
}

export async function listAdminProducts({ page = 1, limit = 24, q, status = "ALL" } = {}) {
    const where = {
        ...(status === "PUBLISHED" ? { isPublished: true } : status === "HIDDEN" ? { isPublished: false } : {}),
        ...(q ? {
            OR: [
                { name: { contains: q, mode: "insensitive" } },
                { slug: { contains: q, mode: "insensitive" } },
                { artisan: { workshopName: { contains: q, mode: "insensitive" } } },
                { category: { name: { contains: q, mode: "insensitive" } } },
            ],
        } : {}),
    };
    const skip = (page - 1) * limit;
    const [total, items] = await Promise.all([
        prisma.product.count({ where }),
        prisma.product.findMany({
            where,
            select: adminProductSelect,
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
            skip,
            take: limit,
        }),
    ]);
    return { items, total };
}

export async function updateProductVisibilityTransaction(adminId, productId, { isPublished, reason }) {
    return prisma.$transaction(async (tx) => {
        const existing = await tx.product.findUnique({
            where: { id: productId },
            select: {
                id: true,
                name: true,
                isPublished: true,
                revision: true,
                artisan: {
                    select: {
                        id: true,
                        userId: true,
                        workshopName: true,
                    },
                },
            },
        });
        if (!existing) {
            throw new ApiError(404, "PRODUCT_NOT_FOUND", "Không tìm thấy sản phẩm.");
        }
        const updated = await tx.product.update({
            where: { id: productId },
            data: {
                isPublished,
                revision: { increment: 1 },
            },
            select: adminProductSelect,
        });
        await tx.auditLog.create({
            data: {
                userId: adminId,
                action: isPublished ? "PRODUCT_PUBLISHED_BY_ADMIN" : "PRODUCT_HIDDEN_BY_ADMIN",
                targetTable: "products",
                targetRecordId: productId,
                metadata: {
                    oldValues: { isPublished: existing.isPublished, revision: existing.revision },
                    newValues: { isPublished, revision: updated.revision },
                    ...(reason ? { reason } : {}),
                },
            },
        });
        const title = isPublished
            ? "Sản phẩm đã được hiển thị lại"
            : "Sản phẩm đã bị tạm ẩn bởi Ban quản lý";
        const baseMessage = isPublished
            ? `Sản phẩm "${existing.name}" của xưởng ${existing.artisan.workshopName} đã được Ban quản lý cho hiển thị lại.`
            : `Sản phẩm "${existing.name}" của xưởng ${existing.artisan.workshopName} đã bị Ban quản lý tạm ẩn.`;
        const notification = await tx.notification.create({
            data: {
                userId: existing.artisan.userId,
                title,
                message: reason ? `${baseMessage} Lý do: ${reason}` : baseMessage,
                type: "SYSTEM",
                linkUrl: sitePaths.workshop,
            },
            select: notificationSelect,
        });
        return { product: updated, notification };
    });
}

export async function listAdminCategories({ page = 1, limit = 24 } = {}) {
    const skip = (page - 1) * limit;
    const [total, items] = await Promise.all([
        prisma.category.count(),
        prisma.category.findMany({
            select: categorySelect,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip,
            take: limit,
        }),
    ]);
    return {
        items: items.map((row) => ({
            ...row,
            productCount: row._count.products,
        })),
        total,
    };
}

export async function createCategoryTransaction(adminId, { name, slug, description = null, thumbnailUrl = null }) {
    try {
        return await prisma.$transaction(async (tx) => {
            const [existingSlug, existingName] = await Promise.all([
                tx.category.findUnique({ where: { slug }, select: { id: true } }),
                tx.category.findUnique({ where: { name }, select: { id: true } }),
            ]);
            if (existingSlug) {
                throw new ApiError(409, "CATEGORY_SLUG_EXISTS", "Mã đường dẫn danh mục này đã tồn tại.", [
                    { name: "slug", message: "Mã đường dẫn danh mục này đã tồn tại." },
                ]);
            }
            if (existingName) {
                throw new ApiError(409, "CATEGORY_NAME_EXISTS", "Tên danh mục này đã tồn tại.", [
                    { name: "name", message: "Tên danh mục này đã tồn tại." },
                ]);
            }
            const created = await tx.category.create({
                data: { name, slug, description, thumbnailUrl },
                select: categorySelect,
            });
            await tx.auditLog.create({
                data: {
                    userId: adminId,
                    action: "CATEGORY_CREATED",
                    targetTable: "categories",
                    targetRecordId: created.id,
                    metadata: {
                        newValues: { name, slug, description, thumbnailUrl },
                    },
                },
            });
            return { ...created, productCount: created._count.products };
        });
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw mapCategoryPersistenceError(error);
    }
}

export async function updateCategoryTransaction(adminId, categoryId, patch) {
    try {
        return await prisma.$transaction(async (tx) => {
            const existing = await tx.category.findUnique({
                where: { id: categoryId },
                select: { id: true, name: true, slug: true, description: true, thumbnailUrl: true },
            });
            if (!existing) {
                throw new ApiError(404, "CATEGORY_NOT_FOUND", "Không tìm thấy danh mục.");
            }
            if (patch.slug !== undefined && patch.slug !== existing.slug) {
                const duplicate = await tx.category.findUnique({ where: { slug: patch.slug }, select: { id: true } });
                if (duplicate) {
                    throw new ApiError(409, "CATEGORY_SLUG_EXISTS", "Mã đường dẫn danh mục này đã tồn tại.", [
                        { name: "slug", message: "Mã đường dẫn danh mục này đã tồn tại." },
                    ]);
                }
            }
            if (patch.name !== undefined && patch.name !== existing.name) {
                const duplicate = await tx.category.findUnique({ where: { name: patch.name }, select: { id: true } });
                if (duplicate) {
                    throw new ApiError(409, "CATEGORY_NAME_EXISTS", "Tên danh mục này đã tồn tại.", [
                        { name: "name", message: "Tên danh mục này đã tồn tại." },
                    ]);
                }
            }
            const data = {
                ...(patch.name !== undefined ? { name: patch.name } : {}),
                ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
                ...(patch.description !== undefined ? { description: patch.description } : {}),
                ...(patch.thumbnailUrl !== undefined ? { thumbnailUrl: patch.thumbnailUrl } : {}),
            };
            const updated = await tx.category.update({
                where: { id: categoryId },
                data,
                select: categorySelect,
            });
            await tx.auditLog.create({
                data: {
                    userId: adminId,
                    action: "CATEGORY_UPDATED",
                    targetTable: "categories",
                    targetRecordId: categoryId,
                    metadata: {
                        oldValues: {
                            name: existing.name,
                            slug: existing.slug,
                            description: existing.description,
                            thumbnailUrl: existing.thumbnailUrl,
                        },
                        newValues: {
                            name: updated.name,
                            slug: updated.slug,
                            description: updated.description,
                            thumbnailUrl: updated.thumbnailUrl,
                        },
                    },
                },
            });
            return { ...updated, productCount: updated._count.products };
        });
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw mapCategoryPersistenceError(error);
    }
}

export async function deleteCategoryTransaction(adminId, categoryId) {
    try {
        return await prisma.$transaction(async (tx) => {
            const existing = await tx.category.findUnique({
                where: { id: categoryId },
                select: categorySelect,
            });
            if (!existing) {
                throw new ApiError(404, "CATEGORY_NOT_FOUND", "Không tìm thấy danh mục.");
            }
            const productCount = existing._count.products;
            if (productCount > 0) {
                throw new ApiError(
                    409,
                    "CATEGORY_IN_USE",
                    `Không thể xóa danh mục "${existing.name}" vì còn ${productCount} sản phẩm đang thuộc danh mục này.`,
                );
            }
            await tx.category.delete({ where: { id: categoryId } });
            await tx.auditLog.create({
                data: {
                    userId: adminId,
                    action: "CATEGORY_DELETED",
                    targetTable: "categories",
                    targetRecordId: categoryId,
                    metadata: {
                        oldValues: {
                            name: existing.name,
                            slug: existing.slug,
                            description: existing.description,
                            thumbnailUrl: existing.thumbnailUrl,
                        },
                    },
                },
            });
            return { id: categoryId };
        });
    } catch (error) {
        if (error instanceof ApiError) throw error;
        throw mapCategoryPersistenceError(error);
    }
}

const adminBatchSelect = {
    id: true,
    batchCode: true,
    status: true,
    isHidden: true,
    hiddenReason: true,
    totalQuantity: true,
    startedAt: true,
    completedAt: true,
    createdAt: true,
    updatedAt: true,
    productionSteps: true,
    product: {
        select: {
            id: true,
            name: true,
            slug: true,
            saleUnit: true,
            artisan: { select: { id: true, workshopName: true, userId: true } },
        },
    },
    logs: {
        orderBy: [{ stepOrder: "asc" }, { loggedAt: "asc" }, { id: "asc" }],
        select: {
            id: true,
            stepOrder: true,
            stageTitle: true,
            description: true,
            loggedAt: true,
            createdAt: true,
            evidenceImageUrls: true,
        },
    },
};

function batchStatusWhere(status) {
    if (status === "HIDDEN") return { isHidden: true };
    if (status && status !== "ALL") return { status };
    return {};
}

export async function listAdminBatches({ skip = 0, take = 20, q, status = "ALL" } = {}) {
    const search = q?.trim();
    const searchWhere = search
        ? {
            OR: [
                { batchCode: { contains: search, mode: "insensitive" } },
                { product: { name: { contains: search, mode: "insensitive" } } },
                { product: { artisan: { workshopName: { contains: search, mode: "insensitive" } } } },
            ],
        }
        : {};
    const where = { ...searchWhere, ...batchStatusWhere(status) };
    const [rows, allCount, inProgressCount, completedCount, hiddenCount, cancelledCount] = await Promise.all([
        prisma.productBatch.findMany({
            where,
            select: adminBatchSelect,
            orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
            skip,
            take,
        }),
        prisma.productBatch.count({ where: searchWhere }),
        prisma.productBatch.count({ where: { ...searchWhere, status: "IN_PROGRESS" } }),
        prisma.productBatch.count({ where: { ...searchWhere, status: "COMPLETED" } }),
        prisma.productBatch.count({ where: { ...searchWhere, isHidden: true } }),
        prisma.productBatch.count({ where: { ...searchWhere, status: "CANCELLED" } }),
    ]);
    return {
        rows,
        counts: {
            ALL: allCount,
            IN_PROGRESS: inProgressCount,
            COMPLETED: completedCount,
            HIDDEN: hiddenCount,
            CANCELLED: cancelledCount,
        },
    };
}

export async function updateBatchVisibilityTransaction(adminId, batchId, { isHidden, reason }) {
    return prisma.$transaction(async (tx) => {
        const existing = await tx.productBatch.findUnique({
            where: { id: batchId },
            select: {
                id: true,
                batchCode: true,
                isHidden: true,
                product: { select: { name: true, artisan: { select: { workshopName: true, userId: true } } } },
            },
        });
        if (!existing) {
            throw new ApiError(404, "BATCH_NOT_FOUND", "Không tìm thấy lô sản xuất.");
        }
        const updated = await tx.productBatch.update({
            where: { id: batchId },
            data: {
                isHidden,
                hiddenReason: isHidden ? reason ?? null : null,
            },
            select: adminBatchSelect,
        });
        await tx.auditLog.create({
            data: {
                userId: adminId,
                action: isHidden ? "BATCH_HIDDEN_BY_ADMIN" : "BATCH_UNHIDDEN_BY_ADMIN",
                targetTable: "product_batches",
                targetRecordId: batchId,
                metadata: {
                    batchCode: existing.batchCode,
                    oldValues: { isHidden: existing.isHidden },
                    newValues: { isHidden },
                    ...(reason ? { reason } : {}),
                },
            },
        });
        const title = isHidden
            ? `Lô ${existing.batchCode} đã bị Ban quản lý tạm ẩn`
            : `Lô ${existing.batchCode} đã được hiển thị lại`;
        const baseMessage = isHidden
            ? `Nhật ký công khai của lô ${existing.batchCode} (${existing.product.name}) đã bị Ban quản lý tạm ẩn.`
            : `Nhật ký công khai của lô ${existing.batchCode} (${existing.product.name}) đã được Ban quản lý cho hiển thị lại.`;
        const notification = await tx.notification.create({
            data: {
                userId: existing.product.artisan.userId,
                title,
                message: reason ? `${baseMessage} Lý do: ${reason}` : baseMessage,
                type: "SYSTEM",
                linkUrl: sitePaths.workshop,
            },
            select: notificationSelect,
        });
        return { batch: updated, notification };
    });
}
