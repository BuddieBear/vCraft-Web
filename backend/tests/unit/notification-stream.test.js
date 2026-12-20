import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import {
    closeAllNotificationStreams,
    getActiveStreamCount,
    publishNotificationEvent,
    publishRetailChange,
    revokeSessionStreams,
    subscribeNotificationStream,
} from "../../src/services/notification-stream.js";

function createFakeStream() {
    const req = new EventEmitter();
    req.destroyed = false;
    const res = new EventEmitter();
    res.headers = {};
    res.chunks = [];
    res.headersFlushed = false;
    res.writableEnded = false;
    res.destroyed = false;
    res.set = (headers) => Object.assign(res.headers, headers);
    res.flushHeaders = () => { res.headersFlushed = true; };
    res.write = (chunk) => {
        if (res.writableEnded || res.destroyed) throw new Error("Stream closed");
        res.chunks.push(chunk);
        return true;
    };
    res.end = () => {
        res.writableEnded = true;
        res.emit("close");
    };
    return { req, res };
}

test.afterEach(() => {
    closeAllNotificationStreams();
});

test("retail changes reach only admins and affected workshop sessions without exposing order data", () => {
    function listen(userId, role, jti = userId, retail = true) {
        const { req, res } = createFakeStream();
        req.user = { role };
        req.query = retail ? { retail: "1" } : {};
        subscribeNotificationStream({ userId, jti, request: req, response: res, unreadCount: 0 });
        res.chunks.length = 0;
        return res.chunks;
    }
    const legacy = listen("admin", "ADMIN", "legacy", false);
    const admin = listen("admin", "ADMIN");
    const seller = listen("seller", "ARTISAN");
    const source = listen("seller", "ARTISAN", "source");
    const unrelated = listen("unrelated", "ARTISAN");
    const buyer = listen("buyer", "BUYER");
    publishRetailChange(["seller"], "source");
    const event = "event: retail-change\ndata: {}\n\n";
    assert.deepEqual(admin, [event]);
    assert.deepEqual(seller, [event]);
    assert.deepEqual(source, []);
    assert.deepEqual(unrelated, []);
    assert.deepEqual(buyer, []);
    publishRetailChange();
    assert.deepEqual(admin, [event, event]);
    assert.deepEqual(legacy, []);
    assert.deepEqual(seller, [event]);
});

test("subscribeNotificationStream sets SSE headers, sends connected, and cleans listeners on disconnect", () => {
    const { req, res } = createFakeStream();
    subscribeNotificationStream({ userId: "user-1", jti: "jti-1", request: req, response: res, unreadCount: 3 });

    assert.equal(res.headersFlushed, true);
    assert.equal(res.headers["Content-Type"], "text/event-stream; charset=utf-8");
    assert.equal(res.headers["Cache-Control"], "private, no-cache, no-store, no-transform");
    assert.equal(res.headers["X-Accel-Buffering"], "no");
    assert.match(res.chunks[0], /^event: connected\n/);
    assert.match(res.chunks[0], /"unreadCount":3/);
    assert.equal(getActiveStreamCount("user-1"), 1);
    assert.equal(getActiveStreamCount(), 1);

    req.emit("close");
    assert.equal(getActiveStreamCount("user-1"), 0);
    assert.equal(getActiveStreamCount(), 0);
    assert.equal(req.listenerCount("close"), 0);
    assert.equal(req.listenerCount("error"), 0);
    assert.equal(res.listenerCount("close"), 0);
    assert.equal(res.listenerCount("error"), 0);
});

test("subscribeNotificationStream skips already-destroyed request or ended response", () => {
    const destroyed = createFakeStream();
    destroyed.req.destroyed = true;
    subscribeNotificationStream({ userId: "user-gone", jti: "jti-1", request: destroyed.req, response: destroyed.res, unreadCount: 0 });
    assert.equal(destroyed.res.headersFlushed, false);
    assert.equal(getActiveStreamCount(), 0);
    assert.equal(destroyed.req.listenerCount("close"), 0);

    const ended = createFakeStream();
    ended.res.writableEnded = true;
    subscribeNotificationStream({ userId: "user-ended", jti: "jti-2", request: ended.req, response: ended.res, unreadCount: 0 });
    assert.equal(ended.res.headersFlushed, false);
    assert.equal(getActiveStreamCount(), 0);
});

test("MAX_STREAMS_PER_USER evicts oldest stream cleanly with zero dangling listeners", () => {
    const streams = Array.from({ length: 6 }, (_, index) => {
        const pair = createFakeStream();
        subscribeNotificationStream({
            userId: "user-max",
            jti: `jti-${index}`,
            request: pair.req,
            response: pair.res,
            unreadCount: index,
        });
        return pair;
    });

    assert.equal(getActiveStreamCount("user-max"), 5);
    assert.equal(streams[0].res.writableEnded, true);
    assert.equal(streams[0].req.listenerCount("close"), 0);
    assert.equal(streams[0].req.listenerCount("error"), 0);
    assert.equal(streams[0].res.listenerCount("close"), 0);
    assert.equal(streams[0].res.listenerCount("error"), 0);
    assert.equal(streams[5].res.writableEnded, false);
});

test("revokeSessionStreams targets matching jti or all streams and removes listeners", () => {
    const first = createFakeStream();
    const second = createFakeStream();
    subscribeNotificationStream({ userId: "user-rev", jti: "jti-a", request: first.req, response: first.res, unreadCount: 1 });
    subscribeNotificationStream({ userId: "user-rev", jti: "jti-b", request: second.req, response: second.res, unreadCount: 1 });
    assert.equal(getActiveStreamCount("user-rev"), 2);

    revokeSessionStreams("user-rev", "jti-a");
    assert.equal(getActiveStreamCount("user-rev"), 1);
    assert.equal(first.res.writableEnded, true);
    assert.match(first.res.chunks.at(-1), /^event: revoked\n/);
    assert.equal(first.req.listenerCount("close"), 0);
    assert.equal(second.res.writableEnded, false);

    revokeSessionStreams("user-rev", null);
    assert.equal(getActiveStreamCount("user-rev"), 0);
    assert.equal(second.res.writableEnded, true);
    assert.match(second.res.chunks.at(-1), /^event: revoked\n/);
    assert.equal(second.res.listenerCount("close"), 0);
});

test("publishNotificationEvent evicts broken stream and closeAllNotificationStreams resets pool", () => {
    const broken = createFakeStream();
    const healthy = createFakeStream();
    subscribeNotificationStream({ userId: "user-pub", jti: "j1", request: broken.req, response: broken.res, unreadCount: 0 });
    subscribeNotificationStream({ userId: "user-pub", jti: "j2", request: healthy.req, response: healthy.res, unreadCount: 0 });

    broken.res.write = () => { throw new Error("Broken pipe"); };
    publishNotificationEvent("user-pub", "unread-count", { unreadCount: 4 });

    assert.equal(getActiveStreamCount("user-pub"), 1);
    assert.equal(broken.req.listenerCount("close"), 0);
    assert.match(healthy.res.chunks.at(-1), /"unreadCount":4/);

    closeAllNotificationStreams();
    assert.equal(getActiveStreamCount(), 0);
    assert.equal(healthy.res.writableEnded, true);
    assert.equal(healthy.req.listenerCount("close"), 0);
});
