import { prisma } from "../database/prisma.js";

// Stored rollups include archived products. Public scores include only visible reviews.
export const visibleWorkshopReview = {
    OR: [{ targetType: "ARTISAN" }, { targetType: "PRODUCT", product: { isPublished: true } }],
};

export async function withPublicRatings(workshops, client = prisma) {
    if (!workshops.length) return [];
    const rows = await client.review.groupBy({
        by: ["artisanId"],
        where: { artisanId: { in: workshops.map(workshop => workshop.id) }, ...visibleWorkshopReview },
        _avg: { rating: true }, _count: { _all: true },
    });
    const scores = new Map(rows.map(row => [row.artisanId, row]));
    return workshops.map(workshop => {
        const score = scores.get(workshop.id);
        return { ...workshop, averageRating: score ? score._avg.rating.toFixed(2) : null, totalReviews: score?._count._all ?? 0 };
    });
}
