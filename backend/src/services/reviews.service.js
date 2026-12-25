import {
    publicProductReviews,
    publicArtisanReviews,
    myArtisanReviews,
    createReview as createReviewRecord,
    updateReview as updateReviewRecord,
    deleteReview as deleteReviewRecord,
} from "../repositories/reviews.repository.js";

export function getProductReviews(slug, options) {
    return publicProductReviews(slug, options);
}

export function getArtisanReviews(id, options) {
    return publicArtisanReviews(id, options);
}

export function getMyArtisanReviews(userId, options) {
    if (typeof userId !== "string" || !userId.trim()) {
        throw new Error("Invalid identifier");
    }
    return myArtisanReviews(userId, options);
}

export async function createReview({ userId, targetType, productId = null, artisanId, retailOrderId = null, quotationRequestId = null, rating, comment, mediaUrls = [] }) {
    for (const value of [userId, artisanId]) {
        if (typeof value !== "string" || !value.trim()) {
            throw new Error("Invalid identifier");
        }
    }
    const validTarget = ["PRODUCT", "ARTISAN"].includes(targetType);
    const productTarget = targetType === "PRODUCT" && typeof productId === "string" && productId;
    const artisanTarget = targetType === "ARTISAN" && productId === null;
    if (!validTarget || (!productTarget && !artisanTarget)) {
        throw new Error("Invalid review target");
    }
    if ((!!retailOrderId === !!quotationRequestId) || (retailOrderId && typeof retailOrderId !== "string") || (quotationRequestId && typeof quotationRequestId !== "string")) {
        throw new Error("Provide one order");
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || typeof comment !== "string" || !comment.trim() || comment.length > 10000) {
        throw new Error("Invalid review");
    }
    if (!Array.isArray(mediaUrls) || mediaUrls.length > 4 || mediaUrls.some((url) => typeof url !== "string" || url.length > 500)) {
        throw new Error("Invalid media");
    }
    return createReviewRecord({ userId, targetType, productId, artisanId, retailOrderId, quotationRequestId, rating, comment: comment.trim(), mediaUrls });
}

export async function updateReview({ id, userId, rating, comment, mediaUrls }) {
    for (const value of [id, userId]) {
        if (typeof value !== "string" || !value.trim()) {
            throw new Error("Invalid identifier");
        }
    }
    if (rating === undefined && comment === undefined && mediaUrls === undefined) {
        throw new Error("Invalid review");
    }
    if (rating !== undefined && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
        throw new Error("Invalid review");
    }
    if (comment !== undefined && (typeof comment !== "string" || !comment.trim() || comment.length > 10000)) {
        throw new Error("Invalid review");
    }
    if (mediaUrls !== undefined && (!Array.isArray(mediaUrls) || mediaUrls.length > 4 || mediaUrls.some((url) => typeof url !== "string" || url.length > 500))) {
        throw new Error("Invalid media");
    }
    return updateReviewRecord({ id, userId, rating, comment: comment === undefined ? undefined : comment.trim(), mediaUrls });
}

export async function deleteReview({ id, userId, role, reason = null }) {
    for (const value of [id, userId]) {
        if (typeof value !== "string" || !value.trim()) {
            throw new Error("Invalid identifier");
        }
    }
    const cleanReason = typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 500) : null;
    return deleteReviewRecord({ id, userId, role, reason: cleanReason });
}
