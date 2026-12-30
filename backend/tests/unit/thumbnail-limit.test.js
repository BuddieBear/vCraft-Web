import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import express from "express";

test("the thumbnail limit stops new image work but never blocks a cached thumbnail", async t => {
    const directory = await mkdtemp(join(tmpdir(), "vcraft-thumb-limit-"));
    process.env.UPLOAD_DIR = directory;
    const { thumbnailLimit } = await import("../../src/middlewares/rate-limit.js");
    const cached = `${randomUUID()}.webp`;
    await mkdir(join(directory, "thumbs"));
    await writeFile(join(directory, "thumbs", cached), "x");

    const app = express();
    app.get("/:filename", thumbnailLimit, (_request, response) => response.sendStatus(204));
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    t.after(async () => {
        server.close();
        await rm(directory, { recursive: true, force: true });
    });
    const status = async name => (await fetch(`http://127.0.0.1:${server.address().port}/${name}`)).status;

    for (let i = 0; i < 120; i += 1) assert.equal(await status(`${randomUUID()}.webp`), 204);
    assert.equal(await status(`${randomUUID()}.webp`), 429);
    assert.equal(await status(cached), 204);
});
