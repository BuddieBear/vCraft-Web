import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildPopupOptions,
  filterMapWorkshops,
  mergeMapWorkshops,
} from "../src/pages/artisan-map.page.js";
import { visitorBadgeState } from "../src/data/visitor-status.js";
import {
  buildWorkshopBreakdownSubtitle,
  buildWorkshopKpiHighlights,
} from "../src/pages/admin-dashboard.page.js";

test("unknown visitor status uses dedicated neutral badge class and Vietnamese label", () => {
  assert.deepEqual(visitorBadgeState({ visitorStatusUnknown: true, isOpenForVisitors: false }), {
    className: "is-unknown",
    label: "Chưa xác minh lịch đón khách",
  });
  assert.deepEqual(visitorBadgeState({ visitorStatusUnknown: true, isOpenForVisitors: true }), {
    className: "is-unknown",
    label: "Chưa xác minh lịch đón khách",
  });
  assert.deepEqual(visitorBadgeState({ visitorStatusUnknown: false, isOpenForVisitors: true }), {
    className: "is-open",
    label: "Có nhận khách",
  });
  assert.deepEqual(visitorBadgeState({ visitorStatusUnknown: false, isOpenForVisitors: false }), {
    className: "is-closed",
    label: "Hiện không nhận khách",
  });
  assert.deepEqual(filterMapWorkshops([
    { workshopName: "A", isOpenForVisitors: true },
    { workshopName: "B", isOpenForVisitors: true, visitorStatusUnknown: true },
    { workshopName: "C", isOpenForVisitors: false, visitorStatusUnknown: true },
  ], "", true).map(item => item.workshopName), ["A"]);
});

test("reference workshops stay separate from registered accounts unless explicitly linked", () => {
  const registered = [{ id: "acc-1", workshopName: "Sơn Thúy Silk", registered: true }];
  const unlinkedSameName = { workshopName: "Sơn Thúy Silk", isReference: true };
  const linked = { workshopName: "Sơn Thúy Silk (Tham khảo)", isReference: true, verifiedAccountId: "acc-1" };
  const mergedUnlinked = mergeMapWorkshops(registered, [unlinkedSameName]);
  assert.equal(mergedUnlinked.length, 2, "must not conflate same-name workshops without verifiedAccountId");
  const mergedLinked = mergeMapWorkshops(registered, [linked]);
  assert.equal(mergedLinked.length, 1);
  assert.equal(mergedLinked[0].id, "acc-1");
});

test("popup options adapt cleanly to 360px mobile and 1440px desktop viewports", () => {
  const mobile = buildPopupOptions(360, { isWorkshop: true });
  assert.equal(mobile.autoPan, true);
  assert.ok(mobile.maxWidth <= 260, `Expected mobile maxWidth <= 260, got ${mobile.maxWidth}`);
  assert.ok(mobile.autoPanPaddingTopLeft[0] >= 44);
  assert.ok(mobile.autoPanPaddingBottomRight[1] >= 40);
  assert.ok(mobile.offset[1] < 0);

  const desktop = buildPopupOptions(1440, { isWorkshop: true });
  assert.equal(desktop.autoPan, true);
  assert.ok(desktop.maxWidth <= 280);
  assert.ok(desktop.autoPanPaddingTopLeft[0] >= 60);
  assert.ok(desktop.autoPanPaddingBottomRight[1] >= 40);
});

test("#78: the popup box fits beside its auto-pan padding and tooltips take their text width", () => {
  for (const width of [335, 360, 420, 480]) {
    const { maxWidth, autoPanPaddingTopLeft, autoPanPaddingBottomRight } = buildPopupOptions(width, { isWorkshop: true });
    assert.ok(maxWidth + 52 + autoPanPaddingTopLeft[0] + autoPanPaddingBottomRight[0] <= width, `${width}px`);
  }
  const css = readFileSync(new URL("../src/styles/phase5-discovery.css", import.meta.url), "utf8");
  assert.match(css, /\.map-workshop-label\s*\{\s*width:\s*max-content/);
});

test("admin dashboard workshop KPI highlights and subtitle clearly separate account and reference scopes", () => {
  const workshops = {
    approved: 5,
    storefrontVisible: 3,
    referenceCount: 13,
    openForVisitors: 2,
    pending: 1,
    identityReview: 0,
    total: 7,
  };
  const highlights = buildWorkshopKpiHighlights(workshops);
  assert.ok(highlights.some(text => text.includes("Hiển thị công khai trên gian hàng: 3")));
  assert.ok(highlights.some(text => text.includes("Cơ sở tham khảo làng nghề: 13")));
  assert.ok(highlights.some(text => text.includes("Có nhận khách (tài khoản xác minh): 2")));

  const subtitle = buildWorkshopBreakdownSubtitle(workshops);
  assert.match(subtitle, /Tổng 7 hồ sơ tài khoản xưởng/);
  assert.match(subtitle, /3 hiển thị công khai trên gian hàng/);
  assert.match(subtitle, /2 xưởng xác minh có nhận khách/);
  assert.match(subtitle, /Không gộp 13 cơ sở tham khảo làng nghề/);
});

test("phase5 discovery CSS defines distinct unknown badge, balanced filter wrap, and uniform logo frames", () => {
  const css = readFileSync(new URL("../src/styles/phase5-discovery.css", import.meta.url), "utf8");
  assert.match(css, /\.map-visitor-badge\.is-unknown\s*\{[\s\S]*?border-style:\s*dashed/);
  assert.match(css, /\.map-visitor-badge\.is-closed\s*\{/);
  assert.match(css, /\.map-visit-filter-text\s*\{[\s\S]*?text-wrap:\s*balance/);
  assert.match(css, /\.is-workshop-logo[\s\S]*?aspect-ratio:\s*16\s*\/\s*9[\s\S]*?object-fit:\s*contain/);
  assert.match(css, /\.is-logo-svg[\s\S]*?padding:\s*6px 8px/);
});
