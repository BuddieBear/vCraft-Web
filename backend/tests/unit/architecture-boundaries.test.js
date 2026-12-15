import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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
        { name: "no-repository-import", pattern: /(?:from\s+|import\(\s*)["'][^"']*repositories\// },
        { name: "no-prisma-import", pattern: /(?:from\s+|import\(\s*)["'][^"']*database\/prisma\.js["']/ },
        { name: "no-direct-prisma-or-raw-sql", pattern: /\bprisma\.|\$queryRaw|\$executeRaw/ },
    ];
    assertCleanDirectory("backend/src/routes", rules);
    assertCleanDirectory("backend/src/controllers", rules);
});

test("repositories delegate raw SQL to database modules", () => {
    assertCleanDirectory("backend/src/repositories", [
        { name: "no-raw-query", pattern: /\$(?:queryRaw|executeRaw)(?:Unsafe|Typed)?\b/ },
        { name: "no-sql-fragment", pattern: /\bPrisma\s*\.\s*(?:sql|raw)\b/ },
    ]);
});

test("repositories use the adapter and database providers stay independent", () => {
    assertCleanDirectory("backend/src/repositories", [
        { name: "no-provider-import", pattern: /["'][^"']*database\/(?!adapter\.js["']|prisma\.js["'])/ },
    ]);
    assertCleanDirectory("backend/src/database", [
        { name: "no-upper-layer-import", pattern: /["'][^"']*\/(repositories|services|controllers|routes)\// },
    ]);
    const portable = readFileSync(join(rootDir, "backend/src/database/portable.js"), "utf8");
    assert.doesNotMatch(portable, /["'][^"']*(?:\/adapter\.js|postgresql\/|\/prisma\.js)/);
    assertCleanDirectory("backend/src/database/postgresql", [
        { name: "no-adapter-import", pattern: /["'][^"']*\/adapter\.js["']/ },
    ]);
});

test("backend repositories do not depend on routes, controllers, or services", () => {
    assertCleanDirectory("backend/src/repositories", [
        { name: "no-upper-layer-import", pattern: /(?:from\s+|import\(\s*)["'][^"']*(routes|controllers|services)\// },
    ]);
});

test("backend services do not depend on routes or controllers", () => {
    assertCleanDirectory("backend/src/services", [
        { name: "no-presentation-layer-import", pattern: /(?:from\s+|import\(\s*)["'][^"']*(routes|controllers)\// },
    ]);
});

test("backend presenters remain pure and decoupled from persistence, services, and transport layers", () => {
    assertCleanDirectory("backend/src/presenters", [
        { name: "no-backend-layer-import", pattern: /(?:from\s+|import\(\s*)["'][^"']*(repositories|services|routes|controllers|database\/prisma\.js)\b/ },
        { name: "no-direct-prisma-or-raw-sql", pattern: /\bprisma\.|\$queryRaw|\$executeRaw/ },
    ]);
});

test("frontend data modules remain framework/DOM/network-free", () => {
    assertCleanDirectory("frontend/src/data", [
        { name: "no-dom-or-fetch", pattern: /\b(document|window)\.|(?<!\w)fetch\(/ },
    ]);
});

test("frontend api modules remain decoupled from components and pages", () => {
    assertCleanDirectory("frontend/src/api", [
        { name: "no-ui-layer-import", pattern: /(?:from\s+|import\(\s*)["'][^"']*(components|pages)\// },
    ]);
});

test("frontend shared components do not import page orchestrators", () => {
    assertCleanDirectory("frontend/src/components", [
        { name: "no-page-import", pattern: /(?:from\s+|import\(\s*)["'][^"']*pages\// },
    ]);
});

test("source trees do not contain empty JavaScript stubs", () => {
    const sourceRoots = ["backend/src", "backend/scripts", "backend/tests", "frontend/src", "frontend/tests", "prisma", "scripts"];
    for (const sourceRoot of sourceRoots) {
        for (const file of walkJs(join(rootDir, sourceRoot))) {
            assert.notEqual(statSync(file).size, 0, `Empty JavaScript stub: ${relative(rootDir, file).replace(/\\/g, "/")}`);
            assert.ok(readFileSync(file, "utf8").trim().length > 0, `Blank JavaScript stub: ${relative(rootDir, file).replace(/\\/g, "/")}`);
        }
    }
});

function walkDirectories(directory) {
    const directories = [directory];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === "node_modules") continue;
        directories.push(...walkDirectories(join(directory, entry.name)));
    }
    return directories;
}

test("tracked test and public directories do not retain stale gitkeep files", () => {
    for (const rootName of ["backend", "frontend", "scripts", "prisma"]) {
        const rootPath = join(rootDir, rootName);
        if (!existsSync(rootPath)) continue;
        for (const directory of walkDirectories(rootPath)) {
            const entries = readdirSync(directory, { withFileTypes: true });
            if (entries.some(entry => entry.name === ".gitkeep")) {
                assert.equal(entries.length, 1, `Stale .gitkeep remains in non-empty directory: ${relative(rootDir, directory).replace(/\\/g, "/")}`);
            }
        }
    }
    for (const directory of ["backend/tests/integration", "backend/tests/unit", "frontend/public"]) {
        const gitkeep = join(rootDir, directory, ".gitkeep");
        assert.equal(existsSync(gitkeep), false, `Stale .gitkeep remains in ${directory}`);
        assert.ok(readdirSync(join(rootDir, directory)).length > 0, `Expected populated directory: ${directory}`);
    }
});

test("ARCHITECTURE.md internal links and repository paths resolve cleanly", () => {
    const architecturePath = join(rootDir, "ARCHITECTURE.md");
    const markdown = readFileSync(architecturePath, "utf8");
    const links = [...markdown.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map(match => match[1]);
    const internalLinks = links.filter(link => !/^(?:[a-z]+:)?\/\//i.test(link) && !link.startsWith("#"));
    assert.ok(internalLinks.length > 0, "Expected at least one internal Markdown link in ARCHITECTURE.md");
    for (const link of internalLinks) {
        const target = link.split("#", 1)[0];
        assert.ok(target, `Empty internal link in ${architecturePath}`);
        assert.ok(existsSync(join(rootDir, target)), `Broken ARCHITECTURE.md link: ${link}`);
    }

    const backtickPaths = [...markdown.matchAll(/`((?:backend|frontend|prisma|scripts|database|docs|\.github)\/[^`\s]+)`/g)].map(match => match[1]);
    assert.ok(backtickPaths.length > 0, "Expected at least one repository path in ARCHITECTURE.md");
    for (const repoPath of backtickPaths) {
        const cleanPath = repoPath.replace(/\/$/, "");
        assert.ok(existsSync(join(rootDir, cleanPath)), `Broken ARCHITECTURE.md repository path: ${repoPath}`);
    }
});

test("backend/src and frontend/src do not leave console.log or console.debug statements", () => {
    const allowed = new Set(["backend/src/server.js"]);
    for (const sourceRoot of ["backend/src", "frontend/src"]) {
        for (const file of walkJs(join(rootDir, sourceRoot))) {
            const rel = relative(rootDir, file).replace(/\\/g, "/");
            if (allowed.has(rel)) continue;
            const content = readFileSync(file, "utf8");
            assert.doesNotMatch(content, /\bconsole\.(log|debug)\s*\(/, `${rel} contains leftover console.log/console.debug`);
        }
    }
});

test("createHealthRouter delegates DB probe via injected service and coalesces concurrent checks", { timeout: 15000 }, async () => {
    let shouldFail = false;
    let calls = 0;
    let releaseGate;
    const app = express();
    app.use("/api/health", createHealthRouter(async () => {
        calls++;
        if (releaseGate) await releaseGate;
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
        assert.equal(calls, 1);

        // Concurrent in-flight probes should coalesce into one check invocation.
        const gate = Promise.withResolvers();
        releaseGate = gate.promise;
        // Release the probe only once both requests have reached the router.
        const arrived = Promise.withResolvers();
        let received = 0;
        function countRequests() {
            if (++received === 2) arrived.resolve();
        }
        server.on("request", countRequests);
        const concurrent = Promise.all([
            fetch(`http://127.0.0.1:${port}/api/health`),
            fetch(`http://127.0.0.1:${port}/api/health`),
        ]);
        await arrived.promise;
        server.off("request", countRequests);
        gate.resolve();
        releaseGate = undefined;
        const [first, second] = await concurrent;
        assert.equal(first.status, 200);
        assert.equal(second.status, 200);
        assert.equal(calls, 2);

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
