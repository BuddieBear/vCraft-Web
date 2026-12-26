import { Router } from "express";
import { reviewLimit } from "../middlewares/rate-limit.js";
import { z } from "zod";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate-request.js";
import { uuid, mediaUrl, byId, pageQuery } from "./schemas.js";
import { createReview, updateReview, deleteReview, getProductReviews, getArtisanReviews, getMyArtisanReviews } from "../services/reviews.service.js";
const router = Router();
const privateNoStore = (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
};
const reviewQuery = pageQuery.extend({ rating: z.string().regex(/^[1-5]$/).transform(Number).optional() });
const reviewBody = z.object({
    targetType: z.enum(["PRODUCT", "ARTISAN"]), productId: uuid.nullable().optional(), artisanId: uuid,
    retailOrderId: uuid.nullable().optional(), quotationRequestId: uuid.nullable().optional(),
    rating: z.number().int().min(1).max(5), comment: z.string().max(10000).trim().min(1),
    mediaUrls: z.array(mediaUrl).max(4).optional(),
}).strict();
const updateReviewBody = z.object({
    rating: z.number().int().min(1).max(5).optional(),
    comment: z.string().max(10000).trim().min(1).optional(),
    mediaUrls: z.array(mediaUrl).max(4).optional(),
}).strict().refine(
    (body) => body.rating !== undefined || body.comment !== undefined || body.mediaUrls !== undefined,
    { message: "Cung cấp ít nhất một trường cần cập nhật." },
);
const deleteReasonField = z.string().trim().max(500).optional();
const deleteReviewBody = z.object({ reason: deleteReasonField }).strict().optional();
const deleteReviewQuery = z.object({ reason: deleteReasonField }).strict();
router.get("/mine", authenticate, privateNoStore, authorize("ARTISAN"), validate({ query: reviewQuery }), async (req, res) => res.json(await getMyArtisanReviews(req.user.id, req.validatedQuery)));
router.get("/products/:slug", validate({ params: z.object({ slug: z.string().min(1).max(280) }), query: reviewQuery }), async (req, res) => res.json(await getProductReviews(req.validatedParams.slug, req.validatedQuery)));
router.get("/artisans/:id", validate({ params: byId, query: reviewQuery }), async (req, res) => res.json(await getArtisanReviews(req.validatedParams.id, req.validatedQuery)));
router.post("/", authenticate, privateNoStore, authorize("BUYER"), reviewLimit, validate({ body: reviewBody }), async (req, res) => res.status(201).json({ data: await createReview({ ...req.validatedBody, userId: req.user.id }) }));
router.patch("/:id", authenticate, privateNoStore, authorize("BUYER"), reviewLimit, validate({ params: byId, body: updateReviewBody }), async (req, res) => res.json({ data: await updateReview({ id: req.validatedParams.id, userId: req.user.id, ...req.validatedBody }) }));
router.delete("/:id", authenticate, privateNoStore, authorize("BUYER", "ADMIN"), reviewLimit, validate({ params: byId, body: deleteReviewBody, query: deleteReviewQuery }), async (req, res) => {
    const reason = req.validatedBody?.reason || req.validatedQuery?.reason || null;
    await deleteReview({ id: req.validatedParams.id, userId: req.user.id, role: req.user.role, reason });
    res.status(204).end();
});
export default router;
