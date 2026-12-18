import { countUnreadNotifications, listUserNotifications, markAllNotificationsReadWithCount, markNotificationReadWithCount } from "../repositories/notifications.repository.js";
import { publishNotificationEvent, subscribeNotificationStream } from "./notification-stream.js";

export function listNotifications(userId, options) {
    return listUserNotifications(userId, options);
}

export function getUnreadNotificationCount(userId) {
    return countUnreadNotifications(userId);
}

export async function readNotification(userId, id) {
    const { updated, unreadCount } = await markNotificationReadWithCount(userId, id);
    if (updated) publishNotificationEvent(userId, "unread-count", { unreadCount });
    return { updated, unreadCount };
}

export async function readAllNotifications(userId) {
    const { updatedCount, unreadCount } = await markAllNotificationsReadWithCount(userId);
    publishNotificationEvent(userId, "unread-count", { unreadCount });
    return { updatedCount, unreadCount };
}

export async function openNotificationStream({ userId, jti, request, response }) {
    const unreadCount = await countUnreadNotifications(userId);
    if (!request || !response || request.destroyed || response.writableEnded || response.destroyed) return;
    subscribeNotificationStream({ userId, jti, request, response, unreadCount });
}
