import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("phase 5 workshop review: versioned resubmit, conflict handling, and identity rejection", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const suffix = randomUUID().slice(0, 8);
    const email = `phase5-ws-${suffix}@example.test`;
    const password = `Phase5-${suffix}-Password!`;
    const identity = {
        workshopName: `Xưởng Phase 5 ${suffix}`,
        address: "Nha Xá, Duy Tiên, Hà Nam",
        latitude: 20.66024,
        longitude: 106.02325,
    };

    let ownerId;
    let workshopId;

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(12000),
        });
        return {
            status: response.status,
            headers: response.headers,
            json: response.status === 204 ? null : await response.json(),
        };
    }

    async function login(identifier, secret = process.env.SEED_DEMO_PASSWORD) {
        const res = await call("/auth/login", { body: { identifier, password: secret } });
        assert.equal(res.status, 200, JSON.stringify(res.json));
        return res.json.data.accessToken;
    }

    try {
        const admin = await login("admin@nhaxa.example");
        const adminId = (await call("/auth/me", { token: admin })).json.data.id;

        const issued = await call("/admin/artisans", {
            token: admin,
            body: { email, password, fullName: `Nghệ nhân Phase 5 ${suffix}`, ...identity },
        });
        assert.equal(issued.status, 201, JSON.stringify(issued.json));
        ownerId = issued.json.data.id;
        workshopId = issued.json.data.artisanProfile.id;

        const artisan = await login(email, password);
        const artisanSession2 = await login(email, password);

        // Reject newly issued workshop so we can test resubmit versioning.
        let own = (await call("/artisans/me", { token: artisan })).json.data;
        const rejectNew = await call(`/admin/artisans/${workshopId}/verification`, {
            method: "PATCH",
            token: admin,
            body: { status: "REJECTED", expectedVersion: own.reviewVersion, reason: "Thiếu ảnh xưởng" },
        });
        assert.equal(rejectNew.status, 204);

        // Validation checks for resubmit body.
        const badVersion = await call("/artisans/me/resubmit", {
            method: "POST",
            token: artisan,
            body: { expectedVersion: -1 },
        });
        assert.equal(badVersion.status, 400);
        const extraField = await call("/artisans/me/resubmit", {
            method: "POST",
            token: artisan,
            body: { expectedVersion: 1, unexpected: true },
        });
        assert.equal(extraField.status, 400);

        // Stale expectedVersion returns 409 WORKSHOP_CHANGED without mutating state.
        own = (await call("/artisans/me", { token: artisan })).json.data;
        const stale = await call("/artisans/me/resubmit", {
            method: "POST",
            token: artisan,
            body: { expectedVersion: own.reviewVersion + 99 },
        });
        assert.equal(stale.status, 409);
        assert.equal(stale.json.error.code, "WORKSHOP_CHANGED");
        const stillRejected = (await call("/artisans/me", { token: artisan })).json.data;
        assert.equal(stillRejected.verificationStatus, "REJECTED");
        assert.equal(stillRejected.reviewVersion, own.reviewVersion);

        // Concurrent resubmit with the same expectedVersion: exactly 1 succeeds, 1 returns 409 WORKSHOP_CHANGED.
        const concurrent = await Promise.all([
            call("/artisans/me/resubmit", { method: "POST", token: artisan, body: { expectedVersion: own.reviewVersion } }),
            call("/artisans/me/resubmit", { method: "POST", token: artisanSession2, body: { expectedVersion: own.reviewVersion } }),
        ]);
        const [winner, loser] = concurrent.sort((a, b) => a.status - b.status);
        assert.equal(winner.status, 200);
        assert.equal(winner.json.data.verificationStatus, "PENDING");
        assert.equal(winner.json.data.reviewVersion, own.reviewVersion + 1);
        assert.equal(loser.status, 409);
        assert.equal(loser.json.error.code, "WORKSHOP_CHANGED");
        assert.equal(
            await prisma.notification.count({
                where: { userId: adminId, title: "Hồ sơ xưởng nộp lại chờ duyệt", message: identity.workshopName },
            }),
            1,
        );

        // Reject again and verify backward-compatible resubmit without body still works.
        own = (await call("/artisans/me", { token: artisan })).json.data;
        assert.equal((await call(`/admin/artisans/${workshopId}/verification`, {
            method: "PATCH",
            token: admin,
            body: { status: "REJECTED", expectedVersion: own.reviewVersion, reason: "Cập nhật địa chỉ" },
        })).status, 204);
        own = (await call("/artisans/me", { token: artisan })).json.data;
        const legacyResubmit = await call("/artisans/me/resubmit", { method: "POST", token: artisan });
        assert.equal(legacyResubmit.status, 200);
        assert.equal(legacyResubmit.json.data.verificationStatus, "PENDING");
        assert.equal(legacyResubmit.json.data.reviewVersion, own.reviewVersion + 1);

        // Approve, request identity change, then reject identity change -> workshop remains APPROVED with rejectionReason.
        own = (await call("/artisans/me", { token: artisan })).json.data;
        assert.equal((await call(`/admin/artisans/${workshopId}/verification`, {
            method: "PATCH",
            token: admin,
            body: { status: "APPROVED", expectedVersion: own.reviewVersion, basis: "Checked the Phase 5 workshop" },
        })).status, 204);
        own = (await call("/artisans/me", { token: artisan })).json.data;
        const proposed = await call("/artisans/me", {
            method: "PATCH",
            token: artisan,
            body: { expectedVersion: own.reviewVersion, workshopName: `Tên đề nghị ${suffix}` },
        });
        assert.equal(proposed.status, 200);
        assert.equal(proposed.json.data.pendingIdentity.workshopName, `Tên đề nghị ${suffix}`);

        const rejectIdentity = await call(`/admin/artisans/${workshopId}/verification`, {
            method: "PATCH",
            token: admin,
            body: {
                status: "REJECTED",
                expectedVersion: proposed.json.data.reviewVersion,
                reason: "Chưa đủ minh chứng đổi tên xưởng",
            },
        });
        assert.equal(rejectIdentity.status, 204);
        const afterIdentityReject = (await call("/artisans/me", { token: artisan })).json.data;
        assert.equal(afterIdentityReject.verificationStatus, "APPROVED");
        assert.equal(afterIdentityReject.pendingIdentity, null);
        assert.equal(afterIdentityReject.workshopName, identity.workshopName);
        assert.equal(afterIdentityReject.rejectionReason, "Chưa đủ minh chứng đổi tên xưởng");
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            if (workshopId) {
                await prisma.auditLog.deleteMany({ where: { targetRecordId: workshopId } });
                await prisma.artisanProfile.delete({ where: { id: workshopId } });
            }
            await prisma.notification.deleteMany({ where: { message: { contains: suffix } } });
            if (ownerId) await prisma.user.delete({ where: { id: ownerId } });
        } finally {
            await prisma.$disconnect();
        }
    }
});
