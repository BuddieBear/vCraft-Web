import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import {
    THUMBNAIL_MAX,
    ensurePublicThumbnail,
    saveImages,
} from "../../src/services/media.service.js";

async function makeTempDir(t) {
    const dir = await mkdtemp(join(tmpdir(), "vcraft-thumb-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    return dir;
}

async function syntheticPng(width = 1200, height = 900) {
    // Use noise-like gradient pixels so WebP size difference between 1200px and 480px is realistic.
    const channels = 3;
    const raw = Buffer.alloc(width * height * channels);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * channels;
            raw[i] = (x * 17 + y * 31) % 256;
            raw[i + 1] = (x * 29 + y * 13 + 80) % 256;
            raw[i + 2] = (x * 11 + y * 23 + 140) % 256;
        }
    }
    return sharp(raw, { raw: { width, height, channels } }).png().toBuffer();
}

test("saveImages creates both full WebP and 480w thumbnail for public uploads", async (t) => {
    const uploadDir = await makeTempDir(t);
    const buffer = await syntheticPng(1200, 900);
    const urls = await saveImages(
        [{ size: buffer.length, buffer }],
        undefined,
        undefined,
        { uploadDir },
    );

    assert.equal(urls.length, 1);
    assert.match(urls[0], /^\/uploads\/[a-f0-9-]+\.webp$/);
    const filename = urls[0].slice("/uploads/".length);
    const fullPath = join(uploadDir, filename);
    const thumbPath = join(uploadDir, "thumbs", filename);

    assert.equal(existsSync(fullPath), true);
    assert.equal(existsSync(thumbPath), true);

    const fullMeta = await sharp(await readFile(fullPath)).metadata();
    const thumbMeta = await sharp(await readFile(thumbPath)).metadata();
    assert.equal(fullMeta.format, "webp");
    assert.equal(fullMeta.width, 1200);
    assert.equal(thumbMeta.format, "webp");
    assert.equal(thumbMeta.width, THUMBNAIL_MAX);
    assert.equal(thumbMeta.height, 360);

    const fullStat = await stat(fullPath);
    const thumbStat = await stat(thumbPath);
    assert.ok(thumbStat.size <= fullStat.size, `expected thumb (${thumbStat.size}) <= full (${fullStat.size})`);
});

test("saveImages does not create thumbnails for private batch or wholesale uploads", async (t) => {
    const uploadDir = await makeTempDir(t);
    const buffer = await syntheticPng(800, 600);
    const batchId = "11111111-1111-4111-8111-111111111111";
    const ownerId = "22222222-2222-4222-8222-222222222222";

    await saveImages([{ size: buffer.length, buffer }], batchId, undefined, { uploadDir });
    await saveImages([{ size: buffer.length, buffer }], undefined, ownerId, { uploadDir });

    assert.equal(existsSync(join(uploadDir, "thumbs")), false);
});

test("saveImages rolls back both full image and thumbnail if a later file fails", async (t) => {
    const uploadDir = await makeTempDir(t);
    const validBuffer = await syntheticPng(900, 600);

    await assert.rejects(
        () => saveImages(
            [
                { size: validBuffer.length, buffer: validBuffer },
                { size: 4, buffer: Buffer.from("nope") },
            ],
            undefined,
            undefined,
            { uploadDir },
        ),
        { code: "INVALID_IMAGE" },
    );

    const rootEntries = await readdir(uploadDir);
    const thumbEntries = existsSync(join(uploadDir, "thumbs")) ? await readdir(join(uploadDir, "thumbs")) : [];
    assert.deepEqual(rootEntries.filter((name) => name.endsWith(".webp")), []);
    assert.deepEqual(thumbEntries, []);
});

test("ensurePublicThumbnail backfills missing thumbnails and rejects invalid/missing names", async (t) => {
    const uploadDir = await makeTempDir(t);
    const buffer = await syntheticPng(1000, 1000);
    const [url] = await saveImages([{ size: buffer.length, buffer }], undefined, undefined, { uploadDir });
    const filename = url.slice("/uploads/".length);
    const thumbPath = join(uploadDir, "thumbs", filename);

    await unlink(thumbPath);
    assert.equal(existsSync(thumbPath), false);

    const created = await ensurePublicThumbnail(filename, { uploadDir });
    assert.equal(created, thumbPath);
    assert.equal(existsSync(thumbPath), true);
    const meta = await sharp(await readFile(thumbPath)).metadata();
    assert.equal(meta.width, THUMBNAIL_MAX);
    assert.equal(meta.height, THUMBNAIL_MAX);

    // Idempotent repeat call
    const repeat = await ensurePublicThumbnail(filename, { uploadDir });
    assert.equal(repeat, thumbPath);

    // Missing and invalid names return null
    assert.equal(await ensurePublicThumbnail("not-a-uuid.webp", { uploadDir }), null);
    assert.equal(await ensurePublicThumbnail("33333333-3333-4333-8333-333333333333.webp", { uploadDir }), null);

    // No half-written temporary stays behind, and a thumbnail stops being served with its source gone.
    assert.deepEqual(await readdir(join(uploadDir, "thumbs")), [filename]);
    await unlink(join(uploadDir, filename));
    assert.equal(await ensurePublicThumbnail(filename, { uploadDir }), null);
});
