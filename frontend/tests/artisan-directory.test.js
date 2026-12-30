import assert from "node:assert/strict";
import test from "node:test";
import { renderArtisans } from "../src/pages/artisan-profile.page.js";
import { verifiedWorkshopPath } from "../src/site-paths.js";

// Only what the directory touches: any selector finds its own element, and markup yields the pager's three children.
class Element extends EventTarget {
  children = [];
  dataset = {};
  found = new Map();
  set innerHTML(_) { this.children = [new Element(), new Element(), new Element()]; }
  get childElementCount() { return this.children.length; }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  append(...nodes) { this.children.push(...nodes.flatMap(node => node.fragment ? node.children : [node])); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  querySelector(selector) {
    if (!this.found.has(selector)) this.found.set(selector, new Element());
    return this.found.get(selector);
  }
  setAttribute() {}
  insertAdjacentHTML() {}
  matches() { return false; }
  remove() {}
}

const walk = node => typeof node === "string" ? [node] : [node, ...node.children.flatMap(walk)];
const textOf = node => walk(node).map(item => typeof item === "string" ? item : item.textContent ?? "").join("\n");

test("#75: the verified workshop directory lists each workshop with its visitor wording", async t => {
  const previous = { document: globalThis.document, window: globalThis.window, location: globalThis.location };
  t.after(() => Object.assign(globalThis, previous));
  const body = new Element();
  Object.assign(globalThis, {
    document: {
      body,
      activeElement: body,
      createElement: () => new Element(),
      createElementNS: () => new Element(),
      createDocumentFragment: () => Object.assign(new Element(), { fragment: true }),
    },
    window: Object.assign(new EventTarget(), { scrollY: 0, scrollTo() {} }),
    location: { search: "" },
  });
  const workshop = {
    id: "w-1", workshopName: "Xưởng Kiểm Thử", address: "Nha Xá", isOpenForVisitors: true, openingHours: "08:00–17:00",
  };
  // The reference list below the directory is not under test, so its request stays pending.
  t.mock.method(globalThis, "fetch", url => String(url).includes("storefront=true")
    ? Promise.resolve(Response.json({ data: [workshop], pagination: { page: 1, hasNext: false } }))
    : new Promise(() => {}));

  const container = new Element();
  renderArtisans(container);
  await new Promise(resolve => setTimeout(resolve, 20));

  const directory = container.querySelector(".workshop-directory-container");
  const text = textOf(directory);
  assert.match(text, /Xưởng Kiểm Thử/);
  assert.match(text, /Có nhận khách · Giờ tham quan: 08:00–17:00/);
  assert.ok(walk(directory).some(node => node.href === verifiedWorkshopPath("w-1")), "links to the profile");
});
