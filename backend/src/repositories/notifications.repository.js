import { prisma } from "../database/prisma.js";

export const notificationSelect = { id: true, userId: true, title: true, message: true, type: true, linkUrl: true, isRead: true, createdAt: true };

function requireId(value) {
    if (typeof value !== "string" || !value.trim()) throw new Error("A user and notification ID are required");
}

export function listUserNotifications(userId, { skip = 0, take = 24 } = {}) {
    requireId(userId);
    return prisma.notification.findMany({
        where: { userId, user: { isActive: true } },
        select: { id: true, title: true, message: true, type: true, linkUrl: true, isRead: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take,
    });
}

export function countUnreadNotifications(userId) {
    requireId(userId);
    return prisma.notification.count({ where: { userId, isRead: false, user: { isActive: true } } });
}

export function markNotificationRead(userId, id) {
    requireId(userId);
    requireId(id);
    return prisma.notification.updateMany({ where: { id, userId, isRead: false, user: { isActive: true } }, data: { isRead: true } });
}

export function markAllNotificationsRead(userId) {
    requireId(userId);
    return prisma.notification.updateMany({ where: { userId, isRead: false, user: { isActive: true } }, data: { isRead: true } });
}

export function markNotificationReadWithCount(userId, id) {
    requireId(userId);
    requireId(id);
    return prisma.$transaction(async (tx) => {
        const updated = await tx.notification.updateMany({ where: { id, userId, isRead: false, user: { isActive: true } }, data: { isRead: true } });
        const unreadCount = await tx.notification.count({ where: { userId, isRead: false, user: { isActive: true } } });
        return { updated: updated.count === 1, unreadCount };
    });
}

export function markAllNotificationsReadWithCount(userId) {
    requireId(userId);
    return prisma.$transaction(async (tx) => {
        const updated = await tx.notification.updateMany({ where: { userId, isRead: false, user: { isActive: true } }, data: { isRead: true } });
        const unreadCount = await tx.notification.count({ where: { userId, isRead: false, user: { isActive: true } } });
        return { updatedCount: updated.count, unreadCount };
    });
}

export function findActiveAdminUserIds(tx = prisma) {
    return tx.user.findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true } });
}
