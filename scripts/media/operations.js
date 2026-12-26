import { link, mkdir, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { copyVerified, directory, disjoint, entry, fingerprint, regularFile, safeRelative,
    sameContent, sourcePath } from "./files.js";
import { inventory } from "./inventory.js";
import { readReferences } from "./references.js";

const manifestName = "manifest.json";
const referenceName = "references.json";
const payload = root => join(root, "files");
const digestPattern = /^[a-f0-9]{64}$/;

function required(path, flag) {
    if (!path) throw new Error("Specify --" + flag + ".");
    return path;
}

async function withMaintenance(options, operation) {
    if (!options.maintenance) throw new Error("Stop all writers and explicitly confirm --maintenance before applying.");
    const parent = dirname(options.root);
    if (parent === options.root) throw new Error("Use an upload directory below the filesystem root.");
    await directory(parent);
    const lock = join(parent, "." + basename(options.root) + ".media-ops.lock");
    try {
        await mkdir(lock, { mode: 0o700 });
    } catch (error) {
        if (error.code === "EEXIST") throw new Error("Media maintenance lock exists: " + lock);
        throw error;
    }
    try {
        return await operation();
    } finally {
        await rmdir(lock);
    }
}

async function databaseBackup(options) {
    const path = required(options.dbBackup, "db-backup");
    disjoint(options.root, path);
    const result = await fingerprint(path);
    if (!result.size) throw new Error("Database backup file is empty.");
    return result;
}

async function prepareOutput(output) {
    await directory(dirname(output));
    await mkdir(output, { mode: 0o700 });
    await mkdir(payload(output), { mode: 0o700 });
}

async function writeManifest(root, kind, fields) {
    await writeFile(join(root, manifestName), JSON.stringify({ version: 1, kind, ...fields }, null, 2) + "\n",
        { flag: "wx", mode: 0o600 });
}

async function loadManifest(root, kind) {
    const path = join(root, manifestName);
    await regularFile(path);
    const manifest = JSON.parse(await readFile(path, "utf8"));
    if (manifest?.version !== 1 || manifest.kind !== kind || !Array.isArray(manifest.files)
        || !digestPattern.test(manifest.referenceSha256)) {
        throw new Error("Invalid " + kind + " manifest.");
    }
    const seen = new Set();
    for (const file of manifest.files) {
        const normalized = safeRelative(file?.path).normalize("NFC").toLowerCase();
        if (seen.has(normalized) || !Number.isSafeInteger(file.size) || file.size < 0
            || !digestPattern.test(file.sha256) || !Number.isFinite(new Date(file.mtimeMs).getTime())
            || typeof file.mtimeMs !== "number") {
            throw new Error("Invalid or duplicate " + kind + " file entry: " + file.path);
        }
        seen.add(normalized);
    }
    return manifest;
}

async function verifiedBackup(options) {
    const root = required(options.backup, "backup-dir");
    disjoint(options.root, root);
    try {
        const manifest = await loadManifest(root, "backup");
        const refs = await fingerprint(join(root, referenceName));
        if (manifest.referenceSha256 !== refs.sha256) throw new Error("Reference snapshot copy differs from manifest.");
        await directory(payload(root));
        for (const file of manifest.files) {
            const copy = sourcePath(payload(root), file.path);
            if (!sameContent(await fingerprint(copy), file)) throw new Error("Backup payload differs: " + file.path);
        }
        return manifest;
    } catch (error) {
        throw new Error("Backup verification failed: " + error.message, { cause: error });
    }
}

async function createBackup(options, snapshot, report) {
    const output = required(options.backup, "backup-dir");
    disjoint(options.root, output);
    disjoint(options.references, output);
    required(options.dbBackup, "db-backup");
    disjoint(options.dbBackup, output);
    if (report.skipped.some(file => file.reason === "unsafe-path")) {
        throw new Error("Backup aborted because the inventory contains nonportable file paths.");
    }
    const portablePaths = new Set(report.files.map(file => file.path.normalize("NFC").toLowerCase()));
    if (portablePaths.size !== report.files.length) throw new Error("Backup aborted because media paths collide.");
    const database = await databaseBackup(options);
    await prepareOutput(output);
    const files = [];
    for (const { path, mtimeMs } of report.files) {
        const source = sourcePath(options.root, path);
        const content = await fingerprint(source);
        await copyVerified(source, sourcePath(payload(output), path), content, mtimeMs);
        files.push({ path, mtimeMs, ...content });
    }
    await writeFile(join(output, referenceName), snapshot.bytes, { flag: "wx", mode: 0o600 });
    const uploadUid = (await entry(options.root)).uid;
    await writeManifest(output, "backup", { referenceSha256: snapshot.sha256, database, uploadUid, files });
    return { backup: output, backedUp: files.length, skipped: report.skipped };
}

async function quarantine(options, snapshot, report) {
    const output = required(options.quarantine, "quarantine-dir");
    const backupRoot = required(options.backup, "backup-dir");
    disjoint(options.root, output);
    disjoint(backupRoot, output);
    disjoint(options.references, output);
    disjoint(required(options.dbBackup, "db-backup"), output);
    if (report.missing.length || report.unresolved.length) {
        throw new Error("Resolve missing and unresolved references before quarantine.");
    }
    const backup = await verifiedBackup(options);
    if (backup.referenceSha256 !== snapshot.sha256) throw new Error("Backup uses a different reference snapshot.");
    if (!backup.database || !sameContent(await databaseBackup(options), backup.database)) {
        throw new Error("Database backup differs from the one recorded in the media backup.");
    }
    const byPath = new Map(backup.files.map(file => [file.path, file]));
    if (byPath.size !== report.files.length) throw new Error("Live file set differs from the backup.");
    for (const file of report.files) {
        const previous = byPath.get(file.path);
        if (!previous || file.mtimeMs !== previous.mtimeMs
            || !sameContent(await fingerprint(sourcePath(options.root, file.path)), previous)) {
            throw new Error("Live file differs from the backup: " + file.path);
        }
    }
    if (!report.candidates.length) return { moved: [] };
    const files = report.candidates.map(file => byPath.get(file.path));
    await directory(dirname(output));
    const destination = await entry(dirname(output));
    for (const file of files) {
        const source = await regularFile(sourcePath(options.root, file.path));
        if (source.dev !== destination.dev) throw new Error("Quarantine must be on the same filesystem as the source files.");
        if (source.nlink !== 1 || source.mtimeMs !== file.mtimeMs) {
            throw new Error("Live file changed before quarantine: " + file.path);
        }
    }
    await prepareOutput(output);
    for (const file of files) {
        await directory(dirname(sourcePath(payload(output), file.path)), { create: true });
    }
    // Publish the recovery plan before any move so the backup can repair an interrupted run.
    await writeManifest(output, "quarantine", { referenceSha256: snapshot.sha256, files });
    const moved = [];
    for (const file of files) {
        await rename(sourcePath(options.root, file.path), sourcePath(payload(output), file.path));
        moved.push(file.path);
    }
    return { quarantine: output, moved };
}

async function copyMissing(source, target, file) {
    await directory(dirname(target), { create: true });
    const temporary = await mkdtemp(join(dirname(target), ".vcraft-restore-"));
    const staged = join(temporary, "media");
    try {
        await copyVerified(source, staged, file, file.mtimeMs);
        await link(staged, target);
    } finally {
        if (await entry(staged)) await unlink(staged);
        await rmdir(temporary);
    }
}

async function restore(options) {
    const manifest = await verifiedBackup(options);
    if (options.apply && process.getuid) {
        const root = await entry(options.root);
        const uid = process.getuid();
        if (manifest.uploadUid !== uid || (root && root.uid !== uid)) {
            throw new Error("Restore as the application account owning the original and target upload directories.");
        }
    }
    let files = manifest.files;
    if (options.quarantine) {
        disjoint(options.root, options.quarantine);
        disjoint(options.backup, options.quarantine);
        const plan = await loadManifest(options.quarantine, "quarantine");
        if (plan.referenceSha256 !== manifest.referenceSha256) {
            throw new Error("Quarantine plan uses a different reference snapshot.");
        }
        const byPath = new Map(files.map(file => [file.path, file]));
        files = plan.files.map(file => {
            const backup = byPath.get(file.path);
            if (!backup || !sameContent(file, backup)) throw new Error("Quarantine file missing from backup: " + file.path);
            return backup;
        });
    }
    await directory(options.root, { allowMissing: true });
    const missing = [];
    const conflicts = [];
    for (const file of files) {
        const target = sourcePath(options.root, file.path);
        if (!await regularFile(target, { allowMissing: true })) missing.push(file);
        else if (!sameContent(await fingerprint(target), file)) conflicts.push(file.path);
    }
    if (!options.apply) return { restore: missing.map(file => file.path), conflicts };
    if (conflicts.length) throw new Error("Restore conflicts with existing files: " + conflicts.join(", "));
    for (const file of missing) {
        await copyMissing(sourcePath(payload(options.backup), file.path), sourcePath(options.root, file.path), file);
    }
    return { restored: missing.map(file => file.path) };
}

export async function execute(options) {
    async function run() {
        if (options.command === "restore") return restore(options);
        const path = required(options.references, "references");
        disjoint(options.root, path);
        const snapshot = await readReferences(path);
        const report = await inventory(options.root, snapshot, options.days);
        if (!options.apply) return report;
        if (options.command === "backup") return createBackup(options, snapshot, report);
        return quarantine(options, snapshot, report);
    }
    const result = options.apply ? await withMaintenance(options, run) : await run();
    return { operation: options.command, dryRun: !options.apply, ...result };
}
