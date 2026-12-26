import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { closeAllNotificationStreams } from "../../src/services/notification-stream.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("phase 8 personal session listing, self-revoke guard, IDOR protection and SSE revocation", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const suffix = randomUUID().slice(0, 8);
    const emailA = `sess-a-${suffix}@example.test`;
    const emailB = `sess-b-${suffix}@example.test`;
    const password = "Strong session password 2026!";
    const createdEmails = [];

    const assertPrivate = res => assert.equal(res.headers.get("cache-control"), "private, no-store");

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = token ? { Authorization: "Bearer " + token } : {};
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(12000),
        });
        const text = await response.text();
        return {
            status: response.status,
            headers: response.headers,
            json: text ? JSON.parse(text) : null,
        };
    }

    async function registerAndLogin(email, fullName) {
        const reg = await call("/auth/register", { body: { email, fullName, password } });
        assert.equal(reg.status, 201, JSON.stringify(reg.json?.error));
        createdEmails.push(email);
        const loginRes = await call("/auth/login", { body: { email, password } });
        assert.equal(loginRes.status, 200, JSON.stringify(loginRes.json?.error));
        return { userId: reg.json.data.id, token: loginRes.json.data.accessToken };
    }

    try {
        // Unauthenticated requests must fail with 401.
        for (const [method, path] of [
            ["GET", "/auth/sessions"],
            ["DELETE", `/auth/sessions/${randomUUID()}`],
        ]) {
            const unauth = await call(path, { method });
            assert.equal(unauth.status, 401);
            assert.equal(unauth.json?.error?.code, "UNAUTHENTICATED");
            assert.match(unauth.headers.get("cache-control") ?? "", /no-store/);
        }

        const userA = await registerAndLogin(emailA, "Người dùng A");
        const tab1 = userA.token;
        await new Promise(resolve => setTimeout(resolve, 25));
        const login2 = await call("/auth/login", { body: { email: emailA, password } });
        assert.equal(login2.status, 200);
        const tab2 = login2.json.data.accessToken;

        const userB = await registerAndLogin(emailB, "Người dùng B");

        // List active sessions from tab1.
        const listed = await call("/auth/sessions", { token: tab1 });
        assert.equal(listed.status, 200);
        assertPrivate(listed);
        assert.equal(listed.json.data.length, 2);
        // Most recent session (tab2) comes first.
        assert.equal(listed.json.data[0].isCurrent, false);
        assert.equal(listed.json.data[1].isCurrent, true);
        for (const row of listed.json.data) {
            assert.equal(Object.hasOwn(row, "jti"), false, "Must never expose raw jti");
            assert.equal(typeof row.id, "string");
            assert.equal(typeof row.isCurrent, "boolean");
            assert.ok(Date.parse(row.createdAt));
            assert.ok(Date.parse(row.expiresAt));
        }

        const otherSessionId = listed.json.data[0].id;
        const currentSessionId = listed.json.data[1].id;

        // Invalid UUID param -> 400 VALIDATION_ERROR.
        const badId = await call("/auth/sessions/not-a-uuid", { token: tab1, method: "DELETE" });
        assert.equal(badId.status, 400);
        assert.equal(badId.json?.error?.code, "VALIDATION_ERROR");
        assertPrivate(badId);

        // Cannot revoke the current session via DELETE /auth/sessions/:id.
        const selfRevoke = await call(`/auth/sessions/${currentSessionId}`, { token: tab1, method: "DELETE" });
        assert.equal(selfRevoke.status, 400);
        assert.equal(selfRevoke.json?.error?.code, "CANNOT_REVOKE_CURRENT_SESSION");
        assert.equal(selfRevoke.json?.error?.message, "Hãy dùng nút Đăng xuất để thoát phiên hiện tại.");
        assertPrivate(selfRevoke);

        // User B cannot revoke User A's session (IDOR -> 404).
        const idor = await call(`/auth/sessions/${otherSessionId}`, { token: userB.token, method: "DELETE" });
        assert.equal(idor.status, 404);
        assert.equal(idor.json?.error?.code, "SESSION_NOT_FOUND");
        assertPrivate(idor);

        // Non-existent session UUID -> 404.
        const missing = await call(`/auth/sessions/${randomUUID()}`, { token: tab1, method: "DELETE" });
        assert.equal(missing.status, 404);
        assert.equal(missing.json?.error?.code, "SESSION_NOT_FOUND");
        assertPrivate(missing);

        // Open SSE stream for tab2, then revoke tab2 from tab1 -> tab2 receives `revoked`.
        const streamController = new AbortController();
        const streamRes = await fetch(base + "/notifications/stream", {
            headers: { Authorization: "Bearer " + tab2 },
            signal: AbortSignal.any([streamController.signal, AbortSignal.timeout(12000)]),
        });
        assert.equal(streamRes.status, 200);
        const reader = streamRes.body.pipeThrough(new TextDecoderStream()).getReader();
        try {
            let frames = "";
            while (!frames.includes("event: connected\n")) {
                const chunk = await reader.read();
                assert.equal(chunk.done, false, "Stream closed before connecting");
                frames += chunk.value;
            }
            const revokeRes = await call(`/auth/sessions/${otherSessionId}`, { token: tab1, method: "DELETE" });
            assert.equal(revokeRes.status, 204);
            assertPrivate(revokeRes);
            assert.equal(revokeRes.json, null);

            for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) frames += chunk.value;
            assert.match(frames, /(?:^|\n)event: revoked\n/);
        } finally {
            streamController.abort();
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }

        // tab2 is now rejected with 401 UNAUTHENTICATED.
        const tab2Me = await call("/auth/me", { token: tab2 });
        assert.equal(tab2Me.status, 401);
        assert.equal(tab2Me.json?.error?.code, "UNAUTHENTICATED");

        // Re-revoking tab2 returns 404.
        const revokeAgain = await call(`/auth/sessions/${otherSessionId}`, { token: tab1, method: "DELETE" });
        assert.equal(revokeAgain.status, 404);
        assert.equal(revokeAgain.json?.error?.code, "SESSION_NOT_FOUND");

        // tab1 remains valid and sees only itself.
        const afterList = await call("/auth/sessions", { token: tab1 });
        assert.equal(afterList.status, 200);
        assertPrivate(afterList);
        assert.equal(afterList.json.data.length, 1);
        assert.equal(afterList.json.data[0].id, currentSessionId);
        assert.equal(afterList.json.data[0].isCurrent, true);
    } finally {
        closeAllNotificationStreams();
        await new Promise(resolve => server.close(resolve));
        if (createdEmails.length) {
            await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
        }
    }
});
