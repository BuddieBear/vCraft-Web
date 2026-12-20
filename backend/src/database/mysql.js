export const locks = {
    lockRetailOrder(tx, orderId) {
        return tx.$queryRaw`SELECT id FROM retail_orders WHERE id = ${orderId} FOR UPDATE`;
    },
};
