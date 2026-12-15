import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { findMatchingProductIds } from "../database/postgresql/product-search.js";
import { recordProductHidden } from "./audit-log.repository.js";
import { demoWorkshopDomain } from "../data/demo-workshop.js";
import { lockTradingArtisan } from "../database/postgresql/row-locks.js";
import { tradingWorkshop } from "./artisans.repository.js";

const publicProducts = {
    isPublished: true,
    artisan: tradingWorkshop,
};

function publicProductFilter(storefront) {
    if (!storefront) return publicProducts;
    return {
        ...publicProducts,
        artisan: {
            ...publicProducts.artisan,
            user: { ...publicProducts.artisan.user, email: { not: { endsWith: demoWorkshopDomain }, mode: "insensitive" } },
        },
    };
}
export function listStorefrontSlugs() {
    return prisma.product.findMany({ where: publicProductFilter(true), select: { slug: true } });
}

export function listCategories() {
    return prisma.category.findMany({ select: { id: true, name: true, slug: true, description: true, thumbnailUrl: true }, orderBy: { name: "asc" } });
}

const summaryFields = {
    id: true,
    slug: true,
    name: true,
    price: true,
    pricingMode: true,
    saleUnit: true,
    stockQuantity: true,
    isUniquePiece: true,
    averageRating: true,
    totalReviews: true,
    mediaUrls: true,
    category: { select: { slug: true, name: true } },
    artisan: { select: { id: true, workshopName: true } },
};

async function searchPublicProducts({ skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock, storefront }) {
    return prisma.$transaction(async tx => {
        const matches = await findMatchingProductIds(tx, { skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock, storefront });
        if (!matches.length) return [];
        const products = await tx.product.findMany({
            where: { id: { in: matches.map(({ id }) => id) } },
            select: summaryFields,
        });
        const byId = new Map(products.map(product => [product.id, product]));
        return matches.map(({ id }) => byId.get(id));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export function listPublicProducts({ skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock = false, storefront }) {
    if (q) return searchPublicProducts({ skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock, storefront });
    const where = { ...publicProductFilter(storefront) };
    if (category) where.category = { slug: category };
    if (artisanId) where.artisanId = artisanId;
    if (minPrice !== undefined || maxPrice !== undefined || inStock) {
        where.price = {
            ...(minPrice !== undefined || maxPrice !== undefined || inStock ? { not: null } : {}),
            ...(minPrice !== undefined ? { gte: minPrice } : {}),
            ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
        };
    }
    if (inStock) {
        where.pricingMode = "FIXED";
        where.stockQuantity = { gt: 0 };
    }
    const orderBy = sort === "newest"
        ? [{ createdAt: "desc" }, { slug: "asc" }]
        : sort ? [{ price: { sort, nulls: "last" } }, { slug: "asc" }] : { slug: "asc" };
    return prisma.product.findMany({
        where,
        select: summaryFields,
        orderBy,
        skip,
        take,
    });
}

export function findPublicProductBySlug(slug, { storefront = false, historical = false } = {}) {
    return prisma.product.findFirst({
        where: { ...publicProductFilter(storefront), ...(historical ? { slugAliases: { some: { slug } } } : { slug }) },
        select: {
            ...summaryFields,
            description: true,
            culturalStory: true,
            productionSteps: true,
            weaveType: true,
            rawMaterial: true,
            createdAt: true,
            updatedAt: true,
        },
    });
}

export async function hideProductOwnedByUser(transaction, { productId, userId }) {
    const [workshop] = await lockTradingArtisan(transaction, userId);
    if (!workshop) return { count: 0 };
    return transaction.product.updateMany({
        where: {
            id: productId,
            isPublished: true,
            artisanId: workshop.id,
        },
        data: { isPublished: false, revision: { increment: 1 } },
    });
}

export function hideProductWithAudit({ productId, userId }) {
    return prisma.$transaction(async (transaction) => {
        const { count } = await hideProductOwnedByUser(transaction, { productId, userId });
        if (count === 0) return false;
        await recordProductHidden(transaction, { productId, userId });
        return true;
    });
}

export async function createOwnedProduct(userId, data) {
    return prisma.$transaction(async (tx) => {
        const [workshop] = await lockTradingArtisan(tx, userId);
        if (!workshop) return null;
        return tx.product.create({ data: { ...data, artisanId: workshop.id } });
    });
}
export function listOwnedProducts(userId, { skip, take }) {
    return prisma.product.findMany({ where: { artisan: { userId, user: { isActive: true, role: "ARTISAN" } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take });
}
export async function replaceOwnedProduct(userId, id, { expectedStockQuantity, expectedRevision, ...data }) {
    return prisma.$transaction(async (tx) => {
        const [workshop] = await lockTradingArtisan(tx, userId);
        if (!workshop) return null;
        const own = { id, artisanId: workshop.id };
        const result = await tx.product.updateMany({ where: { ...own, stockQuantity: expectedStockQuantity, revision: expectedRevision }, data: { ...data, revision: { increment: 1 } } });
        if (result.count) return tx.product.findUnique({ where: { id } });
        const current = await tx.product.findFirst({ where: own, select: { stockQuantity: true } });
        if (current) throw new Error(current.stockQuantity !== expectedStockQuantity ? "Stale product stock" : "Stale product revision");
        return null;
    });
}
