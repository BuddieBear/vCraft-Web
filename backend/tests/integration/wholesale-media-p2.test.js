import assert from "node:assert/strict";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { assertIsolatedTestDatabase } from "../test-env.js";

const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
);
const privatePath = /^\/api\/media\/wholesale\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.webp$/;
const quotes = "/api/wholesale/quotes";
const openQuotes = "/api/wholesale/open-quotes";

test("Phase 2 wholesale media over HTTP", async t => {
    assertIsolatedTestDatabase();
    const uploadDir = await mkdtemp(join(tmpdir(), "vcraft-wholesale-media-"));
    const previousUploadDir = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = uploadDir;

    let server;
    t.after(async () => {
        if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR;
        else process.env.UPLOAD_DIR = previousUploadDir;
        try {
            if (server?.listening) {
                await new Promise((resolve, reject) => {
                    server.close(error => error ? reject(error) : resolve());
                    server.closeAllConnections();
                });
            }
        } finally {
            await rm(uploadDir, { recursive: true, force: true });
        }
    });

    const { app } = await import("../../src/app.js");
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;

    async function request(path, expected, { method = "GET", token, body, form } = {}) {
        const headers = {};
        if (token) headers.Authorization = "Bearer " + token;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method,
            headers,
            body: form ?? JSON.stringify(body),
            signal: AbortSignal.timeout(10_000),
        });
        const type = response.headers.get("content-type") ?? "";
        const payload = type.includes("application/json")
            ? await response.json()
            : Buffer.from(await response.arrayBuffer());
        const detail = Buffer.isBuffer(payload) ? "" : JSON.stringify(payload);
        assert.equal(response.status, expected, method + " " + path + " " + detail);
        if (expected === 204) assert.equal(payload.length, 0);
        return { data: payload?.data, payload, headers: response.headers };
    }

    async function login(identifier, password = process.env.SEED_DEMO_PASSWORD) {
        const { data } = await request("/api/auth/login", 200, {
            method: "POST", body: { identifier, password },
        });
        return data.accessToken;
    }

    async function upload(token, { count = 1, wholesale = true } = {}) {
        const form = new FormData();
        for (let index = 0; index < count; index++) {
            form.append("images", new Blob([png], { type: "image/png" }), "photo-" + index + ".png");
        }
        const scope = wholesale ? "?scope=wholesale" : "";
        const { data } = await request("/api/media/images" + scope, 201, { method: "POST", token, form });
        assert.equal(data.urls.length, count);
        assert.equal(new Set(data.urls).size, count);
        for (const url of data.urls) assert.match(url, wholesale ? privatePath : /^\/uploads\/[^/]+\.webp$/);
        return data.urls;
    }

    async function readImage(url, token) {
        const { headers, payload } = await request(url, 200, { token });
        assert.equal(headers.get("content-type"), "image/webp");
        assert.equal(headers.get("cache-control"), "private, no-store");
        assert.equal(payload.toString("ascii", 0, 4), "RIFF");
        assert.equal(payload.toString("ascii", 8, 12), "WEBP");
    }

    const buyer = await login("buyer@nhaxa.example");
    const admin = await login("admin@nhaxa.example");
    const artisan = await login("nep-van@nhaxa.example");
    const otherArtisan = await login("soi-moc@nhaxa.example");
    const suffix = randomUUID().slice(0, 8);
    const outsider = { email: "media-p2-" + suffix + "@example.test", password: "Wholesalemedia-p2-password", fullName: "Wholesale media viewer" };
    await request("/api/auth/register", 201, { method: "POST", body: outsider });
    const otherBuyer = await login(outsider.email, outsider.password);
    const { data: workshop } = await request("/api/artisans/me", 200, { token: artisan });
    const { data: otherWorkshop } = await request("/api/artisans/me", 200, { token: otherArtisan });
    const deadline = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const missing = "/api/media/wholesale/" + randomUUID() + ".webp";
    const external = ["http://example.test/references/pattern.webp", "https://example.test/references/color.webp"];

    async function draft(attachmentUrls, { token = buyer, expected = 201, artisanIds = [workshop.id] } = {}) {
        const { data } = await request(quotes, expected, {
            method: "POST",
            token,
            body: {
                title: "Phase 2 wholesale media " + suffix,
                specifications: "Silk reference photographs",
                targetQuantity: 10,
                deadline,
                submitMode: "DRAFT",
                attachmentUrls,
                artisanIds,
            },
        });
        return data;
    }

    function patchAttachments(quoteId, expectedVersion, attachmentUrls, expected, token = buyer) {
        return request(quotes + "/" + quoteId + "/attachments", expected, {
            method: "PATCH",
            token,
            body: { expectedVersion, attachmentUrls },
        });
    }

    function send(quoteId, expectedVersion) {
        return request(quotes + "/" + quoteId + "/send", 200, {
            method: "POST", token: buyer, body: { expectedVersion },
        });
    }

    async function assertAttachments(quoteId, revision, expectedUrls) {
        const { data } = await request(quotes + "/" + quoteId, 200, { token: buyer });
        assert.equal(data.revision, revision);
        assert.deepEqual(data.attachmentUrls, expectedUrls);
    }

    await t.test("staged uploads are private to the buyer or artisan who uploaded them", async () => {
        const [attachment] = await upload(buyer);
        const [sample] = await upload(artisan);
        await readImage(attachment, buyer);
        await readImage(sample, artisan);
        await request(attachment, 401);
        await request(sample, 401);
        await request(attachment, 404, { token: admin });
        await request(attachment, 404, { token: otherBuyer });
        await request(sample, 404, { token: buyer });
        await request(missing, 404, { token: buyer });
        await request(missing, 401);
        await request("/uploads/" + attachment.split("/").at(-1), 404);
    });

    await t.test("attached images follow draft and sent quote visibility", async () => {
        const [attachment] = await upload(buyer);
        const quote = await draft([attachment]);
        const detail = openQuotes + "/" + quote.id;

        await readImage(attachment, buyer);
        for (const token of [admin, artisan, otherArtisan, otherBuyer]) {
            await request(attachment, 404, { token });
        }
        await request(detail, 404, { token: artisan });

        const { data: sent } = await send(quote.id, quote.revision);
        assert.equal(sent.status, "SENT_TO_ARTISANS");
        const { data: invitedQuote } = await request(detail, 200, { token: artisan });
        assert.deepEqual(invitedQuote.attachmentUrls, [attachment]);
        await request(detail, 404, { token: otherArtisan });
        for (const token of [buyer, admin, artisan]) await readImage(attachment, token);
        for (const token of [otherArtisan, otherBuyer]) await request(attachment, 404, { token });
        await request(attachment, 401);

        const suspension = "/api/admin/artisans/" + workshop.id + "/suspension";
        await request(suspension, 204, { method: "PATCH", token: admin, body: { isSuspended: true } });
        try {
            await request(detail, 404, { token: artisan });
            await request(attachment, 404, { token: artisan });
        } finally {
            await request(suspension, 204, { method: "PATCH", token: admin, body: { isSuspended: false } });
        }
        await readImage(attachment, artisan);
        await patchAttachments(quote.id, sent.revision, [], 404);
        await assertAttachments(quote.id, sent.revision, [attachment]);
    });

    await t.test("writes reject unowned images and new public upload references", async () => {
        const [owned] = await upload(buyer);
        const [foreign] = await upload(otherBuyer);
        const [publicImage] = await upload(buyer, { wholesale: false });
        const legacyPath = "/api/media/wholesale/legacy/" + publicImage.split("/").at(-1);
        await request(publicImage, 200);
        await request(legacyPath, 401);
        await request(legacyPath, 404, { token: buyer });
        await draft([owned], { token: otherBuyer, expected: 400 });

        const quote = await draft([owned, ...external]);
        for (const invalid of [foreign, publicImage, legacyPath, missing]) {
            await draft([invalid], { expected: 400 });
            await patchAttachments(quote.id, quote.revision, [owned, invalid], 400);
        }
        await assertAttachments(quote.id, quote.revision, [owned, ...external]);
    });

    const legacyFixture = JSON.parse(process.env.WHOLESALE_MEDIA_LEGACY_FIXTURE ?? "null");
    await t.test("a marked legacy upload can be retained only on its existing draft", {
        skip: !legacyFixture && "Legacy fixture is set up by orm.test.js",
    }, async () => {
        const { quoteId, filename, unmarkedFilename } = legacyFixture;
        const [publicImage] = await upload(buyer, { wholesale: false });
        const { payload } = await request(publicImage, 200);
        await writeFile(join(uploadDir, filename), payload);
        await writeFile(join(uploadDir, unmarkedFilename), payload);

        const legacy = "/api/media/wholesale/legacy/" + filename;
        const unmarked = "/api/media/wholesale/legacy/" + unmarkedFilename;
        const { data: quote } = await request(quotes + "/" + quoteId, 200, { token: buyer });
        assert.deepEqual(quote.attachmentUrls, [legacy, unmarked]);
        await readImage(legacy, buyer);
        await request(legacy, 401);
        await request(legacy, 404, { token: admin });
        await request(legacy, 404, { token: otherBuyer });
        await request("/uploads/" + filename, 404);
        await request("/uploads/" + unmarkedFilename, 200);
        await request(unmarked, 404, { token: buyer });
        await draft([legacy], { expected: 400 });

        await patchAttachments(quoteId, quote.revision, [legacy, external[0]], 204);
        await assertAttachments(quoteId, quote.revision + 1, [legacy, external[0]]);
        await readImage(legacy, buyer);
        await patchAttachments(quoteId, quote.revision + 1, [], 204);
        await assertAttachments(quoteId, quote.revision + 2, []);
        await request(legacy, 404, { token: buyer });
    });

    await t.test("draft attachment edits preserve shared files and reject stale retries", async () => {
        const [shared, removed, added, another] = await upload(buyer, { count: 4 });
        const draftQuote = await draft([shared, removed]);
        const otherQuote = await draft([shared]);
        await send(otherQuote.id, otherQuote.revision);
        await readImage(shared, artisan);

        const revision = draftQuote.revision;
        const secondSession = await login("buyer@nhaxa.example");
        const updated = [shared, added, another, external[0]];
        await patchAttachments(draftQuote.id, revision, [...updated, removed], 400);
        await patchAttachments(draftQuote.id, revision, [], 404, otherBuyer);
        await assertAttachments(draftQuote.id, revision, [shared, removed]);

        await patchAttachments(draftQuote.id, revision, updated, 204);
        await assertAttachments(draftQuote.id, revision + 1, updated);
        await patchAttachments(draftQuote.id, revision, updated, 409);
        await patchAttachments(draftQuote.id, revision, [], 409, secondSession);
        await assertAttachments(draftQuote.id, revision + 1, updated);
        await readImage(added, buyer);

        await patchAttachments(draftQuote.id, revision + 1, [], 204);
        await assertAttachments(draftQuote.id, revision + 2, []);
        await readImage(shared, artisan);
        const { data: published } = await request(openQuotes + "/" + otherQuote.id, 200, { token: artisan });
        assert.deepEqual(published.attachmentUrls, [shared]);
    });

    await t.test("dispatch cannot publish edits from a different draft revision", async () => {
        const quote = await draft([], { artisanIds: [] });
        await patchAttachments(quote.id, quote.revision, external, 204);
        const path = quotes + "/" + quote.id + "/request-dispatch";
        const dispatch = (expectedVersion, status) => request(path, status, {
            method: "POST", token: buyer, body: { expectedVersion },
        });
        await dispatch(quote.revision, 409);
        await assertAttachments(quote.id, quote.revision + 1, external);
        await dispatch(quote.revision + 1, 200);
    });

    await t.test("bid samples are visible to the bidder and quote buyer", async () => {
        const [attachment] = await upload(buyer);
        const [sample, replacement] = await upload(artisan, { count: 2 });
        const [publicImage] = await upload(artisan, { wholesale: false });
        const quote = await draft([attachment], { artisanIds: [workshop.id, otherWorkshop.id] });
        await send(quote.id, quote.revision);
        await request(openQuotes + "/" + quote.id, 200, { token: otherArtisan });
        await request(sample, 404, { token: buyer });

        const path = quotes + "/" + quote.id + "/bids";
        const details = { proposedPrice: "2000000.00", proposedCompletionDays: 7, maxQuantity: 10, earliestStartDate: vietnamToday() };
        const submit = (method, expected, sampleImages, version = {}) => request(path, expected, {
            method, token: artisan, body: { ...details, ...version, sampleImages },
        });
        for (const invalid of [attachment, publicImage]) await submit("POST", 400, [invalid]);
        const { data: bid } = await submit("POST", 201, [sample, ...external]);
        assert.deepEqual(bid.sampleImages, [sample, ...external]);
        await readImage(sample, artisan);
        await readImage(sample, buyer);
        for (const token of [otherArtisan, otherBuyer, admin]) await request(sample, 404, { token });
        await request(sample, 401);

        const version = { expectedRevision: bid.revision };
        for (const invalid of [attachment, publicImage]) await submit("PATCH", 400, [invalid], version);
        await readImage(sample, buyer);
        await request(replacement, 404, { token: buyer });
        const { data: edited } = await submit("PATCH", 200, [replacement], version);
        assert.deepEqual(edited.sampleImages, [replacement]);
        await submit("PATCH", 409, [], version);
        await request(sample, 404, { token: buyer });
        await readImage(replacement, buyer);
        const { data: cleared } = await submit("PATCH", 200, [], { expectedRevision: edited.revision });
        assert.deepEqual(cleared.sampleImages, []);
        await request(replacement, 404, { token: buyer });
        await readImage(attachment, artisan);
    });
});
