import { access, readFile } from "node:fs/promises";
import { ApiError } from "../middlewares/api-error.js";
import { wholesaleImageParts } from "../../../frontend/src/data/wholesale-media.js";
import { publicMediaUrl } from "../../../frontend/src/data/media-url.js";
import { join, resolve } from "node:path";

export const uploadDirectory = resolve(process.env.UPLOAD_DIR || "storage/uploads");
export const publicThumbDirectory = join(uploadDirectory, "thumbs");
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
    // Older clients allowed up to 20. Permit keeping or removing those entries only.
    if (urls.length > 4) {
        let index = 0;
        for (const previous of retained) if (previous === urls[index]) index++;
        if (index === urls.length) return;
        throw new ApiError(400, "INVALID_ATTACHMENT", "Chỉ thêm ảnh khi tổng số ảnh không vượt quá 4.");
    }
    for (const url of urls) {
        const parts = wholesaleImageParts(url);
        if (parts && !parts.legacy && await ownsWholesaleImage(userId, parts.filename)) continue;
        if (parts?.legacy && retained.includes(url)) continue;
        if (publicMediaUrl(url)) {
            if (retained.includes(url)) continue;
            if (/^https?:/i.test(url)) {
                const { hostname, pathname, origin } = new URL(url);
                const local = ["localhost", "127.0.0.1", "[::1]"].includes(hostname) ||
                    (URL.canParse(process.env.PUBLIC_APP_URL) && origin === new URL(process.env.PUBLIC_APP_URL).origin);
                if (!local || !/^\/(uploads|api\/media)\//i.test(pathname)) continue;
            }
        }
        throw new ApiError(400, "INVALID_ATTACHMENT", "Ảnh không thuộc tài khoản hoặc không còn tồn tại. Hãy tải lại ảnh.");
    }
}
/** @param {string} batchId @returns {string} Thư mục riêng theo lô, dùng sau khi kiểm tra quyền. */
export const privateBatchDirectory = batchId => join(uploadDirectory, "private-batches", batchId);

export async function privateImageExists(batchId, filename) {
    return fileExists(join(privateBatchDirectory(batchId), filename));
}

/** Ảnh nhật ký cũ (`/uploads/…`) nằm ngay trong thư mục tải lên. */
export const legacyImageExists = filename => fileExists(join(uploadDirectory, filename));

async function fileExists(path) {
    try {
        await access(path);
        return true;
    } catch (error) {
        if (error.code === "ENOENT") return false;
        throw error;
    }
}
