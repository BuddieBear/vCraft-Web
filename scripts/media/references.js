import { readFile } from "node:fs/promises";
import { batchImageParts, imageFilename } from "../../frontend/src/data/batch-media.js";
import { hashBytes, regularFile, safeRelative } from "./files.js";

// Prisma delegate names and the fields required in an offline export.
export const referenceFields = Object.freeze({
    user: { avatarUrl: "url" },
    artisanProfile: { coverImageUrl: "url", galleryImages: "array" },
    artisanCertificate: { certificateImageUrl: "url" },
    category: { thumbnailUrl: "url" },
    product: { mediaUrls: "array" },
    productBatch: { qrCodeUrl: "url" },
    batchLog: { evidenceImageUrls: "array" },
    privateLegacyImage: { filename: "filename" },
    quotationRequest: { attachmentUrls: "array" },
    bid: { sampleImages: "array" },
    review: { mediaUrls: "array" },
    notification: { linkUrl: "url" },
    communityNews: { thumbnailUrl: "url", content: "embedded" },
});

const wholesalePrefix = "/api/media/wholesale/";
const localPrefix = /^(?:\/+)?(?:uploads|api\/media)(?=\/|$)/i;
const namedEntities = { amp: "&", apos: "'", colon: ":", gt: ">", lt: "<", quot: '"', sol: "/" };

function decodeEntities(text) {
    return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
        const name = entity.toLowerCase();
        if (!name.startsWith("#")) return Object.hasOwn(namedEntities, name) ? namedEntities[name] : match;
        const hex = name.startsWith("#x");
        const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
        return code <= 0x10ffff ? String.fromCodePoint(code) : match;
    });
}

function embeddedUrls(content) {
    return decodeEntities(content).match(/(?:https?:\/\/|\/\/|\/|(?:uploads|api\/media)\/)[^\s"'<>()[\]{},]*/gi) ?? [];
}

function urlPaths(value) {
    const url = value.trim();
    if (/^[a-z][\w+.-]*:/i.test(url) && !/^https?:\/\//i.test(url)) return [];
    const rawPath = url.replace(/^(?:https?:)?\/\/[^/\\?#]+/i, "").split(/[?#]/, 1)[0];
    let path;
    try {
        path = decodeURIComponent(new URL(url, "https://inventory.invalid/").pathname);
    } catch {
        return localPrefix.test(rawPath) ? null : [];
    }
    if (!localPrefix.test(path)) return localPrefix.test(rawPath) ? null : [];
    const lower = path.toLowerCase();
    if (lower.startsWith("/uploads/")) {
        const filename = path.slice("/uploads/".length);
        try {
            safeRelative(filename);
            const normalized = filename.toLowerCase();
            if (imageFilename.test(normalized)) return [normalized];
            if (normalized.startsWith("thumbs/") && imageFilename.test(normalized.slice(7))) return [normalized];
            return [filename];
        } catch {
            return null;
        }
    }
    const batch = batchImageParts(lower);
    if (batch) return [batch.legacy ? batch.filename : `private-batches/${batch.batchId}/${batch.filename}`];
    if (lower.startsWith(wholesalePrefix)) {
        const suffix = lower.slice(wholesalePrefix.length);
        if (suffix.startsWith("legacy/") && imageFilename.test(suffix.slice(7))) return [suffix.slice(7)];
        if (imageFilename.test(suffix)) {
            const image = `private-wholesale/${suffix}`;
            return [image, image + ".owner"];
        }
    }
    return null;
}

function rowValues(row, field, kind, model) {
    const value = row[field];
    const valid = kind === "array"
        ? Array.isArray(value) && value.every(item => typeof item === "string")
        : typeof value === "string" || (kind === "url" && value === null);
    if (!valid) throw new Error(`Invalid or missing reference field ${model}.${field}.`);
    if (value === null) return [];
    if (kind === "embedded") return embeddedUrls(value);
    return kind === "array" ? value : [value];
}

export async function readReferences(path) {
    await regularFile(path);
    const bytes = await readFile(path);
    const snapshot = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
    if (snapshot?.version !== 1 || !Number.isFinite(Date.parse(snapshot.capturedAt)) || !snapshot.records) {
        throw new Error("Expected a version 1 reference snapshot with capturedAt and records.");
    }
    const byPath = new Map();
    const unresolved = new Map();
    for (const [model, fields] of Object.entries(referenceFields)) {
        const rows = snapshot.records[model];
        if (!Array.isArray(rows)) throw new Error(`Reference snapshot is missing array ${model}.`);
        const ids = new Set();
        for (const row of rows) {
            const id = model === "privateLegacyImage" ? row?.filename : row?.id;
            if (typeof id !== "string" || !id || ids.has(id)) {
                throw new Error(`Invalid or duplicate row key in ${model}.`);
            }
            ids.add(id);
            for (const [field, kind] of Object.entries(fields)) {
                const source = { model, id, field };
                for (const value of rowValues(row, field, kind, model)) {
                    const paths = kind === "filename"
                        ? (imageFilename.test(value) ? [value] : null)
                        : urlPaths(value);
                    if (!paths) unresolved.set(JSON.stringify(source), source);
                    for (const file of paths ?? []) {
                        if (!byPath.has(file)) byPath.set(file, new Map());
                        byPath.get(file).set(JSON.stringify(source), source);
                    }
                }
            }
        }
    }
    return {
        capturedAt: snapshot.capturedAt,
        sha256: hashBytes(bytes),
        bytes,
        byPath: new Map([...byPath].map(([file, sources]) => [file, [...sources.values()]])),
        unresolved: [...unresolved.values()],
    };
}
