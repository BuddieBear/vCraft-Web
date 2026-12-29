import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("admin artisan search, status tabs, counters, pagination, and mutations", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const suffix = Date.now().toString(36);

    async function request(path, { method = "GET", token, body } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + "/api" + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const text = await response.text();
        let json = null;
        if (text) {
            try { json = JSON.parse(text); } catch { json = text; }
        }
        return { status: response.status, headers: response.headers, json };
    }

    async function login(identifier, password = process.env.SEED_DEMO_PASSWORD) {
        const result = await request("/auth/login", { method: "POST", body: { identifier, password } });
        assert.equal(result.status, 200);
        return result.json.data.accessToken;
    }

    async function issue(key, { workshopName, fullName, email, username }) {
        const password = `Task15-${suffix}-${key}-Password!`;
        const result = await request("/admin/artisans", {
            method: "POST",
            token: adminToken,
            body: {
                email,
                username,
                password,
                fullName,
                workshopName,
                address: "Làng lụa Nha Xá, Duy Tiên, Hà Nam",
                latitude: 20.6295,
                longitude: 105.9845,
            },
        });
        assert.equal(result.status, 201);
        return { ...result.json.data.artisanProfile, password, email };
    }

    async function list(query = "") {
        const params = new URLSearchParams(query);
        if (!params.has("limit")) params.set("limit", "100");
        const result = await request(`/admin/artisans?${params}`, { token: adminToken });
        assert.equal(result.status, 200, JSON.stringify(result.json));
        assert.deepEqual(Object.keys(result.json.counts).sort(), ["ALL", "APPROVED", "IDENTITY_REVIEW", "PENDING", "REJECTED", "SUSPENDED"]);
        assert.equal(result.headers.get("cache-control"), "private, no-store");
        return result.json;
    }

    let adminToken;
    let buyerToken;
    let artisanToken;
    try {
        adminToken = await login("admin@nhaxa.example");
        buyerToken = await login("buyer@nhaxa.example");
        const existingArtisan = await prisma.artisanProfile.findFirstOrThrow({
            where: { verificationStatus: "APPROVED", isSuspended: false, user: { role: "ARTISAN", isActive: true } },
            include: { user: true },
        });
        artisanToken = await login(existingArtisan.user.email);

        assert.equal((await request("/admin/artisans")).status, 401);
        assert.equal((await request("/admin/artisans", { token: buyerToken })).status, 403);
        assert.equal((await request("/admin/artisans", { token: artisanToken })).status, 403);
        assert.equal((await request("/admin/artisans?status=INVALID", { token: adminToken })).status, 400);
        assert.equal((await request("/admin/artisans?q=%20%20", { token: adminToken })).status, 400);
        assert.equal((await request(`/admin/artisans?q=${"a".repeat(101)}`, { token: adminToken })).status, 400);

        const before = await list("status=ALL");
        const pending = await issue("pending", {
            workshopName: `Xưởng Lụa 100% Tơ ${suffix}`,
            fullName: `Nguyễn Nghệ Nhân ${suffix}`,
            email: `task15-pending-${suffix}@example.test`,
            username: `task15_pending_${suffix}`,
        });
        const approved = await issue("approved", {
            workshopName: `Xưởng Hoạt Động ${suffix}`,
            fullName: `Người Dệt ${suffix}`,
            email: `task15-approved-${suffix}@example.test`,
            username: `task15_approved_${suffix}`,
        });
        const rejected = await issue("rejected", {
            workshopName: `Xưởng Bị Từ Chối ${suffix}`,
            fullName: `Nghệ Nhân Từ Chối ${suffix}`,
            email: `task15-rejected-${suffix}@example.test`,
            username: `task15_rejected_${suffix}`,
        });
        const suspended = await issue("suspended", {
            workshopName: `Xưởng Đình Chỉ ${suffix}`,
            fullName: `Nghệ Nhân Đình Chỉ ${suffix}`,
            email: `task15-suspended-${suffix}@example.test`,
            username: `task15_suspended_${suffix}`,
        });
        const identity = await issue("identity", {
            workshopName: `Xưởng Đổi Tên ${suffix}`,
            fullName: `Nghệ Nhân Định Danh ${suffix}`,
            email: `task15-identity-${suffix}@example.test`,
            username: `task15_identity_${suffix}`,
        });

        async function approve(workshop) {
            const detail = await request(`/admin/artisans/${workshop.id}`, { token: adminToken });
            assert.equal(detail.status, 200);
            const result = await request(`/admin/artisans/${workshop.id}/verification`, {
                method: "PATCH",
                token: adminToken,
                body: { status: "APPROVED", expectedVersion: detail.json.data.reviewVersion, basis: "Checked the test workshop" },
            });
            assert.equal(result.status, 204);
        }
        await approve(approved);
        const rejectedDetail = await request(`/admin/artisans/${rejected.id}`, { token: adminToken });
        await request(`/admin/artisans/${rejected.id}/verification`, {
            method: "PATCH",
            token: adminToken,
            body: { status: "REJECTED", expectedVersion: rejectedDetail.json.data.reviewVersion, reason: "Bổ sung minh chứng" },
        });
        await approve(suspended);
        let suspendedRow = (await list(`status=APPROVED&q=${encodeURIComponent(suspended.workshopName)}`)).data[0];
        assert.ok(suspendedRow);
        assert.equal((await request(`/admin/artisans/${suspended.id}/suspension`, {
            method: "PATCH", token: adminToken,
            body: { isSuspended: true, expectedVersion: suspendedRow.reviewVersion },
        })).status, 204);
        await approve(identity);
        const identityToken = await login(identity.email, identity.password);
        assert.equal((await request("/artisans/me", {
            method: "PATCH", token: identityToken,
            body: { expectedVersion: (await request("/artisans/me", { token: identityToken })).json.data.reviewVersion, workshopName: `Xưởng Định Danh Mới ${suffix}` },
        })).status, 200);

        const after = await list("status=ALL");
        assert.deepEqual(after.counts, {
            ALL: before.counts.ALL + 5,
            PENDING: before.counts.PENDING + 1,
            APPROVED: before.counts.APPROVED + 2,
            REJECTED: before.counts.REJECTED + 1,
            SUSPENDED: before.counts.SUSPENDED + 1,
            IDENTITY_REVIEW: before.counts.IDENTITY_REVIEW + 1,
        });
        for (const [status, id] of [["PENDING", pending.id], ["APPROVED", approved.id], ["REJECTED", rejected.id], ["SUSPENDED", suspended.id], ["IDENTITY_REVIEW", identity.id]]) {
            const page = await list(`status=${status}`);
            assert.ok(page.data.some((row) => row.id === id), `${status} should contain ${id}`);
        }
        assert.equal((await list(`status=ALL&q=${encodeURIComponent("lụa 100% tơ")}`)).data.some((row) => row.id === pending.id), true);
        assert.equal((await list(`status=ALL&q=${encodeURIComponent("nguyen nghe nhan")}`)).data.some((row) => row.id === pending.id), true);
        assert.equal((await list(`status=ALL&q=${encodeURIComponent(pending.email)}`)).data.some((row) => row.id === pending.id), true);
        assert.equal((await list(`status=ALL&q=${encodeURIComponent("NGUYỄN NGHỆ NHÂN".normalize("NFD"))}`)).data.some((row) => row.id === pending.id), true);
        assert.equal((await list(`status=ALL&q=${encodeURIComponent(`@task15_pending_${suffix}`)}`)).data.some((row) => row.id === pending.id), true);
        assert.equal((await list(`status=ALL&q=${encodeURIComponent(`Xưởng Định Danh Mới ${suffix}`)}`)).data.some((row) => row.id === identity.id), true);
        for (const q of ["\u0301", "<script>alert(1)</script>"]) {
            const malformedSearch = await list(`status=ALL&q=${encodeURIComponent(q)}`);
            assert.equal(malformedSearch.data.length, 0, `search should not match ${JSON.stringify(q)}`);
            assert.equal(malformedSearch.counts.ALL, 0, `counts should not include ${JSON.stringify(q)}`);
        }

        const suspensionQuery = encodeURIComponent(approved.workshopName);
        const approvedBeforeSuspension = await list(`status=ALL&q=${suspensionQuery}`);
        assert.equal(approvedBeforeSuspension.data.length, 1);
        assert.equal(approvedBeforeSuspension.data[0].id, approved.id);
        assert.equal((await request(`/admin/artisans/${approved.id}/suspension`, {
            method: "PATCH", token: adminToken,
            body: { isSuspended: true, expectedVersion: approvedBeforeSuspension.data[0].reviewVersion },
        })).status, 204);
        const approvedAfterSuspension = await list(`status=ALL&q=${suspensionQuery}`);
        assert.equal(approvedAfterSuspension.data.length, 1);
        assert.equal(approvedAfterSuspension.data[0].id, approved.id);
        assert.equal(approvedAfterSuspension.counts.APPROVED, approvedBeforeSuspension.counts.APPROVED - 1);
        assert.equal(approvedAfterSuspension.counts.SUSPENDED, approvedBeforeSuspension.counts.SUSPENDED + 1);
        assert.deepEqual(await prisma.artisanProfile.findUniqueOrThrow({
            where: { id: approved.id },
            select: { verificationStatus: true, isSuspended: true },
        }), { verificationStatus: "APPROVED", isSuspended: true });

        const pageOne = await list(`status=ALL&q=${encodeURIComponent("task15")}&page=1&limit=1`);
        const pageTwo = await list(`status=ALL&q=${encodeURIComponent("task15")}&page=2&limit=1`);
        assert.equal(pageOne.pagination.page, 1);
        assert.equal(pageOne.pagination.limit, 1);
        assert.equal(pageOne.pagination.hasNext, true);
        assert.notEqual(pageOne.data[0]?.id, pageTwo.data[0]?.id);

        const qMutation = encodeURIComponent(`Xưởng Lụa 100% Tơ ${suffix}`);
        const pendingBefore = await list(`status=PENDING&q=${qMutation}`);
        const pendingDetail = await request(`/admin/artisans/${pending.id}`, { token: adminToken });
        assert.equal((await request(`/admin/artisans/${pending.id}/verification`, {
            method: "PATCH", token: adminToken,
            body: { status: "APPROVED", expectedVersion: pendingDetail.json.data.reviewVersion, basis: "Checked the test workshop" },
        })).status, 204);
        const pendingAfter = await list(`status=PENDING&q=${qMutation}`);
        assert.equal(pendingBefore.data.length, 1);
        assert.equal(pendingAfter.data.length, 0);
        assert.equal(pendingAfter.counts.PENDING, pendingBefore.counts.PENDING - 1);
        assert.equal(pendingAfter.counts.APPROVED, pendingBefore.counts.APPROVED + 1);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
