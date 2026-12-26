import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quotePagePath } from "../../frontend/src/site-paths.js";

const db = new URL(process.env.DATABASE_URL);
assert.ok(process.env.NODE_ENV === "test" && process.env.DATABASE_URL === process.env.MIGRATION_DATABASE_URL &&
    db.protocol === "postgresql:" && ["localhost", "127.0.0.1"].includes(db.hostname) &&
    !db.search && !db.hash && /^\/vcraft_orm_test_phase0_ui[a-f0-9]{20}$/.test(db.pathname));
const { chromium } = createRequire(import.meta.url)("playwright-core");
const dir = await mkdtemp(join(tmpdir(), "vcraft-p3-chrome-"));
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
        if (path.startsWith("/api/") && response.status() >= 400) unexpected.push([response.status(), path]);
    });
    page.setDefaultTimeout(30000);
    await page.route("**/*", route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
    await page.goto(path);
    return page;
}

const button = (page, name) => page.getByRole("button", { name, exact: true });
async function write(page, trigger, method, suffix, status = 200) {
    const response = page.waitForResponse(r => r.request().method() === method && r.url().endsWith(suffix));
    await trigger.click();
    const result = await response;
    assert.equal(result.status(), status, suffix);
    if (status === 201) return prisma.quotationRequest.findFirstOrThrow({
        where: { status: "DRAFT", specifications: { contains: "Phase 3 satin" } },
    });
    return (await result.json()).data;
}

try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    const buyer = await open("buyer", "/dat-si?mau=vai-lua-satin-st38-07", 390);
    const fields = name => buyer.locator(".trade-content [name=" + name + "]");
    await fields("title").waitFor();
    assert.match(await fields("title").inputValue(), /ST38.07/);
    assert.equal(await fields("preferredWeaveType").inputValue(), "LUA_SATIN");
    await fields("deadline").fill("2099-01-01");
    await fields("targetQuantity").fill("15");
    await fields("specifications").fill("Phase 3 satin");
    const draft = await write(buyer, button(buyer, "Lưu nháp"), "POST", "/wholesale/quotes", 201);
    await buyer.waitForURL(baseURL + quotePagePath(draft.id));
    await buyer.getByText("Sửa thông tin yêu cầu", { exact: true }).click();
    await fields("title").fill("QA satin đã sửa");
    await fields("specifications").fill("Dệt theo yêu cầu Phase 3");
    const dispatch = button(buyer, "Gửi Ban quản lý điều phối");
    assert.ok(await dispatch.isDisabled());
    const endpoint = "/quotes/" + draft.id;
    const updated = await write(buyer, button(buyer, "Lưu thông tin yêu cầu"), "PATCH", endpoint);
    assert.equal(updated.revision, draft.revision + 1);
    await button(buyer, "Gửi xưởng có sản phẩm cùng loại lụa").click();
    await button(buyer.getByRole("alertdialog"), "Xem lại").click();
    await dispatch.click();
    const pending = await write(buyer, button(buyer.getByRole("alertdialog"), "Xác nhận gửi"), "POST", endpoint + "/request-dispatch");
    assert.equal(pending.status, "PENDING_DISPATCH");
    await buyer.getByText(/Ban quản lý đã nhận yêu cầu/).waitFor();
    console.log("PASS satin sample, edit, unsaved guard and dispatch");

    const admin = await open("admin", "/dat-si", 1360);
    await admin.locator('.wholesale-status-tab[data-status="PENDING_DISPATCH"]').click();
    const card = admin.locator(".trade-card").filter({ hasText: updated.title });
    await card.getByText("Xem chi tiết yêu cầu", { exact: true }).click();
    await card.locator(".admin-quote-details").getByText(updated.specifications, { exact: true }).waitFor();
    await card.locator("textarea[name=reason]").waitFor();
    for (const page of [buyer, admin]) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    console.log("PASS admin details for pending dispatch");
    let writes = 0;
    buyer.on("request", r => { if (r.method() === "POST" && r.url().endsWith("/cancel")) writes++; });
    const dialog = buyer.getByRole("alertdialog");
    await button(buyer, "Hủy yêu cầu").click();
    await button(dialog, "Quay lại").click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes, 0);
    await button(buyer, "Hủy yêu cầu").click();
    const cancelled = await write(buyer, button(dialog, "Xác nhận hủy"), "POST", endpoint + "/cancel");
    assert.equal(cancelled.status, "CANCELLED");
    await button(buyer, "Hủy yêu cầu").waitFor({ state: "detached" });
    await buyer.locator(".quote-detail").getByText("Đã hủy", { exact: true }).first().waitFor();
    assert.equal(writes, 1);
    assert.deepEqual(unexpected, []);
    console.log("PASS dismiss, confirm once and display cancelled state");
} finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await prisma.$disconnect();
    await rm(dir, { recursive: true, force: true });
}
