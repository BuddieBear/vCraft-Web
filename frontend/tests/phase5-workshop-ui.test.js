import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  mountCoordinatePicker,
  NHA_XA_CENTER_LABEL,
  NHA_XA_CENTER_LAT,
  NHA_XA_CENTER_LNG,
} from "../src/components/coordinate-picker.js";
import { renderWorkshopStatusBanner } from "../src/components/workshop-status.js";
import { buildWorkshopCard, renderEvidence } from "../src/pages/admin.page.js";
import { profileForm, workshopView } from "../src/pages/my-workshop.page.js";

function setupDom(t) {
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    HTMLElement: globalThis.HTMLElement,
    navigator: globalThis.navigator,
  };

  class ClassList {
    constructor() { this.set = new Set(); }
    add(...names) { for (const n of names) for (const part of String(n).split(/\s+/).filter(Boolean)) this.set.add(part); }
    remove(...names) { for (const n of names) this.set.delete(n); }
    contains(name) { return this.set.has(name); }
    toggle(name, force) {
      const next = force === undefined ? !this.set.has(name) : Boolean(force);
      if (next) this.set.add(name);
      else this.set.delete(name);
      return next;
    }
  }

  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = String(tagName).toLowerCase();
      this.children = [];
      this.dataset = {};
      this.attributes = {};
      this.classList = new ClassList();
      this.parentNode = null;
      this.open = false;
      this.hidden = false;
      this.disabled = false;
      this.readOnly = false;
      this.value = "";
      this._text = "";
      this._innerHTML = "";
    }
    get className() { return [...this.classList.set].join(" "); }
    set className(value) { this.classList = new ClassList(); this.classList.add(value); }
    get childElementCount() { return this.children.filter(c => c instanceof Element).length; }
    get isConnected() { return this === document.body || Boolean(this.parentNode?.isConnected); }
    get textContent() {
      return this.children.map(c => (typeof c === "string" ? c : c.textContent)).join("");
    }
    set textContent(value) {
      const text = String(value ?? "");
      this.children = text === "" ? [] : [text];
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(value) {
      this._innerHTML = String(value);
      this.children = [];
      this._text = "";
      // Parse minimal inline feedback element if present.
      if (value.includes("data-profile-feedback")) {
        const p = new Element("p");
        p.dataset.profileFeedback = "";
        p.className = "workshop-profile-feedback";
        p.hidden = true;
        this.append(p);
      }
      if (value.includes("workshop-coordinates")) {
        const div = new Element("div");
        div.className = "workshop-coordinates";
        this.append(div);
      }
    }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    removeAttribute(name) { delete this.attributes[name]; }
    append(...nodes) {
      for (const node of nodes) {
        if (node instanceof Element) {
          node.remove();
          node.parentNode = this;
          this.children.push(node);
        } else if (node != null) {
          this.children.push(String(node));
        }
      }
    }
    prepend(...nodes) {
      for (const node of [...nodes].reverse()) {
        if (node instanceof Element) {
          node.remove();
          node.parentNode = this;
          this.children.unshift(node);
        } else if (node != null) {
          this.children.unshift(String(node));
        }
      }
    }
    after(...nodes) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx < 0) return;
      for (const node of nodes) {
        if (node instanceof Element) {
          node.remove();
          node.parentNode = this.parentNode;
        }
      }
      this.parentNode.children.splice(idx + 1, 0, ...nodes);
    }
    replaceChildren(...nodes) {
      for (const child of [...this.children]) if (child instanceof Element) child.parentNode = null;
      this.children = [];
      this._text = "";
      this.append(...nodes);
    }
    get lastElementChild() { return this.children.filter(c => c instanceof Element).at(-1) ?? null; }
    before(...nodes) {
      if (!this.parentNode) return;
      for (const node of nodes) node.parentNode = this.parentNode;
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 0, ...nodes);
    }
    replaceWith(node) {
      if (!this.parentNode) return;
      const siblings = this.parentNode.children;
      const idx = siblings.indexOf(this);
      if (idx >= 0) {
        if (node instanceof Element) node.parentNode = this.parentNode;
        siblings[idx] = node;
        this.parentNode = null;
      }
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter(c => c !== this);
      this.parentNode = null;
    }
    closest(selector) {
      let cur = this;
      while (cur instanceof Element) {
        if (matches(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelector(selector) { return queryAll(this, selector)[0] ?? null; }
    querySelectorAll(selector) { return queryAll(this, selector); }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event("close")); }
    focus() { document.activeElement = this; }
    scrollIntoView() { this.scrolled = true; }
    contains(node) { return this === node || this.children.some(c => c instanceof Element && c.contains(node)); }
    matches(selector) { return matches(this, selector); }
  }

  function matches(el, selector) {
    if (!(el instanceof Element)) return false;
    if (selector === "dialog[open]") return el.tagName === "dialog" && el.open;
    if (selector === "[data-profile-feedback]") return "profileFeedback" in el.dataset;
    if (selector === ".workshop-coordinates") return el.classList.contains("workshop-coordinates");
    if (selector === ".admin-identity-diff-table") return el.classList.contains("admin-identity-diff-table");
    if (selector === "tr.is-changed") return el.tagName === "tr" && el.classList.contains("is-changed");
    if (selector === "tr.is-unchanged") return el.tagName === "tr" && el.classList.contains("is-unchanged");
    if (selector === ".identity-diff-badge") return el.classList.contains("identity-diff-badge");
    if (selector === "[data-pick-center]") return "pickCenter" in el.dataset;
    if (selector === "[data-pick-geo]") return "pickGeo" in el.dataset;
    if (selector === "[data-coordinate-status]") return "coordinateStatus" in el.dataset;
    if (selector === "button") return el.tagName === "button";
    if (selector === "article") return el.tagName === "article";
    if (selector === ":modal") return el.tagName === "dialog" && el.open;
    return el.tagName === selector;
  }

  function queryAll(root, selector) {
    const out = [];
    for (const child of root.children) {
      if (!(child instanceof Element)) continue;
      if (matches(child, selector)) out.push(child);
      out.push(...queryAll(child, selector));
    }
    return out;
  }

  const window = new EventTarget();
  const document = {
    activeElement: null,
    createElement: tag => new Element(tag),
    createElementNS: (_ns, tag) => new Element(tag),
    body: new Element("body"),
    querySelector: selector => queryAll(document.body, selector)[0] ?? null,
    querySelectorAll: selector => queryAll(document.body, selector),
  };

  Object.assign(globalThis, { document, window, HTMLElement: Element });
  t.after(() => {
    window.dispatchEvent(new Event("pagehide"));
    globalThis.document = previous.document;
    globalThis.window = previous.window;
    globalThis.HTMLElement = previous.HTMLElement;
    if (previous.navigator === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, "navigator", { value: previous.navigator, configurable: true });
  });
  return { document, window, Element };
}

const idle = () => new Promise(resolve => setImmediate(resolve));

test("B-L05: renderEvidence renders before/after identity comparison table and highlights changed fields", t => {
  const { document } = setupDom(t);
  const target = document.createElement("div");
  renderEvidence(target, {
    workshopName: "Xưởng Cũ",
    address: "Thôn Nha Xá, Hà Nam",
    latitude: 20.66024,
    longitude: 106.02325,
    openingHours: "08:00–17:00",
    isOpenForVisitors: true,
    artisanTitle: "Nghệ nhân",
    experienceYears: 20,
    familyHistory: "Ba đời dệt lụa",
    coverImageUrl: null,
    galleryImages: [],
    certificates: [],
    pendingIdentity: {
      workshopName: "Xưởng Mới",
      address: "Thôn Nha Xá, Hà Nam",
      latitude: 20.67,
      longitude: 106.03,
    },
    user: { fullName: "Nguyễn Văn A", username: "xuonga", email: "a@example.test", phone: "0901234567" },
  });

  const table = target.querySelector(".admin-identity-diff-table");
  assert.ok(table, "expected identity comparison table");
  assert.ok(table.textContent.includes("Hiện tại"));
  assert.ok(table.textContent.includes("Đề nghị mới"));
  const changed = table.querySelectorAll("tr.is-changed");
  const unchanged = table.querySelectorAll("tr.is-unchanged");
  assert.equal(changed.length, 2, "name and coordinates changed");
  assert.equal(unchanged.length, 1, "address unchanged");
  assert.ok(changed[0].textContent.includes("Xưởng Cũ"));
  assert.ok(changed[0].textContent.includes("Xưởng Mới"));
  assert.equal(table.querySelectorAll(".identity-diff-badge").length, 2);
});

test("#74: renderEvidence flags coordinates outside the area and shows the recorded basis or its absence", t => {
  const { document } = setupDom(t);
  const workshop = {
    workshopName: "Xưởng xa", address: "Đà Nẵng", latitude: 16.05, longitude: 108.2, verificationStatus: "APPROVED",
    galleryImages: [], certificates: [], user: { fullName: "Nguyễn Văn A", email: "a@example.test" },
    areaCheck: { outsideArea: true, distanceKm: 551.23, radiusKm: 5, warning: "Ngoài khu vực Nha Xá, cần kiểm tra" },
    latestDecision: null, latestApproval: null,
  };
  const target = document.createElement("div");
  renderEvidence(target, workshop);
  assert.match(target.textContent, /Ngoài khu vực Nha Xá, cần kiểm tra\. Tọa độ hồ sơ cách làng Nha Xá khoảng 551,23 km/);
  assert.match(target.textContent, /Chưa ghi căn cứ/);
  assert.doesNotMatch(target.textContent, /giả/);

  const approval = {
    action: "ARTISAN_APPROVED", decidedAt: "2026-12-29T03:00:00.000Z", decidedBy: "Ban quản lý", basis: "Đã gọi điện <b>đối chiếu</b>",
    exceptionReason: "Xưởng phụ", reason: null, outsideArea: true, distanceKm: 551.23,
  };
  renderEvidence(target, { ...workshop, latestDecision: approval, latestApproval: approval });
  for (const text of ["Ban quản lý", "Đã gọi điện <b>đối chiếu</b>", "Xưởng phụ", "551,23 km từ làng Nha Xá"]) {
    assert.ok(target.textContent.includes(text), text);
  }
  assert.doesNotMatch(target.textContent, /Chưa ghi căn cứ/);
});

test("B-L05: workshop status banner shows latest identity rejection reason while approved", t => {
  setupDom(t);
  const banner = renderWorkshopStatusBanner({
    verificationStatus: "APPROVED",
    isSuspended: false,
    isOpenForVisitors: true,
    pendingIdentity: null,
    rejectionReason: "Cần bổ sung giấy phép cơ sở mới",
  });
  assert.match(banner.className, /is-approved/);
  assert.ok(banner.textContent.includes("Cần bổ sung giấy phép cơ sở mới"));
  assert.ok(banner.textContent.includes("đang hoạt động bình thường"));
});

test("B-L06 & A-L09: buildWorkshopCard confirms reopening and prevents double-click overlapping dialogs", async t => {
  const { document } = setupDom(t);
  const saved = [];
  const status = document.createElement("p");
  const confirmState = { pending: false };
  let confirmations = new AbortController();
  const openDialogs = () => document.body.children.filter(node => node.tagName === "dialog");

  const makeCard = (id, isSuspended) => {
    const card = buildWorkshopCard({
      id,
      workshopName: "Xưởng " + id,
      verificationStatus: "APPROVED",
      isSuspended,
      reviewVersion: 3,
      user: { isActive: true },
    }, {
      cardSnapshots: new WeakMap(),
      status,
      onSave: button => saved.push(button),
      confirmSignal: () => confirmations.signal,
      confirmState,
    });
    document.body.append(card);
    return card.querySelectorAll("button").at(-1);
  };

  // Reopen asks for confirmation first; cancelling sends nothing.
  const reopen1 = makeCard("w1", true);
  const reopen2 = makeCard("w2", true);
  reopen1.dispatchEvent(new Event("click"));
  reopen1.dispatchEvent(new Event("click"));
  reopen2.dispatchEvent(new Event("click"));
  assert.equal(openDialogs().length, 1, "must open only 1 confirm dialog across rapid clicks");
  assert.equal(confirmState.pending, true);
  assert.equal(saved.length, 0);
  const dialog = openDialogs()[0];
  assert.ok(dialog.textContent.includes("Mở lại xưởng"));
  assert.ok(dialog.textContent.includes("Xưởng w1"));
  dialog.dispatchEvent(new Event("cancel"));
  await idle();
  assert.equal(confirmState.pending, false);
  assert.equal(saved.length, 0);

  // Confirming proceeds with save.
  reopen1.dispatchEvent(new Event("click"));
  openDialogs()[0].querySelectorAll("button").at(-1).dispatchEvent(new Event("click"));
  await idle();
  assert.deepEqual(saved, [reopen1]);

  // Removing card while modal is open blocks save and reports reload notice.
  const suspend = makeCard("w3", false);
  suspend.dispatchEvent(new Event("click"));
  suspend.closest("article").remove();
  openDialogs()[0].querySelectorAll("button").at(-1).dispatchEvent(new Event("click"));
  await idle();
  assert.equal(status.textContent, "Danh sách vừa tải lại. Hãy kiểm tra và thử lại.");
  assert.deepEqual(saved, [reopen1]);
});

test("A-L09: workshopView sends expectedVersion when resubmitting a rejected workshop", async t => {
  setupDom(t);
  const root = document.body;
  const workshop = {
    id: "ws-1",
    workshopName: "Xưởng kiểm thử",
    address: "Nha Xá",
    latitude: 20.66024,
    longitude: 106.02325,
    verificationStatus: "REJECTED",
    reviewVersion: 7,
    certificates: [],
    galleryImages: [],
  };
  let sentBody = null;
  t.mock.method(globalThis, "fetch", (url, { method, body }) => {
    if (method === "GET") return Response.json({ data: workshop });
    assert.equal(url, "/api/artisans/me/resubmit");
    assert.equal(method, "POST");
    sentBody = body ? JSON.parse(body) : undefined;
    return Response.json({ data: { ...workshop, verificationStatus: "PENDING", reviewVersion: 8 } });
  });

  await workshopView(root, {
    signal: new AbortController().signal,
    button: (textContent, activate) => Object.assign(document.createElement("button"), { textContent, activate }),
    form: () => Object.assign(document.createElement("form"), { elements: { namedItem: () => document.createElement("input") } }),
    expand() {},
  });

  const resubmitBtn = root.children[0].children.at(-1);
  assert.equal(resubmitBtn.textContent, "Nộp lại hồ sơ để duyệt");
  await resubmitBtn.activate();
  assert.deepEqual(sentBody, { expectedVersion: 7 });
  assert.match(root.children[0].className, /is-pending/);
});

test("the product panel separates covered, being recorded and unlotted stock (#69)", async t => {
  const { document } = setupDom(t);
  // The reviews panel builds itself from innerHTML, which this mock does not parse.
  const create = document.createElement;
  document.createElement = tag => {
    const node = create(tag);
    const find = node.querySelector.bind(node);
    node.querySelector = selector => find(selector) ?? create("div");
    return node;
  };
  const root = document.createElement("main");
  t.mock.method(globalThis, "fetch", async url => Response.json({
    data: String(url).includes("/artisans/me")
      ? { id: "ws", workshopName: "Xưởng", address: "Nha Xá", verificationStatus: "APPROVED", certificates: [], galleryImages: [] }
      : [],
  }));
  let products;
  const tools = {
    signal: new AbortController().signal,
    button: textContent => Object.assign(document.createElement("button"), { textContent }),
    form: () => Object.assign(document.createElement("form"), { elements: { namedItem: () => document.createElement("input") } }),
    expand(panel) { panel.append(document.createElement("details")); },
    list(_target, options) { if (options.key === "my-products") products = options; },
  };
  await workshopView(root, tools);
  const render = (stockQuantity, coveredQuantity, recordingQuantity, hiddenQuantity = 0) => {
    const target = document.createElement("div");
    products.render([{ id: "p", name: "Lụa", slug: "lua", price: "1000", pricingMode: "FIXED", saleUnit: "METER", isPublished: false,
      stockQuantity, coveredQuantity, recordingQuantity, hiddenQuantity, hasHiddenLot: hiddenQuantity > 0, mediaUrls: [], productionSteps: [] }], target, tools.signal);
    return target.textContent;
  };
  const partly = render(10, 4, 5);
  assert.match(partly, /Đã có nhật ký, đang mở bán 4 · Đang ghi nhật ký 5 · Chưa có lô 1/);
  assert.match(partly, /Tạo lô cho 1 sản phẩm chưa có lô/);
  const recording = render(10, 4, 6);
  assert.match(recording, /Đang ghi nhật ký 6 · Chưa có lô 0/);
  assert.doesNotMatch(recording, /Tạo lô cho/);
  // Units held in a hidden lot are not offered for a new lot, and the note says why.
  const hidden = render(20, 10, 0, 10);
  assert.match(hidden, /đang mở bán 10 · Đang ghi nhật ký 0 · Chưa có lô 0/);
  assert.match(hidden, /Có lô đang bị Ban quản lý ẩn/);
  assert.doesNotMatch(hidden, /Tạo lô cho/);
});

test("A-M04 / B-M07: profileForm returns contextual message and shows inline feedback", async t => {
  const { document } = setupDom(t);
  const workshop = {
    id: "ws-save",
    workshopName: "Xưởng Cũ",
    address: "Nha Xá",
    latitude: 20.66024,
    longitude: 106.02325,
    verificationStatus: "APPROVED",
    reviewVersion: 2,
    isOpenForVisitors: true,
    certificates: [],
    galleryImages: [],
  };
  let serverPendingIdentity = null;
  t.mock.method(globalThis, "fetch", (_url, { method }) => {
    assert.equal(method, "PATCH");
    return Response.json({ data: { ...workshop, pendingIdentity: serverPendingIdentity } });
  });

  let capturedSubmit;
  const mockForm = (markup, _label, submit) => {
    capturedSubmit = submit;
    const node = document.createElement("form");
    node.innerHTML = markup;
    const map = new Map();
    node.elements = {
      namedItem(name) {
        if (!map.has(name)) map.set(name, document.createElement("input"));
        return map.get(name);
      },
    };
    return node;
  };

  const formNode = profileForm(mockForm, workshop);
  const values = obj => ({
    get: key => obj[key] ?? "",
    getAll: () => [],
    has: key => Boolean(obj[key]),
  });

  const normalResult = await capturedSubmit(values({
    workshopName: "Xưởng Cũ",
    address: "Nha Xá",
    latitude: "20.66024",
    longitude: "106.02325",
    openingHours: "08:00–17:00",
    isOpenForVisitors: true,
  }));
  assert.equal(normalResult.message, "Đã lưu thông tin hồ sơ xưởng.");
  assert.equal(formNode.querySelector("[data-profile-feedback]").textContent, "Đã lưu thông tin hồ sơ xưởng.");
  assert.equal(formNode.querySelector("[data-profile-feedback]").hidden, false);

  serverPendingIdentity = { workshopName: "Xưởng Đổi Tên", address: "Nha Xá", latitude: "20.66024", longitude: "106.02325" };
  const identityResult = await capturedSubmit(values({
    workshopName: "Xưởng Đổi Tên",
    address: "Nha Xá",
    latitude: "20.66024",
    longitude: "106.02325",
    openingHours: "08:00–17:00",
    isOpenForVisitors: true,
  }));
  assert.equal(identityResult.message, "Đã lưu hồ sơ và gửi đề nghị đổi định danh để Ban quản lý duyệt.");
  assert.equal(formNode.querySelector("[data-profile-feedback]").classList.contains("is-identity"), true);
});

test("A-L10: coordinate-picker fills Nha Xa center coordinates and handles geolocation states", t => {
  const { document } = setupDom(t);
  const container = document.createElement("div");
  const latInput = document.createElement("input");
  const lngInput = document.createElement("input");
  const events = [];
  latInput.addEventListener("input", () => events.push("lat:input"));
  lngInput.addEventListener("change", () => events.push("lng:change"));

  const picker = mountCoordinatePicker({ latInput, lngInput, container });
  const centerBtn = picker.querySelector("[data-pick-center]");
  const geoBtn = picker.querySelector("[data-pick-geo]");
  const status = picker.querySelector("[data-coordinate-status]");

  centerBtn.dispatchEvent(new Event("click"));
  assert.equal(latInput.value, String(NHA_XA_CENTER_LAT));
  assert.equal(lngInput.value, String(NHA_XA_CENTER_LNG));
  assert.equal(status.textContent, NHA_XA_CENTER_LABEL);
  assert.ok(events.includes("lat:input"));
  assert.ok(events.includes("lng:change"));

  // Manual edit clears center estimate label.
  latInput.value = "21.0285";
  latInput.dispatchEvent(new Event("input"));
  assert.equal(status.textContent, "");

  // Geolocation unavailable handled gracefully.
  Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
  geoBtn.dispatchEvent(new Event("click"));
  assert.ok(status.textContent.includes("không hỗ trợ"));

  // Geolocation permission denied handled gracefully in Vietnamese.
  Object.defineProperty(globalThis, "navigator", {
    value: {
      geolocation: {
        getCurrentPosition: (_ok, fail) => fail({ code: 1 }),
      },
    },
    configurable: true,
  });
  geoBtn.dispatchEvent(new Event("click"));
  assert.ok(status.textContent.includes("từ chối quyền"));
  assert.equal(geoBtn.disabled, false);

  // Geolocation success fills coordinates.
  Object.defineProperty(globalThis, "navigator", {
    value: {
      geolocation: {
        getCurrentPosition: ok => ok({ coords: { latitude: 20.6612345, longitude: 106.0245678 } }),
      },
    },
    configurable: true,
  });
  geoBtn.dispatchEvent(new Event("click"));
  assert.equal(latInput.value, String(Number((20.6612345).toFixed(6))));
  assert.equal(lngInput.value, "106.024568");
});

test("B-L05 & B#9 source contracts: admin reject message and my-workshop public reviews mount", () => {
  const adminSrc = readFileSync(new URL("../src/pages/admin.page.js", import.meta.url), "utf8");
  assert.ok(adminSrc.includes("Từ chối thay đổi"));
  assert.ok(adminSrc.includes("Đã từ chối thay đổi định danh. Xưởng vẫn giữ trạng thái đang hoạt động."));
  assert.ok(adminSrc.includes("mountCoordinatePicker"));

  const workshopSrc = readFileSync(new URL("../src/pages/my-workshop.page.js", import.meta.url), "utf8");
  assert.ok(workshopSrc.includes("mountPublicReviews(reviewsSection, { mine: true })"));
  assert.ok(workshopSrc.includes("Đánh giá từ khách hàng"));
  assert.ok(workshopSrc.includes("mountCoordinatePicker"));
});
