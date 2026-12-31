const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob: https: http:",
    "connect-src 'self' https://tiles.openfreemap.org https://server.arcgisonline.com",
    "worker-src 'self' blob:",
].join("; ");

export function isPublicTrace(path) {
    return /^\/trace(?:\/|$)/i.test(path) && !/^\/trace\/private(?:\/|$)/i.test(path);
}

export function browserDocumentPolicy(request, response, next) {
    if (!isPublicTrace(request.path)) {
        const name = process.env.SITE_CSP_REPORT_ONLY === "true"
            ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
        response.set(name, policy);
    }
    next();
}
