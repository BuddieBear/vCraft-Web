import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { workshopPoint } from "../../../frontend/src/pages/artisan-map.page.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("village map assets and artisan directory share the public visibility rules", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tag = "map-qa112-" + randomUUID().slice(0, 8);
    const userIds = [];
    const workshopIds = [];
    const tokens = [];

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        return fetch(base + path, {
            method, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000),
            headers: {
                ...(token && { Authorization: "Bearer " + token }),
                ...(body !== undefined && { "Content-Type": "application/json" }),
            },
        });
    }

    async function result(response, status) {
        const json = response.status === 204 ? null : await response.json();
        assert.equal(response.status, status, JSON.stringify(json?.error));
        return json;
    }

    async function login(identifier) {
        const response = await call("/api/auth/login", { body: { identifier, password: process.env.SEED_DEMO_PASSWORD } });
        const token = (await result(response, 200)).data.accessToken;
        tokens.push(token);
        return token;
    }

    const directory = "/api/artisans";
    async function list(query = "") {
        const params = new URLSearchParams(query);
        params.set("limit", "100");
        const workshops = [];
        for (let page = 1; ; page++) {
            params.set("page", page);
            const { data, pagination } = await result(await call(directory + "?" + params), 200);
            workshops.push(...data);
            if (!pagination.hasNext) return workshops;
        }
    }

    async function assertHidden(id) {
        for (const query of ["", "storefront=true", "visitorsOnly=true", "storefront=true&visitorsOnly=true"]) {
            assert.ok((await list(query)).every(item => item.id !== id), "Unexpected workshop in directory query " + query);
        }
        await result(await call(directory + "/" + id), 404);
        await result(await call(directory + "/" + id + "?storefront=true"), 404);
    }

    try {
        const map = await call("/ban-do");
        assert.equal(map.status, 200);
        const csp = map.headers.get("content-security-policy");
        assert.match(csp, /script-src 'self'/);
        assert.match(csp, /connect-src 'self' https:\/\/tiles\.openfreemap\.org/);
        const buildings = await result(await call("/public/maps/nha-xa-buildings.geojson"), 200);
        assert.equal(buildings.type, "FeatureCollection");
        assert.ok(buildings.features.length > 0);

        const { data: references } = await result(await call(directory + "/reference"), 200);
        assert.ok(references.length > 0);
        for (const item of references) {
            assert.equal(typeof item.slug, "string");
            assert.ok(item.slug);
            assert.equal(typeof item.name, "string");
            assert.ok(item.name);
            assert.ok(item.location?.address);
            assert.equal(typeof item.isOpenForVisitors, "boolean");
        }
        const vuViet = references.find(item => item.slug === "vu-viet-silk");
        assert.equal(vuViet?.isOpenForVisitors, true);
        assert.ok(workshopPoint(vuViet.location));

        await result(await call(directory + "?visitorsOnly=invalid"), 400);
        await result(await call(directory + "?storefront=false"), 400);
        const demo = await prisma.artisanProfile.findFirstOrThrow({
            where: { verificationStatus: "APPROVED", isSuspended: false, user: { isActive: true, email: { endsWith: "@nhaxa.example" } } },
            select: { id: true },
        });
        assert.ok((await list()).some(item => item.id === demo.id));
        assert.ok((await list("storefront=true")).every(item => item.id !== demo.id));
        await result(await call(directory + "/" + demo.id + "?storefront=true"), 404);

        const admin = await login("admin@nhaxa.example");
        async function issue(suffix, latitude, longitude) {
            const email = `${tag}-${suffix}@example.test`;
            const details = { workshopName: `Xưởng bản đồ ${tag} ${suffix}`, address: "Đường Mương Nha Xá, phường Duy Tân", latitude, longitude };
            const { data } = await result(await call("/api/admin/artisans", {
                token: admin, body: { email, password: process.env.SEED_DEMO_PASSWORD, fullName: "Nghệ nhân kiểm thử", ...details },
            }), 201);
            userIds.push(data.id);
            workshopIds.push(data.artisanProfile.id);
            return { email, id: data.artisanProfile.id, ...details };
        }
        async function review(workshop, status, reason) {
            const path = "/api/admin/artisans/" + workshop.id;
            const { data } = await result(await call(path, { token: admin }), 200);
            await result(await call(path + "/verification", {
                method: "PATCH", token: admin, body: { status, expectedVersion: data.reviewVersion, reason, ...(status === "APPROVED" && { basis: "Checked the map test workshop" }) },
            }), 204);
        }

        const open = await issue("open", 20.6644888, 106.020715);
        const pending = await issue("pending", 20.663089, 106.016528);
        await assertHidden(pending.id);
        await review(pending, "REJECTED", "Bổ sung hồ sơ xác minh xưởng.");
        await assertHidden(pending.id);
        await review(open, "APPROVED");
        const artisan = await login(open.email);
        async function setVisitors(isOpenForVisitors) {
            await result(await call(directory + "/me", {
                method: "PATCH", token: artisan, body: { expectedVersion: (await result(await call(directory + "/me", { token: artisan }), 200)).data.reviewVersion, isOpenForVisitors, openingHours: "08:00 - 17:30" },
            }), 200);
        }
        await setVisitors(true);
        const visitorQuery = "storefront=true&visitorsOnly=true";
        for (const query of ["storefront=true", visitorQuery]) {
            const workshop = (await list(query)).find(item => item.id === open.id);
            assert.ok(workshop);
            assert.deepEqual(workshopPoint(workshop), [open.latitude, open.longitude]);
            assert.equal(workshop.openingHours, "08:00 - 17:30");
            assert.equal(workshop.address, open.address);
            assert.equal(workshop.isOpenForVisitors, true);
        }
        assert.ok((await list("visitorsOnly=true")).every(item => item.isOpenForVisitors));
        await result(await call(directory + "/" + open.id + "?storefront=true"), 200);

        await setVisitors(false);
        assert.equal((await list("storefront=true")).find(item => item.id === open.id)?.isOpenForVisitors, false);
        assert.ok((await list(visitorQuery)).every(item => item.id !== open.id));
        await setVisitors(true);
        async function suspend(isSuspended) {
            await result(await call("/api/admin/artisans/" + open.id + "/suspension", {
                method: "PATCH", token: admin, body: { isSuspended },
            }), 204);
        }
        await suspend(true);
        await assertHidden(open.id);
        await suspend(false);
        assert.ok((await list(visitorQuery)).some(item => item.id === open.id));
    } finally {
        await Promise.allSettled(tokens.map(token => call("/api/auth/logout", { token, method: "POST" })));
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            await prisma.$transaction([
                prisma.auditLog.deleteMany({ where: { targetRecordId: { in: [...userIds, ...workshopIds] } } }),
                prisma.notification.deleteMany({ where: { message: { contains: tag } } }),
                prisma.artisanProfile.deleteMany({ where: { id: { in: workshopIds } } }),
                prisma.user.deleteMany({ where: { id: { in: userIds } } }),
            ]);
        } finally {
            await prisma.$disconnect();
        }
    }
});
