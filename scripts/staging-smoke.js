import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_TIMEOUT_MS = 15_000;

function readTrimmed(env, key) {
    const value = env?.[key];
    return typeof value === "string" ? value.trim() : "";
}

function readRaw(env, key) {
    return typeof env?.[key] === "string" ? env[key] : "";
}

function normalizeBaseUrl(rawValue) {
    if (!rawValue || !URL.canParse(rawValue)) {
        throw new Error("STAGING_BASE_URL phải là URL http:// hoặc https:// hợp lệ.");
    }
    const url = new URL(rawValue);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("STAGING_BASE_URL chỉ chấp nhận giao thức http:// hoặc https://.");
    }
    if (url.username || url.password) {
        throw new Error("STAGING_BASE_URL không được chứa thông tin đăng nhập (userinfo).");
    }
    if (url.search || url.hash) {
        throw new Error("STAGING_BASE_URL không được chứa query string hoặc hash.");
    }
    const pathname = url.pathname.replace(/\/+$/, "");
    return `${url.origin}${pathname}`;
}

/**
 * Đọc và kiểm tra cấu hình smoke test staging.
 * Không bao giờ đưa giá trị mật khẩu vào thông báo lỗi.
 */
export function parseSmokeConfig(env = process.env) {
    const rawBaseUrl = readTrimmed(env, "STAGING_BASE_URL");
    if (!rawBaseUrl) {
        throw new Error("Thiếu biến môi trường bắt buộc STAGING_BASE_URL.");
    }
    const baseUrl = normalizeBaseUrl(rawBaseUrl);

    const identifier = readTrimmed(env, "SMOKE_LOGIN_IDENTIFIER");
    const password = readRaw(env, "SMOKE_LOGIN_PASSWORD");
    const hasPassword = Boolean(password && password.trim());

    if (identifier && !hasPassword) {
        throw new Error("Đã đặt SMOKE_LOGIN_IDENTIFIER nhưng thiếu SMOKE_LOGIN_PASSWORD.");
    }
    if (!identifier && hasPassword) {
        throw new Error("Đã đặt SMOKE_LOGIN_PASSWORD nhưng thiếu SMOKE_LOGIN_IDENTIFIER.");
    }

    const rawTimeout = readTrimmed(env, "SMOKE_TIMEOUT_MS");
    let timeoutMs = DEFAULT_TIMEOUT_MS;
    if (rawTimeout) {
        if (!/^[1-9]\d*$/.test(rawTimeout)) {
            throw new Error("SMOKE_TIMEOUT_MS phải là số nguyên dương (mili-giây).");
        }
        timeoutMs = Math.min(Number(rawTimeout), 60_000);
    }

    return {
        baseUrl,
        login: identifier ? { identifier, password } : null,
        timeoutMs,
    };
}

function sanitizeMessage(message, secrets) {
    let safe = String(message ?? "Lỗi không xác định.");
    for (const secret of secrets) {
        if (secret && safe.includes(secret)) {
            safe = safe.split(secret).join("[REDACTED]");
        }
    }
    return safe;
}

function describeFetchError(error, timeoutMs, secrets) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        return `Hết thời gian chờ sau ${timeoutMs}ms.`;
    }
    const name = error?.name ? `${error.name}: ` : "";
    return sanitizeMessage(`${name}${error?.message ?? "Không thể kết nối."}`, secrets);
}

function createTimeoutSignal(timeoutMs) {
    return typeof AbortSignal?.timeout === "function"
        ? AbortSignal.timeout(timeoutMs)
        : undefined;
}

async function readJsonSafe(response) {
    try {
        return await response.json();
    } catch {
        return null;
    }
}

function hasHtmlContentType(response) {
    const contentType = response?.headers?.get?.("content-type") ?? "";
    return contentType.toLowerCase().includes("text/html");
}

/**
 * Thực thi bộ smoke test staging với fetch có thể tiêm để unit test không cần mạng.
 * Tuyệt đối không ghi mật khẩu hoặc accessToken vào kết quả trả về.
 */
export async function runStagingSmoke(config, fetchImpl = globalThis.fetch) {
    if (typeof fetchImpl !== "function") {
        throw new Error("Thiếu hàm fetchImpl hợp lệ để chạy smoke test.");
    }

    const baseUrl = normalizeBaseUrl(config?.baseUrl ?? "");
    const timeoutMs = Number.isInteger(config?.timeoutMs) && config.timeoutMs > 0
        ? config.timeoutMs
        : DEFAULT_TIMEOUT_MS;
    const login = config?.login?.identifier && config?.login?.password
        ? { identifier: config.login.identifier, password: config.login.password }
        : null;

    const secrets = [];
    if (login?.password) secrets.push(login.password);

    const checks = [];
    const record = (name, ok, httpStatus, detail) => {
        checks.push({
            name,
            status: ok ? "OK" : "FAIL",
            httpStatus: Number.isInteger(httpStatus) ? httpStatus : null,
            detail: sanitizeMessage(detail, secrets),
        });
    };

    const request = async (path, options = {}) => {
        const url = `${baseUrl}${path}`;
        const signal = createTimeoutSignal(timeoutMs);
        return fetchImpl(url, {
            redirect: "manual",
            ...options,
            signal,
        });
    };

    // 1. GET /api/health
    try {
        const response = await request("/api/health", { method: "GET" });
        if (response.status !== 200) {
            record("GET /api/health", false, response.status, `Kỳ vọng HTTP 200 nhưng nhận ${response.status}.`);
        } else {
            const payload = await readJsonSafe(response);
            const data = payload?.data;
            if (data?.status === "ok" && data?.database === "ok") {
                record("GET /api/health", true, response.status, "API và cơ sở dữ liệu đều sẵn sàng.");
            } else {
                record("GET /api/health", false, response.status, "JSON phản hồi không có data.status === \"ok\" và data.database === \"ok\".");
            }
        }
    } catch (error) {
        record("GET /api/health", false, null, describeFetchError(error, timeoutMs, secrets));
    }

    // 2. GET /dang-nhap & 3. GET /danh-muc
    for (const pagePath of ["/dang-nhap", "/danh-muc"]) {
        const checkName = `GET ${pagePath}`;
        try {
            const response = await request(pagePath, { method: "GET" });
            if (response.status !== 200) {
                record(checkName, false, response.status, `Kỳ vọng HTTP 200 nhưng nhận ${response.status}.`);
            } else if (!hasHtmlContentType(response)) {
                record(checkName, false, response.status, "Header Content-Type không chứa text/html.");
            } else {
                record(checkName, true, response.status, "Trả về HTML hợp lệ.");
            }
        } catch (error) {
            record(checkName, false, null, describeFetchError(error, timeoutMs, secrets));
        }
    }

    // 4. Optional auth smoke: login -> me -> logout (always clean up session if token issued)
    if (login) {
        let accessToken = null;
        try {
            const response = await request("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    identifier: login.identifier,
                    password: login.password,
                }),
            });

            if (response.status !== 200) {
                record("POST /api/auth/login", false, response.status, `Kỳ vọng HTTP 200 nhưng nhận ${response.status}.`);
            } else {
                const payload = await readJsonSafe(response);
                const candidateToken = payload?.data?.accessToken;
                if (typeof candidateToken === "string" && candidateToken.trim()) {
                    accessToken = candidateToken.trim();
                    secrets.push(accessToken);
                    record("POST /api/auth/login", true, response.status, "Đăng nhập thành công và nhận accessToken.");
                } else {
                    record("POST /api/auth/login", false, response.status, "Phản hồi thiếu data.accessToken hợp lệ.");
                }
            }
        } catch (error) {
            record("POST /api/auth/login", false, null, describeFetchError(error, timeoutMs, secrets));
        }

        if (accessToken) {
            const authHeaders = { Authorization: `Bearer ${accessToken}` };
            try {
                try {
                    const meResponse = await request("/api/auth/me", {
                        method: "GET",
                        headers: authHeaders,
                    });
                    if (meResponse.status === 200) {
                        record("GET /api/auth/me", true, meResponse.status, "Xác thực phiên đăng nhập thành công.");
                    } else {
                        record("GET /api/auth/me", false, meResponse.status, `Kỳ vọng HTTP 200 nhưng nhận ${meResponse.status}.`);
                    }
                } catch (error) {
                    record("GET /api/auth/me", false, null, describeFetchError(error, timeoutMs, secrets));
                }
            } finally {
                try {
                    const logoutResponse = await request("/api/auth/logout", {
                        method: "POST",
                        headers: authHeaders,
                    });
                    if (logoutResponse.status === 200 || logoutResponse.status === 204) {
                        record("POST /api/auth/logout", true, logoutResponse.status, "Đã thu hồi phiên smoke test.");
                    } else {
                        record("POST /api/auth/logout", false, logoutResponse.status, `Kỳ vọng HTTP 200 hoặc 204 nhưng nhận ${logoutResponse.status}.`);
                    }
                } catch (error) {
                    record("POST /api/auth/logout", false, null, describeFetchError(error, timeoutMs, secrets));
                }
            }
        }
    }

    const summary = checks.reduce(
        (acc, check) => {
            if (check.status === "OK") acc.ok += 1;
            else acc.fail += 1;
            return acc;
        },
        { ok: 0, fail: 0 },
    );

    return {
        ok: summary.fail === 0,
        baseUrl,
        authChecked: Boolean(login),
        summary,
        checks,
    };
}

export function formatSmokeReport(result) {
    const lines = [
        `=== Smoke test staging vCraft (${result.baseUrl}) ===`,
    ];
    for (const check of result.checks) {
        const tag = check.status.padEnd(4, " ");
        const statusPart = check.httpStatus === null ? "" : ` [HTTP ${check.httpStatus}]`;
        lines.push(`[${tag}] ${check.name}${statusPart} — ${check.detail}`);
    }
    if (!result.authChecked) {
        lines.push("[SKIP] Luồng auth (login/me/logout) — Chưa đặt SMOKE_LOGIN_IDENTIFIER và SMOKE_LOGIN_PASSWORD.");
    }
    lines.push(`Tổng kết: ${result.summary.ok} OK, ${result.summary.fail} FAIL.`);
    return lines.join("\n");
}

function isDirectRun() {
    if (!process.argv[1]) return false;
    return import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
}

if (isDirectRun()) {
    try {
        const config = parseSmokeConfig(process.env);
        const result = await runStagingSmoke(config);
        const output = `${formatSmokeReport(result)}\n`;
        if (result.ok) {
            process.stdout.write(output);
            process.exitCode = 0;
        } else {
            process.stderr.write(output);
            process.exitCode = 1;
        }
    } catch (error) {
        process.stderr.write(`Smoke test staging lỗi cấu hình: ${error?.message ?? error}\n`);
        process.exitCode = 1;
    }
}
