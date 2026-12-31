import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { link, mkdir, mkdtemp, readFile, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../../../scripts/media/index.js", import.meta.url));
const image = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}.webp`;
const old = new Date("2001-01-01T00:00:00Z");

const emptyRecords = () => ({
    user: [], artisanProfile: [], artisanCertificate: [], category: [], product: [],
    productBatch: [], batchLog: [], privateLegacyImage: [], quotationRequest: [],
    bid: [], review: [], notification: [], communityNews: [],
});

async function fixture(t) {
    const workspace = await mkdtemp(join(tmpdir(), "vcraft-media-test-"));
    t.after(() => rm(workspace, { recursive: true, force: true }));
    const uploads = join(workspace, "uploads");
    const backup = join(workspace, "backup");
    const quarantine = join(workspace, "quarantine");
    const references = join(workspace, "prisma.json");
    const db = join(workspace, "database.dump");
    await mkdir(uploads);
    await writeFile(db, "synthetic database backup");
    const records = emptyRecords();
    const snapshot = () => writeFile(references, JSON.stringify({
        version: 1, capturedAt: new Date().toISOString(), records,
    }));
    await snapshot();
    const put = async (path, options = {}) => {
        const destination = join(uploads, path);
        await mkdir(dirname(destination), { recursive: true });
        await writeFile(destination, options.bytes ?? path);
        if (!options.recent) await utimes(destination, old, old);
    };
    function run(command, ...args) {
        return spawnSync(process.execPath, [cli, command, "--upload-dir", uploads, ...args], { encoding: "utf8" });
    }
    const inventory = (...args) => run("inventory", "--references", references, ...args);
    const makeBackup = (...args) => run("backup", "--references", references, "--backup-dir", backup, "--db-backup", db, ...args);
    const isolate = (...args) => run("quarantine", "--references", references, "--backup-dir", backup,
        "--quarantine-dir", quarantine, "--db-backup", db, ...args);
    const restore = (...args) => run("restore", "--backup-dir", backup, ...args);
    return { workspace, uploads, backup, quarantine, db, records, references, snapshot, put, inventory, makeBackup, isolate, restore, run };
}

function report(result) {
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
}

function rejects(result, error) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, error);
}

test("correlates every media-bearing Prisma field and deduplicates references within a row", async t => {
    const f = await fixture(t);
    const shared = image(1);
    const batchId = image(2).slice(0, -5);
    const batch = `private-batches/${batchId}/${image(3)}`;
    const wholesale = `private-wholesale/${image(4)}`;
    const existing = [shared, batch, wholesale, `${wholesale}.owner`, ...[5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map(image)];
    await Promise.all(existing.map(path => f.put(path)));
    Object.assign(f.records, {
        user: [{ id: "u1", avatarUrl: `/uploads/${shared}` }],
        artisanProfile: [{ id: "a1", coverImageUrl: `/uploads/${image(5)}`, galleryImages: [`/uploads/${image(6)}`] }],
        artisanCertificate: [{ id: "ac1", certificateImageUrl: `/uploads/${image(7)}` }],
        category: [{ id: "c1", thumbnailUrl: `/uploads/${image(8)}` }],
        product: [{ id: "p1", mediaUrls: [`/uploads/${shared}`, `/uploads/${shared}`, `/uploads/${image(9)}`] }],
        productBatch: [{ id: batchId, qrCodeUrl: `/uploads/${image(10)}` }],
        batchLog: [{ id: "bl1", evidenceImageUrls: [`/api/media/batches/${batchId}/${image(3)}`,
            `/api/media/batches/${batchId}/legacy/${image(11)}`] }],
        privateLegacyImage: [{ filename: image(12) }],
        quotationRequest: [{ id: "q1", attachmentUrls: [`/api/media/wholesale/${image(4)}`, `/api/media/wholesale/legacy/${image(13)}`] }],
        bid: [{ id: "b1", sampleImages: [`/uploads/${image(14)}`] }],
        review: [{ id: "r1", mediaUrls: [`/uploads/${image(15)}`] }],
        notification: [{ id: "n1", linkUrl: `/uploads/${image(16)}` }],
        communityNews: [{ id: "draft", thumbnailUrl: `/uploads/${image(17)}`,
            content: `<img src="https://site.test/uploads/${shared}?w=64&amp;h=32"> ![draft](/uploads/${image(18)}#top) <img src="https://cdn.test/wp-content/uploads/remote.jpg">` }],
    });
    await f.snapshot();
    const result = report(f.inventory());
    assert.deepEqual(result.missing.map(file => file.path), [image(17), image(18)]);
    assert.deepEqual(result.files.filter(file => file.status === "referenced").map(file => file.path).sort(), existing.sort());
    assert.deepEqual(result.shared.map(file => file.path), [shared]);
    assert.equal(result.shared[0].references.length, 3);
    assert.deepEqual(result.unresolved, []);
});

test("protects unreferenced wholesale pairs, retains recent uploads and reports unknown entries", async t => {
    const f = await fixture(t);
    const oldOrphan = image(1);
    const recent = image(2);
    const owned = `private-wholesale/${image(3)}`;
    const loneOwner = `private-wholesale/${image(4)}.owner`;
    const linked = image(5);
    await Promise.all([f.put(oldOrphan), f.put(recent, { recent: true }), f.put(owned),
        f.put(`${owned}.owner`), f.put(loneOwner), f.put(linked), f.put("readme.txt")]);
    await link(join(f.uploads, linked), join(f.workspace, "hardlinked.webp"));
    const result = report(f.inventory("--retention-days", "14"));
    assert.deepEqual(result.candidates.map(file => file.path), [oldOrphan]);
    assert.equal(result.retention.days, 14);
    assert.deepEqual(result.files.filter(file => file.status === "unknown").map(file => file.path), ["readme.txt"]);
    assert.equal(result.files.find(file => file.path === linked).status, "protected");
    assert.deepEqual(result.incompleteWholesalePairs, [{ image: `private-wholesale/${image(4)}`, missing: `private-wholesale/${image(4)}` }]);
});

test("rejects incomplete reference exports and flags an unsupported local media path", async t => {
    const f = await fixture(t);
    delete f.records.bid;
    await f.snapshot();
    rejects(f.inventory(), /bid/i);
    f.records.bid = [];
    f.records.product.push({ id: "p1", mediaUrls: ["/api/media/other/picture.webp"] });
    await f.snapshot();
    await f.put(image(1));
    assert.equal(report(f.inventory()).unresolved.length, 1);
    report(f.makeBackup("--apply", "--maintenance"));
    rejects(f.isolate("--apply", "--maintenance"), /unresolved/i);
    assert.equal(existsSync(join(f.uploads, image(1))), true);
});

test("excludes directory symlinks without following them and protects references through them", async t => {
    const f = await fixture(t);
    const external = join(f.workspace, "external");
    const batchId = image(1).slice(0, -5);
    await mkdir(join(external, batchId), { recursive: true });
    await writeFile(join(external, batchId, image(2)), "external");
    await symlink(external, join(f.uploads, "private-batches"), process.platform === "win32" ? "junction" : "dir");
    f.records.batchLog.push({ id: "bl1", evidenceImageUrls: [`/api/media/batches/${batchId}/${image(2)}`] });
    await f.snapshot();
    const result = report(f.inventory());
    assert.deepEqual(result.skipped, [{ path: "private-batches", reason: "symlink" }]);
    assert.deepEqual(result.missing.map(file => file.path), [`private-batches/${batchId}/${image(2)}`]);
    report(f.makeBackup("--apply", "--maintenance"));
    assert.equal(existsSync(join(f.backup, "files", "private-batches")), false);
    rejects(spawnSync(process.execPath, [cli, "inventory", "--references", f.references,
        "--upload-dir", join(f.uploads, "private-batches")], { encoding: "utf8" }), /symlink/i);
});

test("quarantines old files in the private-batch layout and leaves unrelated symlinks and unrecognized paths in place", async t => {
    const f = await fixture(t);
    const batchDir = `private-batches/${image(1).slice(0, -5)}`;
    const orphan = `${batchDir}/${image(2)}`;
    const unrecognized = `${batchDir}/legacy/${image(3)}`;
    await Promise.all([f.put(orphan), f.put(unrecognized)]);
    const external = join(f.workspace, "external");
    await mkdir(external);
    await symlink(external, join(f.uploads, "link"), process.platform === "win32" ? "junction" : "dir");
    assert.deepEqual(report(f.inventory()).candidates.map(file => file.path), [orphan]);
    report(f.makeBackup("--apply", "--maintenance"));
    assert.deepEqual(report(f.isolate("--apply", "--maintenance")).moved, [orphan]);
    assert.equal(await readFile(join(f.uploads, unrecognized), "utf8"), unrecognized);
    assert.equal(existsSync(join(f.uploads, "link")), true);
});

test("accounts for root-relative image sources that the news renderer resolves through dot segments", async t => {
    const f = await fixture(t);
    await Promise.all([f.put(image(1)), f.put(image(2)), f.put(image(3))]);
    f.records.communityNews.push({ id: "n1", thumbnailUrl: null,
        content: `<img src="/local/../uploads/${image(1)}"> <img srcset="&#47;uploads/${image(2)} 1x, https://site.test/uploads/${image(3)} 2x">` });
    await f.snapshot();
    assert.deepEqual(report(f.inventory()).candidates, []);
});

test("only old complete unused wholesale pairs with a valid owner can be quarantined together", async t => {
    const f = await fixture(t);
    const file = n => "private-wholesale/" + image(n);
    for (const n of [1, 2, 3]) {
        await f.put(file(n));
        await f.put(file(n) + ".owner", { bytes: image(9).slice(0, -5), recent: n === 2 });
    }
    f.records.bid.push({ id: "current", sampleImages: ["/api/media/wholesale/" + image(3)] });
    await f.snapshot();
    const pair = [file(1), file(1) + ".owner"];
    assert.deepEqual(report(f.inventory()).candidates.map(item => item.path), pair);
    report(f.makeBackup("--apply", "--maintenance"));
    assert.deepEqual(report(f.isolate("--apply", "--maintenance")).moved, pair);
    assert.deepEqual(report(f.restore("--apply", "--maintenance")).restored, pair);
});

test("defaults to dry run and requires maintenance and a verified backup before moving media", async t => {
    const f = await fixture(t);
    const orphan = image(1);
    await f.put(orphan);
    assert.equal(report(f.makeBackup()).dryRun, true);
    assert.equal(report(f.isolate()).dryRun, true);
    assert.equal(existsSync(f.backup), false);
    assert.equal(existsSync(f.quarantine), false);
    rejects(f.isolate("--apply"), /maintenance/i);
    rejects(f.isolate("--apply", "--maintenance"), /backup/i);
    assert.equal(await readFile(join(f.uploads, orphan), "utf8"), orphan);
});

test("round trips backup and quarantine while preserving unknown files, wholesale pairs and live conflicts", async t => {
    const f = await fixture(t);
    const orphan = image(1);
    const protectedFile = image(2);
    const wholesale = `private-wholesale/${image(3)}`;
    f.records.user.push({ id: "u1", avatarUrl: `/uploads/${protectedFile}` });
    await f.snapshot();
    await Promise.all([f.put(orphan), f.put(protectedFile), f.put("unknown.txt"),
        f.put(wholesale), f.put(`${wholesale}.owner`, { bytes: "sensitive owner" })]);
    report(f.makeBackup("--apply", "--maintenance"));
    const backedUpOwner = join(f.backup, "files", `${wholesale}.owner`);
    assert.equal(await readFile(backedUpOwner, "utf8"), "sensitive owner");
    assert.equal(await readFile(join(f.backup, "files", "unknown.txt"), "utf8"), "unknown.txt");
    assert.deepEqual(report(f.isolate("--apply", "--maintenance")).moved, [orphan]);
    assert.equal(await readFile(join(f.quarantine, "files", orphan), "utf8"), orphan);
    assert.equal(existsSync(join(f.uploads, orphan)), false);
    assert.equal(existsSync(join(f.uploads, `${wholesale}.owner`)), true);
    assert.deepEqual(report(f.restore()).restore, [orphan]);
    assert.equal(existsSync(join(f.uploads, orphan)), false);
    await f.put(protectedFile, { bytes: "live conflict" });
    rejects(f.restore("--apply", "--maintenance"), /conflict/i);
    assert.equal(existsSync(join(f.uploads, orphan)), false);
    await rename(join(f.uploads, protectedFile), join(f.workspace, "saved-live-conflict"));
    assert.deepEqual(report(f.restore("--quarantine-dir", f.quarantine, "--apply", "--maintenance")).restored, [orphan]);
    assert.equal(existsSync(join(f.uploads, protectedFile)), false);
    assert.deepEqual(report(f.restore("--apply", "--maintenance")).restored, [protectedFile]);
    assert.equal(await readFile(join(f.uploads, orphan), "utf8"), orphan);
    await rename(join(f.uploads, "private-wholesale"), join(f.workspace, "saved-wholesale"));
    assert.deepEqual(report(f.restore("--apply", "--maintenance")).restored, [wholesale, `${wholesale}.owner`]);
    assert.equal(await readFile(join(f.uploads, `${wholesale}.owner`), "utf8"), "sensitive owner");
    assert.deepEqual(report(f.restore("--apply", "--maintenance")).restored, []);
});

test("protects derived thumbnails of referenced uploads and quarantines orphan thumbnails", async t => {
    const f = await fixture(t);
    const referenced = image(1);
    const orphan = image(2);
    const refThumb = `thumbs/${referenced}`;
    const orphanThumb = `thumbs/${orphan}`;
    await Promise.all([f.put(referenced), f.put(refThumb), f.put(orphan), f.put(orphanThumb)]);
    f.records.product.push({ id: "p1", mediaUrls: [`/uploads/${referenced}`] });
    f.records.user.push({ id: "u1", avatarUrl: `/uploads/${referenced}` });
    await f.snapshot();
    const result = report(f.inventory("--retention-days", "14"));
    assert.equal(result.files.find(file => file.path === refThumb).status, "referenced");
    assert.equal(result.files.find(file => file.path === orphanThumb).status, "candidate");
    assert.deepEqual(result.files.filter(file => file.status === "unknown"), []);
    assert.deepEqual(result.shared.map(file => file.path), [referenced]);
    assert.deepEqual(result.missing, []);
});

test("restore refuses a different application UID before writing files", async t => {
    const f = await fixture(t);
    await f.put(image(1));
    report(f.makeBackup("--apply", "--maintenance"));
    const manifest = JSON.parse(await readFile(join(f.backup, "manifest.json"), "utf8"));
    const { execute } = await import("../../../scripts/media/operations.js");
    const previous = Object.getOwnPropertyDescriptor(process, "getuid");
    Object.defineProperty(process, "getuid", { value: () => manifest.uploadUid + 1, configurable: true });
    try {
        await assert.rejects(execute({ command: "restore", root: f.uploads, backup: f.backup,
            maintenance: true, apply: true }), /application account/);
    } finally {
        if (previous) Object.defineProperty(process, "getuid", previous);
        else delete process.getuid;
    }
});

test("rejects stale snapshots, changed live files, and corrupt backup payloads before quarantine", async t => {
    const f = await fixture(t);
    const orphan = image(1);
    await f.put(orphan);
    report(f.makeBackup("--apply", "--maintenance"));
    f.records.user.push({ id: "u1", avatarUrl: null });
    await f.snapshot();
    rejects(f.isolate("--apply", "--maintenance"), /reference snapshot/i);
    assert.equal(existsSync(f.quarantine), false);
    await writeFile(f.references, await readFile(join(f.backup, "references.json")));
    await writeFile(f.db, "wrong database backup");
    rejects(f.isolate("--apply", "--maintenance"), /database backup/i);
    await writeFile(f.db, "synthetic database backup");
    await f.put(orphan, { bytes: "x".repeat(orphan.length) });
    rejects(f.isolate("--apply", "--maintenance"), /live file/i);
    await f.put(orphan);
    await writeFile(join(f.backup, "files", orphan), "x".repeat(orphan.length));
    rejects(f.isolate("--apply", "--maintenance"), /backup payload/i);
    rejects(f.restore("--apply", "--maintenance"), /backup payload/i);
    assert.equal(existsSync(f.quarantine), false);
    assert.equal(await readFile(join(f.uploads, orphan), "utf8"), orphan);
});

test("rejects backup symlinks, unsafe manifest paths, and output directories inside uploads", async t => {
    const f = await fixture(t);
    const orphan = image(1);
    await f.put(orphan);
    rejects(f.run("backup", "--references", f.references, "--db-backup", f.db, "--backup-dir", join(f.uploads, "backup"),
        "--apply", "--maintenance"), /outside|overlap/i);
    report(f.makeBackup("--apply", "--maintenance"));
    const payload = join(f.backup, "files");
    const external = join(f.backup, "files-saved");
    await rename(payload, external);
    await symlink(external, payload, process.platform === "win32" ? "junction" : "dir");
    rejects(f.restore("--apply", "--maintenance"), /symlink/i);
    const manifestPath = join(f.backup, "manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.files[0].path = "../escaped.webp";
    await writeFile(manifestPath, JSON.stringify(manifest));
    rejects(f.restore("--apply", "--maintenance"), /unsafe.*path/i);
    assert.equal(await readFile(join(f.uploads, orphan), "utf8"), orphan);
});
