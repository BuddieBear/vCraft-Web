import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const url = new URL(process.env.DATABASE_URL);
assert.ok(process.env.NODE_ENV === "test" && url.protocol === "postgresql:" &&
    ["127.0.0.1", "localhost"].includes(url.hostname) &&
    /^\/vcraft_orm_test_phase0_ui[a-z0-9_]+$/.test(url.pathname) && !url.search);
const { app } = await import("../../backend/src/app.js");
const { prisma } = await import("../../backend/src/database/prisma.js");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const baseURL = "http://127.0.0.1:" + server.address().port;
const counts = new Map();
let browser;
async function session(identifier) {
    const context = await browser.newContext({ baseURL, reducedMotion: "reduce" });
    if (identifier) {
        const response = await context.request.post("/api/auth/login", {
            data: { identifier, password: process.env.SEED_DEMO_PASSWORD },
        });
        assert.equal(response.status(), 200);
        await context.addInitScript(token => sessionStorage.setItem("vcraft-access-token", token),
            (await response.json()).data.accessToken);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.route("**/*", async route => {
        const target = new URL(route.request().url());
        if (target.origin !== baseURL) return route.abort();
        if (target.pathname.startsWith("/api/")) await delay(200);
        await route.continue();
    });
    function count(request, status) {
        const path = new URL(request.url()).pathname;
        if (!path.startsWith("/api/")) return;
        const key = [identifier ?? "guest", request.method(), path, status].join(" ");
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    page.on("response", response => count(response.request(), response.status()));
    page.on("requestfailed", request => count(request, request.failure()?.errorText));
    return page;
}

async function prepareBid(page, id) {
    await page.goto("/dat-si/yeu-cau/" + id);
    await page.locator('input[name="bid"]').check();
    await page.getByRole("button", { name: "Chốt báo giá", exact: true }).click();
    await page.locator(".confirm-dialog[open]").waitFor();
}

try {
    const quote = await prisma.quotationRequest.findFirstOrThrow({ where: { title: "QA ARTISANS_BIDDING" } });
    assert.equal(quote.status, "ARTISANS_BIDDING", "Use a fresh Phase 0 UI fixture");
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    const guest = await session();
    const buyer = await session("buyer");
    const admin = await session("admin");
    const artisan = await session("phase0qa");
    for (const [page, path, marker] of [
        [guest, "/danh-muc?mua=1", "QA Silk 0"], [admin, "/dat-si", "QA ARTISANS_BIDDING"],
        [artisan, "/dau-thau", "QA ARTISANS_BIDDING"], [buyer, "/nhat-ky-lo", "Theo dõi đơn bán lẻ"],
    ]) {
        const response = await page.goto(path);
        assert.equal(response.status(), 200);
        await page.getByText(marker, { exact: false }).first().waitFor();
        for (const width of [360, 390, 768, 1360, 1440]) {
            await page.setViewportSize({ width, height: 840 });
            await page.keyboard.press("Tab");
            const result = await page.evaluate(() => ({
                overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                focus: document.activeElement.tagName,
            }));
            console.log(path, width, result);
            assert.ok(result.overflow <= 0, `horizontal overflow ${result.overflow}`);
            assert.notEqual(result.focus, "BODY");
        }
    }
    assert.equal(await guest.getByText("QA Silk 1", { exact: true }).count(), 0);
    await guest.goto("/gioi-thieu");
    await guest.goBack();
    await guest.getByText("QA Silk 0").first().waitFor();
    await guest.goForward();
    assert.equal(new URL(guest.url()).pathname, "/gioi-thieu");
    await buyer.setViewportSize({ width: 360, height: 800 });
    await buyer.locator("[data-retail-history]").click();
    await buyer.locator(".cart-orders h3:focus").waitFor();
    const done = buyer.locator(".cart-order-card").filter({ hasText: "QA-DONE" });
    await done.locator(".order-review summary").click();
    const form = done.locator(".order-review form");
    for (const value of ["", "   "]) {
        await form.locator("textarea").fill(value);
        await form.locator("button").click();
        await form.locator(".field-error").first().waitFor();
        assert.ok(await form.evaluate(node => {
            const rect = selector => node.querySelector(selector).getBoundingClientRect();
            const error = rect(".field-error");
            return error.top >= rect("textarea").bottom && error.bottom <= rect(".field-hint").top &&
                error.top >= 0 && error.bottom <= innerHeight;
        }), "B-M02 error outside visible field area");
    }
    assert.equal(await prisma.review.count(), 0);
    assert.ok(![...counts.keys()].some(key => key.includes(" POST ")));
    const second = await session("buyer");
    await prepareBid(buyer, quote.id);
    await buyer.locator(".confirm-dialog").getByText("Xem lại").click();
    assert.equal([...counts.keys()].filter(key => key.includes("/accept ")).length, 0);
    await Promise.all([buyer, second].map(page => prepareBid(page, quote.id)));
    const responses = await Promise.all([buyer, second].map(async page => {
        const pending = page.waitForResponse(r => r.url().endsWith("/accept"));
        await page.locator(".confirm-dialog").getByText("Chốt báo giá", { exact: true }).click();
        return (await pending).status();
    }));
    console.log("B-M06", responses);
    assert.deepEqual(responses.sort(), [200, 409]);
    const writes = [...counts].filter(([key]) => / (POST|PATCH|PUT|DELETE) /.test(key));
    assert.equal(writes.reduce((sum, [, n]) => sum + n, 0), 2);
    assert.ok(writes.every(([key]) => key.includes("/accept ")));
    assert.equal(await prisma.orderAssignment.count({ where: { quotationRequestId: quote.id } }), 1);
    assert.equal((await prisma.quotationRequest.findUniqueOrThrow({ where: { id: quote.id } })).status, "BUYER_ACCEPTED");
} finally {
    await browser?.close();
    console.log(Object.fromEntries(counts));
    server.closeAllConnections();
    server.close();
    await prisma.$disconnect();
}
