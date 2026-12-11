import { access } from "node:fs/promises";
import { join, resolve } from "node:path";

export const uploadDirectory = resolve(process.env.UPLOAD_DIR || "storage/uploads");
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
