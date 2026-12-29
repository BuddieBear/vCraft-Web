import assert from "node:assert/strict";
import test from "node:test";
import { acceptsVisitors, visitorText, visitSchedule } from "../src/data/visitor-status.js";
import { villageContactInfo } from "../src/data/village-faq.js";

test("#75: visitor wording never claims a workshop is open now and keeps unknown separate", () => {
  for (const [workshop, text] of [
    [{ isOpenForVisitors: true, openingHours: " 08:00–17:00 " }, "Có nhận khách · Giờ tham quan: 08:00–17:00"],
    [{ isOpenForVisitors: true, openingHours: "" }, "Có nhận khách · Chưa công bố lịch tham quan"],
    // Contact hours of a reference listing are not a visiting schedule.
    [{ isOpenForVisitors: true, workingHours: "08:00–18:00" }, "Có nhận khách · Chưa công bố lịch tham quan"],
    [{ isOpenForVisitors: false, openingHours: "08:00–17:00" }, "Hiện không nhận khách"],
    [{ isOpenForVisitors: true, visitorStatusUnknown: true, openingHours: "08:00–17:00" }, "Chưa xác minh lịch đón khách"],
    [{ isOpenForVisitors: false, visitorStatusUnknown: true }, "Chưa xác minh lịch đón khách"],
  ]) {
    assert.equal(visitorText(workshop), text);
    assert.doesNotMatch(text, /đang (mở|đón)/i);
  }
  assert.equal(visitSchedule({ isOpenForVisitors: false }), "");
  assert.equal(acceptsVisitors({ isOpenForVisitors: true, visitorStatusUnknown: true }), false);
});

test("#75: the shared village contact card (home and about) states no unsourced hours", () => {
  assert.doesNotMatch(villageContactInfo.visitingHours, /\d/);
});
