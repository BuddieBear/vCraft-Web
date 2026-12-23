import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { wholesaleImageParts } from "../../../frontend/src/data/wholesale-media.js";

test("wholesale storage rolls back incomplete groups and requires ownership for reuse", async t => {
    const dir = await mkdtemp(join(tmpdir(), "vcraft-private-"));
    const previous = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = dir;
    t.after(async () => {
        if (previous === undefined) delete process.env.UPLOAD_DIR;
        else process.env.UPLOAD_DIR = previous;
        await rm(dir, { recursive: true, force: true });
    });
    const { saveImages } = await import("../../src/services/media.service.js");
    const { checkWholesaleImages, privateWholesaleDirectory } = await import("../../src/config/media-storage.js");
    const owner = randomUUID();
    const buffer = await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } }).png().toBuffer();
    const image = { buffer, size: buffer.length };
    await assert.rejects(saveImages([image, { size: 0 }], undefined, owner), { code: "EMPTY_FILE" });
    assert.deepEqual(await readdir(privateWholesaleDirectory), []);
    const [url] = await saveImages([image], undefined, owner);
    const { filename, legacy } = wholesaleImageParts(url);
    assert.equal(legacy, false);
    assert.equal(wholesaleImageParts(url + "/other"), null);
    assert.deepEqual(await readdir(dir), ["private-wholesale"]);
    await checkWholesaleImages(owner, [url]);
    await assert.rejects(checkWholesaleImages(randomUUID(), [url]), { status: 400 });
    await assert.rejects(checkWholesaleImages(owner, ["https://localhost/uploads/" + filename]), { status: 400 });
    const old = "/api/media/wholesale/legacy/" + filename;
    await assert.rejects(checkWholesaleImages(owner, [old]), { status: 400 });
    await checkWholesaleImages(owner, [old], [old]);
});
