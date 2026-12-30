import { access, mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import sharp from "sharp";
import { ApiError } from "../middlewares/api-error.js";
import { batchImagePath, imageFilename } from "../../../frontend/src/data/batch-media.js";
import { privateBatchDirectory, privateImageExists, privateWholesaleDirectory, publicThumbDirectory, uploadDirectory } from "../config/media-storage.js";
import { wholesaleImagePath } from "../../../frontend/src/data/wholesale-media.js";

export { privateBatchDirectory, privateImageExists, publicThumbDirectory, uploadDirectory };

export const FULL_IMAGE_MAX = 1600;
export const FULL_IMAGE_QUALITY = 82;
export const THUMBNAIL_MAX = 480;
export const THUMBNAIL_QUALITY = 76;

const inFlightThumbs = new Map();

export async function createThumbnailBuffer(input) {
    return sharp(input, { limitInputPixels: 25000000, failOn: "error" })
        .resize({ width: THUMBNAIL_MAX, height: THUMBNAIL_MAX, fit: "inside", withoutEnlargement: true })
        .webp({ quality: THUMBNAIL_QUALITY })
        .toBuffer();
}

export async function ensurePublicThumbnail(filename, options = {}) {
    if (!imageFilename.test(filename)) return null;
    const baseUploadDir = options.uploadDir || uploadDirectory;
    const sourcePath = join(baseUploadDir, filename);
    const thumbDir = join(baseUploadDir, "thumbs");
    const thumbPath = join(thumbDir, filename);

    // A thumbnail is served only while its public source exists, including one made earlier.
    try {
        await access(sourcePath);
    } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
    }

    try {
        await access(thumbPath);
        return thumbPath;
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }

    if (inFlightThumbs.has(thumbPath)) return inFlightThumbs.get(thumbPath);

    const task = (async () => {
        const sourceBuffer = await readFile(sourcePath);
        const buffer = await createThumbnailBuffer(sourceBuffer);
        await mkdir(thumbDir, { recursive: true });
        // Rename into place so another request never reads (and caches as immutable) a half-written file.
        const temporary = `${thumbPath}.${randomUUID()}.tmp`;
        try {
            await writeFile(temporary, buffer);
            await rename(temporary, thumbPath);
        } finally {
            await unlink(temporary).catch(() => {});
        }
        return thumbPath;
    })().finally(() => {
        inFlightThumbs.delete(thumbPath);
    });

    inFlightThumbs.set(thumbPath, task);
    return task;
}

export async function saveImages(files, batchId, wholesaleOwner, options = {}) {
    if (!files?.length) {
        throw new ApiError(400, "INVALID_IMAGE", "Vui lòng chọn ảnh.");
    }
    const baseUploadDir = options.uploadDir || uploadDirectory;
    const thumbDirectory = join(baseUploadDir, "thumbs");
    const isPublic = !batchId && !wholesaleOwner;
    const directory = wholesaleOwner
        ? join(baseUploadDir, "private-wholesale")
        : batchId
            ? join(baseUploadDir, "private-batches", batchId)
            : baseUploadDir;
    await mkdir(directory, { recursive: true });
    if (isPublic) await mkdir(thumbDirectory, { recursive: true });
    const created = [];
    const createdThumbs = [];
    const sidecars = [];
    try {
        for (const file of files) {
            if (!file.size || !file.buffer?.length) throw new ApiError(400, "EMPTY_FILE", "Tệp ảnh rỗng (0 byte). Vui lòng chọn ảnh hợp lệ.");
            let output;
            try {
                const image = sharp(file.buffer, { limitInputPixels: 25000000, failOn: "error", animated: false });
                const metadata = await image.metadata();
                const supported = ["jpeg", "png", "webp"].includes(metadata.format);
                if (!supported || (metadata.pages ?? 1) !== 1) {
                    throw new Error("Unsupported image");
                }
                output = await image
                    .rotate()
                    .resize({ width: FULL_IMAGE_MAX, height: FULL_IMAGE_MAX, fit: "inside", withoutEnlargement: true })
                    .webp({ quality: FULL_IMAGE_QUALITY })
                    .toBuffer();
            } catch {
                throw new ApiError(400, "INVALID_IMAGE", "Ảnh không hợp lệ hoặc không đúng định dạng JPEG, PNG, WebP.");
            }
            const filename = `${randomUUID()}.webp`;
            await writeFile(join(directory, filename), output, { flag: "wx" });
            created.push(filename);
            if (isPublic) {
                const thumb = await createThumbnailBuffer(output);
                await writeFile(join(thumbDirectory, filename), thumb, { flag: "wx" });
                createdThumbs.push(filename);
            }
            if (wholesaleOwner) {
                await writeFile(join(directory, filename + ".owner"), wholesaleOwner, { flag: "wx", mode: 0o600 });
                sidecars.push(filename + ".owner");
            }
        }
        if (wholesaleOwner) return created.map(wholesaleImagePath);
        return created.map(filename => batchId ? batchImagePath(batchId, filename) : `/uploads/${filename}`);
    } catch (error) {
        await Promise.allSettled([
            ...[...created, ...sidecars].map(filename => unlink(join(directory, filename))),
            ...createdThumbs.map(filename => unlink(join(thumbDirectory, filename))),
        ]);
        throw error;
    }
}
