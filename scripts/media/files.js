import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, lstat, mkdir, readdir, utimes } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export function safeRelative(path) {
    if (typeof path !== "string" || path.split("/").some(part =>
        !part || /[\\:*?"<>|\x00-\x1f]/u.test(part) || /[. ]$/.test(part)
        || /^(con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(part))) {
        throw new Error("Unsafe relative media path.");
    }
    return path;
}

export async function entry(path) {
    try {
        return await lstat(path);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return null;
    }
}

export async function directory(path, { create = false, allowMissing = false } = {}) {
    const parent = dirname(path);
    if (parent !== path) await directory(parent, { create, allowMissing });
    let info = await entry(path);
    if (!info && create) {
        await mkdir(path, { mode: 0o700 });
        info = await lstat(path);
    }
    if (!info && allowMissing) return;
    if (info?.isSymbolicLink()) throw new Error(`Directory symlink excluded: ${path}`);
    if (!info?.isDirectory()) throw new Error(`Expected directory: ${path}`);
}

export async function regularFile(path, { allowMissing = false } = {}) {
    await directory(dirname(path), { allowMissing });
    const info = await entry(path);
    if (!info && allowMissing) return null;
    if (info?.isSymbolicLink()) throw new Error(`File symlink excluded: ${path}`);
    if (!info?.isFile()) throw new Error(`Expected regular file: ${path}`);
    return info;
}

export function disjoint(first, second) {
    const within = (root, path) => {
        const child = relative(root, path);
        return !isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`);
    };
    if (within(first, second) || within(second, first)) {
        throw new Error(`Paths overlap; use a location outside the other path: ${first}, ${second}`);
    }
}

export async function scan(root) {
    await directory(root);
    const files = [];
    const skipped = [];
    async function visit(prefix) {
        const folder = join(root, prefix);
        for (const name of (await readdir(folder)).sort()) {
            const path = prefix ? `${prefix}/${name}` : name;
            const stat = await lstat(join(root, path));
            if (stat.isSymbolicLink()) {
                skipped.push({ path, reason: "symlink" });
                continue;
            }
            try {
                safeRelative(path);
            } catch {
                skipped.push({ path, reason: "unsafe-path" });
                continue;
            }
            if (stat.isDirectory()) await visit(path);
            else if (stat.isFile()) files.push({ path, size: stat.size, mtimeMs: stat.mtimeMs, links: stat.nlink });
            else skipped.push({ path, reason: "special-entry" });
        }
    }
    await visit("");
    return { files, skipped };
}

export function hashBytes(bytes) {
    return createHash("sha256").update(bytes).digest("hex");
}

export async function fingerprint(path) {
    const { size } = await regularFile(path);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return { size, sha256: hash.digest("hex") };
}

export function sameContent(actual, expected) {
    return actual.size === expected.size && actual.sha256 === expected.sha256;
}

export async function copyVerified(source, target, expected, mtimeMs) {
    await regularFile(source);
    await directory(dirname(target), { create: true });
    await copyFile(source, target, constants.COPYFILE_EXCL);
    if (!sameContent(await fingerprint(target), expected)) throw new Error(`Copy verification failed: ${target}`);
    if (mtimeMs !== undefined) await utimes(target, new Date(), new Date(mtimeMs));
}

export function sourcePath(root, path) {
    return resolve(root, safeRelative(path));
}
