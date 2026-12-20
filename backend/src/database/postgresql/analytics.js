export function listDailyRetailTotals(client, startUtc) {
    return client.$queryRaw`
        SELECT
            to_char(timezone('Asia/Ho_Chi_Minh', created_at)::date, 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE status <> 'CANCELLED')::int AS order_count,
            COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS delivered_count,
            COALESCE(SUM(total_amount) FILTER (WHERE status <> 'CANCELLED'
                AND (payment_method <> 'VNPAY' OR payment_status = 'PAID')), 0) AS revenue
        FROM retail_orders
        WHERE created_at >= ${startUtc}
        GROUP BY 1
        ORDER BY 1 ASC
    `;
}

export function listRetailTotalsByWorkshop(client, startUtc) {
    return client.$queryRaw`
        SELECT
            roi.artisan_id AS artisan_id,
            COALESCE(SUM(roi.subtotal), 0) AS retail_revenue,
            COALESCE(SUM(roi.subtotal) FILTER (WHERE rf.payment_status = 'PAID'), 0) AS paid_revenue,
            COUNT(*)::int AS retail_item_count
        FROM retail_order_items roi
        JOIN retail_orders ro
            ON ro.id = roi.order_id
        JOIN retail_fulfillments rf
            ON rf.order_id = roi.order_id AND rf.artisan_id = roi.artisan_id
        WHERE rf.status <> 'CANCELLED'
            AND (ro.payment_method <> 'VNPAY' OR rf.payment_status = 'PAID')
            AND ro.created_at >= ${startUtc}
        GROUP BY roi.artisan_id
    `;
}
