import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { recordProductHidden } from "./audit-log.repository.js";
import { demoWorkshopDomain } from "../data/demo-workshop.js";
import { tradingWorkshop } from "./artisans.repository.js";
import { coveredProductIds, withBuyableQuantity } from "./lot-coverage.js";

const publicProducts = {
    isPublished: true,
    artisan: tradingWorkshop,
};

function readPublicProducts(storefront, read) {
    if (!storefront) return read(prisma, publicProducts);
    if (db.dialect === "mysql") {
        // MySQL stores email with binary collation. Exclude demo accounts before pagination.
        return prisma.$transaction(async tx => {
            const users = await tx.user.findMany({
                where: tradingWorkshop.user,
                select: { id: true, email: true },
            });
            const demoIds = users.filter(user => user.email.toLowerCase().endsWith(demoWorkshopDomain)).map(user => user.id);
            return read(tx, {
                ...publicProducts,
                artisan: { ...tradingWorkshop, userId: { notIn: demoIds } },
            });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    }
    return read(prisma, {
        ...publicProducts,
        artisan: {
            ...publicProducts.artisan,
            user: { ...publicProducts.artisan.user, email: { not: { endsWith: demoWorkshopDomain }, mode: "insensitive" } },
        },
    });
}
export function listStorefrontSlugs() {
    return readPublicProducts(true, (client, where) => client.product.findMany({ where, select: { slug: true } }));
}

export function listCategories() {
    return prisma.category.findMany({ select: { id: true, name: true, slug: true, description: true, thumbnailUrl: true }, orderBy: { name: "asc" } });
}

const summaryFields = {
    id: true,
    slug: true,
    name: true,
    description: true,
    price: true,
    pricingMode: true,
    saleUnit: true,
    weaveType: true,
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
        const productIds = inStock ? await coveredProductIds(tx) : undefined;
        const matches = await db.productSearch.findMatchingProductIds(tx, { skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock, productIds, storefront });
        if (!matches.length) return [];
        const products = await tx.product.findMany({
            where: { id: { in: matches.map(({ id }) => id) } },
            select: summaryFields,
        });
        const byId = new Map(products.map(product => [product.id, product]));
        return withBuyableQuantity(tx, matches.map(({ id }) => byId.get(id)));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

export function listPublicProducts({ skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock = false, storefront }) {
    if (q) return searchPublicProducts({ skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock, storefront });
    const where = {};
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
    return readPublicProducts(storefront, async (client, filter) => withBuyableQuantity(client, await client.product.findMany({
        where: { ...filter, ...where, ...(inStock && { id: { in: await coveredProductIds(client) } }) },
        select: summaryFields,
        orderBy,
        skip,
        take,
    })));
}

export function findPublicProductBySlug(slug, { storefront = false, historical = false } = {}) {
    return readPublicProducts(storefront, async (client, filter) => {
        const product = await client.product.findFirst({
            where: { ...filter, ...(historical ? { slugAliases: { some: { slug } } } : { slug }) },
            select: {
                ...summaryFields,
                culturalStory: true,
                productionSteps: true,
                weaveType: true,
                rawMaterial: true,
                createdAt: true,
                updatedAt: true,
            },
        });
        return product && (await withBuyableQuantity(client, [product]))[0];
    });
}

export async function hideProductOwnedByUser(transaction, { productId, userId }) {
    const [workshop] = await db.locks.lockTradingArtisan(transaction, userId);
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
        const [workshop] = await db.locks.lockTradingArtisan(tx, userId);
        if (!workshop) return null;
        return tx.product.create({ data: { ...data, artisanId: workshop.id } });
    });
}
// The workshop sees how much of its stock has a completed journal (coveredQuantity)
// and how much of the rest already sits in an open lot (recordingQuantity).
export async function listOwnedProducts(userId, { skip, take }) {
    const products = await prisma.product.findMany({ where: { artisan: { userId, user: { isActive: true, role: "ARTISAN" } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take });
    const open = await prisma.productBatch.groupBy({
        by: ["productId"], where: { productId: { in: products.map(product => product.id) }, orderAssignmentId: null, status: "IN_PROGRESS" },
        _sum: { totalQuantity: true },
    });
    const recording = new Map(open.map(row => [row.productId, row._sum.totalQuantity]));
    // Units of a hidden lot show up as "Chưa có lô"; this flag lets the screen say why.
    const hidden = await prisma.productBatch.findMany({
        where: { productId: { in: products.map(product => product.id) }, orderAssignmentId: null, status: "COMPLETED", isHidden: true },
        select: { productId: true }, distinct: ["productId"],
    });
    const hasHidden = new Set(hidden.map(row => row.productId));
    return (await withBuyableQuantity(prisma, products)).map(({ buyableQuantity, ...product }) => ({
        ...product, coveredQuantity: buyableQuantity, hasHiddenLot: hasHidden.has(product.id),
        recordingQuantity: Math.min(product.stockQuantity - buyableQuantity, recording.get(product.id) ?? 0),
    }));
}
export async function replaceOwnedProduct(userId, id, { expectedStockQuantity, expectedRevision, ...data }) {
    return prisma.$transaction(async (tx) => {
        const [workshop] = await db.locks.lockTradingArtisan(tx, userId);
        if (!workshop) return null;
        const own = { id, artisanId: workshop.id };
        const result = await tx.product.updateMany({ where: { ...own, stockQuantity: expectedStockQuantity, revision: expectedRevision }, data: { ...data, revision: { increment: 1 } } });
        if (result.count) return tx.product.findUnique({ where: { id } });
        const current = await tx.product.findFirst({ where: own, select: { stockQuantity: true } });
        if (current) throw new Error(current.stockQuantity !== expectedStockQuantity ? "Stale product stock" : "Stale product revision");
        return null;
    });
}
