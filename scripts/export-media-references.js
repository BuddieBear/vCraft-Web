import { writeFile } from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { prisma } from "../backend/src/database/prisma.js";
import { uploadDirectory } from "../backend/src/config/media-storage.js";
import { referenceFields } from "./media/references.js";

const destination = process.argv[2];
if (!destination) throw new Error("Provide a new JSON file outside UPLOAD_DIR.");
const path = relative(uploadDirectory, resolve(destination));
if (!isAbsolute(path) && !/^\.\.[\\/]/.test(path)) throw new Error("Keep snapshots outside UPLOAD_DIR.");
try {
    const snapshot = await prisma.$transaction(async tx => {
        const records = {};
        const capturedAt = new Date().toISOString();
        for (const [model, fields] of Object.entries(referenceFields)) {
            const key = model === "privateLegacyImage" ? "filename" : "id";
            const select = Object.fromEntries([key, ...Object.keys(fields)].map(field => [field, true]));
            records[model] = await tx[model].findMany({ select, orderBy: { [key]: "asc" } });
        }
        return { version: 1, capturedAt, records };
    }, { isolationLevel: "RepeatableRead", timeout: 60000 });
    await writeFile(destination, JSON.stringify(snapshot), { flag: "wx", mode: 0o600 });
} finally {
    await prisma.$disconnect();
}
