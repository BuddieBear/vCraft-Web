import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { securityHeaders } from "../../src/middlewares/security-headers.js";

const hsts = "max-age=31536000; includeSubDomains";

test("security headers are stable and HSTS requires both production and secure transport", () => {
    for (const environment of ["development", "test", "production"]) {
        for (const secure of [false, true]) {
            const response = express.response;
            const headers = new Map();
            const res = Object.create(response);
            res.setHeader = (key, value) => {
                assert.ok(!headers.has(key));
                headers.set(key, value);
            };
            let calls = 0;
            securityHeaders(environment)({ secure }, res, () => calls++);
            assert.equal(calls, 1);
            assert.equal(headers.get("X-Frame-Options"), "DENY");
            assert.equal(headers.get("Cross-Origin-Opener-Policy"), "same-origin");
            assert.equal(headers.get("Cross-Origin-Resource-Policy"), "same-origin");
            assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
            assert.equal(headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
            assert.equal(headers.get("Permissions-Policy"), "camera=(), microphone=(), geolocation=(self)");
            assert.equal(headers.get("Strict-Transport-Security"), environment === "production" && secure ? hsts : undefined);
        }
    }
});

test("Express applies the proxy trust setting before enabling HSTS", async t => {
    const app = express();
    app.use(securityHeaders("production"));
    app.get("/", (_req, res) => res.sendStatus(204));
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once("listening", resolve));
    for (const trust of [false, "loopback"]) {
        app.set("trust proxy", trust);
        for (const protocol of ["http", "https"]) {
            const response = await fetch(`http://127.0.0.1:${server.address().port}/`, {
                headers: { "X-Forwarded-Proto": protocol },
            });
            assert.equal(response.status, 204);
            assert.equal(response.headers.get("strict-transport-security"), trust && protocol === "https" ? hsts : null);
        }
    }
});
