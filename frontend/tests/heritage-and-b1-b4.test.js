import assert from "node:assert/strict";
import test from "node:test";
import { traceSecurityHeaders } from "../../backend/src/config/site-pages.js";
import { renderBatchPage } from "../../backend/src/presenters/traceability.presenter.js";
import { HERITAGE_SOURCES, NATURAL_DYE_PALETTE, NHA_XA_TIMELINE_ERAS, createHeritageTimeline, createNaturalDyeStrip, CRAFT_PROCESS_STAGES } from "../src/components/home-editorial.js";
import { summarizeAllocationMeter, summarizeBidHighlights } from "../src/pages/wholesale/view.js";

test("B1: batch trace page renders digital provenance certificate, red seal SVG, and external print script", () => {
  const csp = traceSecurityHeaders["Content-Security-Policy"];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);

  const minimal = renderBatchPage({
    product: { slug: "lua-van", name: "Lụa vân", artisan: { workshopName: "Xưởng A" } },
    batchCode: "NX-TEST-01",
    logs: [],
  }, "https://vcraft.test");
  assert.match(minimal, /class="trace-certificate"/);
  assert.match(minimal, /class="trace-seal-svg"/);
  assert.match(minimal, /data-print-certificate/);
  assert.match(minimal, /src="\/src\/trace-certificate\.js"/);
  assert.match(minimal, /0 công đoạn/);
  assert.match(minimal, /Đang sản xuất/);

  const full = renderBatchPage({
    product: { slug: "lua-van", name: "Lụa vân", artisan: { workshopName: "Xưởng A" } },
    batchCode: "NX-TEST-02",
    status: "COMPLETED",
    totalQuantity: 120,
    createdAt: "2026-12-20T03:00:00.000Z",
    completedAt: "2026-12-27T03:00:00.000Z",
    logs: [{ loggedAt: "2026-12-21T03:00:00.000Z", createdAt: "2026-12-21T03:00:00.000Z", stageTitle: "Ươm tơ", description: "Đạt", evidenceImageUrls: [] }],
  }, "https://vcraft.test");
  assert.match(full, /Đã hoàn thành/);
  assert.match(full, /120 sản phẩm/);
  assert.match(full, /1 công đoạn/);
});

test("B4: bid highlights pick lowest price and fastest delivery without false positives", () => {
  assert.equal(summarizeBidHighlights([]).bestPriceIds.size, 0);
  assert.equal(summarizeBidHighlights([{ id: "only", status: "SUBMITTED", proposedPrice: "1000", proposedCompletionDays: 5 }]).bestPriceIds.size, 0);

  const tiedSame = summarizeBidHighlights([
    { id: "a", status: "SUBMITTED", proposedPrice: "1000", proposedCompletionDays: 10 },
    { id: "b", status: "SUBMITTED", proposedPrice: "1000", proposedCompletionDays: 10 },
  ]);
  assert.equal(tiedSame.bestPriceIds.size, 0);
  assert.equal(tiedSame.fastestIds.size, 0);

  const highlights = summarizeBidHighlights([
    { id: "a", status: "SUBMITTED", proposedPrice: "120000000", proposedCompletionDays: 20 },
    { id: "b", status: "SUBMITTED", proposedPrice: "126000000", proposedCompletionDays: 25 },
    { id: "c", status: "SUBMITTED", proposedPrice: "135000000", proposedCompletionDays: 18 },
    { id: "w", status: "WITHDRAWN", proposedPrice: "1000000", proposedCompletionDays: 1 },
  ]);
  assert.deepEqual([...highlights.bestPriceIds], ["a"]);
  assert.deepEqual([...highlights.fastestIds], ["c"]);
  assert.equal(highlights.lowestPrice, "120000000.00");
  assert.equal(highlights.fastestDays, 18);
  assert.equal(highlights.count, 3);
});

test("B4: allocation meter computes exact, partial, excess, and over-capacity states", () => {
  const quote = { targetQuantity: 5000 };
  const bids = [
    { id: "a", maxQuantity: 3000, artisan: { workshopName: "Hộ A" } },
    { id: "b", maxQuantity: 2500, artisan: { workshopName: "Hộ B" } },
  ];
  assert.equal(summarizeAllocationMeter(quote, bids, []).state, "empty");

  const partial = summarizeAllocationMeter(quote, bids, [{ bidId: "a", quantity: 3000 }]);
  assert.equal(partial.state, "partial");
  assert.equal(partial.rawPercent, 60);
  assert.equal(partial.remaining, 2000);

  const exact = summarizeAllocationMeter(quote, bids, [{ bidId: "a", quantity: 3000 }, { bidId: "b", quantity: 2000 }]);
  assert.equal(exact.state, "exact");
  assert.equal(exact.rawPercent, 100);
  assert.deepEqual(exact.segments.map(seg => seg.sharePercent), [60, 40]);

  assert.equal(summarizeAllocationMeter(quote, bids, [{ bidId: "a", quantity: 3500 }, { bidId: "b", quantity: 1500 }]).state, "over-capacity");
  assert.equal(summarizeAllocationMeter(quote, bids, [{ bidId: "a", quantity: 3000 }, { bidId: "b", quantity: 2500 }]).state, "excess");
});

test("B9: Nha Xá 7-century timeline renders through DOM and navigates eras by click and keyboard", t => {
  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.dataset = {};
      this.attributes = new Map();
      this.textContent = "";
    }
    set innerHTML(_value) { throw new Error("Heritage timeline must render through the DOM"); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    getAttribute(name) { return this.attributes.get(name); }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    focus() { this.focused = true; }
  }
  globalThis.document = { createElement: tagName => new Element(tagName) };
  t.after(() => { delete globalThis.document; });

  const section = createHeritageTimeline();
  assert.equal(section.dataset.reveal, "");
  const [heading, rail, stage, live] = section.children;
  assert.equal(rail.children.length, NHA_XA_TIMELINE_ERAS.length);
  assert.equal(rail.children[0].getAttribute("aria-pressed"), "true");
  assert.equal(stage.children[1].children[1].textContent, NHA_XA_TIMELINE_ERAS[0].title);

  // Navigate with click
  rail.children[2].dispatchEvent(new Event("click"));
  assert.equal(rail.children[2].getAttribute("aria-pressed"), "true");
  assert.equal(rail.children[0].getAttribute("aria-pressed"), "false");
  assert.equal(stage.children[1].children[1].textContent, NHA_XA_TIMELINE_ERAS[2].title);
  assert.match(live.textContent, /Khi thị trường mở rộng/);

  // Navigate with keyboard ArrowRight wrapping to era 3
  const arrowRight = new Event("keydown");
  Object.defineProperty(arrowRight, "target", { value: rail.children[2] });
  Object.defineProperty(arrowRight, "key", { value: "ArrowRight" });
  arrowRight.preventDefault = () => {};
  rail.dispatchEvent(arrowRight);
  assert.equal(rail.children[3].getAttribute("aria-pressed"), "true");
  assert.equal(rail.children[3].focused, true);

  // Navigate with Next/Prev buttons
  const [, navControls] = heading.children;
  navControls.children[1].dispatchEvent(new Event("click"));
  assert.equal(rail.children[4].getAttribute("aria-pressed"), "true");
  navControls.children[1].dispatchEvent(new Event("click"));
  assert.equal(rail.children[0].getAttribute("aria-pressed"), "true");

  // Untrusted text stays literal textContent
  const payload = "<script>alert(1)</script>";
  const custom = createHeritageTimeline([{ ...NHA_XA_TIMELINE_ERAS[0], title: payload, summary: payload }]);
  assert.equal(custom.children[2].children[1].children[1].textContent, payload);
  assert.equal(custom.children[2].children[1].children[2].textContent, payload);
});

test("heritage text stays within what the cited sources say", () => {
  assert.deepEqual(NATURAL_DYE_PALETTE.map(dye => dye.name), ["Củ nâu", "Lá bàng", "Cánh kiến", "Lá trầu không"]);
  assert.deepEqual(NHA_XA_TIMELINE_ERAS.map(era => era.period),
    ["Cuối thế kỷ XIII – đầu thế kỷ XIV", "Nghề truyền thống", "Khi thị trường mở rộng", "2021", "Hiện tại · vCraft"]);
  assert.match(NHA_XA_TIMELINE_ERAS[0].summary, /^Theo tài liệu cổ và truyền thuyết dân gian/);
  const text = JSON.stringify([NHA_XA_TIMELINE_ERAS, NATURAL_DYE_PALETTE, CRAFT_PROCESS_STAGES]);
  assert.doesNotMatch(text, /tả ngạn|Tổ nghề|Nhân Huệ|Đền Lảnh|chàm|vỏ cây dâu|cánh sen|hoa hòe|chữ Thọ|tứ quý|gấm|trồng dâu|bền màu/i);

  class Node {
    constructor(tagName) { Object.assign(this, { tagName, children: [], dataset: {} }); }
    setAttribute() {}
    append(...nodes) { this.children.push(...nodes); }
  }
  globalThis.document = { createElement: tagName => new Node(tagName) };
  try {
    const sources = createNaturalDyeStrip().children.at(-1);
    const links = sources.children.filter(node => node.tagName === "a");
    assert.deepEqual(links.map(link => link.href), HERITAGE_SOURCES.map(source => source.href));
    assert.equal(links.length, 3);
    for (const link of links) assert.equal(link.rel, "noopener noreferrer");
  } finally {
    delete globalThis.document;
  }
});
