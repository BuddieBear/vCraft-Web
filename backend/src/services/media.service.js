import { mkdir, writeFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import sharp from "sharp";
import { ApiError } from "../middlewares/api-error.js";
import { batchImagePath } from "../../../frontend/src/data/batch-media.js";
import { privateBatchDirectory, privateImageExists, privateWholesaleDirectory, uploadDirectory } from "../config/media-storage.js";
import { wholesaleImagePath } from "../../../frontend/src/data/wholesale-media.js";

export { privateBatchDirectory, privateImageExists, uploadDirectory };

export async function saveImages(files, batchId, wholesaleOwner) {
    if (!files?.length) {
        throw new ApiError(400, "INVALID_IMAGE", "Vui lòng chọn ảnh.");
    }
    const directory = wholesaleOwner ? privateWholesaleDirectory : batchId ? privateBatchDirectory(batchId) : uploadDirectory;
    await mkdir(directory, { recursive: true });
    const created = [];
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
                output = await image.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
            } catch {
                throw new ApiError(400, "INVALID_IMAGE", "Ảnh không hợp lệ hoặc không đúng định dạng JPEG, PNG, WebP.");
            }
            const filename = `${randomUUID()}.webp`;
            await writeFile(join(directory, filename), output, { flag: "wx" });
            created.push(filename);
            if (wholesaleOwner) {
                await writeFile(join(directory, filename + ".owner"), wholesaleOwner, { flag: "wx", mode: 0o600 });
                sidecars.push(filename + ".owner");
            }
        }
        if (wholesaleOwner) return created.map(wholesaleImagePath);
        return created.map(filename => batchId ? batchImagePath(batchId, filename) : `/uploads/${filename}`);
    } catch (error) {
        await Promise.allSettled([...created, ...sidecars].map(filename => unlink(join(directory, filename))));
        throw error;
    }
}
