import { countUnreadNotifications, listUserNotifications, markAllNotificationsRead, markNotificationRead } from "../repositories/notifications.repository.js";
import { publishNotificationEvent, subscribeNotificationStream } from "./notification-stream.js";

export function listNotifications(userId, options) {
    return listUserNotifications(userId, options);
}

export function getUnreadNotificationCount(userId) {
    return countUnreadNotifications(userId);
}

export async function readNotification(userId, id) {
    const updated = (await markNotificationRead(userId, id)).count === 1;
    if (updated) {
        const unreadCount = await countUnreadNotifications(userId);
        publishNotificationEvent(userId, "unread-count", { unreadCount });
    }
    return updated;
}

export async function readAllNotifications(userId) {
    const result = await markAllNotificationsRead(userId);
    publishNotificationEvent(userId, "unread-count", { unreadCount: 0 });
    return { updatedCount: result.count };
}

export async function openNotificationStream({ userId, jti, request, response }) {
    const unreadCount = await countUnreadNotifications(userId);
    subscribeNotificationStream({ userId, jti, request, response, unreadCount });
}
