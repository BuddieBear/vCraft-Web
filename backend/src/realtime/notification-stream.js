/** Giới hạn kết nối SSE đồng thời cho mỗi tài khoản; stream cũ nhất sẽ bị thu hồi. */
const MAX_STREAMS_PER_USER = 5;
const HEARTBEAT_MS = 25_000;

/** @type {Map<string, Set<{ response: any, retailRole?: string, jti: string, heartbeat: any, close: () => void }>>} */
const clientsByUser = new Map();

function writeEvent(response, event, payload) {
    if (!response || response.writableEnded || response.destroyed) return false;
    try {
        response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
        return true;
    } catch {
        return false;
    }
}

/**
 * Đăng ký SSE với giới hạn MAX_STREAMS_PER_USER, heartbeat 25 giây và tự dọn
 * listener khi disconnect; revokeSessionStreams thu hồi theo jti khi phiên bị hủy.
 * @param {object} options @returns {void}
 */
export function subscribeNotificationStream({ userId, jti, request, response, unreadCount }) {
    if (!request || !response || request.destroyed || response.writableEnded || response.destroyed) {
        return;
    }

    response.set({
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "private, no-cache, no-store, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
    });
    response.flushHeaders();

    let set = clientsByUser.get(userId);
    if (!set) {
        set = new Set();
        clientsByUser.set(userId, set);
    }
    while (set.size >= MAX_STREAMS_PER_USER) {
        const oldest = set.values().next().value;
        if (!oldest) break;
        oldest.close();
    }

    let closed = false;
    let heartbeat;
    let client;
    const onDisconnect = () => client?.close();

    client = {
        response,
        // Preserve the event sequence for notification-only clients.
        retailRole: request.query?.retail === "1" ? request.user?.role : undefined,
        jti,
        heartbeat: null,
        close(reasonEvent) {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            request.off?.("close", onDisconnect);
            request.off?.("error", onDisconnect);
            response.off?.("close", onDisconnect);
            response.off?.("error", onDisconnect);
            const current = clientsByUser.get(userId);
            if (current) {
                current.delete(client);
                if (current.size === 0) clientsByUser.delete(userId);
            }
            if (reasonEvent) writeEvent(response, reasonEvent.event, reasonEvent.payload);
            if (!response.writableEnded && !response.destroyed) {
                try {
                    response.end();
                } catch {
                    // Connection already closed.
                }
            }
        },
    };

    heartbeat = setInterval(() => {
        if (closed || response.writableEnded || response.destroyed) {
            client.close();
            return;
        }
        try {
            response.write(": ping\n\n");
        } catch {
            client.close();
        }
    }, HEARTBEAT_MS);
    heartbeat.unref?.();
    client.heartbeat = heartbeat;

    set.add(client);

    request.on("close", onDisconnect);
    request.on("error", onDisconnect);
    response.on("close", onDisconnect);
    response.on("error", onDisconnect);

    if (!writeEvent(response, "connected", {
        unreadCount,
        connectedAt: new Date().toISOString(),
    })) {
        client.close();
    }
}

export function getActiveStreamCount(userId = null) {
    if (userId !== null) return clientsByUser.get(userId)?.size ?? 0;
    let total = 0;
    for (const set of clientsByUser.values()) total += set.size;
    return total;
}

export function publishNotificationEvent(userId, event, payload) {
    const clients = clientsByUser.get(userId);
    if (!clients?.size) return;
    for (const client of [...clients]) {
        if (!writeEvent(client.response, event, payload)) {
            client.close();
        }
    }
}

// An invalidation carries no order data and does not increase the unread count.
export function publishRetailChange(workshopUsers = [], sourceJti) {
    const recipients = new Set(workshopUsers);
    for (const [userId, clients] of clientsByUser) {
        for (const client of clients) {
            if (sourceJti && client.jti === sourceJti) continue;
            if (client.retailRole !== "ADMIN" && !(client.retailRole === "ARTISAN" && recipients.has(userId))) continue;
            if (!writeEvent(client.response, "retail-change", {})) client.close();
        }
    }
}

export function publishNotificationsCreated(records) {
    if (!Array.isArray(records) || !records.length) return;
    for (const record of records) {
        if (!record?.userId) continue;
        publishNotificationEvent(record.userId, "notification", {
            id: record.id,
            title: record.title,
            message: record.message,
            type: record.type,
            linkUrl: record.linkUrl,
            isRead: Boolean(record.isRead),
            createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : record.createdAt,
        });
    }
}

/** @param {string} userId @param {string|null} [jti=null] Thu hồi đúng phiên hoặc mọi phiên của user. @returns {void} */
export function revokeSessionStreams(userId, jti = null) {
    const clients = clientsByUser.get(userId);
    if (!clients?.size) return;
    for (const client of [...clients]) {
        if (jti === null || client.jti === jti) {
            client.close({ event: "revoked", payload: { reason: "session_revoked" } });
        }
    }
}

export function closeAllNotificationStreams() {
    for (const clients of [...clientsByUser.values()]) {
        for (const client of [...clients]) {
            client.close();
        }
    }
    clientsByUser.clear();
}
