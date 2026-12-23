import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../../", import.meta.url));
const raw = process.env.PHASE0_POSTGRES_URL;
assert.ok(raw && URL.canParse(raw), "Set PHASE0_POSTGRES_URL to a local PostgreSQL maintenance database.");
const url = new URL(raw);
assert.ok(url.protocol === "postgresql:" && ["localhost", "127.0.0.1"].includes(url.hostname)
    && url.pathname === "/postgres" && !url.search && !url.hash,
    "Phase 0 requires a loopback /postgres URL without options.");
require.resolve("playwright-core");
const prismaCli = resolve(dirname(require.resolve("prisma/package.json")), require("prisma/package.json").bin.prisma);
const admin = new PrismaClient({ datasourceUrl: url.href });
const name = "vcraft_orm_test_phase0_ui" + randomBytes(10).toString("hex");
url.pathname = "/" + name;
const env = {
    ...process.env, NODE_ENV: "test", DATABASE_DIALECT: "postgresql",
    DATABASE_URL: url.href, MIGRATION_DATABASE_URL: url.href, ORM_TEST_DATABASE_URL: url.href,
    JWT_SECRET: randomBytes(48).toString("base64url"), SEED_DEMO_PASSWORD: randomBytes(24).toString("base64url"),
    RESEND_API_KEY: "", PASSWORD_RESET_FROM: "", PUBLIC_APP_URL: "",
};
delete env.PHASE0_POSTGRES_URL;
const run = (...args) => execFileSync(process.execPath, args, { cwd: root, env, stdio: "inherit" });

try {
    await admin.$executeRawUnsafe("CREATE DATABASE " + name);
    try {
        console.log("Phase 0 database", name);
        run(prismaCli, "migrate", "deploy");
        run("prisma/seed.js");
        run("--test", "scripts/phase0/fixtures.test.js");
        run("scripts/phase0/browser.js");
    } finally {
        await admin.$executeRawUnsafe("DROP DATABASE " + name);
        console.log("Removed", name);
    }
} finally {
    await admin.$disconnect();
}
