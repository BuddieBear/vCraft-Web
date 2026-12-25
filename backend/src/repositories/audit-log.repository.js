import { prisma } from "../database/prisma.js";

export function recordProductHidden(transaction, { productId, userId }) {
    return transaction.auditLog.create({
        data: {
            userId,
            action: "PRODUCT_HIDDEN",
            targetTable: "products",
            targetRecordId: productId,
            metadata: { isPublished: false },
        },
        select: { id: true },
    });
}

export async function listAuditLogs({ page = 1, limit = 24, action, targetTable, userId } = {}) {
    const where = {
        ...(action ? { action } : {}),
        ...(targetTable ? { targetTable } : {}),
        ...(userId ? { userId } : {}),
    };
    const skip = (page - 1) * limit;
    const [total, items] = await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            skip,
            take: limit,
            select: {
                id: true,
                userId: true,
                action: true,
                targetTable: true,
                targetRecordId: true,
                metadata: true,
                createdAt: true,
                user: {
                    select: {
                        id: true,
                        username: true,
                        fullName: true,
                        role: true,
                    },
                },
            },
        }),
    ]);
    return { items, total };
}
