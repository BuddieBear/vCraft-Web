import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("phase 5 B-L04: news draft visibility, strict publishedAt validation and preservation", async t => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const tag = "p5news-" + randomUUID().slice(0, 8);
    const newsIds = [];
    const sessions = [];

    async function call(path, { token, body, query, method = body === undefined ? "GET" : "POST" } = {}) {
        const url = new URL(base + path);
        if (query) url.search = new URLSearchParams(query);
        return fetch(url, {
            method,
            signal: AbortSignal.timeout(12000),
            headers: {
                ...(token && { Authorization: "Bearer " + token }),
                ...(body !== undefined && { "Content-Type": "application/json" }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    }

    async function json(response, status, code) {
        const payload = response.status === 204 ? null : await response.json();
        assert.equal(response.status, status, JSON.stringify(payload?.error));
        if (code) assert.equal(payload?.error?.code, code);
        return payload;
    }

    function assertPrivate(response) {
        assert.equal(response.headers.get("cache-control"), "private, no-store");
        return response;
    }

    async function login(identifier) {
        const token = (await json(await call("/auth/login", { body: { identifier, password: process.env.SEED_DEMO_PASSWORD } }), 200)).data.accessToken;
        sessions.push(token);
        return token;
    }

    try {
        const [admin, buyer, artisan] = await Promise.all(
            ["admin", "buyer", "luom-to"].map(name => login(name + "@nhaxa.example")),
        );

        await t.test("draft stays hidden from public endpoints across all roles and visible only via admin list", async () => {
            const draftPayload = {
                title: "Bản nháp riêng " + tag,
                slug: tag + "-draft",
                category: "POLICY_SUPPORT",
                content: "Nội dung chỉ dành cho ban quản lý",
                publishedAt: null,
            };
            const created = await json(assertPrivate(await call("/news", { token: admin, body: draftPayload })), 201);
            assert.equal(created.data.publishedAt, null);
            const draftId = created.data.id;
            newsIds.push(draftId);

            // Hidden from public GET /api/news and GET /api/news/:slug even with buyer/artisan/admin tokens.
            for (const token of [undefined, buyer, artisan, admin]) {
                const publicList = await json(await call("/news", { token, query: { q: tag } }), 200);
                assert.equal(publicList.data.some(item => item.id === draftId), false);
                await json(await call("/news/" + draftPayload.slug, { token }), 404, "NOT_FOUND");
            }

            // Admin list returns draft with private, no-store.
            const adminDrafts = await json(assertPrivate(await call("/news/admin/list", {
                token: admin,
                query: { q: tag, status: "DRAFT" },
            })), 200);
            assert.deepEqual(adminDrafts.data.map(item => item.id), [draftId]);
            assert.equal(adminDrafts.data[0].publishedAt, null);

            // Non-admins cannot read admin list.
            await json(await call("/news/admin/list"), 401, "UNAUTHENTICATED");
            await json(assertPrivate(await call("/news/admin/list", { token: buyer })), 403, "FORBIDDEN");
            await json(assertPrivate(await call("/news/admin/list", { token: artisan })), 403, "FORBIDDEN");
        });

        await t.test("PATCH and PUT preserve exact publishedAt with milliseconds when omitted", async () => {
            const originalIso = "2026-11-15T08:30:45.678Z";
            const slug = tag + "-published";
            const created = await json(assertPrivate(await call("/news", {
                token: admin,
                body: {
                    title: "Bài đã đăng gốc " + tag,
                    slug,
                    category: "FESTIVAL_EVENT",
                    content: "Nội dung ban đầu",
                    publishedAt: originalIso,
                },
            })), 201);
            const id = created.data.id;
            newsIds.push(id);
            assert.equal(created.data.publishedAt, originalIso);

            // Role checks and stale version checks on PATCH.
            await json(await call("/news/" + id, { method: "PATCH", body: { expectedVersion: 0, title: "Không được phép" } }), 401, "UNAUTHENTICATED");
            await json(assertPrivate(await call("/news/" + id, { method: "PATCH", token: buyer, body: { expectedVersion: 0, title: "Không được phép" } })), 403, "FORBIDDEN");
            await json(assertPrivate(await call("/news/" + id, { method: "PATCH", token: artisan, body: { expectedVersion: 0, title: "Không được phép" } })), 403, "FORBIDDEN");
            await json(assertPrivate(await call("/news/" + randomUUID(), { method: "PATCH", token: admin, body: { expectedVersion: 0, title: "Không tồn tại" } })), 404, "NOT_FOUND");
            await json(assertPrivate(await call("/news/" + id, { method: "PATCH", token: admin, body: { expectedVersion: 99, title: "Lệch phiên bản" } })), 409, "NEWS_CHANGED");

            // Invalid publishedAt values are rejected with 400 and leave DB untouched.
            for (const badPublishedAt of ["", "not-a-date", "2026-12-01T10:00:00", 12345, true, {}]) {
                await json(assertPrivate(await call("/news/" + id, {
                    method: "PATCH",
                    token: admin,
                    body: { expectedVersion: 0, publishedAt: badPublishedAt },
                })), 400);
            }

            // PATCH omitting publishedAt preserves exact originalIso down to milliseconds.
            const patched = await json(assertPrivate(await call("/news/" + id, {
                method: "PATCH",
                token: admin,
                body: { expectedVersion: 0, title: "Bài đã sửa qua PATCH " + tag },
            })), 200);
            assert.equal(patched.data.title, "Bài đã sửa qua PATCH " + tag);
            assert.equal(patched.data.publishedAt, originalIso);
            assert.equal(patched.data.revision, 1);

            // PUT omitting publishedAt also preserves exact originalIso down to milliseconds.
            const putEdited = await json(assertPrivate(await call("/news/" + id, {
                method: "PUT",
                token: admin,
                body: {
                    expectedVersion: 1,
                    title: "Bài đã sửa qua PUT " + tag,
                    slug,
                    category: "FESTIVAL_EVENT",
                    content: "Nội dung đã chỉnh sửa",
                    thumbnailUrl: null,
                    isPinned: false,
                },
            })), 200);
            assert.equal(putEdited.data.title, "Bài đã sửa qua PUT " + tag);
            assert.equal(putEdited.data.publishedAt, originalIso);
            assert.equal(putEdited.data.revision, 2);

            // Explicit publishedAt: null transitions article back to DRAFT and hides it immediately.
            const reverted = await json(assertPrivate(await call("/news/" + id, {
                method: "PATCH",
                token: admin,
                body: { expectedVersion: 2, publishedAt: null },
            })), 200);
            assert.equal(reverted.data.publishedAt, null);
            assert.equal(reverted.data.revision, 3);
            await json(await call("/news/" + slug), 404, "NOT_FOUND");
            await json(await call("/news/" + slug, { token: buyer }), 404, "NOT_FOUND");
            await json(await call("/news/" + slug, { token: artisan }), 404, "NOT_FOUND");
            const publicAfterRevert = await json(await call("/news", { query: { q: tag } }), 200);
            assert.equal(publicAfterRevert.data.some(item => item.id === id), false);

            // Explicit future ISO schedules the article (still hidden publicly).
            const futureIso = new Date(Date.now() + 7 * 86_400_000).toISOString();
            const scheduled = await json(assertPrivate(await call("/news/" + id, {
                method: "PATCH",
                token: admin,
                body: { expectedVersion: 3, publishedAt: futureIso },
            })), 200);
            assert.equal(scheduled.data.publishedAt, futureIso);
            await json(await call("/news/" + slug), 404, "NOT_FOUND");
            const adminScheduled = await json(assertPrivate(await call("/news/admin/list", {
                token: admin,
                query: { q: tag, status: "SCHEDULED" },
            })), 200);
            assert.deepEqual(adminScheduled.data.map(item => item.id), [id]);

            // Explicit past/now ISO publishes the article again.
            const republishedIso = "2026-12-01T07:05:10.321Z";
            const republished = await json(assertPrivate(await call("/news/" + id, {
                method: "PATCH",
                token: admin,
                body: { expectedVersion: 4, publishedAt: republishedIso },
            })), 200);
            assert.equal(republished.data.publishedAt, republishedIso);
            const publicDetail = await json(await call("/news/" + slug), 200);
            assert.equal(publicDetail.data.publishedAt, republishedIso);

            // Audit logs recorded creation + all successful edits.
            const logs = await prisma.auditLog.findMany({
                where: { targetTable: "community_news", targetRecordId: id },
            });
            assert.equal(logs.filter(log => log.action === "NEWS_CREATED").length, 1);
            assert.equal(logs.filter(log => log.action === "NEWS_UPDATED").length, 5);
        });
    } finally {
        await Promise.allSettled(sessions.map(token => call("/auth/logout", { token, method: "POST" })));
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            if (newsIds.length) {
                await prisma.$transaction(async tx => {
                    await tx.auditLog.deleteMany({ where: { targetTable: "community_news", targetRecordId: { in: newsIds } } });
                    await tx.communityNews.deleteMany({ where: { id: { in: newsIds } } });
                });
            }
        } finally {
            await prisma.$disconnect();
        }
    }
});
