import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const url = new URL(process.env.DATABASE_URL);
assert.ok(process.env.NODE_ENV === "test" && url.protocol === "postgresql:" &&
    ["127.0.0.1", "localhost"].includes(url.hostname) &&
    /^\/vcraft_orm_test_phase0_ui[a-z0-9_]+$/.test(url.pathname) && !url.search && !url.hash &&
    process.env.DATABASE_DIALECT === "postgresql" && process.env.MIGRATION_DATABASE_URL === process.env.DATABASE_URL,
    "Use matching local Phase 0 UI PostgreSQL URLs and DATABASE_DIALECT=postgresql.");
const { app } = await import("../../backend/src/app.js");
const { prisma } = await import("../../backend/src/database/prisma.js");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const baseURL = "http://127.0.0.1:" + server.address().port;
const apiDelayMs = 200;
const requests = [];
const apiHolds = new Map();
const streamPath = "/api/notifications/stream";
const writeMethods = new Set(["POST", "PATCH", "PUT", "DELETE"]);
const confirmLabel = "Chốt báo giá";
let browser;

async function session(label, identifier) {
    const context = await browser.newContext({ baseURL, reducedMotion: "reduce" });
    if (identifier) {
        const response = await context.request.post("/api/auth/login", {
            data: { identifier, password: process.env.SEED_DEMO_PASSWORD },
        });
        assert.equal(response.status(), 200, label + " login");
        await context.addInitScript(token => sessionStorage.setItem("vcraft-access-token", token),
            (await response.json()).data.accessToken);
    }
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const pending = new Map();
    page.on("request", request => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
            for (const entry of pending.values()) entry.navigating = true;
        }
        const target = new URL(request.url());
        if (target.origin !== baseURL || !target.pathname.startsWith("/api/")) return;
        const entry = { session: label, method: request.method(), path: target.pathname, query: target.search };
        requests.push(entry);
        pending.set(request, entry);
    });
    page.on("response", response => {
        const entry = pending.get(response.request());
        if (entry) entry.status = response.status();
    });
    page.on("requestfinished", request => pending.delete(request));
    page.on("requestfailed", request => {
        const entry = pending.get(request);
        if (!entry) return;
        entry.failure = request.failure()?.errorText ?? "unknown failure";
        pending.delete(request);
    });
    await page.route("**/*", async route => {
        const request = route.request();
        const target = new URL(request.url());
        if (target.origin !== baseURL) return route.abort();
        if (target.pathname.startsWith("/api/")) {
            const held = apiHolds.get(request.method() + " " + target.pathname);
            await delay(apiDelayMs);
            // Hold selected calls until the browser has produced the evidence for this step.
            await held;
        }
        await route.continue();
    });
    return page;
}

function apiRequest(method, path) {
    return request => {
        const target = new URL(request.url());
        return target.origin === baseURL && request.method() === method && target.pathname === path;
    };
}

async function withApiHeld(method, path, check) {
    const key = method + " " + path;
    const hold = Promise.withResolvers();
    apiHolds.set(key, hold.promise);
    try {
        await check();
    } finally {
        apiHolds.delete(key);
        hold.resolve();
    }
}

function writes() {
    return requests.filter(entry => writeMethods.has(entry.method));
}

function isNavigationAbort({ method, failure, navigating }) {
    return navigating && method === "GET" && failure === "net::ERR_ABORTED";
}

function logRequests() {
    const responses = {};
    const navigationAborts = {};
    const sseNavigationAborts = {};
    const requestFailures = {};
    for (const { session, method, path, query, status, failure, navigating } of requests) {
        const key = [session, method, path + query].join(" ");
        if (status !== undefined) responses[key + " " + status] = (responses[key + " " + status] ?? 0) + 1;
        if (!failure) continue;
        const aborts = path === streamPath ? sseNavigationAborts : navigationAborts;
        const target = isNavigationAbort({ method, failure, navigating }) ? aborts : requestFailures;
        target[key + " " + failure] = (target[key + " " + failure] ?? 0) + 1;
    }
    console.log({ apiDelayMs, responses, navigationAborts, sseNavigationAborts, requestFailures });
}

async function visit(page, path) {
    const response = await page.goto(path);
    assert.equal(response?.status(), 200, path + " document status");
    const current = new URL(page.url());
    const expected = new URL(path, baseURL);
    assert.equal(current.pathname, expected.pathname);
    for (const [name, value] of expected.searchParams) assert.equal(current.searchParams.get(name), value);
}

async function assertInViewport(locator, label) {
    const visible = await locator.evaluate(node => {
        const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
        if (width <= 0 || height <= 0 || left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) return false;
        for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
            const style = getComputedStyle(parent);
            const bounds = parent.getBoundingClientRect();
            const x = bounds.left + parent.clientLeft;
            const y = bounds.top + parent.clientTop;
            if (style.overflowX !== "visible" && (left < x - 1 || right > x + parent.clientWidth + 1)) return false;
            if (style.overflowY !== "visible" && (top < y - 1 || bottom > y + parent.clientHeight + 1)) return false;
        }
        return node.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    });
    assert.ok(visible, label + " is outside the visible viewport or covered");
}

async function checkKeyboard(page, marker, label) {
    await marker.waitFor({ state: "visible" });
    const skip = page.locator(".skip-link");
    const brand = page.locator("#header a.brand");
    await skip.focus();
    await page.keyboard.press("Tab");
    assert.ok(await brand.evaluate(node => node.matches(":focus-visible")), label + " Tab focus");
    await assertInViewport(brand, label + " focused brand");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await skip.evaluate(node => node.matches(":focus-visible")), label + " Shift+Tab focus");
    await assertInViewport(skip, label + " focused skip link");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, label + " horizontal overflow " + overflow);
    console.log(label, { overflow, tab: "brand", shiftTab: "skip link" });
}

function confirmDialog(page) {
    return page.getByRole("alertdialog", { name: "Chốt báo giá đã chọn?", exact: true });
}

function bidSubmit(page) {
    // The second submit button asks BQL to propose the split.
    return page.locator('form:has(input[name="bid"]) button[type="submit"]:not([data-submit-mode])');
}

async function prepareBid(page, path, bidId) {
    await visit(page, path);
    await page.locator('input[name="bid"][value="' + bidId + '"]').check();
    await bidSubmit(page).click();
    await confirmDialog(page).waitFor();
    assert.equal(await bidSubmit(page).textContent(), confirmLabel);
    assert.equal(await bidSubmit(page).getAttribute("aria-busy"), null, "B-M06 locked submit before confirmation");
    assert.equal(await bidSubmit(page).evaluate(button => button.disabled || !!button.closest("[inert]")), false,
        "B-M06 disabled the form before confirmation");
}

try {
    const quote = await prisma.quotationRequest.findFirstOrThrow({
        where: { title: "QA ARTISANS_BIDDING" }, include: { bids: true },
    });
    const order = await prisma.retailOrder.findUniqueOrThrow({ where: { orderCode: "QA-DONE" } });
    const reviews = () => prisma.review.count({ where: { retailOrderId: order.id } });
    const assignments = () => prisma.orderAssignment.findMany({ where: { quotationRequestId: quote.id } });
    const quoteStatus = async () => (await prisma.quotationRequest.findUniqueOrThrow({ where: { id: quote.id } })).status;
    assert.equal(quote.status, "ARTISANS_BIDDING", "Use a fresh Phase 0 UI fixture");
    assert.equal(order.buyerId, quote.buyerId, "The order and quote fixtures should belong to the same buyer");
    assert.equal(quote.bids.length, 1);
    const [bid] = quote.bids;
    assert.equal(bid.status, "SUBMITTED");
    assert.equal((await assignments()).length, 0);
    assert.equal(await reviews(), 0);

    browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
    console.log("Chrome", browser.version(), "Node", process.version);
    const guest = await session("guest");
    const buyer = await session("buyer-1", "buyer");
    const admin = await session("admin", "admin");
    const artisan = await session("artisan", "phase0qa");
    const catalogPath = "/danh-muc?mua=1";
    const catalogProducts = guest.locator(".product-card").getByText("QA Silk 0", { exact: true });
    const historyTrigger = buyer.getByRole("button", { name: "Theo dõi đơn bán lẻ", exact: true });
    for (const [page, path, role, marker, endpoint, views] of [
        [guest, catalogPath, "GUEST", catalogProducts, "/api/products", [null]],
        [admin, "/dat-si", "ADMIN", admin.getByRole("heading", { name: quote.title, exact: true }).first(),
            "/api/wholesale/admin/quotes", [null]],
        [artisan, "/dau-thau", "ARTISAN", artisan.locator(".trade-content").getByText(quote.title, { exact: true }).first(),
            "/api/wholesale/open-quotes", [null, "mine"]],
        [buyer, "/nhat-ky-lo", "BUYER", historyTrigger, "/api/wholesale/journals", [null]],
    ]) {
        for (const width of [360, 390, 768, 1360, 1440]) {
            await page.setViewportSize({ width, height: 840 });
            const start = requests.length;
            const isList = (method, pathname, query) => method === "GET" && pathname === endpoint &&
                query.get("page") === "1" && query.get("limit") === (page === guest ? "12" : "10") &&
                (page !== guest || query.get("storefront") === "true");
            await Promise.all([
                ...views.map(view => page.waitForResponse(response => {
                    const { pathname, searchParams } = new URL(response.url());
                    return isList(response.request().method(), pathname, searchParams) && searchParams.get("view") === view;
                })),
                visit(page, path),
            ]);
            await page.locator('#header[data-role="' + role + '"]').waitFor({ state: "attached" });
            const label = role + " " + path + " " + width + "px";
            await checkKeyboard(page, marker, label);
            const lists = requests.slice(start).filter(r => isList(r.method, r.path, new URLSearchParams(r.query)));
            assert.equal(lists.length, views.length, label + " list request count");
            assert.ok(lists.every(r => r.status === 200), label + " list response");
        }
    }

    const internalProduct = guest.locator(".product-card").getByText("QA Silk 1", { exact: true });
    assert.equal(await internalProduct.count(), 0, "The guest storefront exposed the internal fixture");
    for (const [slug, expected] of [
        ["qa-silk-0?storefront=true", 200], ["qa-silk-1", 200], ["qa-silk-1?storefront=true", 404],
    ]) {
        const detail = await guest.request.get("/api/products/by-slug/" + slug);
        assert.equal(detail.status(), expected, slug);
        if (expected === 404) assert.equal((await detail.json()).error.code, "PRODUCT_NOT_FOUND");
        console.log("Guest product", slug, expected);
    }
    const aboutHeading = guest.locator("#about-title");
    await visit(guest, "/gioi-thieu");
    await aboutHeading.waitFor();
    await guest.goBack();
    assert.equal(guest.url(), baseURL + catalogPath);
    await catalogProducts.waitFor();
    assert.equal(await internalProduct.count(), 0, "Back exposed the internal fixture");
    await guest.goForward();
    assert.equal(new URL(guest.url()).pathname, "/gioi-thieu");
    await aboutHeading.waitFor();

    await buyer.setViewportSize({ width: 360, height: 800 });
    const ordersPath = "/api/retail/orders";
    const ordersGet = apiRequest("GET", ordersPath);
    const cart = buyer.locator("#cart-dialog:modal");
    const loading = cart.getByText("Đang tải lịch sử đơn hàng…", { exact: true });
    const historyHeading = cart.getByRole("heading", { name: "Lịch sử đơn hàng", exact: true });
    const [historyResponse] = await Promise.all([
        buyer.waitForResponse(response => ordersGet(response.request())),
        withApiHeld("GET", ordersPath, async () => {
            await Promise.all([buyer.waitForRequest(ordersGet), historyTrigger.press("Enter")]);
            await loading.waitFor({ state: "visible" });
            assert.equal(await historyHeading.count(), 0, "B-M13 showed order history before loading");
        }),
    ]);
    assert.equal(historyResponse.status(), 200, "B-M13 orders response");
    await cart.locator(".cart-orders h3:focus").waitFor();
    await assertInViewport(historyHeading, "B-M13 focused history heading");
    await loading.waitFor({ state: "hidden" });
    for (const code of ["QA-FULL", "QA-PART", "QA-DONE"]) {
        await cart.locator(".cart-order-card").getByText(code, { exact: true }).waitFor();
    }
    await assertInViewport(cart.locator(".cart-order-header strong").first(), "B-M13 first order code");
    assert.equal(requests.filter(entry => entry.session === "buyer-1" && entry.path === ordersPath).length, 1,
        "B-M13 orders request count");
    console.log("B-M13", { loadingWhileHeld: true, orderHistoryFocused: true, ordersGet: historyResponse.status() });

    const done = cart.locator(".cart-order-card").filter({ has: buyer.getByText("QA-DONE", { exact: true }) });
    await done.locator(".order-review summary").click();
    const form = done.locator(".order-review form");
    const comment = form.getByRole("textbox", { name: "Nhận xét", exact: true });
    const error = form.getByRole("alert").filter({ hasText: "Nhập nhận xét trước khi gửi." });
    const submit = form.getByRole("button", { name: "Gửi đánh giá", exact: true });
    for (const value of ["", "   "]) {
        await comment.fill(value);
        assert.equal(await comment.inputValue(), value);
        await error.waitFor({ state: "detached" });
        await submit.click();
        await error.waitFor();
        await assertInViewport(error, "B-M02 validation message");
        assert.equal(await comment.getAttribute("aria-invalid"), "true");
        assert.ok(await comment.evaluate(node => node.matches(":focus")), "B-M02 invalid textarea did not receive focus");
        const errorId = await error.getAttribute("id");
        assert.ok(errorId && (await comment.getAttribute("aria-describedby"))?.split(/\s+/).includes(errorId),
            "B-M02 the textarea does not describe its error");
        assert.ok(await form.evaluate(node => {
            const box = selector => node.querySelector(selector).getBoundingClientRect();
            const error = box(".field-error");
            return error.top >= box("textarea").bottom && error.bottom <= box(".field-hint").top;
        }), "B-M02 the error is outside the field and counter");
        assert.equal(writes().length, 0, "B-M02 submitted a write for invalid feedback");
        assert.equal(await reviews(), 0, "B-M02 saved an invalid review");
        console.log("B-M02", { commentLength: value.length, validationVisible: true, writes: 0, reviews: 0 });
    }

    const quotePath = "/dat-si/yeu-cau/" + quote.id;
    const acceptPath = "/api/wholesale/quotes/" + quote.id + "/accept";
    await prepareBid(buyer, quotePath, bid.id);
    assert.equal(writes().length, 0, "B-M06 sent a write before confirmation");
    await confirmDialog(buyer).getByRole("button", { name: "Xem lại", exact: true }).press("Enter");
    await confirmDialog(buyer).waitFor({ state: "hidden" });
    await bidSubmit(buyer).waitFor();
    assert.ok(await bidSubmit(buyer).isEnabled(), "B-M06 did not restore the submit button");
    assert.equal(writes().length, 0, "B-M06 sent a write after cancellation");
    assert.equal(await quoteStatus(), "ARTISANS_BIDDING");
    assert.equal((await assignments()).length, 0);

    const second = await session("buyer-2", "buyer");
    const buyers = [buyer, second];
    await Promise.all(buyers.map(page => prepareBid(page, quotePath, bid.id)));
    assert.equal(writes().length, 0, "B-M06 sent a write before either buyer confirmed");
    const acceptPost = apiRequest("POST", acceptPath);
    const [firstResponse, secondResponse] = await Promise.all([
        ...buyers.map(page => page.waitForResponse(response => acceptPost(response.request()))),
        withApiHeld("POST", acceptPath, async () => {
            const submitted = await Promise.all(buyers.map(async page => {
                const [request] = await Promise.all([
                    page.waitForRequest(acceptPost),
                    confirmDialog(page).getByRole("button", { name: confirmLabel, exact: true }).click(),
                ]);
                assert.equal(await bidSubmit(page).getAttribute("aria-busy"), "true",
                    "B-M06 did not lock submit while writing");
                return request.postDataJSON();
            }));
            assert.deepEqual(submitted[0], submitted[1], "B-M06 sessions submitted different bids");
            assert.deepEqual(submitted[0].bidIds, [bid.id]);
            assert.deepEqual(submitted[0].allocations, [{ bidId: bid.id, quantity: quote.targetQuantity }]);
            assert.equal(writes().length, 2, "B-M06 should have exactly two pending writes");
            assert.equal(await quoteStatus(), "ARTISANS_BIDDING", "B-M06 reached the backend before both writes were held");
        }),
    ]);
    const statuses = [firstResponse.status(), secondResponse.status()];
    assert.deepEqual([...statuses].sort(), [200, 409], "B-M06 accept statuses");
    const winner = statuses.indexOf(200);
    const { error: conflict } = await (winner === 0 ? secondResponse : firstResponse).json();
    assert.equal(conflict.code, "CONFLICT");
    await buyers[1 - winner].getByRole("status").filter({ hasText: conflict.message }).waitFor();
    await buyers[winner].waitForURL(baseURL + "/nhat-ky-lo/don-si/" + quote.id);
    await buyers[winner].locator(".quote-detail").getByRole("heading", { name: quote.title, exact: true }).waitFor();
    const acceptWrites = writes().sort((a, b) => a.session.localeCompare(b.session));
    assert.deepEqual(acceptWrites.map(({ session, status }) => [session, status]),
        [["buyer-1", statuses[0]], ["buyer-2", statuses[1]]], "B-M06 write count by session");
    assert.ok(acceptWrites.every(entry => entry.method === "POST" && entry.path === acceptPath && !entry.failure),
        "B-M06 unexpected write or transport failure");
    const allocated = await assignments();
    assert.equal(allocated.length, 1);
    assert.equal(allocated[0].bidId, bid.id);
    assert.equal(allocated[0].artisanId, bid.artisanId);
    assert.equal(allocated[0].allocatedQuantity, quote.targetQuantity);
    assert.equal(allocated[0].agreedPrice.toString(), bid.proposedPrice.toString());
    assert.equal((await prisma.bid.findUniqueOrThrow({ where: { id: bid.id } })).status, "ACCEPTED");
    assert.equal(await quoteStatus(), "BUYER_ACCEPTED");
    const shop = await prisma.artisanProfile.findUniqueOrThrow({ where: { id: bid.artisanId } });
    const notices = await prisma.notification.findMany({
        where: { type: "BID_ACCEPTED", message: quote.title }, select: { userId: true },
    });
    assert.deepEqual(notices, [{ userId: shop.userId }], "B-M06 expected one acceptance notice for the winning artisan");
    console.log("B-M06", { cancelWrites: 0, concurrentStatuses: statuses, assignments: allocated.length });

    const unexpectedFailures = requests.filter(entry => entry.failure && !isNavigationAbort(entry));
    assert.deepEqual(unexpectedFailures, [], "Unexpected API transport failures");
    const unexpectedStatuses = requests.filter(({ path, method, status }) =>
        status >= 400 && !(path === acceptPath && method === "POST" && status === 409));
    assert.deepEqual(unexpectedStatuses, [], "Unexpected API HTTP failures");
} finally {
    try {
        // Snapshot before browser shutdown cancels any remaining streams.
        logRequests();
        await browser?.close();
    } finally {
        server.closeAllConnections();
        server.close();
        await prisma.$disconnect();
    }
}
