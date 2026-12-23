import { Router } from "express";
import { uploadLimit } from "../middlewares/rate-limit.js";
import multer from "multer";
import { z } from "zod";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { privateBatchDirectory, saveImages, uploadDirectory } from "../services/media.service.js";
import { ApiError } from "../middlewares/api-error.js";
import { canUploadEvidence, isPublishedEvidence } from "../services/traceability.service.js";
import { validate } from "../middlewares/validate-request.js";
import { uuid } from "./schemas.js";
import { imageFilename } from "../../../frontend/src/data/batch-media.js";
import { privateWholesaleDirectory } from "../config/media-storage.js";
import { canViewAttachment } from "../services/wholesale.service.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { files: 4, fileSize: 5 * 1024 * 1024, fields: 0, parts: 4 } });
const receiveImages = upload.array("images", 4);
const missing = () => new ApiError(404, "NOT_FOUND", "Không tìm thấy ảnh.");
const uploadTarget = z.object({ batchId: uuid.optional(), scope: z.literal("wholesale").optional() })
    .strict().refine(({ batchId, scope }) => !(batchId && scope));
router.post("/images", authenticate, authorize("BUYER", "ARTISAN", "ADMIN"), uploadLimit, validate({ query: uploadTarget }), async (req, _res, next) => {
    const { batchId } = req.validatedQuery;
    if (req.validatedQuery.scope && req.user.role === "ADMIN") throw new ApiError(403, "FORBIDDEN", "Không thể tải ảnh đặt sỉ.");
    if (batchId && (req.user.role !== "ARTISAN" || !await canUploadEvidence(req.user.id, batchId))) throw missing();
    next();
}, (req, res, next) => {
    receiveImages(req, res, (error) => next(error && !(error instanceof multer.MulterError)
        ? new ApiError(400, "INVALID_UPLOAD", "Yêu cầu tải ảnh không hợp lệ.")
        : error));
}, async (req, res) => {
    const { batchId, scope } = req.validatedQuery;
    const urls = await saveImages(req.files, batchId, scope === "wholesale" ? req.user.id : undefined);
    res.status(201).json({ data: { urls } });
});

function serveAttachment(legacy) {
    return async (req, res, next) => {
        const { filename } = req.params;
        res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
        if (!imageFilename.test(filename) || !await canViewAttachment(req.user, filename, legacy)) throw missing();
        res.sendFile(filename, {
            root: legacy ? uploadDirectory : privateWholesaleDirectory,
            cacheControl: false, lastModified: false, acceptRanges: false, dotfiles: "deny",
        }, error => { if (error) next(error.status === 404 ? missing() : error); });
    };
}
router.get("/wholesale/:filename", authenticate, serveAttachment(false));
router.get("/wholesale/legacy/:filename", authenticate, serveAttachment(true));

const imageParams = z.object({ id: uuid, filename: z.string().regex(imageFilename) });
function serveBatchImage(legacy) {
    return async (req, res, next) => {
        const { id, filename } = req.validatedParams;
        res.set("Cache-Control", "private, no-store");
        if (!await isPublishedEvidence(id, filename, legacy)) throw missing();
        res.sendFile(filename, { root: legacy ? uploadDirectory : privateBatchDirectory(id), cacheControl: false, lastModified: false, acceptRanges: false, dotfiles: "deny" }, error => {
            if (error) next(error.status === 404 ? missing() : error);
        });
    };
}
router.get("/batches/:id/legacy/:filename", validate({ params: imageParams }), serveBatchImage(true));
router.get("/batches/:id/:filename", validate({ params: imageParams }), serveBatchImage(false));
export default router;
