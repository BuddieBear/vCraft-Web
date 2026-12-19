export function securityHeaders(nodeEnv) {
    return (request, response, next) => {
        response.set({
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
            "X-Frame-Options": "DENY",
            "Cross-Origin-Opener-Policy": "same-origin",
            "Cross-Origin-Resource-Policy": "same-origin",
        });
        if (nodeEnv === "production" && request.secure) {
            response.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
        }
        next();
    };
}
