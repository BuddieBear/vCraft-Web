import { ApiError } from "../middlewares/api-error.js";
import { saleUnitLabel } from "../../../frontend/src/data/display-labels.js";

// The one definition of what a buyer may order: shelf stock that has a completed standalone
// production journal the admin has not hidden, minus the units still sitting in hidden lots, so
// a second lot cannot sell them again. Cart, checkout, product API, the in-stock filter and the
// workshop's card use it.

// ponytail: reads every completed or hidden lot of the requested products (all of them for the
// in-stock filter); move to a SQL view if lots reach tens of thousands.
/** Per product: sellable lots oldest first, their units (`covered`) and the units in hidden lots. */
export async function openLots(client, productIds) {
    const batches = await client.productBatch.findMany({
        where: {
            orderAssignmentId: null, ...(productIds && { productId: { in: productIds } }),
            OR: [{ isHidden: false, status: "COMPLETED" }, { isHidden: true, status: { not: "CANCELLED" } }],
        },
        orderBy: [{ completedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true, productId: true, totalQuantity: true, isHidden: true },
    });
    const products = new Map();
    if (!batches.length) return products;
    const allocations = await client.retailItemLot.groupBy({
        by: ["batchId"], where: { batchId: { in: batches.map(batch => batch.id) } },
        _sum: { quantity: true },
    });
    const used = new Map(allocations.map(row => [row.batchId, row._sum.quantity]));
    for (const { id, productId, totalQuantity, isHidden } of batches) {
        const remaining = totalQuantity - (used.get(id) ?? 0);
        if (remaining <= 0) continue;
        if (!products.has(productId)) products.set(productId, { lots: [], covered: 0, hidden: 0 });
        const entry = products.get(productId);
        if (isHidden) entry.hidden += remaining;
        else {
            entry.lots.push({ batchId: id, remaining });
            entry.covered += remaining;
        }
    }
    return products;
}

/** max(0, min(stock - units in hidden lots, units in visible completed lots)). */
export const buyableUnits = (stock, { covered = 0, hidden = 0 } = {}) => Math.max(0, Math.min(stock - hidden, covered));

/** Adds `buyableQuantity` to each product. */
export async function withBuyableQuantity(client, products) {
    if (!products.length) return products;
    const lots = await openLots(client, products.map(product => product.id));
    return products.map(product => ({ ...product, buyableQuantity: buyableUnits(product.stockQuantity, lots.get(product.id)) }));
}

export function notCovered(name, buyable, saleUnit) {
    return new ApiError(409, "INSUFFICIENT_STOCK", buyable > 0
        ? `«${name}» chỉ còn ${buyable} ${saleUnitLabel(saleUnit)} thuộc lô đã hoàn thành nhật ký. Hãy giảm số lượng.`
        : `«${name}»: chưa có nhật ký sản xuất, chưa mở bán.`);
}

export async function coveredProductIds(client) {
    const lots = await openLots(client);
    const products = await client.product.findMany({ where: { id: { in: [...lots.keys()] } }, select: { id: true, stockQuantity: true } });
    return products.filter(product => buyableUnits(product.stockQuantity, lots.get(product.id)) > 0).map(product => product.id);
}
