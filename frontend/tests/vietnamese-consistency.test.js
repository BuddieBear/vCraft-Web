import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  batchStatusLabel, batchStatusLabels, labelFor, newsCategories, newsCategoryLabel,
  newsStateLabel, newsStates, pricingModeLabels, roleLabel, roleLabels, saleUnitLabel,
  saleUnits, wholesaleStatusLabel, wholesaleStatusLabels, workshopStatusLabel, workshopStatusLabels,
} from "../src/data/display-labels.js";
import { paymentMethodLabel, paymentMethods, paymentStateLabel, paymentStates } from "../src/data/payment-labels.js";
import { retailStatusLabel, retailStatusLabels } from "../src/data/retail-status.js";
import { weaveTypeLabel, weaveTypes } from "../src/data/weave-types.js";

const frontend = fileURLToPath(new URL("../", import.meta.url));
const knownCodes = [...new Set([
  roleLabels, saleUnits, pricingModeLabels, workshopStatusLabels, paymentMethods,
  paymentStates, retailStatusLabels, wholesaleStatusLabels, batchStatusLabels,
  newsCategories, newsStates, weaveTypes,
].flatMap(Object.keys))];
const rawCode = new RegExp(`\\b(?:[A-Z][A-Z\\d]*(?:_[A-Z\\d]+)+|${knownCodes.join("|")}|FESTIVAL|GENERAL)\\b`);
const englishCopy = /\b(?:showroom|quotation state machine|top xưởng|invalid pricing|invalid input|invalid uuid|permission denied|close popup|zoom in|zoom out|too small|required field|failed to fetch|contributors)\b|@username|\(demo\)/i;
const vietnameseLetter = /[^\x00-\x7F]/u;

test("display labels cover API enums and use Vietnamese fallbacks for unknown values", () => {
  const groups = [
    [roleLabels, roleLabel, "GUEST BUYER ARTISAN ADMIN"],
    [saleUnits, saleUnitLabel, "METER PIECE SET BOX"],
    [pricingModeLabels, code => labelFor(pricingModeLabels, code), "FIXED CONTACT"],
    [workshopStatusLabels, workshopStatusLabel, "ALL PENDING IDENTITY_REVIEW APPROVED REJECTED SUSPENDED"],
    [paymentMethods, paymentMethodLabel, "COD BANK_TRANSFER VNPAY MOMO"],
    [paymentStates, paymentStateLabel, "UNPAID PAID FAILED REFUNDED"],
    [retailStatusLabels, retailStatusLabel, "PENDING CONFIRMED SHIPPING DELIVERED CANCELLED"],
    [wholesaleStatusLabels, wholesaleStatusLabel, "ALL DRAFT PENDING_DISPATCH SENT_TO_ARTISANS ARTISANS_BIDDING BUYER_ACCEPTED ASSIGNED IN_PRODUCTION READY_FOR_DELIVERY COMPLETED DELIVERED CANCELLED SUBMITTED ACCEPTED REJECTED WITHDRAWN EXPIRED"],
    [batchStatusLabels, batchStatusLabel, "PLANNING IN_PROGRESS COMPLETED CANCELLED"],
    [newsCategories, newsCategoryLabel, "PRICE_ANNOUNCEMENT POWER_OUTAGE POLICY_SUPPORT FESTIVAL_EVENT"],
    [newsStates, newsStateLabel, "ALL DRAFT PUBLISHED SCHEDULED"],
    [weaveTypes, weaveTypeLabel, "LUA_VAN LUA_GAM LUA_SATIN LUA_TWILL LUA_TO_TAM_THO PHU_KIEN_LUA"],
  ];
  for (const [labels, getLabel, keys] of groups) {
    assert.deepEqual(Object.keys(labels).sort(), keys.split(" ").sort());
    for (const [code, expected] of Object.entries(labels)) {
      assert.equal(getLabel(code), expected);
      assert.doesNotMatch(expected, rawCode);
      if (!["VNPay", "MoMo"].includes(expected)) assert.match(expected, vietnameseLetter);
    }
    for (const unknown of ["FUTURE_STATUS", "__proto__", "toString", null, undefined]) {
      const label = getLabel(unknown);
      assert.match(label, vietnameseLetter);
      assert.doesNotMatch(label, rawCode);
      assert.doesNotMatch(label, englishCopy);
    }
  }
});

test("literal user-facing text contains neither enum codes nor untranslated labels", () => {
  const files = readdirSync(frontend).filter(name => name.endsWith(".html"))
    .map(name => path.join(frontend, name));
  for (const dir of ["src/pages", "src/components", "src/data"]) {
    const root = path.join(frontend, dir);
    files.push(...readdirSync(root, { recursive: true }).filter(name => name.endsWith(".js"))
      .map(name => path.join(root, name)));
  }

  // Inspect rendered text and accessibility attributes. API values and selectors
  // can contain the same codes, so scanning all JS strings would flag valid code.
  const contexts = [
    /<(?:a|button|dd|dt|figcaption|h[1-6]|label|li|option|p|small|span|strong|summary|title)\b[^<>]*>([^<>]*)</gi,
    /\b(?:aria-label|placeholder|alt|title)\s*=\s*["']([^"'<>]*)["']/gi,
    /(?:textContent\s*=|(?:title|label|message|question|answer|description|badge|alt)\s*:)\s*["'`]([^"'`\r\n]*)["'`]/g,
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const pattern of contexts) {
      for (const match of source.matchAll(pattern)) {
        const copy = match[1].replace(/\$\{[^}]*\}/g, "");
        const location = path.relative(frontend, file);
        assert.doesNotMatch(copy, rawCode, location);
        assert.doesNotMatch(copy, englishCopy, location);
      }
    }
  }
});
