import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { randomBytes, randomUUID } from "node:crypto";
import notificationsRouter from "../../src/routes/notifications.routes.js";
import { prisma } from "../../src/database/prisma.js";
import { jwtSecret } from "../../src/config/security.js";
import { errorHandler } from "../../src/middlewares/error-handler.js";

function makeRows(count, offset = 0) {
    return Array.from({ length: count }, (_, idx) => {
        const n = offset + idx + 1;
        return {
            id: randomUUID(),
            title: `Thông báo ${n}`,
            message: `Nội dung thông báo ${n}`,
            type: "ORDER_UPDATE",
            linkUrl: null,
            isRead: false,
            createdAt: new Date(Date.UTC(2026, 11, 24, 0, 0, count - idx)),
        };
    });
}

function getJson(baseUrl, path, token) {
    const url = new URL(path, baseUrl);
    return new Promise((resolve, reject) => {
        const req = http.request(url, {
            method: "GET",
            headers: { Authorization: `Bearer ${token}` },
        }, res => {
            const chunks = [];
            res.on("data", chunk => chunks.push(chunk));
            res.on("end", () => resolve({
                status: res.statusCode,
                headers: res.headers,
                body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
            }));
        });
        req.on("error", reject);
        req.end();
    });
}

test("GET /api/notifications uses listPage (limit + 1) and returns accurate pagination metadata", async t => {
    const previousSecret = process.env.JWT_SECRET;
    if (!previousSecret || previousSecret.length < 32) {
        process.env.JWT_SECRET = randomBytes(32).toString("hex");
        t.after(() => {
            if (previousSecret === undefined) delete process.env.JWT_SECRET;
            else process.env.JWT_SECRET = previousSecret;
        });
    }
    const userId = randomUUID();
    const jti = randomUUID();
    const token = jwt.sign({ sub: userId, role: "BUYER", jti }, jwtSecret(), {
        algorithm: "HS256",
        issuer: "vcraft",
        audience: "vcraft-api",
        expiresIn: "1h",
    });

    let dataset = [];
    const seenArgs = [];
    let forceFullRowReturn = false;

    const stubDelegate = (model, methods) => {
        const before = Object.getOwnPropertyDescriptor(prisma, model);
        Object.defineProperty(prisma, model, { configurable: true, enumerable: true, value: methods });
        t.after(() => {
            if (before) Object.defineProperty(prisma, model, before);
            else delete prisma[model];
        });
    };

    stubDelegate("user", {
        async findUnique({ where }) {
            if (where?.id !== userId) return null;
            return { id: userId, role: "BUYER" };
        },
    });
    stubDelegate("authSession", {
        async findFirst({ where }) {
            if (where?.userId !== userId || where?.jti !== jti) return null;
            return { id: randomUUID() };
        },
    });
    stubDelegate("notification", {
        async findMany(args) {
            seenArgs.push({ skip: args.skip, take: args.take });
            if (forceFullRowReturn) return makeRows(args.take, args.skip);
            return dataset.slice(args.skip, args.skip + args.take);
        },
    });

    const app = express();
    app.use("/api/notifications", notificationsRouter);
    app.use(errorHandler);
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        // 0 items
        dataset = [];
        let res = await getJson(baseUrl, "/api/notifications?page=1&limit=24", token);
        assert.equal(res.status, 200);
        assert.match(res.headers["cache-control"] ?? "", /private,\s*no-store/);
        assert.equal(res.body.data.length, 0);
        assert.deepEqual(res.body.pagination, { page: 1, limit: 24, hasNext: false });
        assert.deepEqual(seenArgs.at(-1), { skip: 0, take: 25 });

        // Exactly 24 items (1 full page, no next page)
        dataset = makeRows(24);
        res = await getJson(baseUrl, "/api/notifications?page=1&limit=24", token);
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 24);
        assert.deepEqual(res.body.pagination, { page: 1, limit: 24, hasNext: false });
        assert.deepEqual(seenArgs.at(-1), { skip: 0, take: 25 });

        // 25 items across 2 pages
        dataset = makeRows(25);
        res = await getJson(baseUrl, "/api/notifications?page=1&limit=24", token);
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 24);
        assert.deepEqual(res.body.pagination, { page: 1, limit: 24, hasNext: true });
        assert.deepEqual(seenArgs.at(-1), { skip: 0, take: 25 });

        res = await getJson(baseUrl, "/api/notifications?page=2&limit=24", token);
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 1);
        assert.deepEqual(res.body.pagination, { page: 2, limit: 24, hasNext: false });
        assert.deepEqual(seenArgs.at(-1), { skip: 24, take: 25 });

        // Custom limit
        dataset = makeRows(5);
        res = await getJson(baseUrl, "/api/notifications?page=1&limit=2", token);
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 2);
        assert.deepEqual(res.body.pagination, { page: 1, limit: 2, hasNext: true });
        assert.deepEqual(seenArgs.at(-1), { skip: 0, take: 3 });

        // Page 10000 cap forces hasNext: false even when limit + 1 rows exist
        forceFullRowReturn = true;
        res = await getJson(baseUrl, "/api/notifications?page=10000&limit=2", token);
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 2);
        assert.deepEqual(res.body.pagination, { page: 10000, limit: 2, hasNext: false });
        assert.deepEqual(seenArgs.at(-1), { skip: 19998, take: 3 });
    } finally {
        server.closeAllConnections?.();
        await new Promise((resolve, reject) => server.close(err => (err ? reject(err) : resolve())));
    }
});
