import test from "node:test";
import assert from "node:assert/strict";
import { highlightParts, suggestionValue } from "../src/data/search-highlight.js";
import { mountQuickPicks, materialPicks, quantityPicks } from "../src/components/quick-picks.js";
import { mountSearchSuggestions } from "../src/components/search-suggestions.js";
import { parseBatchLookupInput } from "../src/pages/exhibition.page.js";

test("literal highlights retain graphemes, repeated matches and original whitespace", () => {
  for (const [name, query, expected] of [
    ["🌿 Đũi   tơ tằm", "  DUI to ", ["Đũi   tơ"]],
    ["ĐŨI Đũi".normalize("NFD"), "đũi", ["ĐŨI", "Đũi"].map(s => s.normalize("NFD"))],
    ["lụa   Tơ\tTằm", "LỤA tơ  tằm".normalize("NFD"), ["lụa   Tơ\tTằm"]],
    ["A.*[b] + ?", ".*[b]", [".*[b]"]],
    ["<img> khăn", "<img>", ["<img>"]],
    ["🇦🇦🇦🇦🇦🇦", "🇦🇦🇦", ["🇦🇦🇦🇦🇦🇦"]],
    ["Lụa", "xưởng", []], ["Lụa", "  ", []], ["👩‍🌾 Đỏ", "👩", ["👩‍🌾"]],
  ]) {
    const parts = highlightParts(name, query);
    assert.equal(parts.map(p => p.text).join(""), name);
    assert.deepEqual(parts.filter(p => p.match).map(p => p.text), expected);
  }
});

test("selection respects maxlength without splitting emoji or combining marks", () => {
  const prefix = "a".repeat(99);
  for (const suffix of ["🌿", "ệ".normalize("NFD"), "👩‍🌾"]) {
    assert.equal(suggestionValue(prefix + suffix, 100), prefix);
  }
  assert.equal(suggestionValue(prefix + "Đũi", 100), prefix + "Đ");
  assert.equal(suggestionValue("Lụa\r\ntơ", 100), "Lụa tơ");
});

class Element extends EventTarget {
  children = [];
  attrs = {};
  append(...children) { this.children.push(...children); }
  replaceWith(node) { this.wrapper = node; }
  replaceChildren(...children) { this.children = children; }
  setAttribute(key, value) { this.attrs[key] = value; }
  removeAttribute(key) { delete this.attrs[key]; }
  scrollIntoView() { this.scrolled = true; }
  contains(target) { return target === this || this.children.includes(target); }
  after(group) { this.group = group; }
  get textContent() { return this.children.map(child => child.textContent ?? child).join(""); }
  set textContent(value) { this.children = [value]; }
}

function fixture(t) {
  const doc = new EventTarget();
  doc.createElement = tag => Object.assign(new Element(), { tag });
  globalThis.document = doc;
  t.after(() => { delete globalThis.document; });
  const label = new Element();
  const input = Object.assign(new Element(), { id: "search", maxLength: 100, closest: () => label, value: "lua" });
  doc.activeElement = input;
  const key = key => input.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key }));
  return { input, label, key, doc };
}

test("listbox order, literal markup, keyboard wrap, active descendant and selection", t => {
  const { input, label, key } = fixture(t);
  let calls = 0;
  const show = mountSearchSuggestions(input, () => calls++);
  const list = label.wrapper.children[1];
  const rows = Array.from({ length: 7 }, (_, i) => ({ name: "<b>Lụa</b> " + i }));
  show(rows, "lua");
  assert.deepEqual(list.children.map(el => el.textContent), rows.slice(0, 5).map(r => r.name));
  assert.equal(list.children[0].children[1].tag, "mark");
  assert.equal(key("Enter"), true);
  assert.equal(calls, 0);
  key("ArrowUp");
  assert.equal(input.attrs["aria-activedescendant"], list.children[4].id);
  assert.ok(list.children[4].scrolled);
  key("ArrowDown");
  assert.equal(list.children[0].attrs["aria-selected"], "true");
  assert.equal(list.children[4].attrs["aria-selected"], "false");
  key("Enter"); key("Enter");
  assert.equal(input.value, rows[0].name);
  assert.equal(calls, 1);
  assert.equal(input.attrs["aria-expanded"], "false");
  assert.equal(input.attrs["aria-activedescendant"], undefined);
});

test("replaced options and IME key events cannot commit a different result", t => {
  const { input, label, key } = fixture(t);
  let calls = 0;
  const show = mountSearchSuggestions(input, () => calls++);
  const list = label.wrapper.children[1];
  show([{ name: "Lụa hoa" }]);
  const old = list.children[0];
  list.scrollTop = 100;
  show([{ name: "Lụa trơn" }]);
  assert.equal(list.scrollTop, 0);
  old.dispatchEvent(new Event("click"));
  key("ArrowDown");
  input.dispatchEvent(Object.assign(new Event("keydown"), { key: "Enter", keyCode: 229 }));
  assert.equal(calls, 0);
  assert.equal(input.value, "lua");
  key("Enter");
  key("ArrowDown");
  key("Enter");
  assert.equal(calls, 1);
  assert.equal(input.value, "Lụa trơn");
});

test("explicit clicks reopen cached results after dismissal without committing or resetting the active item", t => {
  const { input, label, key } = fixture(t);
  const show = mountSearchSuggestions(input, () => assert.fail("unexpected selection"));
  const list = label.wrapper.children[1];
  const rows = [{ name: "Lụa hoa" }];
  show(rows);
  key("Escape");
  show(rows);
  assert.ok(list.hidden);
  input.dispatchEvent(new Event("click"));
  assert.equal(input.attrs["aria-expanded"], "true");
  key("ArrowDown");
  input.dispatchEvent(new Event("click"));
  assert.equal(input.attrs["aria-activedescendant"], list.children[0].id);
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("click"));
  assert.ok(list.hidden);
});

test("pending Escape, IME, outside press, blur and empty input dismiss stale results", t => {
  const { input, label, key, doc } = fixture(t);
  const show = mountSearchSuggestions(input, () => assert.fail("unexpected selection"));
  const list = label.wrapper.children[1];
  const results = [{ name: "Lụa hoa" }];
  input.dispatchEvent(new Event("focus"));
  key("Escape"); show(results, "lua");
  assert.ok(list.hidden);
  assert.equal(input.value, "lua");
  input.dispatchEvent(new Event("compositionstart"));
  show(results);
  assert.equal(key("Enter"), true);
  assert.equal(key("Escape"), true);
  assert.ok(list.hidden);
  input.dispatchEvent(new Event("compositionend"));
  input.dispatchEvent(new Event("input")); show(results);
  assert.ok(!list.hidden);
  doc.dispatchEvent(new Event("pointerdown")); show(results);
  assert.ok(list.hidden);
  key("ArrowDown");
  input.dispatchEvent(new Event("blur")); show(results);
  assert.ok(list.hidden);
  for (const value of [" ", "x", "ệ".normalize("NFD"), ""]) {
    input.value = value;
    input.dispatchEvent(new Event("input")); show(results);
    assert.equal(list.children.length, 0);
  }
});

test("quick picks are scoped to the current editor and emit native events without submitting", t => {
  const { input, label } = fixture(t);
  const other = new Element();
  other.value = "Đang sửa";
  const otherLabel = new Element();
  other.closest = () => otherLabel;
  mountQuickPicks(other, "Chất liệu", materialPicks);
  assert.equal(other.value, "Đang sửa");
  assert.deepEqual(otherLabel.group.children.map(b => b.textContent), ["Lụa tơ tằm trơn", "Đũi tơ tằm", "Lụa hoa gấm", "Khăn choàng tơ tằm"]);
  mountQuickPicks(input, "Số lượng", quantityPicks);
  const events = [];
  for (const type of ["input", "change"]) input.addEventListener(type, e => { assert.ok(e.bubbles); events.push(type); });
  assert.deepEqual(label.group.children.map(b => b.textContent), ["20", "50", "100", "200"]);
  for (const button of label.group.children) {
    assert.equal(button.type, "button");
    button.dispatchEvent(new Event("click"));
    assert.equal(input.value, button.textContent);
    assert.deepEqual(events.splice(0), ["input", "change"]);
  }
  input.value = "37";
  for (const prop of ["disabled", "readOnly"]) {
    input[prop] = true;
    label.group.children[0].dispatchEvent(new Event("click"));
    input[prop] = false;
    assert.equal(input.value, "37");
    assert.deepEqual(events, []);
  }
  otherLabel.group.children[2].dispatchEvent(new Event("click"));
  assert.equal(other.value, "Lụa hoa gấm");
  assert.equal(input.value, "37");
});

test("QR lookup distinguishes raw, public, private and invalid values", () => {
  assert.deepEqual(parseBatchLookupInput(" NX-004 "), { code: "NX-004", scope: "auto" });
  assert.deepEqual(parseBatchLookupInput("https://example.test/trace/NX-004"), { code: "NX-004", scope: "public" });
  assert.deepEqual(parseBatchLookupInput("/trace/private/QA-1"), { code: "QA-1", scope: "private" });
  for (const code of ["", "<script>", "/trace/product/a", "/trace/%ZZ"]) assert.ok(parseBatchLookupInput(code).error);
});
