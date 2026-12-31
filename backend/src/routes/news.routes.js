import { Router } from "express";
import { z } from "zod";
import { validate } from "../middlewares/validate-request.js";
import { ApiError } from "../middlewares/api-error.js";
import { byId, catalogMediaUrl, listPage, pageQuery } from "./schemas.js";
import { getNews, listPublishedNews, getAdminNews, publishNews, editNews, removeNews } from "../services/news.service.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
const router = Router();
const admin = [authenticate, (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
}, authorize("ADMIN")];
const category = z.enum(["PRICE_ANNOUNCEMENT", "POWER_OUTAGE", "POLICY_SUPPORT", "FESTIVAL_EVENT"]);
const searchQuery = pageQuery.extend({
    category: category.optional(),
    q: z.string().max(100).refine(value => value.trim().length > 0 && !value.includes("\0"), "Từ khóa tìm kiếm không hợp lệ.").transform(value => value.trim()).optional(),
});
const adminQuery = searchQuery.extend({ status: z.enum(["ALL", "PUBLISHED", "DRAFT", "SCHEDULED"]).default("ALL") });
const publishedAt = z.string().datetime({ offset: true }).transform((v) => new Date(v)).nullable().optional();
const newsVersion = z.number().int().nonnegative().max(2147483647);
const newsBody = z.object({ title: z.string().trim().min(1).max(255), slug: z.string().min(1).max(280).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), category, content: z.string().trim().min(1).max(50000), thumbnailUrl: catalogMediaUrl.nullable().optional(), isPinned: z.boolean().optional(), publishedAt }).strict();
const newsPutBody = newsBody.extend({ expectedVersion: newsVersion });
export const newsPatchBody = newsBody
    .partial()
    .extend({ expectedVersion: newsVersion })
    .strict()
    .refine(value => Object.keys(value).length > 1, "Vui lòng cung cấp ít nhất một thông tin cần cập nhật.");
router.get("/admin/list", ...admin, validate({ query: adminQuery }), async (req, res) => {
    const { category, q, status } = req.validatedQuery;
    res.json(await listPage(req.validatedQuery, options => getAdminNews({ ...options, category, q, status })));
});
router.post("/", ...admin, validate({ body: newsBody }), async (req, res) => res.status(201).json({ data: await publishNews(req.user.id, req.validatedBody) }));
router.put("/:id", ...admin, validate({ params: byId, body: newsPutBody }), async (req, res) => res.json({ data: await editNews(req.user.id, req.validatedParams.id, req.validatedBody) }));
router.patch("/:id", ...admin, validate({ params: byId, body: newsPatchBody }), async (req, res) => res.json({ data: await editNews(req.user.id, req.validatedParams.id, req.validatedBody) }));
router.delete("/:id", ...admin, validate({ params: byId, body: z.object({ expectedVersion: newsVersion }).strict() }), async (req, res) => { await removeNews(req.user.id, req.validatedParams.id, req.validatedBody.expectedVersion); res.status(204).end(); });
router.get("/", validate({ query: searchQuery }), async (req, res) => {
    const { category, q } = req.validatedQuery;
    res.json(await listPage(req.validatedQuery, options => listPublishedNews({ ...options, category, q })));
});
router.get("/:slug", validate({ params: z.object({ slug: z.string().min(1).max(280) }) }), async (req, res) => { const article = await getNews(req.validatedParams.slug); if (!article) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy tin tức."); res.json({ data: article }); });
export default router;
