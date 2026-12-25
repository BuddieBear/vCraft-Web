import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CORE_TABLES = Object.freeze([
    "users",
    "artisan_profiles",
    "products",
    "retail_orders",
    "quotation_requests",
    "product_batches",
    "reviews",
    "community_news",
    "audit_logs",
]);

const SAFE_LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);
const SAFE_DB_NAME_PATTERN = /^(?:vcraft_orm_test_|vcraft_rehearsal_)[a-z0-9_]+$/;
const ALLOWED_QUERY_KEYS = new Set(["schema", "connection_limit", "pool_timeout", "connect_timeout", "sslmode"]);

/**
 * Chỉ cho phép chạy diễn tập migration trên DB PostgreSQL cục bộ có tiền tố an toàn.
 * Không đưa chuỗi URL gốc hay mật khẩu vào thông báo lỗi.
 */
export function assertSafeRehearsalUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl.trim()) {
        throw new Error("Thiếu URL database diễn tập (đặt REHEARSAL_DATABASE_URL hoặc MIGRATION_DATABASE_URL).");
    }
    const trimmed = rawUrl.trim();
    if (!URL.canParse(trimmed)) {
        throw new Error("URL database diễn tập không hợp lệ.");
    }
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
        throw new Error("Database diễn tập bắt buộc dùng giao thức postgresql:// hoặc postgres://.");
    }
    if (!SAFE_LOCAL_HOSTS.has(parsed.hostname.toLowerCase())) {
        throw new Error("Từ chối diễn tập: host database phải là localhost, 127.0.0.1 hoặc [::1].");
    }
    const database = parsed.pathname.startsWith("/") ? parsed.pathname.slice(1) : parsed.pathname;
    if (!SAFE_DB_NAME_PATTERN.test(database)) {
        throw new Error("Từ chối diễn tập: tên database phải bắt đầu bằng vcraft_orm_test_ hoặc vcraft_rehearsal_ (chỉ gồm [a-z0-9_]).");
    }
    for (const [key, value] of parsed.searchParams.entries()) {
        if (!ALLOWED_QUERY_KEYS.has(key)) {
            throw new Error(`Từ chối diễn tập: tham số truy vấn không được phép (${key}).`);
        }
        if (key === "schema" && value !== "public") {
            throw new Error("Từ chối diễn tập: tham số schema chỉ chấp nhận public.");
        }
    }
    return {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || "5432",
        database,
        url: trimmed,
    };
}

/**
 * Đối chiếu số dòng các bảng lõi trước và sau migration.
 * Mọi bảng đã tồn tại trước đó không được mất hoặc giảm số dòng.
 */
export function compareRowCounts(before = {}, after = {}) {
    const tableNames = [...new Set([...CORE_TABLES, ...Object.keys(before), ...Object.keys(after)])];
    const comparisons = [];
    const errors = [];

    for (const table of tableNames) {
        const beforeVal = before[table] ?? null;
        const afterVal = after[table] ?? null;

        if (beforeVal === null && afterVal === null) {
            comparisons.push({ table, before: null, after: null, delta: null, status: "SKIP" });
            continue;
        }
        if (beforeVal === null && typeof afterVal === "number") {
            comparisons.push({ table, before: null, after: afterVal, delta: null, status: "OK", note: "Bảng mới tạo" });
            continue;
        }
        if (typeof beforeVal === "number" && afterVal === null) {
            const msg = `Bảng ${table} bị mất sau migration (trước: ${beforeVal} dòng).`;
            comparisons.push({ table, before: beforeVal, after: null, delta: null, status: "ERROR", note: msg });
            errors.push(msg);
            continue;
        }
        if (typeof beforeVal !== "number" || typeof afterVal !== "number") {
            const msg = `Giá trị đếm dòng không hợp lệ cho bảng ${table}.`;
            comparisons.push({ table, before: beforeVal, after: afterVal, delta: null, status: "ERROR", note: msg });
            errors.push(msg);
            continue;
        }

        const delta = afterVal - beforeVal;
        if (delta < 0) {
            const msg = `Bảng ${table} giảm số dòng sau migration (trước: ${beforeVal}, sau: ${afterVal}, chênh lệch: ${delta}).`;
            comparisons.push({ table, before: beforeVal, after: afterVal, delta, status: "ERROR", note: msg });
            errors.push(msg);
        } else {
            comparisons.push({
                table,
                before: beforeVal,
                after: afterVal,
                delta,
                status: "OK",
                note: delta === 0 ? "Giữ nguyên" : `Tăng ${delta} dòng`,
            });
        }
    }

    return {
        ok: errors.length === 0,
        comparisons,
        errors,
    };
}

async function readCoreTableCounts(prisma) {
    const existingRows = await prisma.$queryRaw`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;
    const existing = new Set(existingRows.map((row) => row.table_name));
    const counts = {};

    for (const table of CORE_TABLES) {
        if (!existing.has(table)) {
            counts[table] = null;
            continue;
        }
        // Tên bảng lấy từ hằng allowlist CORE_TABLES cố định.
        const rows = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::bigint AS count FROM "public"."${table}"`);
        counts[table] = Number(rows[0]?.count ?? 0);
    }

    return counts;
}

function runPrisma(args, dbUrl, rootDir) {
    const prismaCli = resolve(rootDir, "node_modules/prisma/build/index.js");
    const env = {
        ...process.env,
        DATABASE_URL: dbUrl,
        MIGRATION_DATABASE_URL: dbUrl,
    };
    const result = existsSync(prismaCli)
        ? spawnSync(process.execPath, [prismaCli, ...args], { cwd: rootDir, env, encoding: "utf8" })
        : spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["prisma", ...args], {
            cwd: rootDir,
            env,
            encoding: "utf8",
        });

    if (result.error) throw result.error;
    return result;
}

function printRollbackGuidance(database) {
    process.stdout.write("\n--- Hướng dẫn khôi phục khi chạy trên môi trường thật ---\n");
    process.stdout.write(`1. Trước khi migrate trên DB thật, luôn tạo bản sao lưu: pg_dump -Fc -d "$MIGRATION_DATABASE_URL" -f backup-before-migrate.dump\n`);
    process.stdout.write(`2. Nếu migration hoặc đối chiếu dữ liệu thất bại, dừng ghi vào ứng dụng và khôi phục bản sao:\n`);
    process.stdout.write(`   pg_restore --clean --if-exists --no-owner -d "$MIGRATION_DATABASE_URL" backup-before-migrate.dump\n`);
    process.stdout.write(`3. Đã hoàn tất diễn tập trên database cục bộ: ${database}\n`);
}

async function main() {
    const rootDir = fileURLToPath(new URL("..", import.meta.url));
    const envPath = resolve(rootDir, ".env");
    if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
        process.loadEnvFile(envPath);
    }

    const rawUrl = process.env.REHEARSAL_DATABASE_URL || process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;

    // Bước 1: Kiểm tra đầu vào an toàn
    process.stdout.write("[1/4] Kiểm tra URL database diễn tập...\n");
    const safe = assertSafeRehearsalUrl(rawUrl);
    process.stdout.write(`      OK — database cục bộ hợp lệ: ${safe.database} (${safe.hostname}:${safe.port})\n`);

    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient({
        datasources: { db: { url: safe.url } },
    });

    try {
        // Bước 2: Đếm số dòng các bảng lõi TRƯỚC migration
        process.stdout.write("[2/4] Đếm số dòng các bảng lõi trước migration...\n");
        const beforeCounts = await readCoreTableCounts(prisma);
        for (const table of CORE_TABLES) {
            const label = beforeCounts[table] === null ? "(chưa tồn tại)" : String(beforeCounts[table]);
            process.stdout.write(`      ${table.padEnd(22, " ")} : ${label}\n`);
        }

        // Bước 3: Chạy prisma migrate status & prisma migrate deploy
        process.stdout.write("[3/4] Chạy prisma migrate status & prisma migrate deploy...\n");
        const statusResult = runPrisma(["migrate", "status"], safe.url, rootDir);
        if (statusResult.stdout) process.stdout.write(statusResult.stdout);
        if (statusResult.stderr) process.stderr.write(statusResult.stderr);

        const deployResult = runPrisma(["migrate", "deploy"], safe.url, rootDir);
        if (deployResult.stdout) process.stdout.write(deployResult.stdout);
        if (deployResult.stderr) process.stderr.write(deployResult.stderr);
        if (deployResult.status !== 0) {
            throw new Error(`prisma migrate deploy thất bại (exit code ${deployResult.status}).`);
        }

        // Bước 4: Đối chiếu số dòng SAU migration
        process.stdout.write("[4/4] Đối chiếu số dòng các bảng lõi sau migration...\n");
        const afterCounts = await readCoreTableCounts(prisma);
        const comparison = compareRowCounts(beforeCounts, afterCounts);

        for (const row of comparison.comparisons) {
            const beforeText = row.before === null ? "-" : String(row.before);
            const afterText = row.after === null ? "-" : String(row.after);
            const deltaText = row.delta === null ? "-" : (row.delta >= 0 ? `+${row.delta}` : String(row.delta));
            process.stdout.write(
                `      [${row.status.padEnd(5, " ")}] ${row.table.padEnd(22, " ")} trước=${beforeText} sau=${afterText} delta=${deltaText}\n`,
            );
        }

        printRollbackGuidance(safe.database);

        if (!comparison.ok) {
            process.stderr.write(`\nDiễn tập PHÁT HIỆN LỖI (${comparison.errors.length}):\n`);
            for (const err of comparison.errors) {
                process.stderr.write(`- ${err}\n`);
            }
            process.exitCode = 1;
            return;
        }
        process.stdout.write("\nDiễn tập migration THÀNH CÔNG: không mất dữ liệu ở các bảng lõi.\n");
    } finally {
        await prisma.$disconnect();
    }
}

function isDirectRun() {
    if (!process.argv[1]) return false;
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isDirectRun()) {
    main().catch((error) => {
        process.stderr.write(`Lỗi diễn tập migration: ${error.message}\n`);
        process.exitCode = 1;
    });
}
