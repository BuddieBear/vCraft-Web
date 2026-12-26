import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as flush } from "node:timers/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { renderHeroSlides } from "../src/pages/home.page.js";
import { mountNotificationBell } from "../src/components/notification-bell.js";
import { mountNotifications } from "../src/pages/notifications.page.js";
import { artisanView } from "../src/pages/wholesale/artisan.js";
import { buyerJournalView } from "../src/pages/wholesale/journal.js";

const srcRoot = fileURLToPath(new URL("../src/", import.meta.url));
const backendRoot = fileURLToPath(new URL("../../backend/src/", import.meta.url));

class Element extends EventTarget {
  children = [];
  dataset = {};
  attrs = {};
  hidden = false;
  disabled = false;
  open = false;
  isConnected = true;
  className = "";
  href = "";
  id = "";
  textValue = "";
  slots = new Map();

  constructor(tag = "div") {
    super();
    this.tag = tag.toLowerCase();
    this.classList = {
      add: (...names) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const name of names) if (name) set.add(name);
        this.className = [...set].join(" ");
      },
      remove: (...names) => {
        const remove = new Set(names);
        this.className = this.className.split(/\s+/).filter(name => name && !remove.has(name)).join(" ");
      },
      contains: name => this.className.split(/\s+/).filter(Boolean).includes(name),
    };
  }

  get textContent() {
    return this.textValue + this.children.map(node => (typeof node === "string" ? node : node.textContent ?? "")).join("");
  }
  set textContent(value) {
    this.textValue = String(value ?? "");
    this.children = [];
  }
  get childNodes() { return this.children; }
  get childElementCount() { return this.children.filter(node => typeof node !== "string").length; }
  get firstElementChild() { return this.children.find(node => typeof node !== "string") ?? null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  removeAttribute(name) { delete this.attrs[name]; }
  contains(node) {
    if (node === this) return true;
    return this.children.some(child => typeof child === "object" && child?.contains?.(node));
  }
  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; this.textValue = ""; }
  remove() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent(new Event("close")); }
  click() { this.dispatchEvent(new Event("click")); }
  matches(selector) {
    if (selector === this.tag) return true;
    if (selector === "[data-empty-state]") return this.dataset.emptyState === "true";
    if (selector === "[data-id]") return Boolean(this.dataset.id);
    if (selector === ".trade-card.is-unread") return this.classList.contains("is-unread");
    if (selector.startsWith('[data-id="') && selector.endsWith('"]')) {
      return this.dataset.id === selector.slice(10, -2);
    }
    return false;
  }
  querySelectorAll(selector) {
    const out = [];
    for (const child of this.children) {
      if (!child || typeof child !== "object") continue;
      if (child.matches(selector)) out.push(child);
      out.push(...child.querySelectorAll(selector));
    }
    return out;
  }
  querySelector(selector) {
    if (this.slots.has(selector)) return this.slots.get(selector);
    if (selector.startsWith(":scope > ")) {
      const tag = selector.slice(9);
      return this.children.find(child => child && typeof child === "object" && child.matches(tag)) ?? null;
    }
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function installDom(t) {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    body: new Element("body"),
    createElement: tag => new Element(tag),
    createElementNS: (_ns, tag) => new Element(tag),
  });
  for (const [key, value] of Object.entries({ window: win, document: doc, location: { hash: "" }, CSS: { escape: String } })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]);
  }
  return { win, doc };
}

test("home hero renders exactly one h1 on slide 1, h2 on slides 2-3, preloads hero-loom.webp, and avoids initial opacity delay", () => {
  const html = renderHeroSlides();
  const h1Matches = html.match(/<h1\b[^>]*>/g) || [];
  const h2Matches = html.match(/<h2\b[^>]*>/g) || [];
  assert.equal(h1Matches.length, 1);
  assert.match(h1Matches[0], /id="hero-title"/);
  assert.match(h1Matches[0], /class="hero-slide-title"/);
  assert.equal(h2Matches.length, 2);
  for (const tag of h2Matches) assert.match(tag, /class="hero-slide-title"/);

  const homeSource = readFileSync(join(srcRoot, "pages/home.page.js"), "utf8");
  assert.match(homeSource, /querySelector\("\.hero-slide-title,\s*h1"\)/);

  const siteRoutes = readFileSync(join(backendRoot, "routes/site.routes.js"), "utf8");
  assert.match(siteRoutes, /hero-loom\.webp>;\s*rel=preload;\s*as=image/);
  assert.match(siteRoutes, /hero-loom-small\.webp 640w,\s*\/public\/images\/hero-loom\.webp 1280w/);

  const css = readFileSync(join(srcRoot, "styles/main.css"), "utf8");
  assert.match(css, /\.hero \.hero-slide-title\s*\{/);
  assert.doesNotMatch(css, /\.hero-slide:not\(\[inert\]\)\s*\.hero-copy\s*\{\s*animation:\s*detail-enter/);
  assert.match(css, /@media \(max-width:\s*960px\)\s*\{\s*#account-button span/);
});

test("main.js unifies /don-ban-le label to 'Đơn bán lẻ' and highlights tradeLink only for active role href", () => {
  const mainSource = readFileSync(join(srcRoot, "main.js"), "utf8");
  assert.match(mainSource, /retailLink\.textContent = artisan \? "Đơn bán của tôi" : "Đơn bán lẻ";/);
  assert.match(mainSource, /<a href="\$\{sitePaths\.retailOrders\}" data-role-nav hidden>Đơn bán lẻ<\/a>/);
  assert.match(mainSource, /\[tradeLink,\s*path === tradeLink\.href\]/);
  assert.doesNotMatch(mainSource, /\[tradeLink,\s*path === sitePaths\.wholesale \|\| path === sitePaths\.bidding\]/);
});

test("wholesale.page.js hides catalog link and reload button on 403 forbidden screens", () => {
  const source = readFileSync(join(srcRoot, "pages/wholesale.page.js"), "utf8");
  assert.match(source, /data-workshop-catalog-link/);
  assert.match(source, /if \(quoteId && profile\.role !== "BUYER"\)[\s\S]*?setRefreshHidden\(true\);[\s\S]*?setCatalogLinkHidden\(true\);/);
  assert.match(source, /if \(\(bidding \|\| workshop\) && profile\.role !== "ARTISAN"\)[\s\S]*?setRefreshHidden\(true\);[\s\S]*?setCatalogLinkHidden\(true\);/);
  assert.match(source, /if \(error\.status === 403\)[\s\S]*?setRefreshHidden\(true\);[\s\S]*?setCatalogLinkHidden\(true\);/);
});

test("notification bell shows role-specific empty CTA and updates when role changes", async t => {
  const { win, doc } = installDom(t);
  const dialog = new Element("dialog");
  const trigger = new Element("button");
  const badge = new Element("span");
  const list = new Element("div");
  for (const key of ["[data-close-drawer]", "[data-mark-all]", "[data-drawer-status]", ".notification-drawer-list"]) {
    dialog.slots.set(key, key === ".notification-drawer-list" ? list : new Element("div"));
  }
  const accountListeners = new Set();
  const account = {
    profile: { id: "u1", role: "ADMIN" },
    onChange(fn) { accountListeners.add(fn); return () => accountListeners.delete(fn); },
  };
  let listenerAdds = 0;
  const origAdd = win.addEventListener.bind(win);
  win.addEventListener = (...args) => { listenerAdds++; return origAdd(...args); };

  const bell = mountNotificationBell(dialog, trigger, badge, account, null, {
    win, doc,
    isSignedIn: () => true,
    getToken: () => "tok",
    onSession() {},
    fetchApi: async () => ({ data: [], pagination: { page: 1, limit: 12, hasNext: false } }),
    openStream: (_, { signal }) => new Promise(resolve => signal.addEventListener("abort", resolve)),
  });
  try {
    const initialListeners = listenerAdds;
    const expected = [
      ["ADMIN", "/quan-tri"],
      ["ARTISAN", "/xuong-cua-toi"],
      ["BUYER", "/danh-muc?mua=1"],
    ];
    for (const [role, href] of expected) {
      account.profile = { id: "u-" + role, role };
      for (const fn of accountListeners) fn();
      trigger.click();
      await flush();
      const empty = list.firstElementChild;
      assert.equal(empty?.dataset?.emptyState, "true");
      const link = empty.querySelectorAll("a")[0];
      assert.equal(link?.href, href, `Expected ${role} empty CTA to point to ${href}`);
    }
    // Reconnect lifecycle events must not add duplicate window listeners.
    win.dispatchEvent(new Event("offline"));
    win.dispatchEvent(new Event("online"));
    win.dispatchEvent(new Event("pagehide"));
    win.dispatchEvent(new Event("pageshow"));
    assert.equal(listenerAdds, initialListeners);
  } finally {
    bell.destroy();
  }
});

test("notifications.page.js relies on pagination.hasNext and safely falls back when omitted", async t => {
  installDom(t);
  const account = { profile: { id: "buyer", role: "BUYER" }, onChange() {} };
  const makeItems = n => Array.from({ length: n }, (_, i) => ({
    id: `n-${i}`, title: `T${i}`, message: `M${i}`, createdAt: "2026-12-20T00:00:00Z", isRead: true,
  }));

  const runCase = async response => {
    const page = new Element("section");
    const status = new Element("p");
    const markAll = new Element("button");
    const more = new Element("button");
    const list = new Element("div");
    page.slots.set("[role=status]", status);
    page.slots.set("[data-mark-all]", markAll);
    page.slots.set("[data-more]", more);
    page.slots.set(".trade-content", list);
    t.mock.method(globalThis, "fetch", async () => Response.json(response));
    mountNotifications(page, account);
    await flush();
    return { moreHidden: more.hidden, cards: list.querySelectorAll("[data-id]").length };
  };

  // 0 items with pagination
  assert.deepEqual(await runCase({ data: [], pagination: { page: 1, limit: 24, hasNext: false } }), { moreHidden: true, cards: 0 });
  // Exactly 24 items, last page (hasNext: false)
  assert.deepEqual(await runCase({ data: makeItems(24), pagination: { page: 1, limit: 24, hasNext: false } }), { moreHidden: true, cards: 24 });
  // 24 items with more pages (hasNext: true)
  assert.deepEqual(await runCase({ data: makeItems(24), pagination: { page: 1, limit: 24, hasNext: true } }), { moreHidden: false, cards: 24 });
  // Fallback when mock omits pagination
  assert.deepEqual(await runCase({ data: makeItems(24) }), { moreHidden: false, cards: 24 });
  assert.deepEqual(await runCase({ data: makeItems(5) }), { moreHidden: true, cards: 5 });
});

test("artisanView points empty states of bids and assignments to #dau-thau when active", t => {
  installDom(t);
  const root = new Element("div");
  const lists = new Map();
  artisanView(root, {
    verificationStatus: "APPROVED",
    isSuspended: false,
    list(target, options) { lists.set(options.key, { target, options }); },
  });
  assert.equal(lists.get("artisan-quotes").target.id, "dau-thau");
  assert.equal(lists.get("artisan-bids").options.emptyAction.href, "/dau-thau#dau-thau");
  assert.equal(lists.get("assignments").options.emptyAction.href, "/dau-thau#dau-thau");

  const suspendedRoot = new Element("div");
  const suspendedLists = new Map();
  artisanView(suspendedRoot, {
    verificationStatus: "APPROVED",
    isSuspended: true,
    list(target, options) { suspendedLists.set(options.key, { target, options }); },
  });
  assert.equal(suspendedLists.has("artisan-quotes"), false);
  assert.equal(suspendedLists.get("artisan-bids").options.emptyAction, undefined);
  assert.equal(suspendedLists.get("assignments").options.emptyAction, undefined);
});

test("buyerJournalView renders direct links to /trace/batch/:code for each production batch", async t => {
  installDom(t);
  const quoteId = "11111111-1111-4111-8111-111111111111";
  t.mock.method(globalThis, "fetch", async url => {
    if (String(url).includes("/journal")) {
      return Response.json({
        data: {
          id: quoteId,
          title: "Đơn khăn lụa",
          status: "IN_PRODUCTION",
          targetQuantity: 50,
          deadline: "2026-12-30",
          assignments: [{
            id: "a1",
            status: "IN_PRODUCTION",
            allocatedQuantity: 50,
            agreedPrice: "1000000",
            artisan: { workshopName: "Xưởng Nha Xá" },
            batches: [
              { id: "b1", batchCode: "LO-001", totalQuantity: 30 },
              { id: "b2", batchCode: "LO-002", totalQuantity: 20 },
            ],
          }],
        },
      });
    }
    return Response.json({ data: { logs: [] } });
  });

  const root = new Element("div");
  await buyerJournalView(root, {
    quoteId,
    signal: new AbortController().signal,
    expand() {},
    setBreadcrumbLabel() {},
  });
  const hrefs = root.querySelectorAll("a").map(link => link.href);
  assert.ok(hrefs.includes("/trace/batch/LO-001"));
  assert.ok(hrefs.includes("/trace/batch/LO-002"));
});
