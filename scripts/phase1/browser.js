import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";

const target = new URL(process.env.DATABASE_URL);
assert.ok(process.env.NODE_ENV === "test" && process.env.DATABASE_DIALECT === "postgresql" &&
    process.env.MIGRATION_DATABASE_URL === process.env.DATABASE_URL && !target.search && !target.hash &&
    target.protocol === "postgresql:" && ["127.0.0.1", "localhost"].includes(target.hostname) &&
    /^\/vcraft_orm_test_phase0_ui[a-z0-9_]+$/.test(target.pathname));
const { chromium } = createRequire(import.meta.url)("playwright-core");
const { app } = await import("../../backend/src/app.js");
const { prisma } = await import("../../backend/src/database/prisma.js");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const baseURL = "http://127.0.0.1:" + server.address().port;
let browser;
async function open(identifier, path) {
    const context = await browser.newContext({ baseURL, reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
    if (identifier) {
        const login = await context.request.post("/api/auth/login", {
            data: { identifier, password: process.env.SEED_DEMO_PASSWORD },
        });
        assert.equal(login.status(), 200, identifier);
        await context.addInitScript(token => sessionStorage.setItem("vcraft-access-token", token),
            (await login.json()).data.accessToken);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.route("**/*", route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
    assert.equal((await page.goto(path)).status(), 200, path);
    return page;
}

async function checkResubmit() {
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
    const user = await prisma.user.create({ data: {
        fullName: "QA Phase 1", username: "qa-reject", email: "qa-reject@example.invalid",
        passwordHash: admin.passwordHash, role: "ARTISAN",
    } });
    const shop = await prisma.artisanProfile.create({ data: {
        userId: user.id, workshopName: "QA Phase 1 rejected", latitude: 20.64, longitude: 105.97,
        address: "QA only", verificationStatus: "REJECTED", rejectionReason: "QA",
    } });
    const page = await open(user.username, "/xuong-cua-toi");
    const endpoint = "/api/artisans/me/resubmit";
    const posts = [];
    page.on("request", r => {
        if (r.method() === "POST" && new URL(r.url()).pathname === endpoint) posts.push(r);
    });
    const submit = page.locator(".workshop-status-banner.is-rejected button");
    await submit.waitFor();
    assert.equal(await submit.innerText(), "Nộp lại hồ sơ để duyệt");
    const held = Promise.withResolvers();
    await page.route("**" + endpoint, async route => {
        await held.promise;
        await route.continue();
    });
    const response = page.waitForResponse(r => r.url() === baseURL + endpoint && r.request().method() === "POST");
    try {
        await Promise.all([page.waitForRequest(baseURL + endpoint), submit.click()]);
        assert.equal(await submit.isDisabled(), true);
        await submit.evaluate(button => button.click());
        assert.equal(posts.length, 1);
    } finally {
        held.resolve();
    }
    assert.equal((await response).status(), 200);
    await page.locator(".workshop-status-banner.is-pending").waitFor();
    assert.equal(posts.length, 1);
    const updated = await prisma.artisanProfile.findUniqueOrThrow({ where: { id: shop.id } });
    assert.equal(updated.verificationStatus, "PENDING");
    assert.equal(updated.reviewVersion, shop.reviewVersion + 1);
    const notices = await prisma.notification.findMany({ where: { message: shop.workshopName }, select: { userId: true } });
    assert.deepEqual(notices, [{ userId: admin.id }]);
    console.log("B-M17 repeated activation while pending, one POST, one revision, one admin notification");
}

async function followLink(page, link, destination, heading, title) {
    assert.equal(await link.getAttribute("href"), destination);
    const [response] = await Promise.all([
        page.waitForResponse(r => r.url() === baseURL + destination && r.request().isNavigationRequest()),
        link.click(),
    ]);
    assert.equal(response.status(), 200, destination);
    await page.waitForURL(baseURL + destination);
    await page.locator(heading).filter({ hasText: title }).waitFor();
}

async function checkLinks() {
    const internal = await prisma.product.findUniqueOrThrow({
        where: { slug: "qa-silk-1" }, include: { artisan: { include: { user: true } } },
    });
    const visible = await prisma.product.findUniqueOrThrow({ where: { slug: "qa-silk-0" } });
    const dashboard = await open("admin", "/quan-tri");
    for (const [name, id, publicLink] of [
        [internal.artisan.workshopName, internal.artisanId, false], ["QA Phase 0", visible.artisanId, true],
    ]) {
        const row = dashboard.locator(".dashboard-table tbody tr").filter({ hasText: name });
        await row.waitFor();
        assert.equal(await row.locator('a[href="/ho-so-xuong?xuong=' + id + '"]').count(), Number(publicLink));
    }
    for (const [username, isPublic] of [[internal.artisan.user.username, false], ["phase0qa", true]]) {
        const page = await open(username, "/xuong-cua-toi");
        await page.locator(".workshop-product").first().waitFor();
        const profile = page.getByRole("link", { name: "Hồ sơ xưởng công khai", exact: true });
        const products = page.locator('.workshop-product a[href^="/san-pham/"]');
        assert.equal(await profile.count(), Number(isPublic));
        assert.equal(await products.count(), Number(isPublic));
        assert.ok(await page.getByRole("button", { name: "Ẩn sản phẩm", exact: true }).count());
        if (isPublic) {
            assert.equal(await products.getAttribute("href"), "/san-pham/qa-silk-0");
            await profile.click();
            await page.getByRole("heading", { name: "QA Phase 0", exact: true }).first().waitFor();
        } else {
            const guide = page.locator(".workshop-product").filter({ hasText: internal.name })
                .getByRole("link", { name: "Xem trang quy trình", exact: true });
            await followLink(page, guide, "/trace/product/qa-silk-1", "#trace-title", internal.name);
        }
    }
    const guest = await open(null, "/tin-tuc");
    const directory = await guest.request.get("/api/artisans?storefront=true");
    assert.equal(directory.status(), 200);
    assert.deepEqual((await directory.json()).data.map(shop => shop.id), [visible.artisanId]);
    await guest.locator('a[href="/tin-tuc/qa-tham-quan-xuong"]').first().click();
    await guest.locator("#news-title").filter({ hasText: "[Minh họa]" }).waitFor();
    for (const [slug, destination] of [["qa-silk-0", "/san-pham/qa-silk-0"], ["qa-silk-1", "/danh-muc"]]) {
        assert.equal((await guest.goto("/trace/product/" + slug)).status(), 200);
        const back = guest.locator(".trace-header .text-link");
        if (slug === visible.slug) await followLink(guest, back, destination, "#detail-title", visible.name);
        else await followLink(guest, back, destination, "#catalog-title", "Mẫu lụa Nha Xá");
    }
    assert.equal((await guest.request.get("/san-pham/qa-no-such-product")).status(), 404);
    const internalLink = await guest.request.get("/san-pham/qa-silk-1", { maxRedirects: 1 });
    assert.equal(internalLink.status(), 200);
    assert.equal(new URL(internalLink.url()).pathname, "/trace/product/qa-silk-1");
    console.log("B-H02/B-H03/#14 dashboard, workshop, public news and QR destinations");
}

async function checkAccount() {
    const page = await open("buyer", "/nhat-ky-lo");
    await page.locator('#header[data-role="BUYER"]').waitFor();
    await page.locator("#account-button").click();
    await page.getByText("Chỉnh sửa thông tin cá nhân", { exact: true }).click();
    const profile = page.locator("[data-profile-form]");
    await profile.locator('[name="phone"]').fill("123");
    await profile.locator('[type="submit"]').click();
    await profile.getByRole("alert").filter({ hasText: "Số điện thoại phải có từ 8 đến 15 chữ số." }).waitFor();
    const guest = await open(null, "/dang-nhap");
    await guest.locator(".sign-in-forgot").click();
    await guest.locator(".reset-manual-token summary").click();
    const tokenInput = guest.locator("#manual-reset-token");
    assert.equal(await tokenInput.getAttribute("type"), "text");
    await tokenInput.fill("invalid");
    await guest.locator("#reset-token-form button").click();
    await guest.locator("#reset-token-form [role=alert]").waitFor();
    await guest.locator(".sign-in-forgot").click();
    assert.equal(await tokenInput.inputValue(), "");
    await guest.locator(".sign-in-forgot").click();
    // Capture the local transport in memory without writing the reset link to QA logs.
    const originalInfo = console.info;
    const port = process.env.PORT;
    let link;
    try {
        delete process.env.NODE_ENV;
        process.env.PORT = String(server.address().port);
        console.info = (...args) => { link = args.join(" ").match(/http:\/\/127\.0\.0\.1:\d+\/dang-nhap#reset=[\w-]+/)?.[0] ?? link; };
        for (const identifier of ["missing-qa", "buyer"]) {
            await guest.locator('#reset-request-form [name="identifier"]').fill(identifier);
            const [result] = await Promise.all([
                guest.waitForResponse(baseURL + "/api/auth/password/reset/request"),
                guest.locator("#reset-request-form button").click(),
            ]);
            assert.equal(result.status(), 200);
            assert.deepEqual(await result.json(), { data: { accepted: true } });
            if (identifier === "missing-qa") assert.ok(!link);
        }
    } finally {
        console.info = originalInfo;
        process.env.NODE_ENV = "test";
        if (port === undefined) delete process.env.PORT;
        else process.env.PORT = port;
    }
    assert.ok(link?.startsWith(baseURL + "/dang-nhap#reset="), "Missing local recovery link");
    await guest.getByText(/cửa sổ chạy máy chủ/).waitFor();
    await guest.locator(".reset-manual-token summary").click();
    await tokenInput.fill(link);
    await guest.locator("#reset-token-form button").click();
    const password = randomBytes(24).toString("hex");
    await guest.locator('[name="newPassword"]').fill(password);
    await guest.locator('[name="confirmPassword"]').fill(password);
    await guest.locator("#reset-confirm-form button").click();
    await guest.getByText("Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu mới.", { exact: true }).waitFor();
    const login = await guest.request.post("/api/auth/login", { data: { identifier: "buyer", password } });
    assert.equal(login.status(), 200);
    console.log("B-H01/B-L02/B-L03 profile feedback, invalid link, local reset and login");
}

try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    await checkResubmit();
    await checkAccount();
    await checkLinks();
} finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await prisma.$disconnect();
}
