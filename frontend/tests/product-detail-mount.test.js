// Mounts the whole product page: a render error is caught and shown as a retry box, so source checks cannot see it.
import assert from "node:assert/strict";
import test from "node:test";
import { mountProductDetail } from "../src/pages/product-detail.page.js";

// Accepts any DOM call; `overrides` pins the few members the test reads back.
function stub(overrides = {}) {
  const members = new Map(Object.entries(overrides));
  return new Proxy(function () {}, {
    get(_, key) {
      if (key === "then") return undefined;
      if (key === Symbol.iterator) return () => [][Symbol.iterator]();
      if (key === Symbol.toPrimitive) return () => "";
      if (!members.has(key)) members.set(key, stub());
      return members.get(key);
    },
    set: (_, key, value) => (members.set(key, value), true),
    apply: () => stub(),
  });
}

async function mount(product, reference) {
  const appended = [];
  const nodes = new Map([[".detail-actions", stub({ append: (...items) => appended.push(...items), querySelectorAll: () => [] })]]);
  const section = stub({ querySelector: selector => nodes.get(selector) ?? nodes.set(selector, stub()).get(selector) });
  const saved = { document: globalThis.document, location: globalThis.location, fetch: globalThis.fetch };
  globalThis.document = stub({ referrer: "" });
  globalThis.location = { origin: "http://localhost", search: "" };
  globalThis.fetch = async url => Response.json({ data: /by-slug|reference\/products/.test(url) ? product : [] });
  try {
    await mountProductDetail(section, { slug: product.slug, reference }, () => {}, { profile: null, onChange: () => () => {} });
  } finally {
    Object.assign(globalThis, saved);
  }
  return appended.map(node => String(typeof node.textContent === "string" ? node.textContent : node.type));
}

const base = { slug: "lua-van", name: "Lụa vân", price: "250000", description: "", productionSteps: [] };

test("a shelf product with a raw material still gets its quantity picker and cart button", async () => {
  const controls = await mount({ ...base, mediaUrls: [], pricingMode: "FIXED", saleUnit: "METER", stockQuantity: 5, rawMaterial: "Tơ tằm", artisan: { id: "a1", workshopName: "Xưởng" } }, false);
  assert.ok(controls.includes("button"), controls.join(" | "));
  assert.ok(controls.includes("Đặt sỉ theo mẫu"), controls.join(" | "));
});

test("a reference product still offers the quote request", async () => {
  const controls = await mount({ ...base, type: "Khăn", workshopName: "Cơ sở", workshopSlug: "co-so" }, true);
  assert.ok(controls.includes("Yêu cầu báo giá / Đặt sỉ mẫu này"), controls.join(" | "));
});
