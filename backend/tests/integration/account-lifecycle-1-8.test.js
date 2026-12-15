import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import test from "node:test";
import sharp from "sharp";
import { app } from "../../src/app.js";
import { passwordLimit } from "../../src/middlewares/rate-limit.js";
import { prisma } from "../../src/database/prisma.js";
import { closeAllNotificationStreams } from "../../src/services/notification-stream.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("account profile, UTF-8 passwords, recovery and per-session revocation", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const username = "acct" + randomUUID().slice(0, 8);
    const email = username + "@example.test";
    const initialPassword = "Original account password";
    const nextPassword = "ệ".repeat(4);
    const resetPassword = "Replacement account password";
    const assertPrivate = result => assert.equal(result.headers.get("cache-control"), "private, no-store");
    const rateLimited = new Set(["/auth/register", "/auth/login", "/auth/password/reset/request", "/auth/password/reset/confirm"]);
    let requestsAgainstLimit = 0;
    let userId;

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        if (rateLimited.has(path)) assert.ok(++requestsAgainstLimit <= 16, "Authentication test exceeded its request budget");
        const form = body instanceof FormData;
        const headers = token ? { Authorization: "Bearer " + token } : {};
        if (body !== undefined && !form) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method, headers, body: form ? body : JSON.stringify(body), signal: AbortSignal.timeout(12000),
        });
        return { status: response.status, headers: response.headers, json: await response.json() };
    }

    const login = (identifier, password) => call("/auth/login", { body: { identifier, password } });
    async function session(identifier = email, password = initialPassword) {
        const result = await login(identifier, password);
        assert.equal(result.status, 200, JSON.stringify(result.json.error));
        return result.json.data.accessToken;
    }
    const me = token => call("/auth/me", { token });
    const profile = (token, body) => call("/auth/me", { token, method: "PATCH", body });
    const change = (token, currentPassword, newPassword) => call("/auth/password/change", { token, body: { currentPassword, newPassword } });
    const recover = identifier => call("/auth/password/reset/request", { body: { identifier } });
    const confirm = (token, newPassword) => call("/auth/password/reset/confirm", { body: { token, newPassword } });

    async function revoked(token) {
        for (const path of ["/auth/me", "/retail/cart", "/notifications/unread-count"]) {
            const result = await call(path, { token });
            assert.equal(result.status, 401, path);
            assert.equal(result.json.error.code, "UNAUTHENTICATED", path);
            assert.match(result.headers.get("cache-control") ?? "", /no-store/, path);
        }
    }

    async function revokeThrough(token, action) {
        const controller = new AbortController();
        const response = await fetch(base + "/notifications/stream", {
            headers: { Authorization: "Bearer " + token },
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type"), /^text\/event-stream/);
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        try {
            let frames = "";
            while (!frames.includes("event: connected\n")) {
                const chunk = await reader.read();
                assert.equal(chunk.done, false, "Stream closed before connecting");
                frames += chunk.value;
            }
            const result = await action();
            assert.equal(result.status, 200, JSON.stringify(result.json.error));
            assertPrivate(result);
            for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) frames += chunk.value;
            assert.match(frames, /(?:^|\n)event: revoked\n/);
        } finally {
            controller.abort();
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }

    async function assertPasswordHashRounds() {
        const user = await prisma.user.findUniqueOrThrow({
            where: { id: userId },
            select: { passwordHash: true }
        });
        const rounds = bcrypt.getRounds(user.passwordHash);
        assert.ok(rounds >= 10);
    }

    try {
        const registered = await call("/auth/register", { body: { email, username, fullName: "Khách kiểm thử", password: initialPassword } });
        assert.equal(registered.status, 201, JSON.stringify(registered.json.error));
        userId = registered.json.data.id;
        await assertPasswordHashRounds();
        let tab1 = await session(username.toUpperCase());
        const tab2 = await session(email.toUpperCase());
        assert.notEqual(tab1, tab2);
        const initial = await me(tab1);
        assert.equal(initial.status, 200);
        assertPrivate(initial);
        assert.equal(initial.json.data.username, username);

        const snapshot = () => prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, fullName: true, role: true, isActive: true } });
        const before = await snapshot();
        for (const forbidden of [{ role: "ADMIN" }, { isActive: false }]) {
            const attempt = await profile(tab1, forbidden);
            assert.equal(attempt.status, 400, JSON.stringify(forbidden));
            assert.equal(attempt.json.error.code, "VALIDATION_ERROR");
            assertPrivate(attempt);
        }
        const mixed = await profile(tab1, { fullName: "Tên bị chặn", role: "ADMIN" });
        assert.equal(mixed.status, 400);
        assert.equal(mixed.json.error.code, "VALIDATION_ERROR");
        assertPrivate(mixed);
        assert.deepEqual(await snapshot(), before);
        assert.equal((await me(tab1)).status, 200);
        assert.equal((await me(tab2)).status, 200);

        const webp = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#385c70" } }).webp().toBuffer();
        const images = new FormData();
        images.append("images", new Blob([webp], { type: "image/webp" }), "avatar.webp");
        const uploaded = await call("/media/images", { token: tab1, body: images });
        assert.equal(uploaded.status, 201, JSON.stringify(uploaded.json.error));
        const [avatarUrl] = uploaded.json.data.urls;
        assert.match(avatarUrl, /^\/uploads\/[a-f0-9-]{36}\.webp$/);
        const edited = { username: username + ".edited", fullName: "Nguyễn Ánh", phone: "0912345678", avatarUrl };
        const saved = await profile(tab1, edited);
        assert.equal(saved.status, 200);
        assertPrivate(saved);
        for (const [field, value] of Object.entries(edited)) assert.equal(saved.json.data[field], value);
        assert.equal((await me(tab2)).json.data.avatarUrl, avatarUrl);
        assert.equal((await profile(tab1, { avatarUrl: null })).json.data.avatarUrl, null);
        await profile(tab1, { avatarUrl });
        assert.equal((await profile(tab1, { avatarUrl: "" })).json.data.avatarUrl, null);
        for (const value of ["javascript:alert(1)", "data:text/plain,avatar", "https://"]) {
            const rejected = await profile(tab1, { avatarUrl: value });
            assert.equal(rejected.status, 400);
            assertPrivate(rejected);
        }
        const duplicate = await profile(tab1, { username: "BUYER" });
        assert.equal(duplicate.status, 409);
        assert.equal(duplicate.json.error.code, "USERNAME_TAKEN");
        assert.equal(duplicate.json.error.fields[0].name, "username");

        for (const [current, next, status, code, field] of [
            ["incorrect", resetPassword, 401, "INVALID_PASSWORD", "currentPassword"],
            [initialPassword, initialPassword, 400, "PASSWORD_UNCHANGED", "newPassword"],
            [initialPassword, "a".repeat(11), 400, "INVALID_PASSWORD", "newPassword"],
            [initialPassword, "ệ".repeat(25), 400, "INVALID_PASSWORD", "newPassword"],
            ["ệ".repeat(25), resetPassword, 400, "VALIDATION_ERROR", "currentPassword"],
        ]) {
            const result = await change(tab1, current, next);
            assert.equal(result.status, status);
            assertPrivate(result);
            assert.equal(result.json.error.code, code);
            assert.equal(result.json.error.fields[0].name, field);
        }
        assert.equal((await me(tab1)).status, 200);

        // A malformed fifth attempt also counts. Other sessions share the same window.
        for (const current of ["", initialPassword]) {
            const limited = await change(tab2, current, nextPassword);
            assert.equal(limited.status, 429);
            assert.equal(limited.json.error.code, "RATE_LIMITED");
            assertPrivate(limited);
            assert.ok(Number(limited.headers.get("retry-after")) > 0);
        }
        assert.equal((await me(tab1)).status, 200);
        assert.equal((await me(tab2)).status, 200);
        await passwordLimit.resetKey(userId); // Start a fresh window for the revocation checks.

        const logout = await call("/auth/logout", { token: tab1, method: "POST" });
        assert.equal(logout.status, 200);
        assertPrivate(logout);
        await revoked(tab1);
        assert.equal((await me(tab2)).status, 200);
        tab1 = await session(edited.username.toUpperCase());
        await revokeThrough(tab2, () => call("/auth/logout-all", { token: tab1, method: "POST" }));
        for (const token of [tab1, tab2]) await revoked(token);

        const first = await session();
        const second = await session();
        await revokeThrough(second, () => change(first, initialPassword, nextPassword));
        await assertPasswordHashRounds();
        for (const token of [first, second]) await revoked(token);
        assert.equal((await login(email, initialPassword)).status, 401);
        const afterChange = await session(email, nextPassword);

        const environment = process.env.NODE_ENV;
        const originalInfo = console.info;
        let developmentLog = false;
        try {
            process.env.NODE_ENV = "development";
            console.info = message => { developmentLog ||= message.includes("/dang-nhap#reset="); };
            const existing = await recover(email);
            const missing = await recover("missing-" + email);
            assert.equal(existing.status, 200);
            assert.equal(missing.status, 200);
            assert.deepEqual(existing.json, { data: { accepted: true } });
            assert.deepEqual(missing.json, existing.json);
            assert.equal(developmentLog, true);
            process.env.NODE_ENV = "production";
            const unconfigured = await recover(email);
            assert.equal(unconfigured.status, 503);
            assert.equal(unconfigured.json.error.code, "RESET_MAIL_UNAVAILABLE");
        } finally {
            process.env.NODE_ENV = environment;
            console.info = originalInfo;
        }
        const missing = await recover("missing-" + email);
        assert.equal(missing.status, 200);
        assert.deepEqual(missing.json, { data: { accepted: true } });
        const requestedReset = await recover(edited.username);
        assert.equal(requestedReset.status, 200);
        const token = requestedReset.json.data.resetToken;
        assert.match(token, /^[A-Za-z0-9_-]{20,200}$/);
        await revokeThrough(afterChange, () => confirm(token, resetPassword));
        await revoked(afterChange);
        assert.equal(await prisma.authSession.count({ where: { userId, revokedAt: null } }), 0);
        await assertPasswordHashRounds();
        const reused = await confirm(token, resetPassword);
        assert.equal(reused.status, 400);
        assertPrivate(reused);
        assert.equal(reused.json.error.code, "INVALID_RESET_TOKEN");
        assert.equal((await me(await session(email, resetPassword))).status, 200);
    } finally {
        closeAllNotificationStreams();
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            if (userId) await prisma.user.delete({ where: { id: userId } });
        } finally {
            await prisma.$disconnect();
        }
    }
});
