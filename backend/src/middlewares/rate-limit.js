import { existsSync } from "node:fs";
import { join } from "node:path";
import { rateLimit } from "express-rate-limit";
import { publicThumbDirectory } from "../config/media-storage.js";
import { imageFilename } from "../../../frontend/src/data/batch-media.js";

const minute = 60_000;
const accountKey = request => request.user.id;

export function createLimiter(identifier, limit, windowMs, { keyGenerator, skip, store } = {}) {
    return rateLimit({
        identifier, limit, windowMs, keyGenerator, skip, store,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        handler(_request, response) {
            response.set("Cache-Control", "private, no-store").status(429).json({
                error: { code: "RATE_LIMITED", message: "Thử lại sau." },
            });
        },
    });
}

// Mounted at /api. Keep readiness probes independent of normal API traffic.
export const apiLimit = createLimiter("api", 600, minute, {
    skip: request => request.method === "OPTIONS" ||
        (["GET", "HEAD"].includes(request.method) && /^\/health\/?$/i.test(request.path)),
});
export const authLimit = createLimiter("auth", 20, 15 * minute);
// Public and outside /api. Only requests that could start image work count, so cached thumbnails always load.
export const thumbnailLimit = createLimiter("thumbnail", 120, minute, {
    skip: request => imageFilename.test(request.params.filename) &&
        existsSync(join(publicThumbDirectory, request.params.filename)),
});

// Mount only after authenticate. Each operation has its own store across sessions.
export const passwordLimit = createLimiter("password", 5, 15 * minute, { keyGenerator: accountKey });
export const uploadLimit = createLimiter("upload", 20, 10 * minute, { keyGenerator: accountKey });
export const checkoutLimit = createLimiter("checkout", 12, 5 * minute, { keyGenerator: accountKey });
// Creating new quotes must not consume the quota for completing existing ones.
export const quoteLimit = createLimiter("quote", 20, 5 * minute, { keyGenerator: accountKey });
export const wholesaleLimit = createLimiter("wholesale", 30, 5 * minute, { keyGenerator: accountKey });
export const reviewLimit = createLimiter("review", 10, 10 * minute, { keyGenerator: accountKey });
