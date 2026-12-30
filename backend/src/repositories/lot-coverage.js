import { ApiError } from "../middlewares/api-error.js";
import { saleUnitLabel } from "../../../frontend/src/data/display-labels.js";

// The one definition of what a buyer may order: shelf stock that also has a completed
// standalone production journal the admin has not hidden. Cart, checkout, product API,
// the in-stock filter and the workshop's covered count use it.

// ponytail: reads every completed lot of the requested products (all of them for the
// in-stock filter); move to a SQL view if lots reach tens of thousands.
export async function openLots(client, productIds) {
    const batches = await client.productBatch.findMany({
        where: { orderAssignmentId: null, status: "COMPLETED", isHidden: false, ...(productIds && { productId: { in: productIds } }) },
        orderBy: [{ completedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true, productId: true, totalQuantity: true },
    });
    const lots = new Map();
    if (!batches.length) return lots;
    const allocations = await client.retailItemLot.groupBy({
        by: ["batchId"], where: { batchId: { in: batches.map(batch => batch.id) } },
        _sum: { quantity: true },
    });
    const used = new Map(allocations.map(row => [row.batchId, row._sum.quantity]));
    for (const { id, productId, totalQuantity } of batches) {
        const remaining = totalQuantity - (used.get(id) ?? 0);
        if (remaining <= 0) continue;
        if (!lots.has(productId)) lots.set(productId, []);
        lots.get(productId).push({ batchId: id, remaining });
    }
    return lots;
}

/** Adds `buyableQuantity` = min(stock, quantity still covered by completed lots). */
export async function withBuyableQuantity(client, products) {
    if (!products.length) return products;
    const lots = await openLots(client, products.map(product => product.id));
    return products.map(product => ({
        ...product,
        buyableQuantity: Math.min(product.stockQuantity, (lots.get(product.id) ?? []).reduce((sum, lot) => sum + lot.remaining, 0)),
    }));
}

export function notCovered(name, buyable, saleUnit) {
    return new ApiError(409, "INSUFFICIENT_STOCK", buyable > 0
        ? `«${name}» chỉ còn ${buyable} ${saleUnitLabel(saleUnit)} thuộc lô đã hoàn thành nhật ký. Hãy giảm số lượng.`
        : `«${name}»: chưa có nhật ký sản xuất, chưa mở bán.`);
}

export async function coveredProductIds(client) {
    return [...(await openLots(client)).keys()];
}
