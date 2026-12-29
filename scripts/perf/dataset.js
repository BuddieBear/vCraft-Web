// Synthetic P3 catalog. Use an empty migrated database and clean before changing size.
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const workshops = [
    "Hương Sen", "Trúc Mai", "Thanh Hà", "Minh An", "Mộc Lan",
    "Sông Đáy", "Bình Minh", "Ngọc Bích", "Tơ Hồng", "Ánh Dương",
];
const catalog = [
    ["vai-to-tam", "Vải tơ tằm", "Lụa Vân", "LUA_VAN", "METER", ["silk-moss", "silk-midnight"]],
    ["khan-lua", "Khăn lụa", "Khăn lụa", "PHU_KIEN_LUA", "PIECE", ["scarf-lotus", "scarf-indigo", "scarf-pearl"]],
    ["phu-kien", "Phụ kiện", "Cà vạt lụa", "PHU_KIEN_LUA", "PIECE", ["tie-rust", "tie-navy"]],
    ["qua-tang", "Quà tặng", "Hộp quà lụa", "PHU_KIEN_LUA", "BOX", ["gift-gold", "gift-bamboo", "gift-ivory"]],
];

function databaseUrl(run) {
    const url = URL.parse(process.env.DATABASE_URL);
    if (!url || !["postgres:", "postgresql:"].includes(url.protocol)
        || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        || url.pathname !== `/vcraft_perf_${run}` || url.hash
        || (url.search && url.search !== "?schema=public")) {
        throw new Error("Set DATABASE_URL to local PostgreSQL database vcraft_perf_<run> (optional ?schema=public).");
    }
    return url.href;
}

// Stable IDs allow cleanup by exact run membership even for shared category slugs.
function dataset(run, count) {
    function id(kind, index) {
        const hex = createHash("sha256").update(`vcraft-perf:${run}:${kind}:${index}`).digest("hex");
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
    }
    const users = workshops.map((name, i) => ({
        id: id("user", i), email: `${run}.${i}@perf.invalid`, passwordHash: "!disabled",
        role: "ARTISAN", fullName: `Nghệ nhân ${name}`, isActive: true,
    }));
    const artisans = workshops.map((name, i) => ({
        id: id("artisan", i), userId: users[i].id, workshopName: `Xưởng lụa ${name}`,
        address: `Nha Xá, xưởng mô phỏng ${i + 1}`, latitude: 20.6608 + i / 10000, longitude: 106.0197,
        verificationStatus: "APPROVED", isSuspended: false, verifiedAt: new Date(),
    }));
    const categories = catalog.map(([slug, name], i) => ({ id: id("category", i), slug, name }));
    const products = Array.from({ length: count }, (_, i) => {
        const group = i % catalog.length;
        const cycle = Math.floor(i / catalog.length);
        const [, , name, weaveType, saleUnit, images] = catalog[group];
        const number = String(i + 1).padStart(4, "0");
        return {
            id: id("product", i), artisanId: artisans[(i + Math.floor(i / 10)) % artisans.length].id,
            categoryId: categories[group].id, name: `${name} Nha Xá ${number}`, slug: `perf-${run}-${number}`,
            weaveType, saleUnit, pricingMode: "FIXED", price: 80000 + (i * 37 % 120) * 10000,
            stockQuantity: 1 + i % 50, isPublished: true,
            mediaUrls: [`/public/images/${images[cycle % images.length]}.webp`],
            description: `Mẫu ${number} dệt từ tơ tằm tại Nha Xá. Dữ liệu mô phỏng.`,
            createdAt: new Date(Date.UTC(2026, 0, 1) - i * 1000),
        };
    });
    // Only stock covered by a completed lot can be filtered as in stock or added to the cart.
    const batches = products.map((product, i) => ({
        id: id("batch", i), productId: product.id, batchCode: product.slug, qrCodeUrl: "/trace/batch/" + product.slug,
        totalQuantity: product.stockQuantity, status: "COMPLETED", completedAt: new Date(Date.UTC(2026, 0, 1)),
        startedAt: new Date(Date.UTC(2026, 0, 1)),
    }));
    return { users, artisans, categories, products, batches };
}

async function seed(tx, { users, artisans, categories, products, batches }) {
    if (await tx.user.count() || await tx.artisanProfile.count() || await tx.category.count() || await tx.product.count()) {
        throw new Error("Expected an empty migrated database. Clean this run before seeding again.");
    }
    await tx.user.createMany({ data: users });
    await tx.artisanProfile.createMany({ data: artisans });
    await tx.category.createMany({ data: categories });
    const result = await tx.product.createMany({ data: products });
    await tx.productBatch.createMany({ data: batches });
    return result;
}

async function clean(tx, { users, artisans, categories, products, batches }) {
    // Refuse to cascade into unrelated records, including carts, reviews and audit logs.
    async function remove(model, rows, guard) {
        const where = { id: { in: rows.map(row => row.id) } };
        const expected = await model.count({ where });
        const result = await model.deleteMany({ where: { ...where, ...guard } });
        if (result.count !== expected) throw new Error("Run has dependent records. Cleanup rolled back.");
        return result;
    }
    const empty = { none: {} };
    // PostgreSQL automatically reserves the current slug. Preserve any later aliases.
    await tx.productSlugAlias.deleteMany({
        where: { productId: { in: products.map(row => row.id) }, slug: { in: products.map(row => row.slug) } },
    });
    await remove(tx.productBatch, batches, { retailLots: empty, logs: empty });
    const result = await remove(tx.product, products, { cartItems: empty, reviews: empty, slugAliases: empty });
    await remove(tx.category, categories, { products: empty });
    await remove(tx.artisanProfile, artisans, { certificates: empty, reviews: empty, bids: empty });
    await remove(tx.user, users, {
        artisanProfile: null, cartItems: empty, reviews: empty, notifications: empty,
        authSessions: empty, passwordResetTokens: empty, auditLogs: empty,
    });
    return result;
}

async function main([action, run, size, ...extra]) {
    if (!run || !/^[a-z0-9][a-z0-9_]{0,39}$/.test(run) || extra.length
        || !(action === "seed" ? ["100", "500", "1000"].includes(size) : action === "clean" && size === undefined)) {
        throw new Error("Usage: node scripts/perf/dataset.js seed <run> <100|500|1000> or clean <run>");
    }
    const prisma = new PrismaClient({ datasourceUrl: databaseUrl(run) });
    try {
        const data = dataset(run, Number(size ?? 1000));
        const result = await prisma.$transaction(async tx => {
            const [db] = await tx.$queryRaw`SELECT current_database() AS name, current_schema() AS schema`;
            if (db.name !== `vcraft_perf_${run}` || db.schema !== "public") throw new Error("Unexpected database or schema.");
            return action === "seed" ? seed(tx, data) : clean(tx, data);
        }, { isolationLevel: "Serializable", timeout: 30000 });
        console.log(JSON.stringify({ action, run, products: result.count }));
    } finally {
        await prisma.$disconnect();
    }
}

main(process.argv.slice(2)).catch(error => {
    console.error(error.constructor === Error ? error.message : `Dataset operation failed (${error.code ?? error.name}).`);
    process.exitCode = 1;
});
