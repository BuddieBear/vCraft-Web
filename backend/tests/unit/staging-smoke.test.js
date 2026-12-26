import assert from "node:assert/strict";
import test from "node:test";
import { formatSmokeReport, parseSmokeConfig, runStagingSmoke } from "../../../scripts/staging-smoke.js";

function jsonResponse(status, body, contentType = "application/json; charset=utf-8") {
    return new Response(body === null ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": contentType },
    });
}

function htmlResponse(status = 200, html = "<!doctype html><html><body>ok</body></html>", contentType = "text/html; charset=utf-8") {
    return new Response(html, {
        status,
        headers: { "content-type": contentType },
    });
}

test("parseSmokeConfig accepts valid URLs, strips trailing slashes, and rejects invalid inputs", () => {
    const basic = parseSmokeConfig({ STAGING_BASE_URL: "https://staging.example.com///" });
    assert.equal(basic.baseUrl, "https://staging.example.com");
    assert.equal(basic.login, null);
    assert.equal(basic.timeoutMs, 15_000);

    const withAuth = parseSmokeConfig({
        STAGING_BASE_URL: "http://127.0.0.1:5000/",
        SMOKE_LOGIN_IDENTIFIER: "demo@example.com",
        SMOKE_LOGIN_PASSWORD: "SuperSecretPassword!987",
    });
    assert.equal(withAuth.baseUrl, "http://127.0.0.1:5000");
    assert.deepEqual(withAuth.login, {
        identifier: "demo@example.com",
        password: "SuperSecretPassword!987",
    });

    const invalidConfigs = [
        {},
        { STAGING_BASE_URL: "   " },
        { STAGING_BASE_URL: "not-a-url" },
        { STAGING_BASE_URL: "ftp://staging.example.com" },
        { STAGING_BASE_URL: "postgresql://user:pw@db.example.com/vcraft" },
        { STAGING_BASE_URL: "https://user:pw@staging.example.com" },
        { STAGING_BASE_URL: "https://staging.example.com?foo=bar" },
        { STAGING_BASE_URL: "https://staging.example.com#section" },
        { STAGING_BASE_URL: "https://staging.example.com", SMOKE_LOGIN_IDENTIFIER: "demo@example.com" },
        { STAGING_BASE_URL: "https://staging.example.com", SMOKE_LOGIN_IDENTIFIER: "demo@example.com", SMOKE_LOGIN_PASSWORD: "   " },
        { STAGING_BASE_URL: "https://staging.example.com", SMOKE_LOGIN_PASSWORD: "SuperSecretPassword!987" },
    ];

    for (const env of invalidConfigs) {
        assert.throws(() => parseSmokeConfig(env));
    }
});

test("runStagingSmoke passes public checks without login when credentials are not provided", async () => {
    const calls = [];
    const fakeFetch = async (url, options = {}) => {
        calls.push({ url, method: options.method, hasSignal: Boolean(options.signal) });
        if (url.endsWith("/api/health")) {
            return jsonResponse(200, { data: { status: "ok", database: "ok" } });
        }
        if (url.endsWith("/dang-nhap") || url.endsWith("/danh-muc")) {
            return htmlResponse(200);
        }
        throw new Error(`Unexpected call: ${url}`);
    };

    const config = parseSmokeConfig({ STAGING_BASE_URL: "https://staging.example.com" });
    const result = await runStagingSmoke(config, fakeFetch);

    assert.equal(result.ok, true);
    assert.equal(result.authChecked, false);
    assert.deepEqual(result.summary, { ok: 3, fail: 0 });
    assert.deepEqual(
        calls.map((c) => `${c.method} ${c.url}`),
        [
            "GET https://staging.example.com/api/health",
            "GET https://staging.example.com/dang-nhap",
            "GET https://staging.example.com/danh-muc",
        ],
    );
    assert.equal(calls.every((c) => c.hasSignal), true);
    assert.match(formatSmokeReport(result), /\[SKIP\] Luồng auth/);
});

test("runStagingSmoke runs login -> me -> logout cleanly and never leaks password or token", async () => {
    const secretPassword = "SmokeDemoPassword_#2026_NEVER_LEAK";
    const secretToken = "eyJhbGciOiJIUzI1NiJ9.super_secret_smoke_token.sig";

    for (const logoutStatus of [200, 204]) {
        const calls = [];
        const fakeFetch = async (url, options = {}) => {
            calls.push({ url, method: options.method, headers: options.headers, body: options.body });
            if (url.endsWith("/api/health")) {
                return jsonResponse(200, { data: { status: "ok", database: "ok" } });
            }
            if (url.endsWith("/dang-nhap") || url.endsWith("/danh-muc")) {
                return htmlResponse(200);
            }
            if (url.endsWith("/api/auth/login")) {
                assert.equal(options.method, "POST");
                assert.deepEqual(JSON.parse(options.body), {
                    identifier: "demo_buyer",
                    password: secretPassword,
                });
                return jsonResponse(200, { data: { accessToken: secretToken, tokenType: "Bearer", expiresIn: 3600 } });
            }
            if (url.endsWith("/api/auth/me")) {
                assert.equal(options.headers.Authorization, `Bearer ${secretToken}`);
                return jsonResponse(200, { data: { id: "u1", role: "BUYER" } });
            }
            if (url.endsWith("/api/auth/logout")) {
                assert.equal(options.headers.Authorization, `Bearer ${secretToken}`);
                return logoutStatus === 204
                    ? new Response(null, { status: 204 })
                    : jsonResponse(200, { data: { success: true } });
            }
            throw new Error(`Unexpected call: ${url}`);
        };

        const config = parseSmokeConfig({
            STAGING_BASE_URL: "https://staging.example.com",
            SMOKE_LOGIN_IDENTIFIER: "demo_buyer",
            SMOKE_LOGIN_PASSWORD: secretPassword,
        });
        const result = await runStagingSmoke(config, fakeFetch);
        assert.equal(result.ok, true);
        assert.equal(result.authChecked, true);
        assert.deepEqual(result.summary, { ok: 6, fail: 0 });
        assert.equal(calls.length, 6);

        const serialized = `${JSON.stringify(result)}\n${formatSmokeReport(result)}`;
        assert.equal(serialized.includes(secretPassword), false, "Password must never appear in report output.");
        assert.equal(serialized.includes(secretToken), false, "Access token must never appear in report output.");
    }
});

test("runStagingSmoke fails when /api/health returns non-200 or database is not ok", async () => {
    const config = parseSmokeConfig({ STAGING_BASE_URL: "https://staging.example.com" });

    const non200 = await runStagingSmoke(config, async (url) => {
        if (url.endsWith("/api/health")) {
            return jsonResponse(503, { error: { code: "SERVICE_UNAVAILABLE" } });
        }
        return htmlResponse(200);
    });
    assert.equal(non200.ok, false);
    assert.equal(non200.checks.find((c) => c.name === "GET /api/health")?.status, "FAIL");
    assert.equal(non200.checks.find((c) => c.name === "GET /api/health")?.httpStatus, 503);

    const badDb = await runStagingSmoke(config, async (url) => {
        if (url.endsWith("/api/health")) {
            return jsonResponse(200, { data: { status: "ok", database: "error" } });
        }
        return htmlResponse(200);
    });
    assert.equal(badDb.ok, false);
    assert.equal(badDb.checks.find((c) => c.name === "GET /api/health")?.status, "FAIL");
});

test("runStagingSmoke fails when /dang-nhap returns 500 or non-HTML content type", async () => {
    const config = parseSmokeConfig({ STAGING_BASE_URL: "https://staging.example.com" });

    const status500 = await runStagingSmoke(config, async (url) => {
        if (url.endsWith("/api/health")) return jsonResponse(200, { data: { status: "ok", database: "ok" } });
        if (url.endsWith("/dang-nhap")) return htmlResponse(500, "Internal Server Error");
        return htmlResponse(200);
    });
    assert.equal(status500.ok, false);
    assert.equal(status500.checks.find((c) => c.name === "GET /dang-nhap")?.status, "FAIL");
    assert.equal(status500.checks.find((c) => c.name === "GET /dang-nhap")?.httpStatus, 500);

    const wrongMime = await runStagingSmoke(config, async (url) => {
        if (url.endsWith("/api/health")) return jsonResponse(200, { data: { status: "ok", database: "ok" } });
        if (url.endsWith("/dang-nhap")) return jsonResponse(200, { ok: true });
        return htmlResponse(200);
    });
    assert.equal(wrongMime.ok, false);
    assert.equal(wrongMime.checks.find((c) => c.name === "GET /dang-nhap")?.status, "FAIL");
});

test("runStagingSmoke always attempts logout cleanup and redacts secrets from thrown errors", async () => {
    const secretPassword = "VerySecretPass_#9911";
    const secretToken = "tok_secret_value_#8822";
    let logoutCalled = false;

    const fakeFetch = async (url) => {
        if (url.endsWith("/api/health")) return jsonResponse(200, { data: { status: "ok", database: "ok" } });
        if (url.endsWith("/dang-nhap") || url.endsWith("/danh-muc")) return htmlResponse(200);
        if (url.endsWith("/api/auth/login")) return jsonResponse(200, { data: { accessToken: secretToken } });
        if (url.endsWith("/api/auth/me")) throw new Error(`Upstream boom with ${secretToken} and ${secretPassword}`);
        if (url.endsWith("/api/auth/logout")) {
            logoutCalled = true;
            return jsonResponse(200, { data: { success: true } });
        }
        throw new Error(`Unexpected: ${url}`);
    };

    const config = parseSmokeConfig({
        STAGING_BASE_URL: "https://staging.example.com",
        SMOKE_LOGIN_IDENTIFIER: "demo_artisan",
        SMOKE_LOGIN_PASSWORD: secretPassword,
    });
    const result = await runStagingSmoke(config, fakeFetch);

    assert.equal(result.ok, false);
    assert.equal(logoutCalled, true);
    const serialized = `${JSON.stringify(result)}\n${formatSmokeReport(result)}`;
    assert.equal(serialized.includes(secretPassword), false);
    assert.equal(serialized.includes(secretToken), false);
    assert.match(serialized, /\[REDACTED\]/);
});
