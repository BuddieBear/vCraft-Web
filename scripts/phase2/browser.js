import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { vietnamToday } from "../../frontend/src/data/input-values.js";
import { biddingPagePath, quotePagePath } from "../../frontend/src/site-paths.js";

const db = new URL(process.env.DATABASE_URL);
assert.ok(process.env.NODE_ENV === "test" && process.env.DATABASE_URL === process.env.MIGRATION_DATABASE_URL &&
    db.protocol === "postgresql:" && ["localhost", "127.0.0.1"].includes(db.hostname) &&
    !db.search && !db.hash && /^\/vcraft_orm_test_phase0_ui[a-f0-9]{20}$/.test(db.pathname));
const { chromium } = createRequire(import.meta.url)("playwright-core");
const dir = await mkdtemp(join(tmpdir(), "vcraft-p2-chrome-"));
process.env.UPLOAD_DIR = dir;
const { app } = await import("../../backend/src/app.js");
const { prisma } = await import("../../backend/src/database/prisma.js");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const baseURL = "http://127.0.0.1:" + server.address().port;
let browser;
const unexpected = [];

async function open(identifier, path, width) {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 850 }, reducedMotion: "reduce" });
    const login = await context.request.post("/api/auth/login", { data: { identifier, password: process.env.SEED_DEMO_PASSWORD } });
    assert.equal(login.status(), 200);
    await context.addInitScript(token => sessionStorage.setItem("vcraft-access-token", token), (await login.json()).data.accessToken);
    const page = await context.newPage();
    page.on("pageerror", error => unexpected.push(error.message));
    page.on("response", response => {
        const path = new URL(response.url()).pathname;
        if (path.startsWith("/api/") && response.status() >= 400 &&
            !([409, 500, 502].includes(response.status()) && response.request().method() === "PATCH" && path.endsWith("/attachments"))) {
            unexpected.push([response.status(), path]);
        }
    });
    page.setDefaultTimeout(30000);
    await page.route("**/*", route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
    await page.goto(path);
    return page;
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
async function submit(page, label, method, suffix, status) {
    const response = page.waitForResponse(r => r.request().method() === method && r.url().endsWith(suffix));
    await button(page, label).click();
    const result = await response;
    assert.equal(result.status(), status, label);
    if (suffix.endsWith("/bids")) return (await result.json()).data;
}
async function images(page, count) {
    await page.waitForFunction(expected => {
        const previews = document.querySelectorAll('.bid-sample-gallery img[src^="blob:"]');
        return previews.length === expected && [...previews].every(image => image.naturalWidth > 0);
    }, count);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    const buyer = await open("buyer", "/dat-si", 390);
    const files = await Promise.all(["red", "blue"].map(async color => ({
        name: color + ".png", mimeType: "image/png",
        buffer: await sharp({ create: { width: 30, height: 20, channels: 3, background: color } }).png().toBuffer(),
    })));
    let uploads = 0;
    buyer.on("request", r => { if (r.url().includes("/media/images?scope=wholesale")) uploads++; });
    for (const [name, value] of Object.entries({ title: "QA Phase 2", deadline: "2099-01-01", targetQuantity: "10", specifications: "QA silk" })) {
        await buyer.locator('[name="' + name + '"]').fill(value);
    }
    await buyer.locator('[name="attachments"]').setInputFiles(files);
    await submit(buyer, "Lưu nháp", "POST", "/wholesale/quotes", 201);
    const draft = await prisma.quotationRequest.findFirstOrThrow({ where: { title: "QA Phase 2", status: "DRAFT" } });
    await buyer.waitForURL(baseURL + quotePagePath(draft.id));
    await images(buyer, 2);
    await buyer.getByText("Sửa ảnh đính kèm", { exact: true }).click();
    await buyer.locator("[data-image-selection] button[aria-label^='Gỡ']").first().click();
    await buyer.locator('[name="attachments"]').setInputFiles(files[0]);
    const endpoint = "/wholesale/quotes/" + draft.id + "/attachments";
    await buyer.route("**" + endpoint, route => route.fulfill({ status: 500, json: { error: { message: "QA thử lại" } } }), { times: 1 });
    await submit(buyer, "Lưu ảnh đính kèm", "PATCH", endpoint, 500);
    const saved = () => prisma.quotationRequest.findUniqueOrThrow({ where: { id: draft.id } });
    assert.deepEqual((await saved()).attachmentUrls, draft.attachmentUrls);
    await submit(buyer, "Lưu ảnh đính kèm", "PATCH", endpoint, 204);
    let updated = await saved();
    assert.equal(updated.attachmentUrls[0], draft.attachmentUrls[1]);
    assert.equal(updated.attachmentUrls.length, 2);
    assert.equal(uploads, 2);
    await images(buyer, 2);
    console.log("PASS draft, replacement, failed save, retry without re-upload");
    await buyer.locator("[data-image-selection] button[aria-label^='Gỡ']").first().click();
    await buyer.route("**" + endpoint, async route => {
        assert.equal((await route.fetch()).status(), 204);
        await route.fulfill({ status: 502, json: { error: { message: "QA mất phản hồi" } } });
    }, { times: 1 });
    await submit(buyer, "Lưu ảnh đính kèm", "PATCH", endpoint, 502);
    await submit(buyer, "Lưu ảnh đính kèm", "PATCH", endpoint, 409);
    await images(buyer, 1);
    const recovered = await saved();
    assert.equal(recovered.revision, updated.revision + 1);
    assert.deepEqual(recovered.attachmentUrls, updated.attachmentUrls.slice(1));
    updated = recovered;
    console.log("PASS lost acknowledgement, retry reconciled without duplicate write");

    const shop = await prisma.artisanProfile.findFirstOrThrow({ where: { user: { username: "nep-van" } } });
    const token = await buyer.evaluate(() => sessionStorage.getItem("vcraft-access-token"));
    const headers = { Authorization: "Bearer " + token };
    const api = "/api/wholesale/quotes/" + draft.id;
    assert.equal((await buyer.request.patch(api + "/workshops", { headers, data: {
        artisanIds: [shop.id], expectedVersion: updated.revision,
    } })).status(), 204);
    assert.equal((await buyer.request.post(api + "/send", { headers, data: { expectedVersion: updated.revision + 1 } })).status(), 200);
    const artisan = await open("nep-van", biddingPagePath(draft.id), 1360);
    await images(artisan, 1);
    await artisan.locator('[name="proposedPrice"]').fill("150000");
    await artisan.locator('[name="proposedCompletionDays"]').fill("5");
    await artisan.locator('[name="maxQuantity"]').fill("10");
    await artisan.locator('[name="earliestStartDate"]').fill(vietnamToday());
    await artisan.locator('[name="sampleImages"]').setInputFiles(files);
    const bid = await submit(artisan, "Gửi báo giá", "POST", api + "/bids", 201);
    await images(artisan, 3);
    await artisan.locator("[data-image-selection] button[aria-label^='Gỡ']").first().click();
    const edited = await submit(artisan, "Lưu báo giá đã sửa", "PATCH", api + "/bids", 200);
    assert.deepEqual(edited.sampleImages, bid.sampleImages.slice(1));
    await images(artisan, 2);
    assert.deepEqual(unexpected, []);
    console.log("PASS invited artisan previews and individual sample removal");
} finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await prisma.$disconnect();
    await rm(dir, { recursive: true, force: true });
}
