import { fileURLToPath } from "node:url";
import { readNodeEnv } from "./runtime.js";

// Never derive public URLs from Host or forwarded headers.
export function publicOrigin(localPort, configured = process.env.PUBLIC_APP_URL, mode = readNodeEnv()) {
    const local = mode === "development" || mode === "test";
    if (!configured?.trim()) return local && localPort ? "http://127.0.0.1:" + localPort : null;
    try {
        const url = new URL(configured);
        if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
        if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
        return url.origin;
    } catch {
        return null;
    }
}

export const frontendDirectory = fileURLToPath(new URL("../../../frontend/", import.meta.url));

// /trace/* skips the site CSP (see browser-policy.js), so trace pages and their 404 set this one.
export const traceSecurityHeaders = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https: http:; base-uri 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
};

export const sendNotFound = (response, headers = {}) => response.status(404).set(headers).sendFile("404.html", { root: frontendDirectory });
