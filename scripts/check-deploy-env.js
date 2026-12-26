import { existsSync } from "node:fs";
import { isIPv4, isIPv6 } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEAK_JWT_LITERALS = new Set([
    "vcraft_super_secret_jwt_key_2026_vanphuc_silk",
    "secret",
    "changeme",
    "placeholder",
    "your_jwt_secret",
    "your_secret_key",
]);

const WEAK_JWT_PATTERNS = [
    /change[_-]?me/i,
    /^dev[_-]?secret/i,
    /^test[_-]?secret/i,
    /^example[_-]?secret/i,
    /^placeholder/i,
    /^your[_-]/i,
    /^(.)\1+$/,
];

const PROXY_KEYWORDS = new Set(["loopback", "linklocal", "uniquelocal"]);
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const BANK_BIN_PATTERN = /^\d{6}$/;
const SIMPLE_EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const NAMED_EMAIL_PATTERN = /^[^<>]+\s<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$/;
const CONTROL_CHAR_PATTERN = /[\0-\x1f\x7f]/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const BANK_TRANSFER_CORE_FIELDS = [
    "BANK_TRANSFER_BANK_BIN",
    "BANK_TRANSFER_BANK_CODE",
    "BANK_TRANSFER_BANK_NAME",
    "BANK_TRANSFER_ACCOUNT_NUMBER",
    "BANK_TRANSFER_ACCOUNT_NAME",
];

const BANK_TRANSFER_ALL_FIELDS = [
    ...BANK_TRANSFER_CORE_FIELDS,
    "BANK_TRANSFER_COLLECTION_SCOPE",
];

function readTrimmed(env, key) {
    const value = env?.[key];
    return typeof value === "string" ? value.trim() : "";
}

function readRaw(env, key) {
    return typeof env?.[key] === "string" ? env[key] : "";
}

function isLocalHostname(hostname) {
    return LOCAL_HOSTS.has(hostname.toLowerCase());
}

function parseHttpUrl(value) {
    if (!value || !URL.canParse(value)) return null;
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
}

function isValidPostgresUrl(value) {
    if (!value || !URL.canParse(value)) return false;
    const url = new URL(value);
    if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") return false;
    return Boolean(url.hostname && url.pathname.length > 1);
}

function isValidCidr(entry) {
    const parts = entry.split("/");
    if (parts.length !== 2) return false;
    const [address, mask] = parts;
    if (!POSITIVE_INT_PATTERN.test(mask)) return false;
    const bits = Number(mask);
    if (isIPv4(address)) return bits >= 1 && bits <= 32;
    if (isIPv6(address)) return bits >= 1 && bits <= 128;
    return false;
}

function isValidTrustProxy(raw) {
    const value = raw.trim().toLowerCase();
    if (!value || value === "false" || value === "0") return { ok: true };
    if (value === "true") {
        return { ok: false, reason: "Không được dùng TRUST_PROXY=true vì dễ bị giả mạo IP." };
    }
    if (POSITIVE_INT_PATTERN.test(value)) {
        const hops = Number(value);
        if (hops >= 1 && hops <= 10) return { ok: true };
        return { ok: false, reason: "Số hop TRUST_PROXY phải là số nguyên từ 1 đến 10." };
    }
    const entries = value.split(",").map((item) => item.trim()).filter(Boolean);
    if (entries.length === 0) {
        return { ok: false, reason: "Giá trị TRUST_PROXY không hợp lệ." };
    }
    for (const entry of entries) {
        if (PROXY_KEYWORDS.has(entry) || isIPv4(entry) || isIPv6(entry)) continue;
        if (entry.includes("/") && isValidCidr(entry)) continue;
        return { ok: false, reason: "Danh sách TRUST_PROXY chứa mục không hợp lệ." };
    }
    return { ok: true };
}

function isWeakJwtSecret(secret) {
    const lower = secret.toLowerCase();
    if (WEAK_JWT_LITERALS.has(lower)) return true;
    return WEAK_JWT_PATTERNS.some((pattern) => pattern.test(secret));
}

function isValidFromAddress(value) {
    return SIMPLE_EMAIL_PATTERN.test(value) || NAMED_EMAIL_PATTERN.test(value);
}

/**
 * Kiểm tra cấu hình biến môi trường triển khai.
 * TUYỆT ĐỐI không đưa giá trị secret hoặc URL kết nối vào kết quả trả về.
 */
export function auditDeployEnv(env = process.env) {
    const checks = [];
    const add = (group, key, status, message) => {
        checks.push({ group, key, status, message });
    };

    // 1. Bắt buộc cốt lõi
    const rawNodeEnv = readTrimmed(env, "NODE_ENV");
    const mode = rawNodeEnv || "development";
    const isProduction = mode === "production";

    if (!rawNodeEnv) {
        add("core", "NODE_ENV", "WARN", "Chưa đặt NODE_ENV (mặc định development; nên đặt production khi triển khai thật).");
    } else if (rawNodeEnv === "production") {
        add("core", "NODE_ENV", "OK", "Đã đặt chế độ production.");
    } else if (rawNodeEnv === "development" || rawNodeEnv === "test") {
        add("core", "NODE_ENV", "WARN", "Không ở chế độ production (kiểm tra lại trước khi mở traffic thật).");
    } else {
        add("core", "NODE_ENV", "ERROR", "Giá trị NODE_ENV không hợp lệ (chỉ chấp nhận production, development hoặc test).");
    }

    for (const dbKey of ["DATABASE_URL", "MIGRATION_DATABASE_URL"]) {
        const value = readTrimmed(env, dbKey);
        if (!value) {
            add("core", dbKey, "ERROR", `Thiếu biến bắt buộc ${dbKey}.`);
        } else if (!isValidPostgresUrl(value)) {
            add("core", dbKey, "ERROR", `${dbKey} phải là URL PostgreSQL hợp lệ có host và tên database.`);
        } else {
            add("core", dbKey, "OK", "URL kết nối PostgreSQL hợp lệ.");
        }
    }

    const jwtSecret = readRaw(env, "JWT_SECRET");
    if (!jwtSecret || !jwtSecret.trim()) {
        add("core", "JWT_SECRET", "ERROR", "Thiếu biến bắt buộc JWT_SECRET.");
    } else if (Buffer.byteLength(jwtSecret, "utf8") < 32) {
        add("core", "JWT_SECRET", "ERROR", "JWT_SECRET quá ngắn (cần tối thiểu 32 byte UTF-8).");
    } else if (isWeakJwtSecret(jwtSecret.trim())) {
        add("core", "JWT_SECRET", "ERROR", "JWT_SECRET đang dùng giá trị mẫu hoặc quá yếu.");
    } else {
        add("core", "JWT_SECRET", "OK", "Đã cấu hình secret đủ độ dài.");
    }

    // 2. Bảo mật & Proxy
    const trustProxy = readTrimmed(env, "TRUST_PROXY");
    if (!trustProxy) {
        add(
            "security",
            "TRUST_PROXY",
            isProduction ? "WARN" : "OK",
            isProduction
                ? "Chưa đặt TRUST_PROXY (mặc định false; đặt loopback hoặc 1 nếu chạy sau reverse proxy/PaaS)."
                : "Chưa đặt TRUST_PROXY (mặc định false khi chạy cục bộ).",
        );
    } else {
        const result = isValidTrustProxy(trustProxy);
        if (!result.ok) {
            add("security", "TRUST_PROXY", "ERROR", result.reason);
        } else {
            add("security", "TRUST_PROXY", "OK", "Cấu hình TRUST_PROXY hợp lệ.");
        }
    }

    const corsRaw = readTrimmed(env, "CORS_ALLOWED_ORIGINS");
    if (!corsRaw) {
        add("security", "CORS_ALLOWED_ORIGINS", "OK", "Để trống (chỉ cho phép cùng origin).");
    } else {
        const origins = corsRaw.split(",").map((item) => item.trim()).filter(Boolean);
        const hasWildcard = origins.includes("*");
        const invalidOrigin = origins.some((entry) => {
            if (entry === "*") return false;
            const url = parseHttpUrl(entry);
            return !url || url.username || url.password || url.pathname !== "/" || url.search || url.hash;
        });

        if (hasWildcard && isProduction) {
            add("security", "CORS_ALLOWED_ORIGINS", "ERROR", "Không nên dùng wildcard (*) cho CORS_ALLOWED_ORIGINS ở production.");
        } else if (invalidOrigin) {
            add("security", "CORS_ALLOWED_ORIGINS", "ERROR", "CORS_ALLOWED_ORIGINS chứa origin không hợp lệ (chỉ nhập scheme://host[:port]).");
        } else if (hasWildcard) {
            add("security", "CORS_ALLOWED_ORIGINS", "WARN", "Đang dùng wildcard (*) cho CORS_ALLOWED_ORIGINS.");
        } else {
            add("security", "CORS_ALLOWED_ORIGINS", "OK", `Đã khai báo ${origins.length} origin hợp lệ.`);
        }
    }

    const cspReportOnly = readTrimmed(env, "SITE_CSP_REPORT_ONLY").toLowerCase();
    if (!cspReportOnly || cspReportOnly === "false") {
        add("security", "SITE_CSP_REPORT_ONLY", "OK", "Chính sách CSP đang ở chế độ thực thi.");
    } else if (cspReportOnly === "true") {
        add(
            "security",
            "SITE_CSP_REPORT_ONLY",
            isProduction ? "WARN" : "OK",
            isProduction
                ? "Đang bật chế độ chỉ báo cáo CSP; nên đặt false khi vận hành thật."
                : "Đang bật chế độ chỉ báo cáo CSP để kiểm tra.",
        );
    } else {
        add("security", "SITE_CSP_REPORT_ONLY", "ERROR", "SITE_CSP_REPORT_ONLY chỉ chấp nhận true hoặc false.");
    }

    // 3. QR & Public URL
    const publicAppUrlRaw = readTrimmed(env, "PUBLIC_APP_URL");
    if (!publicAppUrlRaw) {
        add(
            "urls",
            "PUBLIC_APP_URL",
            isProduction ? "WARN" : "OK",
            isProduction
                ? "Chưa đặt PUBLIC_APP_URL (cần thiết cho liên kết công khai và email đặt lại mật khẩu)."
                : "Chưa đặt PUBLIC_APP_URL (dùng địa chỉ cục bộ khi dev).",
        );
    } else {
        const url = parseHttpUrl(publicAppUrlRaw);
        if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
            add("urls", "PUBLIC_APP_URL", "ERROR", "PUBLIC_APP_URL phải là origin http(s)://host[:port] không kèm path/query/hash.");
        } else if (isProduction && url.protocol !== "https:") {
            add("urls", "PUBLIC_APP_URL", "ERROR", "PUBLIC_APP_URL bắt buộc dùng HTTPS ở production.");
        } else if (isProduction && isLocalHostname(url.hostname)) {
            add("urls", "PUBLIC_APP_URL", "WARN", "PUBLIC_APP_URL đang trỏ localhost/127.0.0.1 ở production.");
        } else {
            add("urls", "PUBLIC_APP_URL", "OK", "PUBLIC_APP_URL hợp lệ.");
        }
    }

    const qrBaseUrlRaw = readTrimmed(env, "QR_BASE_URL");
    if (!qrBaseUrlRaw) {
        add(
            "urls",
            "QR_BASE_URL",
            isProduction ? "WARN" : "OK",
            isProduction
                ? "Chưa đặt QR_BASE_URL (cần domain thật để điện thoại quét mã QR)."
                : "Chưa đặt QR_BASE_URL (sẽ fallback về địa chỉ cục bộ).",
        );
    } else {
        const url = parseHttpUrl(qrBaseUrlRaw);
        if (!url || url.username || url.password || url.search || url.hash) {
            add("urls", "QR_BASE_URL", "ERROR", "QR_BASE_URL phải là URL http(s) không kèm userinfo, query hoặc hash.");
        } else if (isProduction && url.protocol !== "https:") {
            add("urls", "QR_BASE_URL", "ERROR", "QR_BASE_URL bắt buộc dùng HTTPS ở production.");
        } else if (isProduction && isLocalHostname(url.hostname)) {
            add("urls", "QR_BASE_URL", "WARN", "QR_BASE_URL đang trỏ localhost/127.0.0.1 ở production (điện thoại ngoài mạng không quét được).");
        } else {
            add("urls", "QR_BASE_URL", "OK", "QR_BASE_URL hợp lệ.");
        }
    }

    // 4. Email đặt lại mật khẩu
    const resendApiKey = readTrimmed(env, "RESEND_API_KEY");
    const resetFrom = readTrimmed(env, "PASSWORD_RESET_FROM");
    if (!resendApiKey && !resetFrom) {
        add(
            "email",
            "RESEND_API_KEY/PASSWORD_RESET_FROM",
            isProduction ? "WARN" : "OK",
            isProduction
                ? "Chưa cấu hình email đặt lại mật khẩu (API trả 503 RESET_MAIL_UNAVAILABLE)."
                : "Chưa cấu hình Resend (dev sẽ in liên kết khôi phục cục bộ ra terminal).",
        );
    } else if (!resendApiKey || !resetFrom) {
        const missing = !resendApiKey ? "RESEND_API_KEY" : "PASSWORD_RESET_FROM";
        add(
            "email",
            missing,
            "WARN",
            `Cấu hình email đặt lại mật khẩu chưa đủ cặp: đang thiếu ${missing}.`,
        );
    } else {
        if (/\s/.test(resendApiKey)) {
            add("email", "RESEND_API_KEY", "ERROR", "RESEND_API_KEY không được chứa khoảng trắng.");
        } else {
            add("email", "RESEND_API_KEY", "OK", "Đã cấu hình khóa API Resend.");
        }
        if (!isValidFromAddress(resetFrom)) {
            add("email", "PASSWORD_RESET_FROM", "ERROR", "PASSWORD_RESET_FROM phải là địa chỉ email người gửi hợp lệ.");
        } else {
            add("email", "PASSWORD_RESET_FROM", "OK", "Đã cấu hình địa chỉ người gửi hợp lệ.");
        }
        if (!publicAppUrlRaw) {
            add("email", "PUBLIC_APP_URL", "WARN", "Đã bật Resend nhưng chưa đặt PUBLIC_APP_URL để tạo liên kết đặt lại mật khẩu.");
        }
    }

    // 5. Ảnh & Upload
    const uploadDirRaw = readRaw(env, "UPLOAD_DIR");
    if (!uploadDirRaw) {
        add(
            "storage",
            "UPLOAD_DIR",
            isProduction ? "WARN" : "OK",
            isProduction
                ? "Chưa đặt UPLOAD_DIR (dùng mặc định storage/uploads; hãy gắn ổ lưu trữ bền vững)."
                : "Chưa đặt UPLOAD_DIR (dùng mặc định storage/uploads).",
        );
    } else if (!uploadDirRaw.trim() || CONTROL_CHAR_PATTERN.test(uploadDirRaw)) {
        add("storage", "UPLOAD_DIR", "ERROR", "UPLOAD_DIR không hợp lệ (rỗng hoặc chứa ký tự điều khiển).");
    } else {
        add("storage", "UPLOAD_DIR", "OK", "Đường dẫn UPLOAD_DIR hợp lệ (cần đảm bảo ổ bền vững và quyền ghi).");
    }

    // 6. Thanh toán — Chuyển khoản ngân hàng (BANK_TRANSFER_*)
    const btScope = readTrimmed(env, "BANK_TRANSFER_COLLECTION_SCOPE");
    const btAnyCoreSet = BANK_TRANSFER_CORE_FIELDS.some((key) => Boolean(readTrimmed(env, key)));
    const btCustomScope = Boolean(btScope && btScope !== "ORDER");

    if (!btAnyCoreSet && !btCustomScope) {
        add("payment", "BANK_TRANSFER_*", "OK", "Chưa bật thanh toán chuyển khoản ngân hàng.");
    } else {
        const missingBt = BANK_TRANSFER_ALL_FIELDS.filter((key) => !readTrimmed(env, key));
        if (missingBt.length > 0) {
            add(
                "payment",
                "BANK_TRANSFER_*",
                "ERROR",
                `Cấu hình chuyển khoản đang bật một phần; thiếu: ${missingBt.join(", ")}.`,
            );
        } else {
            add("payment", "BANK_TRANSFER_*", "OK", "Đã cấu hình đủ bộ 6 biến chuyển khoản ngân hàng.");
        }

        const bankBin = readTrimmed(env, "BANK_TRANSFER_BANK_BIN");
        if (bankBin && !BANK_BIN_PATTERN.test(bankBin)) {
            add("payment", "BANK_TRANSFER_BANK_BIN", "ERROR", "BANK_TRANSFER_BANK_BIN phải gồm đúng 6 chữ số.");
        }
    }

    // 7. Thanh toán — Online provider / VNPay
    const paymentProvider = readTrimmed(env, "PAYMENT_PROVIDER").toLowerCase();
    if (!paymentProvider || paymentProvider === "off") {
        add("payment", "PAYMENT_PROVIDER", "OK", "Thanh toán trực tuyến đang tắt (off).");
    } else if (paymentProvider === "mock") {
        if (isProduction) {
            add("payment", "PAYMENT_PROVIDER", "ERROR", "Không được bật PAYMENT_PROVIDER=mock ở môi trường production.");
        } else {
            add("payment", "PAYMENT_PROVIDER", "WARN", "PAYMENT_PROVIDER=mock chỉ hoạt động trong kiểm thử PostgreSQL cô lập.");
        }
    } else if (paymentProvider === "vnpay") {
        const vnpRequired = ["VNP_TMN_CODE", "VNP_HASH_SECRET", "VNP_URL", "VNP_RETURN_URL", "VNP_IPN_URL"];
        const missingVnp = vnpRequired.filter((key) => !readTrimmed(env, key));
        if (missingVnp.length > 0) {
            add("payment", "VNP_*", "ERROR", `PAYMENT_PROVIDER=vnpay nhưng thiếu: ${missingVnp.join(", ")}.`);
        } else {
            add("payment", "PAYMENT_PROVIDER", "OK", "Đã khai báo đủ bộ biến cấu hình VNPay.");
        }

        for (const urlKey of ["VNP_URL", "VNP_RETURN_URL", "VNP_IPN_URL"]) {
            const rawUrl = readTrimmed(env, urlKey);
            if (!rawUrl) continue;
            const parsed = parseHttpUrl(rawUrl);
            if (!parsed) {
                add("payment", urlKey, "ERROR", `${urlKey} phải là URL http(s) hợp lệ.`);
            } else if (isProduction && parsed.protocol !== "https:") {
                add("payment", urlKey, "ERROR", `${urlKey} bắt buộc dùng HTTPS ở production.`);
            } else if (isProduction && urlKey !== "VNP_URL" && isLocalHostname(parsed.hostname)) {
                add("payment", urlKey, "WARN", `${urlKey} đang trỏ localhost/127.0.0.1 ở production.`);
            }
        }
    } else {
        add("payment", "PAYMENT_PROVIDER", "ERROR", "PAYMENT_PROVIDER không hợp lệ (chỉ chấp nhận off, vnpay hoặc mock trong test).");
    }

    const summary = checks.reduce(
        (acc, item) => {
            if (item.status === "OK") acc.ok += 1;
            else if (item.status === "WARN") acc.warn += 1;
            else acc.error += 1;
            return acc;
        },
        { ok: 0, warn: 0, error: 0 },
    );

    return {
        ok: summary.error === 0,
        mode,
        summary,
        checks,
    };
}

export function formatDeployEnvReport(result) {
    const lines = [
        `=== Kiểm tra cấu hình triển khai vCraft (NODE_ENV=${result.mode}) ===`,
    ];
    for (const check of result.checks) {
        const tag = check.status.padEnd(5, " ");
        lines.push(`[${tag}] ${check.key} — ${check.message}`);
    }
    lines.push(
        `Tổng kết: ${result.summary.ok} OK, ${result.summary.warn} WARN, ${result.summary.error} ERROR.`,
    );
    return lines.join("\n");
}

function isDirectRun() {
    if (!process.argv[1]) return false;
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isDirectRun()) {
    const envPath = fileURLToPath(new URL("../.env", import.meta.url));
    if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
        process.loadEnvFile(envPath);
    }
    const result = auditDeployEnv(process.env);
    process.stdout.write(`${formatDeployEnvReport(result)}\n`);
    process.exitCode = result.ok ? 0 : 1;
}
