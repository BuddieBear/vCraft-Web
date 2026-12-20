import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cpus, release, totalmem } from "node:os";

const [, , run, rawSize, output, mode = "all"] = process.argv;
const size = Number(rawSize);
const db = new URL(process.env.DATABASE_URL);
assert.ok(/^[a-z0-9_]{3,32}$/.test(run) && db.pathname === "/vcraft_perf_" + run &&
    ["localhost", "127.0.0.1", "[::1]"].includes(db.hostname), "Use an isolated local performance database");
assert.ok([100, 500, 1000].includes(size) && output && ["all", "api", "browser"].includes(mode));
Object.assign(process.env, { NODE_ENV: "test", PERF_COUNT_QUERIES: "1", TRUST_PROXY: "false" });
const { app } = await import("../../backend/src/app.js");
const { prisma } = await import("../../backend/src/database/prisma.js");
const { apiLimit } = await import("../../backend/src/middlewares/rate-limit.js");
const address = "127.0.0.1";
const port = 5193;
const root = "http://" + address + ":" + port + "/api/products";
const pageUrl = page => "?storefront=true&limit=12&page=" + page;
let queries = 0;
prisma.$on("query", event => {
    if (!/^(BEGIN|SET TRANSACTION|COMMIT|ROLLBACK)\b/i.test(event.query)) queries++;
});

async function verify() {
    const ids = new Set(), shops = new Set();
    let page = 1, first, last;
    for (;;) {
        const response = await fetch(root + pageUrl(page), { redirect: "error" });
        assert.equal(response.status, 200);
        const { data, pagination } = await response.json();
        assert.equal(pagination.page, page);
        assert.equal(data.length, Math.min(size - ids.size, 12));
        for (const item of data) {
            assert.ok(!ids.has(item.id) && (!last || last < item.slug), "duplicate or unordered catalog");
            assert.equal(item.slug, "perf-" + run + "-" + String(ids.size + 1).padStart(4, "0"));
            ids.add(item.id);
            shops.add(item.artisan.id);
            first ??= item.slug;
            last = item.slug;
        }
        if (!pagination.hasNext) break;
        assert.ok(ids.size < size);
        page++;
    }
    assert.equal(ids.size, size);
    assert.equal(shops.size, 10);
    return { first, last, pages: page, count: ids.size, workshops: shops.size };
}

async function sample(name, path, clients, count) {
    const startCount = queries;
    const ms = [];
    const errors = {};
    let bytes = 0;
    await Promise.all(Array.from({ length: clients }, async () => {
        for (let i = 0; i < count / clients; i++) {
            const start = performance.now();
            const response = await fetch(root + path, { redirect: "error", signal: AbortSignal.timeout(15000) });
            const body = await response.text();
            ms.push(+(performance.now() - start).toFixed(3));
            bytes += Buffer.byteLength(body);
            if (!response.ok) {
                errors[response.status] = (errors[response.status] || 0) + 1;
                continue;
            }
            const { data } = JSON.parse(body);
            if (name === "detail") assert.equal(data.slug, path.split("/")[2].split("?")[0]);
            else if (name === "miss") assert.equal(data.length, 0);
            else assert.ok(data.length > 0 && data.length <= 12);
        }
    }));
    const sorted = ms.toSorted((a, b) => a - b);
    const pct = p => sorted[Math.ceil(sorted.length * p) - 1];
    return { name, clients, count: ms.length, p50: pct(.5), p95: pct(.95),
        sql: (queries - startCount) / ms.length, bytes: bytes / ms.length, errors, ms };
}

async function measureApi(catalog) {
    const scenarios = {
        catalog: pageUrl(1),
        search: pageUrl(1) + "&q=" + encodeURIComponent("Lụa Vân"),
        miss: pageUrl(1) + "&q=khongtimthayxyz",
        filter: pageUrl(1) + "&inStock=true&sort=asc",
        last: pageUrl(catalog.pages),
        detail: "/by-slug/" + catalog.first + "?storefront=true",
    };
    const results = [];
    for (const [name, path] of Object.entries(scenarios)) {
        // Only the in-memory counter of this isolated benchmark process is reset.
        await apiLimit.resetKey(address);
        for (const clients of [1, 10]) {
            const warmup = await sample(name, path, clients, 20);
            assert.deepEqual(warmup.errors, {});
            const result = await sample(name, path, clients, 100);
            results.push(result);
            console.log(name, clients, result.p95, result.sql, result.errors);
        }
    }
    return results;
}

const server = app.listen(port, address);
try {
    await once(server, "listening");
    await mkdir(output, { recursive: true });
    const catalog = await verify();
    console.log("verified", catalog);
    if (mode !== "api") {
        const child = spawn(process.execPath, [fileURLToPath(new URL("./browser.js", import.meta.url)),
            rawSize, join(output, rawSize + "-browser.json")], { stdio: "inherit" });
        assert.equal((await once(child, "exit"))[0], 0);
    }
    if (mode !== "browser") {
        const results = await measureApi(catalog);
        const info = { run, size, catalog, results, node: process.version, os: release(), cpu: cpus()[0].model,
            memory: totalmem(), postgres: (await prisma.$queryRawUnsafe("SHOW server_version"))[0].server_version,
            head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() };
        await writeFile(join(output, rawSize + "-api.json"), JSON.stringify(info, null, 2));
        assert.ok(results.every(r => !Object.keys(r.errors).length), "HTTP errors in benchmark");
    }
} finally {
    server.close();
    server.closeAllConnections();
    await prisma.$disconnect();
}
