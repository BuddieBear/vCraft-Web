// The caller holds the order lock. Release only the lines being cancelled.
export async function restoreStock(tx, items) {
    await tx.retailItemLot.deleteMany({ where: { itemId: { in: items.map(item => item.id) } } });
    for (const item of items) {
        const restored = await tx.product.updateMany({
            where: {
                id: item.productId,
                OR: [
                    { isUniquePiece: false, stockQuantity: { lte: 2147483647 - item.quantity } },
                    { isUniquePiece: true, stockQuantity: { lte: 1 - item.quantity } },
                ],
            },
            data: { stockQuantity: { increment: item.quantity } },
        });
        if (!restored.count) throw new Error("Stock limit exceeded on cancellation");
    }
}
