import { Router } from "express";
import { privateBatchTraceRoot, productPageRoots, productTraceSegment, quoteJournalRoot, quotePageRoot, referenceWorkshopRoot, signInPath, sitePaths } from "../../../frontend/src/site-paths.js";
import { isPublicTrace } from "../config/browser-policy.js";
import { byId } from "./schemas.js";
import { getCatalogProduct } from "../services/products.service.js";
import { findReferenceProduct, findReferenceWorkshop } from "../data/workshop-references.js";
import { batchPage, productionPage } from "../controllers/traceability.controller.js";
import { getPublicProductionProduct } from "../services/traceability.service.js";
import { getNews } from "../services/news.service.js";
import { frontendDirectory, sendNotFound, traceSecurityHeaders } from "../config/site-pages.js";

const router = Router();
const sendIndex = (_request, response) => response.set("Cache-Control", "no-cache").sendFile("index.html", { root: frontendDirectory });

function publicSlugPage(findRecord, { demoRedirect = false } = {}) {
    return async (request, response) => {
        const { slug } = request.params;
        if (slug.length > 280 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return sendNotFound(response);
        if (await findRecord(slug)) return sendIndex(request, response);
        if (demoRedirect && await getPublicProductionProduct(slug, false)) {
            return response.redirect(302, "/trace/product/" + productTraceSegment(slug));
        }
        return sendNotFound(response);
    };
}

const pages = new Set([...Object.values(sitePaths), signInPath]);
const detailRoots = new Set([
    ...Object.values(productPageRoots), referenceWorkshopRoot, sitePaths.news,
    quotePageRoot, quoteJournalRoot, sitePaths.bidding, privateBatchTraceRoot,
    "/trace", "/trace/product", "/trace/product/reference",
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
router.get(productPageRoots.retail + "/:slug", publicSlugPage(slug => getCatalogProduct(slug, { storefront: true }), { demoRedirect: true }));
router.get(productPageRoots.reference + "/:slug", publicSlugPage(findReferenceProduct));
router.get(referenceWorkshopRoot + "/:slug", publicSlugPage(findReferenceWorkshop));
router.get(sitePaths.news + "/:slug", publicSlugPage(getNews));
router.get([quotePageRoot + "/:id", quoteJournalRoot + "/:id", sitePaths.bidding + "/:id"], (request, response) => {
    if (!byId.safeParse(request.params).success) return sendNotFound(response);
    // The document contains public markup. The API checks access before sending quote data.
    return sendIndex(request, response);
});
router.get("/trace/product/reference/:slug", productionPage(true));
router.get("/trace/product/:slug", productionPage(false));
router.get(privateBatchTraceRoot + "/:code", (request, response) => {
    if (!/^[a-zA-Z0-9_-]{1,50}$/.test(request.params.code)) return sendNotFound(response);
    return response.set("Cache-Control", "private, no-store").sendFile("index.html", { root: frontendDirectory });
});
router.get("/trace/:code", batchPage);
router.get(sitePaths.home, (_request, response) => {
    response.set(
        "Link",
        '</public/images/nha-xa-weaver.webp>; rel=preload; as=image; imagesrcset="/public/images/nha-xa-weaver-small.webp 720w, /public/images/nha-xa-weaver.webp 1600w"; imagesizes="100vw"',
    );
    return sendIndex(_request, response);
});
router.get(Object.values(sitePaths), sendIndex);

export function siteNotFound(request, response) {
    if (["GET", "HEAD"].includes(request.method) && request.get("accept")?.includes("text/html") && request.accepts("html") && !request.path.includes(".")) {
        return sendNotFound(response, isPublicTrace(request.path) ? traceSecurityHeaders : {});
    }
    return response.status(404).json({ error: { code: "NOT_FOUND", message: "Không tìm thấy đường dẫn." } });
}

export default router;
