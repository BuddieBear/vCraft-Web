import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { createHealthRouter } from "../../src/routes/health.routes.js";

const rootDir = fileURLToPath(new URL("../../..", import.meta.url));

function walkJs(dir) {
    const out = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...walkJs(full));
        else if (entry.endsWith(".js")) out.push(full);
    }
    return out;
}

function assertCleanDirectory(subDir, rules) {
    const files = walkJs(join(rootDir, subDir));
    assert.ok(files.length > 0, `Expected JS files under ${subDir}`);
    for (const file of files) {
        const rel = relative(rootDir, file).replace(/\\/g, "/");
        const content = readFileSync(file, "utf8");
        for (const { name, pattern } of rules) {
            assert.equal(pattern.test(content), false, `Layer boundary violation [${name}] in ${rel}`);
        }
    }
}

test("backend routes and controllers do not import repositories or invoke Prisma/raw SQL directly", () => {
    const rules = [
        { name: "no-repository-import", pattern: /from\s+["'][^"']*repositories\// },
        { name: "no-prisma-import", pattern: /from\s+["'][^"']*database\/prisma\.js["']/ },
        { name: "no-direct-prisma-or-raw-sql", pattern: /\bprisma\.|\$queryRaw|\$executeRaw/ },
    ];
    assertCleanDirectory("backend/src/routes", rules);
    assertCleanDirectory("backend/src/controllers", rules);
});

test("backend repositories do not depend on routes, controllers, or services", () => {
    assertCleanDirectory("backend/src/repositories", [
        { name: "no-upper-layer-import", pattern: /from\s+["'][^"']*(routes|controllers|services)\// },
    ]);
});

test("backend services do not depend on routes or controllers", () => {
    assertCleanDirectory("backend/src/services", [
        { name: "no-presentation-layer-import", pattern: /from\s+["'][^"']*(routes|controllers)\// },
    ]);
});

test("frontend data modules remain framework/DOM/network-free", () => {
    assertCleanDirectory("frontend/src/data", [
        { name: "no-dom-or-fetch", pattern: /\b(document|window)\.|(?<!\w)fetch\(/ },
    ]);
});

test("frontend shared components do not import page orchestrators", () => {
    assertCleanDirectory("frontend/src/components", [
        { name: "no-page-import", pattern: /from\s+["'][^"']*pages\// },
    ]);
});

test("createHealthRouter delegates DB probe via injected service and preserves HTTP/cache contracts", async () => {
    let shouldFail = false;
    const app = express();
    app.use("/api/health", createHealthRouter(async () => {
        if (shouldFail) throw new Error("DB down");
    }));

    const server = await new Promise((resolve) => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });

    try {
        const { port } = server.address();
        const okRes = await fetch(`http://127.0.0.1:${port}/api/health`);
        assert.equal(okRes.status, 200);
        assert.equal(okRes.headers.get("cache-control"), "no-store");
        assert.deepEqual(await okRes.json(), { data: { status: "ok", database: "ok" } });

        shouldFail = true;
        const failRes = await fetch(`http://127.0.0.1:${port}/api/health`);
        assert.equal(failRes.status, 503);
        assert.equal(failRes.headers.get("cache-control"), "no-store");
        const failBody = await failRes.json();
        assert.equal(failBody.error?.code, "SERVICE_UNAVAILABLE");
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
