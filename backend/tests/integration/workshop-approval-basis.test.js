import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("workshop approval records a board-only basis and requires an exception outside Nha Xa (#74)", async t => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const suffix = randomUUID().slice(0, 8);
    const password = `Basis-${suffix}-Password!`;
    const userIds = [];
    const workshopIds = [];

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12000),
        });
        return { status: response.status, json: response.status === 204 ? null : await response.json() };
    }
    async function login(identifier, secret = process.env.SEED_DEMO_PASSWORD) {
        const res = await call("/auth/login", { body: { identifier, password: secret } });
        assert.equal(res.status, 200, JSON.stringify(res.json));
        return res.json.data.accessToken;
    }

    try {
        const admin = await login("admin@nhaxa.example");
        async function issue(key, latitude, longitude) {
            const email = `basis-${key}-${suffix}@example.test`;
            const issued = await call("/admin/artisans", { token: admin, body: {
                email, password, fullName: "Basis owner", workshopName: `Basis ${key} ${suffix}`, address: "Nha Xá", latitude, longitude,
            } });
            assert.equal(issued.status, 201, JSON.stringify(issued.json));
            // Board-issued accounts are not approved on creation, so they go through the same decision rule.
            assert.equal(issued.json.data.artisanProfile.verificationStatus, "PENDING");
            userIds.push(issued.json.data.id);
            workshopIds.push(issued.json.data.artisanProfile.id);
            return { email, id: issued.json.data.artisanProfile.id };
        }
        const review = async id => (await call(`/admin/artisans/${id}`, { token: admin })).json.data;
        const decide = (id, body) => call(`/admin/artisans/${id}/verification`, { method: "PATCH", token: admin, body });
        const decisionLogs = id => prisma.auditLog.findMany({ where: { targetTable: "artisan_profiles", targetRecordId: id }, orderBy: { createdAt: "asc" } });

        const inside = await issue("inside", 20.663089, 106.016528);
        let data = await review(inside.id);
        assert.equal(data.areaCheck.outsideArea, false);
        assert.equal(data.areaCheck.warning, null);
        assert.equal(data.latestDecision, null);
        assert.equal(data.latestApproval, null);
        for (const basis of [undefined, "", "  abcd  ", "x".repeat(501)]) {
            const refused = await decide(inside.id, { status: "APPROVED", expectedVersion: data.reviewVersion, basis });
            assert.equal(refused.status, 400, `basis ${JSON.stringify(basis)?.slice(0, 20)}`);
            assert.deepEqual(refused.json.error.fields.map(field => field.name), ["basis"]);
        }
        assert.equal((await review(inside.id)).verificationStatus, "PENDING");
        assert.equal((await decide(inside.id, { status: "APPROVED", expectedVersion: data.reviewVersion, basis: "  Đối chiếu tại xưởng  " })).status, 204);
        data = await review(inside.id);
        assert.equal(data.latestApproval.basis, "Đối chiếu tại xưởng");
        assert.equal(data.latestApproval.exceptionReason, null);
        assert.equal(data.latestApproval.outsideArea, false);
        assert.ok(data.latestApproval.decidedBy);
        assert.ok(data.latestApproval.decidedAt);

        const far = await issue("far", 16.05, 108.2);
        data = await review(far.id);
        assert.equal(data.areaCheck.outsideArea, true);
        assert.equal(data.areaCheck.radiusKm, 5);
        assert.ok(data.areaCheck.distanceKm > 500);
        assert.equal(data.areaCheck.warning, "Ngoài khu vực Nha Xá, cần kiểm tra");
        const approval = { status: "APPROVED", expectedVersion: data.reviewVersion, basis: "Đã gọi điện đối chiếu" };
        const missing = await decide(far.id, approval);
        assert.equal(missing.status, 400);
        assert.equal(missing.json.error.code, "OUTSIDE_AREA_EXCEPTION_REQUIRED");
        assert.deepEqual(missing.json.error.fields.map(field => field.name), ["exceptionReason"]);
        const short = await decide(far.id, { ...approval, exceptionReason: " abc " });
        assert.equal(short.status, 400);
        assert.deepEqual(short.json.error.fields.map(field => field.name), ["exceptionReason"]);
        const stale = await decide(far.id, { ...approval, expectedVersion: data.reviewVersion + 1 });
        assert.equal(stale.status, 409);
        assert.equal(stale.json.error.code, "STALE_WORKSHOP_REVIEW");
        // Refused requests leave no trace: same status, version and audit log.
        const untouched = await review(far.id);
        assert.equal(untouched.verificationStatus, "PENDING");
        assert.equal(untouched.reviewVersion, data.reviewVersion);
        assert.equal((await decisionLogs(far.id)).length, 0);
        assert.equal((await decide(far.id, { ...approval, exceptionReason: "Xưởng phụ của hộ trong làng" })).status, 204);
        const [log] = await decisionLogs(far.id);
        assert.equal(log.metadata.basis, approval.basis);
        assert.equal(log.metadata.exceptionReason, "Xưởng phụ của hộ trong làng");
        assert.equal(log.metadata.outsideArea, true);
        assert.ok(log.metadata.distanceKm > 500);
        assert.ok(log.userId);

        // Moving an approved workshop out of the area is judged on the proposed coordinates.
        const owner = await login(inside.email, password);
        const own = (await call("/artisans/me", { token: owner })).json.data;
        assert.equal((await call("/artisans/me", { method: "PATCH", token: owner, body: { expectedVersion: own.reviewVersion, latitude: 16.05, longitude: 108.2 } })).status, 200);
        data = await review(inside.id);
        assert.equal(data.areaCheck.outsideArea, true);
        const move = { status: "APPROVED", expectedVersion: data.reviewVersion, basis: "Đã xem địa chỉ mới" };
        assert.equal((await decide(inside.id, move)).json.error.code, "OUTSIDE_AREA_EXCEPTION_REQUIRED");
        assert.equal((await decide(inside.id, { ...move, exceptionReason: "Chuyển cơ sở tạm thời" })).status, 204);
        data = await review(inside.id);
        assert.equal(data.latestDecision.action, "ARTISAN_IDENTITY_APPROVED");
        assert.equal(data.latestDecision.exceptionReason, "Chuyển cơ sở tạm thời");

        // Neither the workshop, the public nor notifications see the board's notes.
        const farOwner = await login(far.email, password);
        const exposed = JSON.stringify(await Promise.all([
            call("/artisans/me", { token: owner }), call("/artisans/me", { token: farOwner }), call("/auth/me", { token: owner }),
            call(`/artisans/${inside.id}`), call(`/artisans/${far.id}`), call("/artisans?limit=100"),
            call("/notifications", { token: owner }), call("/notifications", { token: farOwner }),
        ]));
        for (const secret of ["Đối chiếu tại xưởng", "Đã gọi điện đối chiếu", "Xưởng phụ của hộ", "Đã xem địa chỉ mới", "Chuyển cơ sở tạm thời",
            "latestApproval", "latestDecision", "areaCheck", "exceptionReason", "outsideArea"]) {
            assert.equal(exposed.includes(secret), false, secret);
        }

        // Approvals made before this rule stay approved and simply carry no basis.
        const legacy = await issue("legacy", 16.05, 108.2);
        await prisma.artisanProfile.update({ where: { id: legacy.id }, data: { verificationStatus: "APPROVED", verifiedAt: new Date() } });
        data = await review(legacy.id);
        assert.equal(data.verificationStatus, "APPROVED");
        assert.equal(data.latestApproval, null);
        assert.equal((await call(`/artisans/${legacy.id}`)).status, 200);

        await t.test("the 5 km boundary through the approval API (#74)", async () => {
            // 4.999991 km and 5.000102 km due north of the village point.
            const near = await issue("edge-in", 20.708055, 106.015528);
            const beyond = await issue("edge-out", 20.708056, 106.015528);
            const nearCheck = (await review(near.id)).areaCheck;
            assert.deepEqual([nearCheck.outsideArea, nearCheck.distanceKm, nearCheck.warning], [false, 5, null]);
            data = await review(beyond.id);
            assert.deepEqual([data.areaCheck.outsideArea, data.areaCheck.distanceKm, data.areaCheck.radiusKm], [true, 5.01, 5]);
            const basis = "Đối chiếu ranh giới";
            assert.equal((await decide(near.id, { status: "APPROVED", expectedVersion: (await review(near.id)).reviewVersion, basis })).status, 204);
            const attempt = { status: "APPROVED", expectedVersion: data.reviewVersion, basis };
            assert.equal((await decide(beyond.id, attempt)).json.error.code, "OUTSIDE_AREA_EXCEPTION_REQUIRED");
            assert.equal((await decide(beyond.id, { ...attempt, exceptionReason: "Sát ranh giới làng" })).status, 204);
            assert.equal((await review(beyond.id)).latestApproval.distanceKm, 5.01);
        });

        await t.test("latest decision and approval follow reject, resubmit, suspend and reopen (#74)", async () => {
            const shop = await issue("history", 20.663089, 106.016528);
            const ownResponses = [];
            const version = async () => (await review(shop.id)).reviewVersion;
            const summary = async () => {
                const { latestDecision: decision, latestApproval: approval } = await review(shop.id);
                return [decision?.action, decision?.basis ?? decision?.reason, approval?.action ?? null, approval?.basis ?? null];
            };
            const own = async (path, options) => {
                const res = await call(path, { token: shopOwner, ...options });
                assert.ok(res.status < 300, `${path} ${res.status} ${JSON.stringify(res.json)}`);
                ownResponses.push(res.json);
                return res;
            };

            assert.equal((await decide(shop.id, { status: "REJECTED", expectedVersion: await version(), reason: "Thiếu ảnh xưởng" })).status, 204);
            assert.deepEqual(await summary(), ["ARTISAN_REJECTED", "Thiếu ảnh xưởng", null, null]);

            const shopOwner = await login(shop.email, password);
            await own("/artisans/me/resubmit", { body: { expectedVersion: await version() } });
            assert.equal((await review(shop.id)).verificationStatus, "PENDING");
            assert.equal((await decide(shop.id, { status: "APPROVED", expectedVersion: await version(), basis: "Căn cứ sau khi nộp lại" })).status, 204);
            const approved = ["ARTISAN_APPROVED", "Căn cứ sau khi nộp lại", "ARTISAN_APPROVED", "Căn cứ sau khi nộp lại"];
            assert.deepEqual(await summary(), approved);

            for (const isSuspended of [true, false]) {
                const res = await call(`/admin/artisans/${shop.id}/suspension`, { method: "PATCH", token: admin, body: { isSuspended, expectedVersion: await version() } });
                assert.equal(res.status, 204);
                assert.deepEqual(await summary(), approved, `suspended=${isSuspended}`);
                await own("/artisans/me");
                await own("/auth/me");
            }

            // A refused identity change is the newest decision, while the approval in force stays the earlier one.
            await own("/artisans/me", { method: "PATCH", body: { expectedVersion: await version(), workshopName: `Basis renamed ${suffix}` } });
            assert.equal((await decide(shop.id, { status: "REJECTED", expectedVersion: await version(), reason: "Tên chưa khớp" })).status, 204);
            assert.deepEqual(await summary(), ["ARTISAN_IDENTITY_REJECTED", "Tên chưa khớp", approved[2], approved[3]]);
            await own("/artisans/me");

            const exposed = JSON.stringify(ownResponses);
            for (const secret of ["latestDecision", "latestApproval", "Căn cứ sau khi nộp lại", "areaCheck", "exceptionReason", "outsideArea"]) {
                assert.equal(exposed.includes(secret), false, secret);
            }
        });
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            await prisma.auditLog.deleteMany({ where: { targetRecordId: { in: [...userIds, ...workshopIds] } } });
            await prisma.notification.deleteMany({ where: { message: { contains: suffix } } });
            await prisma.artisanProfile.deleteMany({ where: { id: { in: workshopIds } } });
            await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        } finally {
            await prisma.$disconnect();
        }
    }
});
