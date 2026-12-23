import { access, readFile } from "node:fs/promises";
import { ApiError } from "../middlewares/api-error.js";
import { wholesaleImageParts } from "../../../frontend/src/data/wholesale-media.js";
import { publicMediaUrl } from "../../../frontend/src/data/media-url.js";
import { join, resolve } from "node:path";

export const uploadDirectory = resolve(process.env.UPLOAD_DIR || "storage/uploads");
export const privateWholesaleDirectory = join(uploadDirectory, "private-wholesale");

export async function ownsWholesaleImage(userId, filename) {
    const path = join(privateWholesaleDirectory, filename);
    try {
        if (await readFile(path + ".owner", "utf8") !== userId) return false;
        await access(path);
        return true;
    } catch (error) {
        if (error.code === "ENOENT") return false;
        throw error;
    }
}

export async function checkWholesaleImages(userId, urls = [], retained = []) {
    for (const url of urls) {
        const parts = wholesaleImageParts(url);
        if (parts && !parts.legacy && await ownsWholesaleImage(userId, parts.filename)) continue;
        if (parts?.legacy && retained.includes(url)) continue;
        if (publicMediaUrl(url)) {
            if (retained.includes(url)) continue;
            if (/^https?:/i.test(url) && !/^\/(uploads|api\/media)\//i.test(new URL(url).pathname)) continue;
        }
        throw new ApiError(400, "INVALID_ATTACHMENT", "Ảnh không thuộc tài khoản hoặc không còn tồn tại. Hãy tải lại ảnh.");
    }
}
/** @param {string} batchId @returns {string} Thư mục riêng theo lô, dùng sau khi kiểm tra quyền. */
export const privateBatchDirectory = batchId => join(uploadDirectory, "private-batches", batchId);

export async function privateImageExists(batchId, filename) {
    try {
        await access(join(privateBatchDirectory(batchId), filename));
        return true;
    } catch (error) {
        if (error.code === "ENOENT") return false;
        throw error;
    }
}
