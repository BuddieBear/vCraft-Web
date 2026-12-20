import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("admin analytics, report exports and scoped community news", async t => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const tag = "qa111-" + randomUUID().slice(0, 8);
    const newsIds = [];
    const sessions = [];
    let workshop;
    let quote;

    async function call(path, { token, body, query, method = body === undefined ? "GET" : "POST" } = {}) {
        const url = new URL(base + path);
        if (query) url.search = new URLSearchParams(query);
        return fetch(url, {
            method, signal: AbortSignal.timeout(12000),
            headers: {
                ...(token && { Authorization: "Bearer " + token }),
                ...(body !== undefined && { "Content-Type": "application/json" }),
            },
            body: JSON.stringify(body),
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
        const [admin, buyer, artisan] = await Promise.all(["admin", "buyer", "luom-to"].map(name => login(name + "@nhaxa.example")));
        const buyerId = (await json(await call("/auth/me", { token: buyer }), 200)).data.id;
        await t.test("ranges, role checks and safe CSV and JSON attachments", async () => {
            const analytics = "/admin/analytics";
            const exportPath = analytics + "/export";
            for (const days of [7, 30, 90, 365]) {
                const { data } = await json(assertPrivate(await call(analytics, { token: admin, query: { days } })), 200);
                assert.equal(data.rangeDays, days);
                assert.equal(data.retail.dailySeries.length, days);
                assert.equal(data.periodStart, data.retail.dailySeries[0].date);
                assert.equal(data.periodEnd, data.retail.dailySeries.at(-1).date);
                for (const key of ["workshops", "retail", "wholesale", "topWorkshops", "platform"]) assert.ok(Object.hasOwn(data, key));
            }
            for (const days of [0, 14, "abc"]) {
                await json(await call(analytics, { token: admin, query: { days } }), 400);
            }
            await json(await call(exportPath, { token: admin, query: { format: "xml" } }), 400);
            for (const [token, status] of [[undefined, 401], [buyer, 403], [artisan, 403]]) {
                await json(await call(analytics, { token }), status);
                await json(await call(exportPath, { token, query: { format: "csv" } }), status);
            }

            workshop = await prisma.artisanProfile.create({ data: {
                workshopName: tag, address: "Nha Xá", latitude: 20.6, longitude: 106.0, verificationStatus: "APPROVED",
                user: { create: { email: tag + "@example.test", fullName: "Xưởng kiểm thử", role: "ARTISAN", passwordHash: "fixture-unusable" } },
            } });
            quote = await prisma.quotationRequest.create({ data: {
                buyerId, title: tag, specifications: "Dệt", targetQuantity: 1, status: "IN_PRODUCTION",
                deadline: new Date(Date.now() + 86400000),
            } });
            const bid = await prisma.bid.create({ data: {
                quotationRequestId: quote.id, artisanId: workshop.id, proposedPrice: "9999999999.99", proposedCompletionDays: 3, status: "ACCEPTED",
            } });
            await prisma.orderAssignment.create({ data: {
                quotationRequestId: quote.id, artisanId: workshop.id, bidId: bid.id, allocatedQuantity: 1, agreedPrice: bid.proposedPrice,
            } });
            for (const start of ["=SUM(1,2)", "+1", "-1", "@x", "\t", "\r"]) {
                const workshopName = start + tag;
                await prisma.artisanProfile.update({ where: { id: workshop.id }, data: { workshopName } });
                const response = assertPrivate(await call(exportPath, { token: admin, query: { days: 7, format: "csv" } }));
                assert.equal(response.status, 200);
                assert.match(response.headers.get("content-type"), /^text\/csv; charset=utf-8/i);
                assert.equal(response.headers.get("x-content-type-options"), "nosniff");
                assert.match(response.headers.get("content-disposition"), /^attachment; filename="vcraft-bao-cao-\d{4}-\d{2}-\d{2}\.csv"$/);
                const bytes = new Uint8Array(await response.arrayBuffer());
                assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191]);
                const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
                assert.ok(csv.startsWith("\uFEFFBao_cao_Ban_quan_ly_vCraft,"));
                assert.ok(csv.includes("\r\nKhoang_thoi_gian_ngay,7\r\n"));
                const cell = /[,\r]/.test(workshopName) ? `"'${workshopName}"` : "'" + workshopName;
                assert.ok(csv.includes("\r\n" + cell + ","), "CSV must neutralize the first character of each formula-like name");
            }
            const exported = assertPrivate(await call(exportPath, { token: admin, query: { days: 90, format: "json" } }));
            assert.match(exported.headers.get("content-disposition"), /^attachment; filename="vcraft-bao-cao-.*\.json"$/);
            assert.equal(exported.headers.get("x-content-type-options"), "nosniff");
            const content = await json(exported, 200);
            assert.equal(content.rangeDays, 90);
            assert.equal(content.retail.dailySeries.length, 90);
        });

        await t.test("public search, pagination, private filters, cache and audited edits", async () => {
            const now = Date.now();
            const news = "/news";
            const managed = news + "/admin/list";
            const [pin, recent, draft, scheduled] = [
                ["pinned", "Giá nguyên liệu", "PRICE_ANNOUNCEMENT", -2, true],
                ["power", "Thông báo lịch cúp điện làng lụa Đũi Nha Xá", "POWER_OUTAGE", -1, false],
                ["draft", "Kế hoạch riêng bản nháp", "POLICY_SUPPORT", null, false],
                ["scheduled", "Kế hoạch riêng hẹn đăng", "FESTIVAL_EVENT", 7, false],
            ].map(([slug, title, category, days, isPinned]) => ({
                title: title + " " + tag, slug: tag + "-" + slug, category, isPinned, content: "Thông tin kiểm thử",
                thumbnailUrl: "/public/images/silk-rose.webp",
                publishedAt: days === null ? null : new Date(now + days * 86400000).toISOString(),
            }));

            for (const body of [pin, recent, draft, scheduled]) {
                const { data } = await json(assertPrivate(await call(news, { token: admin, body })), 201);
                newsIds.push(data.id);
            }
            const [first, second, third, fourth] = newsIds;
            const list = async (path, query, token) => {
                const response = await call(path, { query, token });
                if (token) assertPrivate(response);
                const result = await json(response, 200);
                return { ids: result.data.map(item => item.id), data: result.data, pagination: result.pagination };
            };
            const publicPage = query => list(news, query);
            const adminPage = query => list(managed, query, admin);
            assert.deepEqual((await publicPage({ limit: 100 })).ids.filter(id => newsIds.includes(id)), [first, second]);
            assert.deepEqual((await publicPage({ q: tag })).ids, [first, second]);
            assert.equal((await adminPage({ limit: 100 })).ids.filter(id => newsIds.includes(id))[0], first);
            assert.deepEqual((await adminPage({ q: tag })).ids.slice(0, 1), [first]);
            assert.deepEqual((await adminPage({ q: tag })).ids.slice(1).sort(), [second, third, fourth].sort());
            const firstPage = await publicPage({ q: tag, limit: 1 });
            assert.deepEqual(firstPage.ids, [first]);
            assert.deepEqual(firstPage.pagination, { page: 1, limit: 1, hasNext: true });
            const lastPage = await publicPage({ q: tag, page: 2, limit: 1 });
            assert.deepEqual(lastPage.ids, [second]);
            assert.deepEqual(lastPage.pagination, { page: 2, limit: 1, hasNext: false });
            assert.equal(Object.hasOwn(lastPage.data[0], "content"), false);
            for (const [index, post] of [pin, recent, draft, scheduled].entries()) {
                assert.deepEqual((await publicPage({ category: post.category, q: tag })).ids, index < 2 ? [newsIds[index]] : []);
                assert.deepEqual((await adminPage({ category: post.category, q: tag })).ids, [newsIds[index]]);
                await json(await call(news + "/" + post.slug), index < 2 ? 200 : 404);
            }
            for (const query of ["lich cup dien lang lua dui nha xa", "DUI NHA XA " + tag, recent.title.toUpperCase().normalize("NFD")]) {
                assert.deepEqual((await publicPage({ category: recent.category, q: query })).ids, [second]);
                assert.deepEqual((await adminPage({ category: recent.category, q: query, status: "PUBLISHED" })).ids, [second]);
            }
            for (const post of [draft, scheduled]) assert.deepEqual((await publicPage({ q: post.title })).ids, []);
            assert.deepEqual((await adminPage({ q: tag, status: "PUBLISHED" })).ids.sort(), [first, second].sort());
            assert.deepEqual((await adminPage({ q: tag, status: "DRAFT" })).ids, [third]);
            assert.deepEqual((await adminPage({ q: tag, status: "SCHEDULED" })).ids, [fourth]);
            assert.deepEqual((await adminPage({ category: pin.category, status: "DRAFT" })).ids.filter(id => newsIds.includes(id)), []);
            for (const q of ["%", "_", "'\"><script>", "\u0301"]) {
                assert.deepEqual((await publicPage({ q })).ids, []);
                assert.deepEqual((await adminPage({ q })).ids, []);
            }
            for (const query of [{ q: "   " }, { q: "\0" }, { q: "a".repeat(101) }, { category: "INVALID" }, { extra: "1" }]) {
                await json(await call(news, { query }), 400);
                await json(assertPrivate(await call(managed, { token: admin, query })), 400);
            }
            await json(assertPrivate(await call(managed, { token: admin, query: { status: "INVALID" } })), 400);
            for (const [token, status] of [[undefined, 401], [buyer, 403], [artisan, 403]]) {
                for (const response of [
                    await call(managed, { token }), await call(news, { token, body: draft }),
                    await call(news + "/" + third, { token, body: draft, method: "PUT" }),
                    await call(news + "/" + third, { token, method: "DELETE" }),
                ]) {
                    if (token) assertPrivate(response);
                    await json(response, status, token ? "FORBIDDEN" : "UNAUTHENTICATED");
                }
            }
            const changed = { ...draft, expectedVersion: 0, title: "Chính sách đã công bố " + tag, publishedAt: recent.publishedAt };
            await json(assertPrivate(await call(news + "/" + third, { token: admin, body: changed, method: "PUT" })), 200);
            await json(await call(news + "/" + third, { token: admin, body: { ...changed, isPinned: true }, method: "PUT" }), 409);
            assert.deepEqual((await publicPage({ q: changed.title })).ids, [third]);
            const remove = body => call(news + "/" + third, { token: admin, method: "DELETE", body });
            await json(await remove({ expectedVersion: 0 }), 409, "NEWS_CHANGED");
            await json(await remove(), 400);
            await json(await call(news + "/" + changed.slug), 200);
            await json(assertPrivate(await remove({ expectedVersion: 1 })), 204);
            await json(await remove({ expectedVersion: 1 }), 404);
            await json(await call(news + "/" + draft.slug), 404);
            const adminUserId = (await json(await call("/auth/me", { token: admin }), 200)).data.id;
            const logs = await prisma.auditLog.findMany({ where: { targetTable: "community_news", targetRecordId: third } });
            assert.deepEqual(logs.map(log => log.action).sort(), ["NEWS_CREATED", "NEWS_DELETED", "NEWS_UPDATED"]);
            for (const log of logs) {
                assert.equal(log.userId, adminUserId);
                assert.ok(log.createdAt instanceof Date);
                assert.strictEqual(log.metadata, null);
            }
            assert.equal(logs.length, 3);
        });
    } finally {
        await Promise.allSettled(sessions.map(token => call("/auth/logout", { token, method: "POST" })));
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            await prisma.$transaction(async tx => {
                await tx.auditLog.deleteMany({ where: { targetTable: "community_news", targetRecordId: { in: newsIds } } });
                await tx.communityNews.deleteMany({ where: { id: { in: newsIds } } });
                if (quote) {
                    await tx.orderAssignment.deleteMany({ where: { quotationRequestId: quote.id } });
                    await tx.quotationRequest.delete({ where: { id: quote.id } });
                }
                if (workshop) {
                    await tx.artisanProfile.delete({ where: { id: workshop.id } });
                    await tx.user.delete({ where: { id: workshop.userId } });
                }
            });
        } finally {
            await prisma.$disconnect();
        }
    }
});
