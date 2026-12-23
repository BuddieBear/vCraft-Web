import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../../", import.meta.url));
const phase = process.argv[2] ?? "phase0";
assert.ok(["phase0", "phase1", "phase2", "phase3"].includes(phase));
const raw = process.env.PHASE0_POSTGRES_URL;
assert.ok(raw && URL.canParse(raw), "Set PHASE0_POSTGRES_URL to a local PostgreSQL maintenance database.");
const url = new URL(raw);
assert.ok(url.protocol === "postgresql:" && ["localhost", "127.0.0.1"].includes(url.hostname)
    && url.pathname === "/postgres" && !url.search && !url.hash,
    "Browser tests require a loopback /postgres URL without options.");
require.resolve("playwright-core");
const prismaCli = resolve(dirname(require.resolve("prisma/package.json")), require("prisma/package.json").bin.prisma);
const admin = new PrismaClient({ datasourceUrl: url.href });
const name = "vcraft_orm_test_phase0_ui" + randomBytes(10).toString("hex");
url.pathname = "/" + name;
const env = {
    ...process.env, NODE_ENV: "test", HOST: "127.0.0.1", DATABASE_DIALECT: "postgresql",
    DATABASE_URL: url.href, MIGRATION_DATABASE_URL: url.href, ORM_TEST_DATABASE_URL: url.href,
    JWT_SECRET: randomBytes(48).toString("base64url"), SEED_DEMO_PASSWORD: randomBytes(24).toString("base64url"),
    RESEND_API_KEY: "", PASSWORD_RESET_FROM: "", PUBLIC_APP_URL: "",
};
delete env.PHASE0_POSTGRES_URL;
let child;
let interrupted = false;
function interrupt() {
    interrupted = true;
    child?.kill();
}
process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);
async function run(...args) {
    if (interrupted) throw new Error(`${phase} interrupted`);
    child = spawn(process.execPath, args, { cwd: root, env, stdio: "inherit" });
    try {
        const [code, signal] = await once(child, "close");
        if (code !== 0 || interrupted) throw new Error(`${phase} failed at ${args.at(-1)} (${signal ?? code})`);
    } finally {
        child = undefined;
    }
}

try {
    await admin.$executeRawUnsafe("CREATE DATABASE " + name);
    try {
        console.log(phase, "database", name);
        await run(prismaCli, "migrate", "deploy");
        await run("prisma/seed.js");
        await run("--test", "scripts/phase0/fixtures.test.js");
        await run(`scripts/${phase}/browser.js`);
    } finally {
        await admin.$executeRawUnsafe("DROP DATABASE " + name + " WITH (FORCE)");
        console.log("Removed", name);
    }
} finally {
    await admin.$disconnect();
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
}
