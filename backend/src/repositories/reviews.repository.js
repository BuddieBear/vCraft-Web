import { visibleWorkshopReview } from "./public-ratings.js";
import { Prisma } from "@prisma/client";
import { ApiError } from "../middlewares/api-error.js";
import { prisma } from "../database/prisma.js";
import { tradingWorkshop } from "./artisans.repository.js";

function findDeliveredRetailOrder(tx, orderId, buyerId) {
    return tx.retailOrder.findFirst({
        where: { id: orderId, buyerId },
        include: {
            items: { select: { productId: true, artisanId: true } },
            fulfillments: {
                where: { status: "DELIVERED", paymentStatus: "PAID" },
                select: { artisanId: true },
            },
        },
    });
}

function findDeliveredQuote(tx, quoteId, buyerId) {
    return tx.quotationRequest.findFirst({ where: { id: quoteId, buyerId, status: "DELIVERED" }, include: { assignments: { where: { status: "COMPLETED" }, select: { artisanId: true, batches: { where: { status: "COMPLETED" }, select: { productId: true } } } } } });
}

function findActiveBuyer(tx, userId) { return tx.user.findFirst({ where: { id: userId, role: "BUYER", isActive: true }, select: { id: true } }); }
function findActiveAdmin(tx, userId) { return tx.user.findFirst({ where: { id: userId, role: "ADMIN", isActive: true }, select: { id: true } }); }
function createVerifiedReview(tx, data) { return tx.review.create({ data }); }
export function createReview(data) {
    return prisma.$transaction(async (tx) => {
        if (!await findActiveBuyer(tx, data.userId)) throw new Error("Buyer is not active");
        let eligible = false;
        if (data.retailOrderId) {
            const order = await findDeliveredRetailOrder(tx, data.retailOrderId, data.userId);
            eligible = !!order?.fulfillments.some(part => part.artisanId === data.artisanId) && order.items.some((item) => item.artisanId === data.artisanId && (data.targetType === "ARTISAN" || item.productId === data.productId));
        } else {
            const quote = await findDeliveredQuote(tx, data.quotationRequestId, data.userId);
            eligible = !!quote?.assignments.some((assignment) => assignment.artisanId === data.artisanId && (data.targetType === "ARTISAN" || assignment.batches.some((batch) => batch.productId === data.productId)));
        }
        if (!eligible) throw new Error("Review target is not in a delivered order");
        return createVerifiedReview(tx, { buyerId: data.userId, targetType: data.targetType, productId: data.productId, artisanId: data.artisanId, retailOrderId: data.retailOrderId, quotationRequestId: data.quotationRequestId, rating: data.rating, comment: data.comment, mediaUrls: data.mediaUrls, isVerifiedPurchase: true });
    });
}
export function updateReview({ id, userId, rating, comment, mediaUrls }) {
    return prisma.$transaction(async (tx) => {
        if (!await findActiveBuyer(tx, userId)) throw new ApiError(403, "FORBIDDEN", "Không có quyền thực hiện thao tác.");
        const existing = await tx.review.findUnique({ where: { id }, select: { id: true, buyerId: true } });
        if (!existing) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy đánh giá.");
        if (existing.buyerId !== userId) throw new ApiError(403, "FORBIDDEN", "Chỉ tác giả mới có thể chỉnh sửa đánh giá này.");
        const data = {
            ...(rating !== undefined && { rating }),
            ...(comment !== undefined && { comment }),
            ...(mediaUrls !== undefined && { mediaUrls }),
        };
        return tx.review.update({ where: { id }, data });
    });
}
export function deleteReview({ id, userId, role, reason = null }) {
    return prisma.$transaction(async (tx) => {
        if (role === "ADMIN") {
            if (!await findActiveAdmin(tx, userId)) throw new ApiError(403, "FORBIDDEN", "Không có quyền thực hiện thao tác.");
        } else if (role === "BUYER") {
            if (!await findActiveBuyer(tx, userId)) throw new ApiError(403, "FORBIDDEN", "Không có quyền thực hiện thao tác.");
        } else {
            throw new ApiError(403, "FORBIDDEN", "Không có quyền thực hiện thao tác.");
        }
        const existing = await tx.review.findUnique({
            where: { id },
            select: { id: true, buyerId: true, targetType: true, productId: true, artisanId: true, rating: true },
        });
        if (!existing) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy đánh giá.");
        if (role === "BUYER" && existing.buyerId !== userId) {
            throw new ApiError(403, "FORBIDDEN", "Chỉ tác giả hoặc quản trị viên mới có thể xóa đánh giá này.");
        }
        await tx.review.delete({ where: { id } });
        if (role === "ADMIN") {
            await tx.auditLog.create({
                data: {
                    userId,
                    action: "REVIEW_DELETED",
                    targetTable: "reviews",
                    targetRecordId: id,
                    metadata: {
                        reason: reason || null,
                        authorId: existing.buyerId,
                        targetType: existing.targetType,
                        targetId: existing.targetType === "PRODUCT" ? existing.productId : existing.artisanId,
                        rating: existing.rating,
                    },
                },
                select: { id: true },
            });
        }
    });
}
const reviewFields = { id: true, targetType: true, rating: true, comment: true, mediaUrls: true, isVerifiedPurchase: true, createdAt: true, buyer: { select: { fullName: true, avatarUrl: true } } };
const mineReviewFields = { ...reviewFields, product: { select: { id: true, name: true, slug: true } } };
function queryReviews(baseWhere, { page, limit, rating }, select = reviewFields) {
    return prisma.$transaction(async tx => {
        const [rows, { _count, _avg }, grouped] = await Promise.all([
            tx.review.findMany({
                where: rating === undefined ? baseWhere : { ...baseWhere, rating },
                select, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                skip: (page - 1) * limit, take: limit + 1,
            }),
            tx.review.aggregate({ where: baseWhere, _avg: { rating: true }, _count: true }),
            tx.review.groupBy({ by: ["rating"], where: baseWhere, _count: { _all: true } }),
        ]);
        const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
        for (const group of grouped) distribution[group.rating] = group._count._all;
        return {
            data: rows.slice(0, limit),
            summary: { averageRating: _avg.rating, totalReviews: _count },
            distribution,
            pagination: { page, limit, hasNext: page < 10000 && rows.length > limit },
        };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
export function publicProductReviews(slug, query) {
    return queryReviews({ targetType: "PRODUCT", product: { slug, isPublished: true, artisan: tradingWorkshop } }, query);
}
export function publicArtisanReviews(id, query) {
    return queryReviews({
        artisanId: id, artisan: tradingWorkshop,
        ...visibleWorkshopReview,
    }, query);
}
export function myArtisanReviews(userId, query) {
    return queryReviews({ artisan: { userId } }, query, mineReviewFields);
}
