import express from "express";
import compression from "compression";
import cors from "cors";
import { fileURLToPath } from "node:url";
import { env } from "./config/env.js";
import { parseTrustProxy } from "./config/network.js";
import { errorHandler } from "./middlewares/error-handler.js";
import routes from "./routes/index.js";
import { ensurePublicThumbnail, publicThumbDirectory, uploadDirectory } from "./services/media.service.js";
import { isLegacyPrivateImage } from "./repositories/traceability.repository.js";
import { imageFilename } from "../../frontend/src/data/batch-media.js";
import siteRoutes, { siteNotFound } from "./routes/site.routes.js";
import { frontendDirectory } from "./config/site-pages.js";
import { browserDocumentPolicy } from "./config/browser-policy.js";
import { securityHeaders } from "./middlewares/security-headers.js";
import { apiLimit, thumbnailLimit } from "./middlewares/rate-limit.js";

export const app = express();

app.disable("x-powered-by");
app.set("trust proxy", parseTrustProxy());
app.use(compression({
    filter(request, response) {
        const cacheControl = response.getHeader("Cache-Control") || "";
        if (/(?:^|,)\s*(?:private|no-store)\b/i.test(cacheControl)) return false;
        if (response.statusCode === 304) {
            // Express removes Content-Type from 304 responses before compression checks it.
            response.vary("Accept-Encoding");
            return false;
        }
        if (request.get("Range")) return false;
        return compression.filter(request, response);
    },
}));
app.use(securityHeaders(env.nodeEnv));
// Set the fallback before preflight, JSON parsing and authentication can end the request.
app.use(["/api/auth", "/api/notifications", "/api/traceability/private", "/api/admin"], (_request, response, next) => {
    response.set("Cache-Control", "private, no-store");
    next();
});
const origins = process.env.CORS_ALLOWED_ORIGINS === undefined
    ? (env.nodeEnv === "production" ? [] : ["http://127.0.0.1:5189", "http://localhost:5189"])
    : process.env.CORS_ALLOWED_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin: (origin, done) => done(null, Boolean(origin && origins.includes(origin))), methods: ["GET", "POST", "PUT", "PATCH", "DELETE"], allowedHeaders: ["Content-Type", "Authorization"] }));
app.use("/api", apiLimit);
app.use("/api/news", express.json({ limit: "256kb" }));
app.use(express.json({ limit: "64kb" }));
app.get("/uploads/thumbs/:filename", thumbnailLimit, async (request, response, next) => {
    const { filename } = request.params;
    if (!imageFilename.test(filename) || await isLegacyPrivateImage(filename)) {
        return response.set("Cache-Control", "no-store").status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy ảnh." } });
    }
    try {
        const thumbPath = await ensurePublicThumbnail(filename);
        if (!thumbPath) {
            return response.set("Cache-Control", "no-store").status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy ảnh." } });
        }
        response.setHeader("Cache-Control", "public, max-age=86400, immutable");
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.sendFile(filename, { root: publicThumbDirectory, dotfiles: "deny", cacheControl: false }, (error) => {
            if (!error || response.headersSent) return error ? next(error) : undefined;
            if (error.status === 404 || error.code === "ENOENT") {
                return response.set("Cache-Control", "no-store").status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy ảnh." } });
            }
            next(error);
        });
    } catch (error) {
        next(error);
    }
});
app.use("/uploads", async (request, response, next) => {
    const filename = request.path.slice(1);
    if (!imageFilename.test(filename) || await isLegacyPrivateImage(filename)) return response.set("Cache-Control", "no-store").status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy ảnh." } });
    next();
}, express.static(uploadDirectory, { dotfiles: "deny", index: false, maxAge: "1d", immutable: true, setHeaders: (response) => response.setHeader("X-Content-Type-Options", "nosniff") }));
app.use("/api", routes);
app.use("/api", (_request, response) => {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy đường dẫn." } });
});
app.use(browserDocumentPolicy);
app.use(siteRoutes);
app.use("/vendor/leaflet", express.static(fileURLToPath(new URL("../../node_modules/leaflet/dist/", import.meta.url)), { dotfiles: "deny", index: false, maxAge: "1d" }));
app.use("/vendor/maplibre", express.static(fileURLToPath(new URL("../../node_modules/maplibre-gl/dist/", import.meta.url)), { dotfiles: "deny", index: false, maxAge: "1d" }));
app.get("/vendor/maplibre-leaflet.js", (_request, response) => {
    response.sendFile(fileURLToPath(new URL("../../node_modules/@maplibre/maplibre-gl-leaflet/leaflet-maplibre-gl.js", import.meta.url)), { maxAge: "1d" });
});
app.use(express.static(frontendDirectory, {
    dotfiles: "deny",
    index: false,
    setHeaders(response, filePath) {
        const normalized = filePath.replaceAll("\\", "/").toLowerCase();
        if (normalized.includes("/public/fonts/") && normalized.endsWith(".woff2")) {
            response.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else if (normalized.includes("/public/images/") || normalized.endsWith("/public/favicon.svg")) {
            response.setHeader("Cache-Control", "public, max-age=86400");
        } else if (normalized.includes("/src/") && (normalized.endsWith(".js") || normalized.endsWith(".css"))) {
            response.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
        } else if (normalized.endsWith(".html")) {
            response.setHeader("Cache-Control", "no-cache");
        }
    },
}));
app.use(siteNotFound);
app.use(errorHandler);
