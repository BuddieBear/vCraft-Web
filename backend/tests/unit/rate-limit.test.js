import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { MemoryStore } from "express-rate-limit";
import { apiLimit, createLimiter } from "../../src/middlewares/rate-limit.js";
import { securityHeaders } from "../../src/middlewares/security-headers.js";

async function serve(t, app) {
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once("listening", resolve));
    return (path, method = "GET") => fetch(`http://127.0.0.1:${server.address().port}${path}`, { method });
}

async function assertBlocked(response, name) {
    assert.equal(response.status, 429);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(response.headers.get("cross-origin-opener-policy"), "same-origin");
    assert.ok(response.headers.get("ratelimit").includes('"' + name + '"'));
    assert.ok(response.headers.get("ratelimit-policy").includes('"' + name + '"'));
    assert.ok(Number(response.headers.get("retry-after")) > 0);
    assert.ok(!response.headers.has("x-ratelimit-limit"));
    assert.deepEqual(await response.json(), { error: { code: "RATE_LIMITED", message: "Thử lại sau." } });
}

test("account counters are independent by operation and user, expire and stop downstream writes", async t => {
    const app = express();
    app.use(securityHeaders("test"));
    let actor = "first";
    let writes = 0;
    const keyGenerator = () => actor;
    const now = Date.now();
    const clock = t.mock.method(Date, "now", () => now);
    for (const name of ["images", "orders"]) {
        const store = new MemoryStore();
        const limiter = createLimiter(name, 1, 60_000, { keyGenerator, store });
        t.after(() => store.shutdown());
        app.post("/" + name, limiter, (_req, res) => {
            writes++;
            res.sendStatus(204);
        });
    }
    const call = await serve(t, app);
    assert.equal((await call("/images", "POST")).status, 204);
    const blocked = await call("/images", "POST");
    await assertBlocked(blocked, "images");
    assert.equal(blocked.headers.get("retry-after"), "60");
    assert.equal(writes, 1);
    assert.equal((await call("/orders", "POST")).status, 204);
    actor = "second";
    assert.equal((await call("/images", "POST")).status, 204);
    actor = "first";
    await assertBlocked(await call("/images", "POST"), "images");
    clock.mock.mockImplementation(() => now + 60_001);
    assert.equal((await call("/images", "POST")).status, 204);
    assert.equal(writes, 4);
});

test("global quota preserves preflight and exact health probes but blocks other API traffic", async t => {
    const app = express();
    app.use(securityHeaders("test"));
    app.use("/api", apiLimit);
    app.use((_req, res) => res.sendStatus(204));
    const call = await serve(t, app);
    const first = await call("/api/categories");
    assert.match(first.headers.get("ratelimit-policy"), /"api"; q=600; w=60/);
    t.mock.method(MemoryStore.prototype, "increment", async () => ({
        totalHits: 601, resetTime: new Date(Date.now() + 10_000),
    }));
    for (const [path, method] of [["/api/health"], ["/api/health/", "HEAD"], ["/api/auth/login", "OPTIONS"], ["/src/main.js"]]) {
        const response = await call(path, method);
        assert.equal(response.status, 204);
        assert.ok(!response.headers.has("ratelimit"));
    }
    await assertBlocked(await call("/api/health/details"), "api");
    await assertBlocked(await call("/api/health", "POST"), "api");
    await assertBlocked(await call("/api/retail/checkout", "POST"), "api");
});
