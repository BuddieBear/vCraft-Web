import { env } from "../config/env.js";
import * as analytics from "./postgresql/analytics.js";
import * as artisanSearch from "./postgresql/artisan-search.js";
import * as health from "./postgresql/health.js";
import * as newsSearch from "./postgresql/news-search.js";
import * as productSearch from "./postgresql/product-search.js";
import * as retailOrderSearch from "./postgresql/retail-order-search.js";
import * as locks from "./postgresql/row-locks.js";
import * as wholesaleSearch from "./postgresql/wholesale-search.js";
import * as portable from "./portable.js";
import { locks as mysqlLocks } from "./mysql.js";

const postgresql = { analytics, artisanSearch, health, newsSearch, productSearch, retailOrderSearch, locks, wholesaleSearch };
const mysql = { locks: mysqlLocks, health: portable.health, productSearch: portable.productSearch, analytics: portable.analytics };
const providers = { postgresql, portable, mysql };

export function getDatabaseDialect(value = env.databaseDialect ?? "postgresql") {
    switch (typeof value === "string" && value.trim().toLowerCase()) {
        case "postgres":
        case "postgresql":
            return "postgresql";
        case "portable":
        case "prisma":
            return "portable";
        case "mysql":
            return "mysql";
        default:
            throw new Error("DATABASE_DIALECT must be postgresql, portable or mysql (tests only).");
    }
}

// Các khóa hàng và truy vấn theo quyền chưa có bản portable tương đương.
// Dừng thao tác trước khi ghi hoặc trả dữ liệu thiếu điều kiện lọc.
function unsupported(name, group, method) {
    return async () => {
        const error = new Error(`${name === "mysql" ? "MySQL" : "Portable"} adapter does not support ${group}.${method}.`);
        error.code = "UNSUPPORTED_DATABASE_OPERATION";
        throw error;
    };
}

/** Chọn bộ truy vấn một lần. Mỗi lời gọi nhận client hoặc giao dịch của Repository. */
export function createDatabaseAdapter({ dialect, provider } = {}) {
    const name = getDatabaseDialect(dialect);
    const source = provider === undefined ? providers[name] : provider;
    const adapter = { dialect: name };
    for (const [group, operations] of Object.entries(postgresql)) {
        const methods = {};
        for (const method of Object.keys(operations)) {
            const operation = source?.[group]?.[method];
            if (operation === undefined && (source === portable || source === mysql)) {
                methods[method] = unsupported(name, group, method);
            } else if (typeof operation === "function") {
                methods[method] = operation;
            } else {
                throw new TypeError(`Missing database operation: ${group}.${method}`);
            }
        }
        adapter[group] = Object.freeze(methods);
    }
    return Object.freeze(adapter);
}

export const db = createDatabaseAdapter();
