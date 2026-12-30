import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate-request.js";
import { byId, catalogMediaUrl, newPassword, pageArgs, pageQuery, uuid } from "./schemas.js";
import { issueArtisan, pendingArtisans, managedArtisansWithCounts, artisanReviewDetails, reviewArtisan, changeArtisanSuspension, getAnalyticsDashboard, exportAnalyticsReport } from "../services/admin.service.js";
import {
    changeBatchVisibility,
    changeBuyerStatus,
    changeProductVisibility,
    createAdminCategory,
    deleteAdminCategory,
    getAdminAuditLogs,
    getAdminBatches,
    getAdminBuyers,
    getAdminCategories,
    getAdminProducts,
    updateAdminCategory,
} from "../services/admin-ops.service.js";
import { slugError, validVietnamLatitude, validVietnamLongitude, vietnamLatitudeError, vietnamLongitudeError } from "../../../frontend/src/data/input-values.js";
const router = Router();
router.use(authenticate, authorize("ADMIN"));
const analyticsDays = z.coerce.number().int().refine(v => [7, 30, 90, 365].includes(v), "Khoảng thời gian chỉ nhận 7, 30, 90 hoặc 365 ngày.").default(30);
router.get("/analytics", validate({ query: z.object({ days: analyticsDays }).strict() }), async (req, res) => {
    const data = await getAnalyticsDashboard(req.validatedQuery);
    res.set("Cache-Control", "private, no-store").json({ data });
});
router.get("/analytics/export", validate({ query: z.object({ days: analyticsDays, format: z.enum(["csv", "json"]).default("csv") }).strict() }), async (req, res) => {
    const { contentType, filename, body } = await exportAnalyticsReport(req.validatedQuery);
    res.set({
        "Cache-Control": "private, no-store",
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
    }).send(body);
});
router.get("/artisans/pending", validate({ query: pageQuery }), async (req, res) => res.json({ data: await pendingArtisans(pageArgs(req.validatedQuery)) }));
router.get("/artisans", validate({ query: pageQuery.extend({
    status: z.enum(["ALL", "PENDING", "APPROVED", "SUSPENDED", "REJECTED", "IDENTITY_REVIEW"]).default("PENDING"),
    q: z.string().max(100).refine((value) => value.trim().length > 0, "Từ khóa tìm kiếm không hợp lệ.").optional(),
}) }), async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await managedArtisansWithCounts({ ...req.validatedQuery, q: req.validatedQuery.q?.trim() }));
});
router.get("/artisans/:id", validate({ params: byId }), async (req, res) => {
    const data = await artisanReviewDetails(req.validatedParams.id);
    res.set("Cache-Control", "private, no-store").json({ data });
});
const optionalUsername = z.string().trim().pipe(z.union([z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/), z.literal("")])).nullable().optional();
const newArtisan = z.object({
    email: z.string().trim().email().max(255),
    username: optionalUsername,
    password: newPassword,
    fullName: z.string().trim().min(1).max(120),
    workshopName: z.string().trim().min(1).max(200),
    address: z.string().trim().min(1).max(255),
    latitude: z.number().refine(validVietnamLatitude, vietnamLatitudeError),
    longitude: z.number().refine(validVietnamLongitude, vietnamLongitudeError),
}).strict();
router.post("/artisans", validate({ body: newArtisan }), async (req, res) => res.status(201).json({ data: await issueArtisan(req.user.id, req.validatedBody) }));
const reviewVersion = z.number().int().nonnegative().max(2147483647);
const approvalNote = z.string().trim().min(5).max(500);
const decision = z.discriminatedUnion("status", [
    z.object({ status: z.literal("APPROVED"), expectedVersion: reviewVersion, basis: approvalNote, exceptionReason: approvalNote.optional() }).strict(),
    z.object({ status: z.literal("REJECTED"), expectedVersion: reviewVersion, reason: z.string().trim().min(1).max(2000) }).strict(),
]);
router.patch("/artisans/:id/verification", validate({ params: byId, body: decision }), async (req, res) => { await reviewArtisan(req.user.id, req.validatedParams.id, req.validatedBody); res.status(204).end(); });
const optionalReason = z.string().trim().max(500, "Lý do tối đa 500 ký tự.").optional();
router.patch("/artisans/:id/suspension", validate({ params: byId, body: z.object({ isSuspended: z.boolean(), expectedVersion: reviewVersion.optional(), reason: optionalReason }).strict() }), async (req, res) => {
    await changeArtisanSuspension(req.user.id, req.validatedParams.id, req.validatedBody.isSuspended, req.validatedBody.expectedVersion, req.validatedBody.reason);
    res.status(204).end();
});

const optionalFilterText = z.string().trim().min(1, "Giá trị lọc không hợp lệ.").max(100, "Giá trị lọc tối đa 100 ký tự.").optional();
const optionalSearchText = z.string().max(100, "Từ khóa tìm kiếm tối đa 100 ký tự.").refine((value) => value.trim().length > 0, "Từ khóa tìm kiếm không hợp lệ.").optional();
const categorySlug = z.string().trim().min(1, "Vui lòng nhập mã đường dẫn danh mục.").max(120, "Mã đường dẫn danh mục tối đa 120 ký tự.").regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, slugError);
const optionalThumbnail = z.union([catalogMediaUrl, z.literal("")]).nullable().optional();

router.get("/audit-logs", validate({
    query: pageQuery.extend({
        action: optionalFilterText,
        targetTable: optionalFilterText,
        userId: uuid.optional(),
    }).strict(),
}), async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await getAdminAuditLogs(req.validatedQuery));
});

router.get("/buyers", validate({
    query: pageQuery.extend({
        q: optionalSearchText,
        status: z.enum(["ALL", "ACTIVE", "LOCKED"]).default("ALL"),
    }).strict(),
}), async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await getAdminBuyers(req.validatedQuery));
});

router.patch("/buyers/:id/status", validate({
    params: byId,
    body: z.object({
        isActive: z.boolean({ error: "Trạng thái tài khoản phải là giá trị đúng/sai." }),
        reason: optionalReason,
    }).strict(),
}), async (req, res) => {
    const data = await changeBuyerStatus(req.user.id, req.validatedParams.id, req.validatedBody);
    res.set("Cache-Control", "private, no-store").json({ data });
});

router.get("/products", validate({
    query: pageQuery.extend({
        q: optionalSearchText,
        status: z.enum(["ALL", "PUBLISHED", "HIDDEN"]).default("ALL"),
    }).strict(),
}), async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await getAdminProducts(req.validatedQuery));
});

router.patch("/products/:id/visibility", validate({
    params: byId,
    body: z.object({
        isPublished: z.boolean({ error: "Trạng thái hiển thị phải là giá trị đúng/sai." }),
        reason: optionalReason,
    }).strict(),
}), async (req, res) => {
    const data = await changeProductVisibility(req.user.id, req.validatedParams.id, req.validatedBody);
    res.set("Cache-Control", "private, no-store").json({ data });
});

const categoryCreateBody = z.object({
    name: z.string().trim().min(1, "Vui lòng nhập tên danh mục.").max(100, "Tên danh mục tối đa 100 ký tự."),
    slug: categorySlug,
    description: z.string().trim().max(2000, "Mô tả danh mục tối đa 2.000 ký tự.").nullable().optional(),
    thumbnailUrl: optionalThumbnail,
}).strict();

const categoryUpdateBody = z.object({
    name: z.string().trim().min(1, "Tên danh mục không được để trống.").max(100, "Tên danh mục tối đa 100 ký tự.").optional(),
    slug: categorySlug.optional(),
    description: z.string().trim().max(2000, "Mô tả danh mục tối đa 2.000 ký tự.").nullable().optional(),
    thumbnailUrl: optionalThumbnail,
}).strict().refine((value) => Object.keys(value).length > 0, "Vui lòng cung cấp ít nhất một thông tin cần cập nhật.");

router.get("/categories", validate({ query: pageQuery }), async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await getAdminCategories(req.validatedQuery));
});

router.post("/categories", validate({ body: categoryCreateBody }), async (req, res) => {
    const data = await createAdminCategory(req.user.id, req.validatedBody);
    res.set("Cache-Control", "private, no-store").status(201).json({ data });
});

router.patch("/categories/:id", validate({ params: byId, body: categoryUpdateBody }), async (req, res) => {
    const data = await updateAdminCategory(req.user.id, req.validatedParams.id, req.validatedBody);
    res.set("Cache-Control", "private, no-store").json({ data });
});

router.delete("/categories/:id", validate({ params: byId }), async (req, res) => {
    await deleteAdminCategory(req.user.id, req.validatedParams.id);
    res.set("Cache-Control", "private, no-store").status(204).end();
});

router.get("/batches", validate({
    query: pageQuery.extend({
        q: optionalSearchText,
        status: z.enum(["ALL", "IN_PROGRESS", "COMPLETED", "HIDDEN", "CANCELLED"]).default("ALL"),
    }).strict(),
}), async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await getAdminBatches(req.validatedQuery));
});

router.patch("/batches/:id/visibility", validate({
    params: byId,
    body: z.object({
        isHidden: z.boolean({ error: "Trạng thái ẩn/hiện phải là giá trị đúng/sai." }),
        reason: optionalReason,
    }).strict().refine(
        value => !value.isHidden || (typeof value.reason === "string" && value.reason.trim().length >= 5),
        { path: ["reason"], message: "Nhập lý do ẩn nội dung vi phạm (tối thiểu 5 ký tự)." },
    ),
}), async (req, res) => {
    const data = await changeBatchVisibility(req.user.id, req.validatedParams.id, req.validatedBody);
    res.set("Cache-Control", "private, no-store").json({ data });
});

export default router;
