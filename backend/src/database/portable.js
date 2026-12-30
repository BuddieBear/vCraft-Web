import { Prisma } from "@prisma/client";
import { foldVietnamese } from "../../../frontend/src/data/formatters.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { demoWorkshopDomain } from "../data/demo-workshop.js";

// SELECT 1 chạy được trước migration trên PostgreSQL, MySQL và SQLite.
export const health = {
    probeDatabase(client) {
        return client.$queryRaw`SELECT 1`;
    },
};

// Lọc từng trang trong giao dịch đọc của Repository. Chỉ tính offset sau khi
// đã so khớp tiếng Việt và loại xưởng mẫu, kể cả khi kết quả nằm ở trang sau.
async function findMatchingProductIds(tx, options) {
    const { category, artisanId, minPrice, maxPrice, inStock, productIds, sort, storefront, skip = 0, take } = options;
    const needle = foldVietnamese(options.q);
    if (!needle || take === 0) return [];
    const where = {
        isPublished: true,
        artisan: { verificationStatus: "APPROVED", isSuspended: false, user: { isActive: true, role: "ARTISAN" } },
    };
    if (category) where.category = { slug: category };
    if (artisanId) where.artisanId = artisanId;
    if (inStock || minPrice !== undefined || maxPrice !== undefined) {
        where.price = { not: null };
        if (minPrice !== undefined) where.price.gte = minPrice;
        if (maxPrice !== undefined) where.price.lte = maxPrice;
    }
    if (inStock) {
        where.pricingMode = "FIXED";
        where.stockQuantity = { gt: 0 };
        where.id = { in: productIds };
    }
    const orderBy = [{ slug: "asc" }];
    if (sort === "newest") orderBy.unshift({ createdAt: "desc" });
    if (sort === "asc" || sort === "desc") orderBy.unshift({ price: { sort, nulls: "last" } });

    const result = [];
    let matched = 0;
    const batchSize = 100;
    for (let offset = 0; ; offset += batchSize) {
        const rows = await tx.product.findMany({
            where, orderBy, skip: offset, take: batchSize,
            select: {
                id: true, name: true, rawMaterial: true, category: { select: { name: true } },
                artisan: { select: { workshopName: true, user: Boolean(storefront) && { select: { email: true } } } },
            },
        });
        for (const row of rows) {
            if (storefront && row.artisan.user.email.toLowerCase().endsWith(demoWorkshopDomain)) continue;
            const fields = [row.name, row.rawMaterial, row.category?.name, row.artisan.workshopName];
            if (!fields.some(value => foldVietnamese(value).includes(needle))) continue;
            if (matched++ < skip) continue;
            result.push({ id: row.id });
            if (result.length === take) return result;
        }
        if (rows.length < batchSize) return result;
    }
}

async function listDailyRetailTotals(client, startUtc) {
    const orders = await client.retailOrder.findMany({
        where: { createdAt: { gte: startUtc } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true, status: true, paymentMethod: true, paymentStatus: true, totalAmount: true },
    });
    const days = new Map();
    for (const order of orders) {
        const day = vietnamToday(order.createdAt);
        if (!days.has(day)) days.set(day, { day, order_count: 0, delivered_count: 0, revenue: new Prisma.Decimal(0) });
        if (order.status === "CANCELLED") continue;
        const row = days.get(day);
        row.order_count++;
        if (order.status === "DELIVERED") row.delivered_count++;
        if (order.paymentMethod !== "VNPAY" || order.paymentStatus === "PAID") row.revenue = row.revenue.add(order.totalAmount);
    }
    return [...days.values()];
}

async function listRetailTotalsByWorkshop(client, startUtc) {
    const orders = await client.retailOrder.findMany({
        where: { createdAt: { gte: startUtc } },
        select: {
            paymentMethod: true,
            items: { select: { artisanId: true, subtotal: true } },
            fulfillments: { where: { status: { not: "CANCELLED" } }, select: { artisanId: true, paymentStatus: true } },
        },
    });
    const totals = new Map();
    for (const order of orders) {
        const active = new Map(order.fulfillments.map(item => [item.artisanId, item.paymentStatus]));
        for (const { artisanId, subtotal } of order.items) {
            if (!active.has(artisanId)) continue;
            if (order.paymentMethod === "VNPAY" && active.get(artisanId) !== "PAID") continue;
            if (!totals.has(artisanId)) {
                totals.set(artisanId, { artisan_id: artisanId, retail_revenue: new Prisma.Decimal(0), paid_revenue: new Prisma.Decimal(0), retail_item_count: 0 });
            }
            const row = totals.get(artisanId);
            row.retail_revenue = row.retail_revenue.add(subtotal);
            if (active.get(artisanId) === "PAID") row.paid_revenue = row.paid_revenue.add(subtotal);
            row.retail_item_count++;
        }
    }
    return [...totals.values()];
}

export const productSearch = { findMatchingProductIds };
export const analytics = { listDailyRetailTotals, listRetailTotalsByWorkshop };
