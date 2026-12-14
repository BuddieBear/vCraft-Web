import { Router } from "express";
import { reviewLimit } from "../middlewares/rate-limit.js";
import { z } from "zod";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate-request.js";
import { uuid, mediaUrl, byId, pageQuery } from "./schemas.js";
import { createReview, getProductReviews, getArtisanReviews } from "../services/reviews.service.js";
const router = Router();
const reviewQuery = pageQuery.extend({ rating: z.string().regex(/^[1-5]$/).transform(Number).optional() });
const reviewBody = z.object({
    targetType: z.enum(["PRODUCT", "ARTISAN"]), productId: uuid.nullable().optional(), artisanId: uuid,
    retailOrderId: uuid.nullable().optional(), quotationRequestId: uuid.nullable().optional(),
    rating: z.number().int().min(1).max(5), comment: z.string().max(10000).trim().min(1),
    mediaUrls: z.array(mediaUrl).max(4).optional(),
}).strict();
router.get("/products/:slug", validate({ params: z.object({ slug: z.string().min(1).max(280) }), query: reviewQuery }), async (req, res) => res.json(await getProductReviews(req.validatedParams.slug, req.validatedQuery)));
router.get("/artisans/:id", validate({ params: byId, query: reviewQuery }), async (req, res) => res.json(await getArtisanReviews(req.validatedParams.id, req.validatedQuery)));
router.post("/", authenticate, (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
}, authorize("BUYER"), reviewLimit, validate({ body: reviewBody }), async (req, res) => res.status(201).json({ data: await createReview({ ...req.validatedBody, userId: req.user.id }) }));
export default router;
