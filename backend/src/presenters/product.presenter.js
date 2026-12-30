function toProductSummary(product) {
    return {
        id: product.id,
        slug: product.slug,
        name: product.name,
        price: product.price?.toString() ?? null,
        pricingMode: product.pricingMode,
        saleUnit: product.saleUnit,
        weaveType: product.weaveType ?? null,
        stockQuantity: product.stockQuantity,
        buyableQuantity: product.buyableQuantity,
        isUniquePiece: product.isUniquePiece,
        averageRating: product.averageRating.toString(),
        totalReviews: product.totalReviews,
        mediaUrls: product.mediaUrls,
        category: product.category,
        artisan: product.artisan,
    };
}

export function toCatalogJson({ products, pagination }) {
    const data = products.map(product => {
        const text = product.description?.trim().replace(/\s+/g, " ") || "";
        const shortDescription = text.length > 110 ? text.slice(0, 110).replace(/\s+\S*$/, "") + "…" : text;
        return { ...toProductSummary(product), shortDescription };
    });
    return { data, pagination };
}

export function toProductDetailJson(product) {
    return {
        data: {
            ...toProductSummary(product),
            description: product.description,
            culturalStory: product.culturalStory,
            productionSteps: product.productionSteps,
            weaveType: product.weaveType,
            rawMaterial: product.rawMaterial,
            createdAt: product.createdAt.toISOString(),
            updatedAt: product.updatedAt.toISOString(),
        },
    };
}
