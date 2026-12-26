import { readFileSync } from "node:fs";
import { getSitemapEntries } from "../services/sitemap.service.js";
import { detailInfo, metadata, pageInfo, robots, sitemap, validSlug } from "../presenters/seo.js";
import { ApiError } from "../middlewares/api-error.js";
import { Router } from "express";
import { privateBatchTraceRoot, productPageRoots, productTraceSegment, quoteJournalRoot, quotePageRoot, referenceWorkshopRoot, signInPath, sitePaths, verifiedWorkshopPath } from "../../../frontend/src/site-paths.js";
import { isPublicTrace } from "../config/browser-policy.js";
import { byId } from "./schemas.js";
import { getCatalogProduct } from "../services/products.service.js";
import { findReferenceProduct, findReferenceWorkshop } from "../data/workshop-references.js";
import { productionPage, batchPage } from "../controllers/traceability.controller.js";
import { getPublicProductionProduct } from "../services/traceability.service.js";
import { getNews } from "../services/news.service.js";
import { getStorefrontWorkshopMeta } from "../services/artisans.service.js";
import { frontendDirectory, publicOrigin, sendNotFound, traceSecurityHeaders } from "../config/site-pages.js";

const router = Router();
const template = readFileSync(new URL("../../../frontend/index.html", import.meta.url), "utf8");
function sendIndex(request, response, info = pageInfo(request.path, new URLSearchParams(originalQuery(request)))) {
    const head = metadata(publicOrigin(request.socket.localPort), info);
    const html = template.replace(/<meta name="description"[^>]*>\s*/, "").replace(/<title>.*?<\/title>/, () => head);
    if (!response.hasHeader("Cache-Control")) response.set("Cache-Control", "no-cache");
    return response.type("html").send(html);
}

router.get("/robots.txt", (request, response) => {
    response.set("Cache-Control", "no-cache").type("text/plain").send(robots(publicOrigin(request.socket.localPort)));
});

router.get("/sitemap.xml", async (request, response) => {
    const origin = publicOrigin(request.socket.localPort);
    response.set("Cache-Control", "no-cache");
    if (!origin) throw new ApiError(503, "SITEMAP_UNAVAILABLE", "Chưa cấu hình địa chỉ công khai.");
    const entries = await getSitemapEntries();
    response.type("application/xml").send(sitemap(origin, entries));
});

function publicSlugPage(kind, findRecord, { guideFallback = false } = {}) {
    return async (request, response) => {
        const { slug } = request.params;
        if (!validSlug(slug)) return sendNotFound(response);
        const item = await findRecord(slug);
        if (item) return sendIndex(request, response, detailInfo(kind, item));
        // Keep previously shared catalog URLs usable whenever a public guide exists.
        if (guideFallback && await getPublicProductionProduct(slug, false)) {
            return response.redirect(302, "/trace/product/" + productTraceSegment(slug));
        }
        return sendNotFound(response);
    };
}

const checkoutPath = sitePaths.checkout ?? "/thanh-toan";
const pages = new Set([...Object.values(sitePaths), signInPath, checkoutPath]);
const detailRoots = new Set([
    ...Object.values(productPageRoots), referenceWorkshopRoot, sitePaths.artisans, sitePaths.news,
    quotePageRoot, quoteJournalRoot, sitePaths.bidding, privateBatchTraceRoot,
    "/trace", "/trace/batch", "/trace/product", "/trace/product/reference",
]);

function originalQuery(request) {
    const start = request.originalUrl.indexOf("?");
    return start < 0 ? "" : request.originalUrl.slice(start);
}

router.use((request, response, next) => {
    if (request.method !== "GET" && request.method !== "HEAD") return next();
    const path = request.path.replace(/\/+$/, "");
    if (!path || path.startsWith("//")) return next();
    const split = path.lastIndexOf("/");
    const root = path.slice(0, split).toLowerCase();
    const leaf = path.slice(split + 1);
    if (!root && leaf.toLowerCase() === "login.html") {
        return response.redirect(302, signInPath + originalQuery(request));
    }
    // Only fixed route segments are case-insensitive. Preserve encoded identifiers verbatim.
    let target;
    if (detailRoots.has(root) && leaf) {
        target = root + "/" + leaf;
    } else if (!root && pages.has("/" + leaf.toLowerCase())) {
        target = "/" + leaf.toLowerCase();
    }
    if (!target || target === request.path) return next();
    try { decodeURIComponent(leaf); } catch { return next(); }
    return response.redirect(308, target + originalQuery(request));
});

router.get(signInPath, (_request, response) => response.set("Cache-Control", "no-cache").sendFile("login.html", { root: frontendDirectory }));
router.get(productPageRoots.retail + "/:slug", publicSlugPage("product", slug => getCatalogProduct(slug, { storefront: true }), { guideFallback: true }));
router.get(productPageRoots.reference + "/:slug", publicSlugPage("reference", findReferenceProduct));
router.get(referenceWorkshopRoot + "/:slug", publicSlugPage("workshop", findReferenceWorkshop));
router.get(sitePaths.artisans + "/:id", async (request, response) => {
    const parsed = byId.safeParse(request.params);
    if (!parsed.success) return sendNotFound(response);
    const workshop = await getStorefrontWorkshopMeta(parsed.data.id);
    if (!workshop) return sendNotFound(response);
    return sendIndex(request, response, detailInfo("verifiedWorkshop", workshop));
});
router.get(sitePaths.artisans, async (request, response) => {
    const query = new URLSearchParams(originalQuery(request));
    const rawWorkshopId = query.get("xuong");
    if (rawWorkshopId) {
        const parsed = byId.safeParse({ id: rawWorkshopId });
        if (parsed.success) {
            const workshop = await getStorefrontWorkshopMeta(parsed.data.id);
            if (workshop) return response.redirect(308, verifiedWorkshopPath(workshop.id));
        }
    }
    return sendIndex(request, response);
});
router.get(sitePaths.news + "/:slug", publicSlugPage("news", getNews));
router.get([quotePageRoot + "/:id", quoteJournalRoot + "/:id", sitePaths.bidding + "/:id"], (request, response) => {
    if (!byId.safeParse(request.params).success) return sendNotFound(response);
    // The document contains public markup. The API checks access before sending quote data.
    return sendIndex(request, response);
});
router.get("/trace/product/reference/:slug", productionPage(true));
router.get("/trace/product/:slug", productionPage(false));
router.get("/trace/batch/:code", batchPage);
router.get(privateBatchTraceRoot + "/:code", (request, response) => {
    response.set("Cache-Control", "private, no-store");
    return batchPage(request, response);
});
// Retired batch links always return the same HTML 404, without looking up the code.
router.get("/trace/:code", (_request, response) => sendNotFound(response, traceSecurityHeaders));
router.get(sitePaths.home, (_request, response) => {
    response.set(
        "Link",
        '</public/images/hero-loom.webp>; rel=preload; as=image; imagesrcset="/public/images/hero-loom-small.webp 640w, /public/images/hero-loom.webp 1280w"; imagesizes="(max-width: 760px) 100vw, 80vw"',
    );
    return sendIndex(_request, response);
});
router.get(checkoutPath, (request, response) => {
    response.set("Cache-Control", "private, no-store");
    return sendIndex(request, response);
});
router.get(Object.values(sitePaths), (request, response) => sendIndex(request, response));

export function siteNotFound(request, response) {
    if (["GET", "HEAD"].includes(request.method) && request.get("accept")?.includes("text/html") && request.accepts("html") && !request.path.includes(".")) {
        return sendNotFound(response, isPublicTrace(request.path) ? traceSecurityHeaders : {});
    }
    return response.status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy đường dẫn." } });
}

export default router;
