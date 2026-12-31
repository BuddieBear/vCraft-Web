import { batchImageParts, imageFilename } from "../../frontend/src/data/batch-media.js";
import { readFile } from "node:fs/promises";
import { scan, sourcePath } from "./files.js";

const dayMs = 24 * 60 * 60 * 1000;

function mediaKind(path) {
    if (imageFilename.test(path)) return "upload";
    if (path.startsWith("thumbs/") && imageFilename.test(path.slice("thumbs/".length))) return "upload-thumb";
    if (path.startsWith("private-batches/")) {
        const parts = batchImageParts(path.replace(/^private-batches\//, "/api/media/batches/"));
        if (parts && !parts.legacy) return "batch";
    }
    if (path.startsWith("private-wholesale/")) {
        const filename = path.slice("private-wholesale/".length);
        if (imageFilename.test(filename)) return "wholesale";
        if (filename.endsWith(".owner") && imageFilename.test(filename.slice(0, -6))) return "wholesale-owner";
    }
    return "unknown";
}

export async function inventory(root, snapshot, days) {
    const capturedAt = Date.parse(snapshot.capturedAt);
    if (capturedAt > Date.now()) throw new Error("Reference snapshot capturedAt is in the future.");
    const cutoff = new Date(capturedAt - days * dayMs);
    const { files, skipped } = await scan(root);
    const found = new Set(files.map(file => file.path));
    const classified = files.map(file => {
        const kind = mediaKind(file.path);
        const parentPath = kind === "upload-thumb" ? file.path.slice("thumbs/".length) : null;
        const references = snapshot.byPath.get(file.path) ?? (parentPath ? snapshot.byPath.get(parentPath) : undefined) ?? [];
        let status;
        if (references.length) status = "referenced";
        else if (kind === "unknown") status = "unknown";
        else if (kind.startsWith("wholesale") || file.links > 1) status = "protected";
        else status = file.mtimeMs < cutoff.getTime() ? "candidate" : "retained";
        return { ...file, kind, status, references };
    });
    const missing = [...snapshot.byPath].filter(([path]) => !found.has(path))
        .map(([path, references]) => ({ path, references })).sort((a, b) => a.path.localeCompare(b.path));
    const incompleteWholesalePairs = [];
    const byPath = new Map(classified.map(file => [file.path, file]));
    for (const file of classified) {
        if (file.kind === "wholesale") {
            const owner = byPath.get(file.path + ".owner");
            if (owner?.size === 36 && [file, owner].every(item =>
                !item.references.length && item.links === 1 && item.mtimeMs < cutoff.getTime())) {
                const userId = await readFile(sourcePath(root, owner.path), "utf8");
                if (/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(userId)) {
                    file.status = owner.status = "candidate";
                }
            }
        }
        if (file.kind === "wholesale" && !found.has(file.path + ".owner")) {
            incompleteWholesalePairs.push({ image: file.path, missing: file.path + ".owner" });
        }
        if (file.kind === "wholesale-owner") {
            const image = file.path.slice(0, -6);
            if (!found.has(image)) incompleteWholesalePairs.push({ image, missing: image });
        }
    }
    return {
        snapshot: { capturedAt: snapshot.capturedAt, sha256: snapshot.sha256 },
        retention: { days, cutoff: cutoff.toISOString() },
        files: classified,
        candidates: classified.filter(file => file.status === "candidate"),
        shared: [...classified, ...missing].filter(file =>
            file.kind !== "upload-thumb"
            && new Set(file.references.map(({ model, id }) => JSON.stringify([model, id]))).size > 1),
        missing,
        skipped,
        unresolved: snapshot.unresolved,
        incompleteWholesalePairs,
    };
}
