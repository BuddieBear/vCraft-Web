import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  escapeHtml,
  foldVietnamese,
  formatDateTimeVN,
  formatDateVN,
  formatNumberVN,
  formatPrice,
  formatUtcDateVN,
  slugifyVietnamese,
  utcDateFormat,
  viCurrencyFormat,
  viDateFormat,
} from "../src/data/formatters.js";
import { formatPrice as uiFormatPrice } from "../src/components/ui.js";
import { escapeHtml as guideEscapeHtml } from "../src/components/production-guide.js";

const frontendSrcDir = fileURLToPath(new URL("../src", import.meta.url));

function collectJsFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) results.push(...collectJsFiles(full));
    else if (entry.endsWith(".js")) results.push(full);
  }
  return results;
}

test("formatPrice formats VND, handles missing or invalid inputs safely, and appends the sale unit", () => {
  for (const blank of [null, undefined, "", "   ", "abc", NaN, Infinity, -Infinity, true, false]) {
    assert.equal(formatPrice(blank), "Liên hệ");
    assert.equal(formatPrice(blank, "mét"), "Liên hệ");
  }
  assert.equal(formatPrice(0), viCurrencyFormat.format(0));
  assert.equal(formatPrice(890000), viCurrencyFormat.format(890000));
  assert.equal(formatPrice(" 500000.5 "), viCurrencyFormat.format(500000.5));
  assert.equal(formatPrice(500000, "mét"), `${viCurrencyFormat.format(500000)} / mét`);
  for (const unit of ["chiếc", "hộp", "bộ", "sản phẩm"]) {
    assert.equal(formatPrice(500000, unit), viCurrencyFormat.format(500000) + " / " + unit);
  }
});

test("formatNumberVN formats Vietnamese integers, decimals, and rejects non-numeric or invalid precision safely", () => {
  assert.equal(formatNumberVN(12500), "12.500");
  assert.equal(formatNumberVN(4.75, { maximumFractionDigits: 1 }), "4,8");
  assert.equal(formatNumberVN(4.75, { maximumFractionDigits: 2 }), "4,75");
  for (const invalid of [null, undefined, "", "   ", "abc", NaN, Infinity, -Infinity, true, false]) {
    assert.equal(formatNumberVN(invalid), "");
  }
  for (const badDigits of [-1, 99, NaN, "2"]) {
    assert.equal(formatNumberVN(1234, { maximumFractionDigits: badDigits }), "1.234");
  }
});

test("Vietnamese date formatters respect Asia/Ho_Chi_Minh vs UTC and handle invalid inputs", () => {
  const iso = "2026-01-01T18:30:00.000Z";
  const formattedDateTime = formatDateTimeVN(iso);
  assert.ok(formattedDateTime.includes("01:30"), `Expected Asia/Ho_Chi_Minh 01:30 in ${formattedDateTime}`);
  assert.equal(formatDateVN(iso), viDateFormat.format(new Date(iso)));
  assert.equal(formatUtcDateVN(iso), utcDateFormat.format(new Date(iso)));
  assert.notEqual(formatDateVN(iso), formatUtcDateVN(iso));

  for (const empty of [null, undefined, "", "   ", "not-a-date", NaN, true, false, {}]) {
    assert.equal(formatDateTimeVN(empty), "");
    assert.equal(formatDateVN(empty), "");
    assert.equal(formatUtcDateVN(empty), "");
  }
});

test("foldVietnamese and slugifyVietnamese normalize NFC/NFD Vietnamese text and stroke D", () => {
  const nfc = "Lụa Vân — Đũi Tơ Tằm (Nha Xá)!";
  const nfd = nfc.normalize("NFD");
  assert.equal(foldVietnamese(nfc), "lua van — dui to tam (nha xa)!");
  assert.equal(foldVietnamese(nfd), "lua van — dui to tam (nha xa)!");
  assert.equal(slugifyVietnamese(nfc), "lua-van-dui-to-tam-nha-xa");
  assert.equal(slugifyVietnamese(nfd), "lua-van-dui-to-tam-nha-xa");
  assert.equal(slugifyVietnamese("   ĐẤT  sỉ   01  "), "dat-si-01");
  assert.equal(foldVietnamese(null), "");
  assert.equal(slugifyVietnamese(undefined), "");
});

test("escapeHtml escapes dangerous HTML characters safely", () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  assert.equal(escapeHtml(null), "");
  assert.equal(escapeHtml(undefined), "");
});

test("legacy module re-exports point to shared formatter implementations", () => {
  assert.equal(uiFormatPrice, formatPrice);
  assert.equal(guideEscapeHtml, escapeHtml);
});

test("DRY guard: no duplicate vi-VN Intl formatters, toLocale*('vi-VN'), or NFD accent-folding helpers across frontend/src", () => {
  const files = collectJsFiles(frontendSrcDir);
  assert.ok(files.length > 30);
  assert.equal(existsSync(join(frontendSrcDir, "components/.gitkeep")), false);

  for (const file of files) {
    const rel = relative(frontendSrcDir, file).replace(/\\/g, "/");
    if (rel === "data/formatters.js") continue;
    const content = readFileSync(file, "utf8");
    assert.equal(
      /new\s+Intl\.(?:DateTimeFormat|NumberFormat)\(\s*["']vi-VN["']/.test(content),
      false,
      `Duplicate Intl vi-VN formatter found in ${rel}`,
    );
    assert.equal(
      /\.toLocale(?:String|DateString|TimeString)\(\s*["']vi-VN["']/.test(content),
      false,
      `Duplicate toLocale*("vi-VN") call found in ${rel}`,
    );
    assert.equal(
      /\.normalize\(\s*["']NFD["']\s*\)\.replace\(/.test(content),
      false,
      `Duplicate Vietnamese NFD normalization found in ${rel}`,
    );
  }
});
