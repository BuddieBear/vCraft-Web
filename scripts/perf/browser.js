import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const size = Number(process.argv[2]);
const output = process.argv[3];
if (![100, 500, 1000].includes(size) || !output) throw new Error("usage: browser.js <100|500|1000> <output.json>");
const base = "http://127.0.0.1:5193";
const url = base + "/danh-muc?mua=1";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ? resolve(process.env.PLAYWRIGHT_PATH) : "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const report = {
  sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), base, size, chromium: browser.version(),
  viewport: { width: 1365, height: 900 }, runs: []
};

function observe() {
  const metrics = window.__p3 = { lcp: null, cls: 0 };
  let first = 0, last = 0, score = 0;
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      metrics.lcp = entry.startTime;
      metrics.lcpElement = entry.url || entry.element?.tagName;
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue;
      const t = entry.startTime;
      if (!score || t - last >= 1000 || t - first >= 5000) {
        first = t;
        score = 0;
      }
      last = t;
      score += entry.value;
      metrics.cls = Math.max(metrics.cls, score);
    }
  }).observe({ type: "layout-shift", buffered: true });
}

async function scenario(page, row) {
  page.setDefaultTimeout(6000);
  await page.addInitScript(observe);
  page.on("response", response => {
    if (response.status() >= 500) row.errors.push([response.status(), response.url()]);
  });
  page.on("pageerror", error => row.errors.push(error.message));
  async function grid(key, action, number = 1) {
    const start = performance.now();
    const [response] = await Promise.all([
      page.waitForResponse(r => {
        const u = new URL(r.url());
        return u.origin === base && u.pathname === "/api/products" && u.searchParams.get("limit") === "12";
      }), action()
    ]);
    assert.equal(response.status(), 200);
    const params = new URL(response.url()).searchParams;
    assert.equal(params.get("page"), String(number));
    assert.equal(params.get("storefront"), "true");
    assert.equal(params.get("q"), ["search", "filter"].includes(key) ? "Lụa Vân" : null);
    assert.equal(params.get("inStock"), key === "filter" ? "true" : null);
    const { data, pagination } = await response.json();
    assert.equal(data.length, 12);
    assert.equal(new Set(data.map(item => item.id)).size, 12);
    assert.equal(pagination.hasNext, true);
    for (const item of data) {
      assert.match(item.slug, /^perf-[a-z0-9_]+-\d{4}$/);
      assert.ok(Number(item.slug.slice(-4)) <= size);
      if (params.has("q")) assert.ok(item.name.includes("Lụa Vân"));
      if (key === "filter") assert.ok(item.stockQuantity > 0);
    }
    await page.locator(".product-grid:not([aria-busy=true]) .product-card").first().waitFor();
    const links = await page.locator(".product-grid .product-card a.product-open").evaluateAll(nodes => nodes.map(n => n.pathname));
    assert.deepEqual(links, data.map(item => "/san-pham/" + item.slug));
    assert.equal(await page.locator(".pagination [aria-current]").textContent(), "Trang " + number);
    assert.equal(await page.locator('.pagination [data-step="-1"]').isDisabled(), number === 1);
    assert.ok(await page.locator('.pagination [data-step="1"]').isEnabled());
    row.steps[key] = { ms: performance.now() - start, cards: links.length, links };
    return data;
  }
  async function load(key) {
    await grid(key, () => page.goto(url, { waitUntil: "domcontentloaded" }));
    const options = page.locator('#catalog-workshop option:not([value=""])');
    await options.nth(9).waitFor({ state: "attached" });
    row.workshops = await options.count();
    assert.equal(row.workshops, 10);
    await page.waitForFunction(() => {
      const images = [...document.querySelectorAll(".product-grid img")].filter(i => i.getBoundingClientRect().top < innerHeight);
      return images.length && images.every(i => i.complete && i.naturalWidth > 0);
    });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForTimeout(300);
    const metrics = await page.evaluate(() => {
      const images = performance.getEntriesByType("resource").filter(e => e.initiatorType === "img");
      return { ...window.__p3, sampleMs: performance.now(), images: images.length,
        imageBytes: images.reduce((sum, e) => sum + e.transferSize, 0),
        encodedImageBytes: images.reduce((sum, e) => sum + e.encodedBodySize, 0) };
    });
    row[key] = metrics;
    assert.ok(metrics.lcp > 0 && metrics.images > 0);
    if (size === 500 && process.env.PERF_CHECK_CLS === "1") {
      assert.ok(metrics.cls <= 0.1, `catalog CLS ${metrics.cls} exceeds 0.1`);
    }
  }
  await load("cold");
  await load("warm");
  assert.deepEqual(row.steps.cold.links, row.steps.warm.links);
  await grid("search", () => page.locator("#catalog-search").fill("Lụa Vân"));
  await grid("filter", () => page.locator("#catalog-in-stock").check());
  await grid("clear", () => page.locator("#clear-catalog").click());
  assert.deepEqual(row.steps.clear.links, row.steps.cold.links);
  const [product] = await grid("next", () => page.locator('.pagination [data-step="1"]').click(), 2);
  assert.equal(new Set([...row.steps.clear.links, ...row.steps.next.links]).size, 24);
  const start = performance.now();
  await page.locator(".product-grid a.product-open").first().click();
  const add = page.getByRole("button", { name: /Thêm vào giỏ/ });
  await add.waitFor();
  assert.equal(new URL(page.url()).pathname, "/san-pham/" + product.slug);
  row.steps.detail = { ms: performance.now() - start, slug: product.slug };
  const cartStart = performance.now();
  await add.click();
  assert.equal(await page.locator("#cart-count").textContent(), "1");
  await page.locator("#cart-button").click();
  await page.locator('#cart-dialog[open] li[data-product="' + product.id + '"]').waitFor();
  row.steps.cart = { ms: performance.now() - cartStart, quantity: 1 };
  assert.deepEqual(row.errors, []);
}
try {
  for (let run = 1; run <= 5; run++) {
    const context = await browser.newContext({ viewport: report.viewport, serviceWorkers: "block" });
    const row = { run, steps: {}, errors: [] };
    report.runs.push(row);
    try {
      await scenario(await context.newPage(), row);
      row.pass = true;
    } catch (error) {
      row.pass = false;
      row.errors.push(error.stack);
      throw error;
    } finally {
      await context.close();
      await writeFile(output, JSON.stringify(report, null, 2) + "\n");
    }
  }
} finally {
  await browser.close();
}
