import test from "node:test";
import assert from "node:assert/strict";
import { normalizeIdentifier, normalizeVietnamesePhone, validRecipientPhone } from "../src/data/input-values.js";
import { recentRecipients } from "../src/data/recent-recipients.js";
import { resolveSlug, slugifyVietnamese } from "../src/data/formatters.js";
import { mountMoneyPreview, validMoneyInput } from "../src/components/money-preview.js";

test("identifiers are trimmed and folded without removing internal spaces", () => {
  assert.equal(normalizeIdentifier("  QA@EXAMPLE.ORG "), "qa@example.org");
  assert.equal(normalizeIdentifier(" Buyer_Test01 "), "buyer_test01");
  assert.equal(normalizeIdentifier(" A B "), "a b");
  for (const value of [null, undefined, {}, "  "]) assert.equal(normalizeIdentifier(value), "");
});

test("Vietnamese phones normalize once, with international and local boundaries preserved", () => {
  for (const [input, expected] of [
    ["+84-912-345-678", "0912345678"], ["+84 912 345 678", "0912345678"],
    ["+84  (912)  345 - 678", "0912345678"],
    [" 0912\u00a0345\u202f678 ", "0912345678"], ["+842412345678", "02412345678"],
    ["+1 (555) 123-4567", "+15551234567"], ["01234567", "01234567"],
    ["+123456789012345", "+123456789012345"],
  ]) {
    assert.equal(normalizeVietnamesePhone(input), expected);
    assert.equal(normalizeVietnamesePhone(expected), expected);
    assert.ok(validRecipientPhone(input));
  }
});

test("malformed numbers remain editable and cannot silently turn into valid numbers", () => {
  for (const value of ["+840912345678", "++84912345678", "+84", "0912abc5678", "---", " ", "1234567", "1".repeat(16)]) {
    assert.equal(normalizeVietnamesePhone(value), value.trim());
    assert.equal(validRecipientPhone(value), false);
  }
  for (const value of [null, undefined, {}, 12345678]) assert.equal(validRecipientPhone(value), false);
});

test("equivalent phone formats deduplicate without mutating the newest order", () => {
  const row = { recipientName: "QA", recipientPhone: "+84 912 345 678", shippingAddress: "Địa chỉ thử" };
  assert.deepEqual(recentRecipients([row, { ...row, recipientPhone: "0912345678" }]), [row]);
});

test("Vietnamese slugs preserve digits and strip separators in both Unicode forms", () => {
  for (const form of ["NFC", "NFD"]) {
    assert.equal(slugifyVietnamese(" Đũi & Gấm — Bộ sưu tập 2026! ".normalize(form)), "dui-gam-bo-suu-tap-2026");
  }
  assert.equal(slugifyVietnamese("🌿 --- !!!"), "");
});

test("slug priority keeps manual edits, falls back to the saved URL, then regenerates for a new form", () => {
  assert.equal(resolveSlug("Đổi tên", "  thu-cong  ", "da-luu"), "thu-cong");
  assert.equal(resolveSlug("Đổi tên", " ", "da-luu"), "da-luu");
  assert.equal(resolveSlug("Đổi tên", ""), "doi-ten");
  assert.equal(resolveSlug("!!!", ""), "");
});

function field(t, value) {
  const preview = { setAttribute(key, text) { this[key] = text; } };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => preview };
  const input = Object.assign(new EventTarget(), {
    value, min: "0.01", max: "999999999999.99", form: new EventTarget(), validity: { valid: true },
    closest: () => ({ after(node) { assert.equal(node, preview); } }),
    getAttribute: () => "hint error", setAttribute(key, text) { this[key] = text; },
  });
  input.form.addEventListener("submit", () => assert.fail("unexpected submit"), { signal: t.signal });
  try { mountMoneyPreview(input); } finally { globalThis.document = previous; }
  return { input, preview };
}

test("live previews are independent, preserve descriptions, decimals and the original payload", t => {
  const { input, preview } = field(t, "1500000");
  const other = field(t, "999999999999.99").preview;
  assert.equal(mountMoneyPreview(input), mountMoneyPreview(input));
  assert.notEqual(preview.id, other.id);
  assert.equal(input["aria-describedby"], "hint error " + preview.id);
  assert.match(preview.textContent, /1\.500\.000\s₫/);
  assert.equal(input.value, "1500000");
  for (const bad of ["", "-1", "0", "1e6", "1.500", "NaN", "Infinity", "1000000000000"]) {
    input.value = bad;
    input.dispatchEvent(new Event("input"));
    assert.equal(preview.textContent, "");
    assert.ok(preview.hidden);
  }
  assert.match(other.textContent, /999\.999\.999\.999,99\s₫/);
});

test("product submission and preview agree even if the browser accepts exponent or extra decimals", t => {
  const { input, preview } = field(t, "");
  input.min = "0";
  input.max = "9999999999.99";
  for (const value of ["1e6", "1.000", "0.000", "0".repeat(21), "10000000000", "0", "0.00", "9999999999.99"]) {
    input.value = value;
    input.dispatchEvent(new Event("input"));
    const expected = ["0", "0.00", "9999999999.99"].includes(value);
    assert.equal(validMoneyInput(input), expected);
    assert.equal(!preview.hidden, expected);
  }
});

test("reset refreshes after native defaults, disabled amounts disappear, product zero is allowed", async t => {
  const { input, preview } = field(t, "123.45");
  input.disabled = true;
  input.dispatchEvent(new Event("change"));
  assert.ok(preview.hidden);
  input.disabled = false;
  input.form.dispatchEvent(new Event("reset"));
  input.min = "0";
  input.value = "0";
  await Promise.resolve();
  assert.match(preview.textContent, /0\s₫/);
});

test("standalone money preview works without form/label and handles FIXED -> CONTACT -> FIXED", () => {
  const preview = { setAttribute(key, text) { this[key] = text; } };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => preview };
  const input = Object.assign(new EventTarget(), {
    value: "250000", min: "0", max: "9999999999.99", disabled: false, form: null, validity: { valid: true },
    closest: () => null,
    after(node) { this.afterNode = node; },
    getAttribute: () => null,
    setAttribute(key, text) { this[key] = text; },
  });
  let refresh;
  try {
    refresh = mountMoneyPreview(input, { label: "Giá hiển thị", disabledText: "Khách có thể gửi yêu cầu báo giá." });
  } finally {
    globalThis.document = previous;
  }
  assert.equal(input.afterNode, preview);
  assert.match(preview.textContent, /Giá hiển thị · 250\.000\s₫/);
  input.disabled = true;
  refresh();
  assert.equal(preview.textContent, "Khách có thể gửi yêu cầu báo giá.");
  assert.equal(preview.hidden, false);
  input.disabled = false;
  refresh();
  assert.match(preview.textContent, /Giá hiển thị · 250\.000\s₫/);
});
