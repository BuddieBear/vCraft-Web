import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import { renderBatchPage, renderProductProductionPage } from "../../backend/src/presenters/traceability.presenter.js";
import { batchTracePath, signInPath, sitePaths } from "../src/site-paths.js";

const frontend = new URL("../", import.meta.url);
const origin = "https://vcraft.test";
const accessibility = "/src/styles/phase6-accessibility.css";
const storefront = readFileSync(new URL("index.html", frontend), "utf8");

function tagAttributes(html, name) {
  return Array.from(html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi")), ([tag]) => {
    const attributes = tag.matchAll(/\s+([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g);
    return new Map(Array.from(attributes, ([, key, doubleQuoted, singleQuoted, unquoted]) => [
      key.toLowerCase(), doubleQuoted ?? singleQuoted ?? unquoted ?? "",
    ]));
  });
}

function localStylesheets(html, pagePath) {
  const styles = [];
  const pageUrl = new URL(pagePath, origin);
  for (const attributes of tagAttributes(html, "link")) {
    if (!attributes.get("rel")?.toLowerCase().split(/\s+/).includes("stylesheet")) continue;
    const href = attributes.get("href");
    assert.ok(href, "Stylesheet links must have an href");
    const url = new URL(href, pageUrl);
    if (url.origin === origin) styles.push(url.pathname);
  }
  return styles;
}

function cssRules(path) {
  const css = readFileSync(new URL(`.${path}`, frontend), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  return Array.from(css.matchAll(/([^{}]+)\{(?=([^{}]*))/g), ([, selectors, declarations]) => ({
    selectors: selectors.split(",").map(selector => selector.trim()),
    declarations,
  }));
}

test("storefront, sign-in, and standalone QR pages link existing local styles once", () => {
  const product = { slug: "silk-sample", name: "Silk sample", artisan: { workshopName: "Sample workshop" } };
  const batch = { product, batchCode: "TEST-01", logs: [] };
  const pages = [
    [sitePaths.wholesale, storefront],
    [signInPath, readFileSync(new URL("login.html", frontend), "utf8")],
    [`/trace/product/${product.slug}`, renderProductProductionPage(product, false, origin)],
    [batchTracePath(batch.batchCode), renderBatchPage(batch, origin)],
  ];
  for (const [page, html] of pages) {
    const styles = localStylesheets(html, page);
    const baseIndex = styles.indexOf("/src/styles/main.css");
    assert.ok(baseIndex >= 0 && styles.indexOf(accessibility) > baseIndex, `${page} must load the accessibility stylesheet after main.css`);
    const seen = new Set();
    for (const path of styles) {
      assert.ok(!seen.has(path), `${page} links ${path} more than once`);
      assert.ok(statSync(new URL(`.${path}`, frontend), { throwIfNoEntry: false })?.isFile(), `${page} links a missing stylesheet: ${path}`);
      seen.add(path);
    }
  }
});

test("the storefront cart starts closed and unqualified dialog rules do not show it", () => {
  const cart = tagAttributes(storefront, "dialog").find(attributes => attributes.get("id") === "cart-dialog");
  assert.ok(cart, "The storefront must include the cart dialog");
  assert.equal(cart.has("open"), false, "The cart must start closed");

  const cartSelector = /^(?:dialog|#cart-dialog|\.cart-dialog|\.dialog)(?:#cart-dialog|\.cart-dialog|\.dialog)*$/;
  for (const path of localStylesheets(storefront, sitePaths.wholesale)) {
    for (const { selectors, declarations } of cssRules(path)) {
      const selector = selectors.find(candidate => cartSelector.test(candidate));
      if (!selector) continue;
      for (const [, display] of declarations.matchAll(/(?:^|;)\s*display\s*:\s*([^;!]+)(?:\s*!important)?/gi)) {
        assert.equal(display.trim().toLowerCase(), "none", `${path} sets display on ${selector} even when the cart is closed`);
      }
    }
  }
});

test("keyboard focus outlines stay at least 3px wide on controls and the main-content target", () => {
  const rules = cssRules(accessibility);
  for (const selector of [":focus-visible", "#main-content:focus-visible"]) {
    const rule = rules.find(rule => rule.selectors.includes(selector));
    const width = rule?.declarations.match(/(?:^|;)\s*outline-width\s*:\s*([\d.]+)px\b/)?.[1];
    assert.ok(Number(width) >= 3, `${selector} must have a focus outline at least 3px wide`);
  }
});
