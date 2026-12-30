import { Router } from "express";
import { z } from "zod";
import { validate } from "../middlewares/validate-request.js";
import { ApiError } from "../middlewares/api-error.js";
import QRCode from "qrcode";
import {
    getPublicProductionProduct,
    getBuyerPurchasedBatch,
    getPublicBatch,
    getProductLots,
    getRecentPublicLots,
    getMyBatches,
    createBatch,
    createBatchLog,
    updateBatchLog,
    updateStandaloneBatch,
    finishBatch,
    cancelBatch,
    updateBatchStartDate,
} from "../services/traceability.service.js";
import { batchLandingUrl, productLandingUrl } from "../config/trace-url.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { createLimiter } from "../middlewares/rate-limit.js";
import { byId, uuid, mediaUrl, listPage, pageQuery } from "./schemas.js";
import { batchImageParts } from "../../../frontend/src/data/batch-media.js";
import { defaultStageCodes, maxProductionSteps } from "../../../frontend/src/data/production-steps.js";
const router = Router();
const own = [authenticate, authorize("ARTISAN")];
const batchWriteLimit = createLimiter("traceability-batch", 30, 5 * 60_000, { keyGenerator: req => req.user.id });
const codeParams = z.object({ code: z.string().trim().min(1).max(50).regex(/^[a-zA-Z0-9_-]+$/) });
const productParams = z.object({ slug: z.string().min(1).max(280) });
function productQr(reference) {
    return async (req, res) => {
        const { slug } = req.validatedParams;
        if (!await getPublicProductionProduct(slug, reference)) {
            throw new ApiError(404, "NOT_FOUND", "Không tìm thấy hướng dẫn sản xuất.");
        }
        res.type("png").send(await QRCode.toBuffer(productLandingUrl(slug, reference), { type: "png", width: 320, margin: 4 }));
    };
}
router.get("/public/recent", async (_req, res) => {
    res.json({ data: await getRecentPublicLots() });
});
router.get("/mine", ...own, validate({ query: pageQuery.extend({ assignmentId: uuid.optional(), productId: uuid.optional() }) }), async (req, res) => {
    const query = req.validatedQuery;
    res.json(await listPage(query, (options) => getMyBatches(req.user.id, { ...options, assignmentId: query.assignmentId, productId: query.productId })));
});
router.get("/purchased/:code", authenticate, authorize("BUYER"), validate({ params: codeParams }), async (req, res) => {
    const batch = await getBuyerPurchasedBatch(req.validatedParams.code, req.user.id);
    if (!batch) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy lô trong đơn của bạn.");
    res.set("Cache-Control", "private, no-store").json({ data: batch });
});
router.get(["/batches/:code/qr", "/private/:code/qr"], validate({ params: codeParams }), async (req, res) => {
    const batch = await getPublicBatch(req.validatedParams.code);
    if (!batch) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy nhật ký lô.");
    res.set("Cache-Control", "private, no-store").type("png").send(await QRCode.toBuffer(batchLandingUrl(batch.batchCode), { type: "png", width: 320, margin: 2 }));
});
router.get(["/batches/:code/timeline", "/private/:code/timeline"], validate({ params: codeParams }), async (req, res) => {
    const batch = await getPublicBatch(req.validatedParams.code);
    if (!batch) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy nhật ký lô.");
    res.set("Cache-Control", "private, no-store").json({ data: { ...batch, landingUrl: batchLandingUrl(batch.batchCode) } });
});
router.get("/product-guide/:slug/lots", validate({ params: productParams }), async (req, res) => {
    const product = await getPublicProductionProduct(req.validatedParams.slug, false);
    if (!product) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy sản phẩm.");
    res.json({ data: await getProductLots(product.id) });
});
router.get("/product-guide/reference/:slug/qr", validate({ params: productParams }), productQr(true));
router.get("/product-guide/:slug/qr", validate({ params: productParams }), productQr(false));
router.post("/batches", ...own, validate({ body: z.object({ productId: uuid, orderAssignmentId: uuid.nullable().optional(), batchCode: z.string().min(1).max(50).regex(/^[a-zA-Z0-9_-]+$/).refine((value) => value.toLowerCase() !== "mine"), totalQuantity: z.number().int().positive().max(2147483647), startedAt: z.iso.date().optional() }).strict() }), async (req, res) => res.status(201).json({ data: await createBatch(req.user.id, req.validatedBody) }));
const evidenceUrls = z.array(z.union([mediaUrl, z.string().max(500).refine(url => Boolean(batchImageParts(url)))])).max(20);
const logContent = z.object({
    stageTitle: z.string().trim().min(1).max(150),
    description: z.string().trim().min(1).max(10000),
    loggedOn: z.iso.date().optional(),
    evidenceImageUrls: evidenceUrls,
}).strict();
const newLog = logContent.extend({
    stage: z.enum(defaultStageCodes).optional(),
    stepOrder: z.number().int().min(1).max(maxProductionSteps).optional(),
    evidenceImageUrls: evidenceUrls.optional(),
}).refine(log => log.stepOrder !== undefined || log.stage !== undefined, { path: ["stepOrder"], message: "Chọn công đoạn." });
router.post("/batches/:id/logs", ...own, validate({ params: byId, body: newLog }), async (req, res) => res.status(201).json({ data: await createBatchLog(req.user.id, req.validatedParams.id, req.validatedBody) }));
router.put("/batches/:id/logs/:logId", ...own, validate({ params: z.object({ id: uuid, logId: uuid }), body: logContent.extend({ expectedRevision: z.number().int().nonnegative().max(2147483647) }) }), async (req, res) => res.json({ data: await updateBatchLog(req.user.id, req.validatedParams.id, req.validatedParams.logId, req.validatedBody) }));
const updateBatchBody = z.object({
    totalQuantity: z.number().int().positive().max(2147483647),
    reason: z.string().trim().min(5).max(500).optional(),
}).strict();
const cancelBatchBody = z.object({
    reason: z.string().trim().min(5).max(500).optional(),
}).strict().optional();
router.patch("/batches/:id", ...own, batchWriteLimit, validate({ params: byId, body: updateBatchBody }), async (req, res) => res.json({ data: await updateStandaloneBatch(req.user.id, req.validatedParams.id, req.validatedBody) }));
router.patch("/batches/:id/start-date", ...own, batchWriteLimit, validate({ params: byId, body: z.object({ startedAt: z.iso.date() }).strict() }), async (req, res) => res.json({ data: await updateBatchStartDate(req.user.id, req.validatedParams.id, req.validatedBody) }));
router.post("/batches/:id/complete", ...own, validate({ params: byId }), async (req, res) => res.json({ data: await finishBatch(req.user.id, req.validatedParams.id) }));
router.post("/batches/:id/cancel", ...own, batchWriteLimit, validate({ params: byId, body: cancelBatchBody }), async (req, res) => res.json({ data: await cancelBatch(req.user.id, req.validatedParams.id, req.validatedBody) }));
export default router;
