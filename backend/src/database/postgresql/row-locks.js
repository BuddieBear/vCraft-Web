/**
 * Các khóa FOR UPDATE/FOR SHARE giữ bản ghi nhất quán trong giao dịch cạnh tranh,
 * ngăn bán vượt tồn kho và ngăn hai luồng chuyển trạng thái cùng lúc.
 */
export function lockRetailOrder(tx, orderId) {
    return tx.$queryRaw`SELECT id FROM retail_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
}

export function lockQuotation(tx, id) {
    return tx.$queryRaw`SELECT id FROM quotation_requests WHERE id = ${id}::uuid FOR UPDATE`;
}

export function lockArtisanAssignment(tx, assignmentId, artisanId) {
    return tx.$queryRaw`SELECT allocated_quantity FROM order_assignments WHERE id = ${assignmentId}::uuid AND artisan_id = ${artisanId}::uuid FOR UPDATE`;
}

export function lockAssignment(tx, orderAssignmentId) {
    return tx.$queryRaw`SELECT id FROM order_assignments WHERE id = ${orderAssignmentId}::uuid FOR UPDATE`;
}

// Lô chưa tồn tại nên chưa thể khóa hàng. Hai cách viết cùng mã phải chờ nhau
// đến lúc giao dịch tạo lô kết thúc, kể cả khi thuộc hai xưởng khác nhau.
export function lockBatchCode(tx, code) {
    return tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${code.toLowerCase()}::text, 0))`;
}

export function lockProductBatch(tx, batchId) {
    return tx.$queryRaw`SELECT id FROM product_batches WHERE id = ${batchId}::uuid FOR UPDATE`;
}

export function lockActiveUserPassword(tx, id) {
    return tx.$queryRaw`SELECT password_hash FROM users WHERE id = ${id}::uuid AND is_active FOR UPDATE`;
}

export function lockTradingArtisan(tx, userId) {
    return tx.$queryRaw`
        SELECT a.id
        FROM artisan_profiles a JOIN users u ON u.id = a.user_id
        WHERE a.user_id = ${userId}::uuid AND a.verification_status = 'APPROVED'
            AND NOT a.is_suspended AND u.is_active AND u.role = 'ARTISAN'
        FOR SHARE OF a
    `;
}

export function lockWorkshopForUser(tx, userId) {
    return tx.$queryRaw`
        SELECT a.id FROM artisan_profiles a JOIN users u ON u.id = a.user_id
        WHERE u.id = ${userId}::uuid AND u.is_active AND u.role = 'ARTISAN'
        FOR UPDATE OF a
    `;
}

// Lock in a stable order while accepting a bid or assigning previously accepted bids.
export function lockWorkshopStates(tx, ids) {
    return tx.$queryRaw`
        SELECT a.id FROM artisan_profiles a JOIN users u ON u.id = a.user_id
        WHERE a.id = ANY(${ids}::uuid[]) ORDER BY a.id FOR SHARE OF a, u
    `;
}

export function lockBidWorkshops(tx, ids) {
    return tx.$queryRaw`
        SELECT a.id FROM artisan_profiles a JOIN users u ON u.id = a.user_id
        WHERE a.id = ANY(${ids}::uuid[]) AND a.verification_status = 'APPROVED'
            AND NOT a.is_suspended AND u.is_active AND u.role = 'ARTISAN'
        ORDER BY a.id FOR SHARE OF a, u
    `;
}
