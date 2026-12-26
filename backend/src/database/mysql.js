import { Prisma } from "@prisma/client";

// InnoDB row locks equivalent to PostgreSQL (10/11).
// lockBatchCode is intentionally omitted because MySQL GET_LOCK is session-level
// and does not auto-release at transaction end like pg_advisory_xact_lock.
export const locks = {
    lockRetailOrder(tx, orderId) {
        return tx.$queryRaw`SELECT id FROM retail_orders WHERE id = ${orderId} FOR UPDATE`;
    },
    lockProductBatch(tx, batchId) {
        return tx.$queryRaw`SELECT id FROM product_batches WHERE id = ${batchId} FOR UPDATE`;
    },
    lockQuotation(tx, id) {
        return tx.$queryRaw`SELECT id FROM quotation_requests WHERE id = ${id} FOR UPDATE`;
    },
    lockArtisanAssignment(tx, assignmentId, artisanId) {
        return tx.$queryRaw`SELECT allocated_quantity FROM order_assignments WHERE id = ${assignmentId} AND artisan_id = ${artisanId} FOR UPDATE`;
    },
    lockAssignment(tx, orderAssignmentId) {
        return tx.$queryRaw`SELECT id FROM order_assignments WHERE id = ${orderAssignmentId} FOR UPDATE`;
    },
    lockActiveUserPassword(tx, id) {
        return tx.$queryRaw`SELECT password_hash FROM users WHERE id = ${id} AND is_active FOR UPDATE`;
    },
    lockTradingArtisan(tx, userId) {
        return tx.$queryRaw`
            SELECT a.id
            FROM artisan_profiles a JOIN users u ON u.id = a.user_id
            WHERE a.user_id = ${userId} AND a.verification_status = 'APPROVED'
                AND NOT a.is_suspended AND u.is_active AND u.role = 'ARTISAN'
            FOR SHARE OF a
        `;
    },
    lockWorkshopForUser(tx, userId) {
        return tx.$queryRaw`
            SELECT a.id FROM artisan_profiles a JOIN users u ON u.id = a.user_id
            WHERE u.id = ${userId} AND u.is_active AND u.role = 'ARTISAN'
            FOR UPDATE OF a
        `;
    },
    lockWorkshopStates(tx, ids) {
        if (!ids?.length) return Promise.resolve([]);
        return tx.$queryRaw`
            SELECT a.id FROM artisan_profiles a JOIN users u ON u.id = a.user_id
            WHERE a.id IN (${Prisma.join(ids)}) ORDER BY a.id FOR SHARE OF a, u
        `;
    },
    lockBidWorkshops(tx, ids) {
        if (!ids?.length) return Promise.resolve([]);
        return tx.$queryRaw`
            SELECT a.id FROM artisan_profiles a JOIN users u ON u.id = a.user_id
            WHERE a.id IN (${Prisma.join(ids)}) AND a.verification_status = 'APPROVED'
                AND NOT a.is_suspended AND u.is_active AND u.role = 'ARTISAN'
            ORDER BY a.id FOR SHARE OF a, u
        `;
    },
};
