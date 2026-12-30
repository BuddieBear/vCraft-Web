import assert from "node:assert/strict";
import test from "node:test";
import {
  bindFormErrors,
  clearFormErrors,
  setFormFieldError,
  showFormErrors,
} from "../src/components/form-errors.js";
import {
  bidPriceMax,
  validFutureOrTodayDate,
  validPositiveAmount,
  validVietnamLatitude,
  validVietnamLongitude,
} from "../src/data/input-values.js";
import { validateImageFiles } from "../src/data/upload-validation.js";
import { mountWholesale } from "../src/pages/wholesale.page.js";

class FakeElement extends EventTarget {
  constructor(tagName = "input", name = "") {
    super();
    this.tagName = tagName.toUpperCase();
    this.name = name;
    this.type = "text";
    this.value = "";
    this.validity = {};
    this.validationMessage = "Thông báo mặc định";
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.parentNode = null;
    this.willValidate = true;
    this.focused = false;
    this.scrolled = null;
    this.className = "";
    this._textContent = "";
    this.classList = {
      values: new Set(),
      add: (...names) => names.forEach(value => this.classList.values.add(value)),
      delete: value => this.classList.values.delete(value),
      has: value => this.classList.values.has(value),
      toggle: (name, force) => {
        const enabled = force === undefined ? !this.classList.values.has(name) : force;
        if (enabled) this.classList.values.add(name); else this.classList.values.delete(name);
        return enabled;
      },
    };
  }

  get textContent() { return this._textContent || this.children.map(child => child.textContent || "").join(""); }
  set textContent(value) { this._textContent = String(value); }

  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }

  after(...nodes) {
    const parent = this.parentNode;
    if (!parent) return;
    let index = parent.children.indexOf(this);
    for (const node of nodes) {
      node.parentNode = parent;
      parent.children.splice(++index, 0, node);
    }
  }

  remove() {
    const index = this.parentNode?.children.indexOf(this) ?? -1;
    if (index >= 0) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  closest() { return null; }
  scrollIntoView(options) { this.scrolled = options; }
  focus(options) { this.focused = options ?? true; }
}

class FakeForm extends FakeElement {
  constructor(fields) {
    super("form");
    this.elements = fields;
    for (const field of fields) this.append(field);
  }

  addEventListener(type, listener, options) {
    if (type === "invalid") this.invalidListener = listener;
    return super.addEventListener(type, listener, options);
  }

  dispatchEvent(event) {
    if (event.type === "invalid" && this.invalidListener) {
      this.invalidListener({
        target: event.target,
        preventDefault() {},
      });
      return true;
    }
    return super.dispatchEvent(event);
  }
}

function installDocument(t) {
  const previous = globalThis.document;
  const previousMatchMedia = globalThis.matchMedia;
  globalThis.document = { createElement: tagName => new FakeElement(tagName) };
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => {
    globalThis.document = previous;
    globalThis.matchMedia = previousMatchMedia;
  });
}

function namedFields(fields) {
  const list = [...fields];
  list.namedItem = name => {
    const matches = list.filter(field => field.name === name);
    return matches.length > 1 ? Object.assign(matches, { length: matches.length }) : matches[0] ?? null;
  };
  return list;
}

test("form errors localize native validity, focus first field and clear on input/change/reset", async t => {
  installDocument(t);
  const number = new FakeElement("input", "quantity");
  number.type = "number";
  number.validity = { badInput: true };
  const url = new FakeElement("input", "website");
  url.type = "url";
  url.validity = { typeMismatch: true };
  const form = new FakeForm(namedFields([number, url]));

  bindFormErrors(form);
  const invalid = new Event("invalid", { bubbles: true, cancelable: true });
  Object.defineProperty(invalid, "target", { value: number });
  form.dispatchEvent(invalid);
  assert.equal(number.getAttribute("aria-invalid"), "true");
  assert.match(form.children.find(child => child.className === "field-error").textContent, /số hợp lệ/);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(number.scrolled.behavior, "smooth");

  showFormErrors(form, [{ name: "website", message: "Nhập URL hợp lệ." }]);
  assert.equal(url.getAttribute("aria-invalid"), "true");
  assert.ok(url.focused);
  url.setAttribute("aria-describedby", `${url.getAttribute("aria-describedby")} url-help`);
  const inputEvent = new Event("input", { bubbles: true });
  Object.defineProperty(inputEvent, "target", { value: url });
  form.dispatchEvent(inputEvent);
  assert.equal(url.getAttribute("aria-invalid"), null);
  assert.equal(url.getAttribute("aria-describedby"), "url-help");

  form.dispatchEvent(new Event("reset"));
  clearFormErrors(form);
  assert.equal(number.getAttribute("aria-invalid"), null);
});

test("changing any radio clears its group's error and preserves existing field state", t => {
  installDocument(t);
  const integer = new FakeElement("input", "quantity");
  integer.type = "number";
  integer.step = "1";
  integer.validity = { stepMismatch: true };
  const longText = new FakeElement("textarea", "note");
  longText.maxLength = 20;
  longText.validity = { tooLong: true };
  const firstRadio = new FakeElement("input", "choice");
  firstRadio.type = "radio";
  const secondRadio = new FakeElement("input", "choice");
  secondRadio.type = "radio";
  const form = new FakeForm(namedFields([integer, longText, firstRadio, secondRadio]));

  bindFormErrors(form);
  integer.setAttribute("aria-invalid", "false");
  setFormFieldError(integer, "Vui lòng nhập số nguyên hợp lệ.");
  assert.equal(integer.getAttribute("aria-invalid"), "true");
  clearFormErrors(form);
  assert.equal(integer.getAttribute("aria-invalid"), "false");

  showFormErrors(form, [
    { name: "choice", message: "Vui lòng chọn một lựa chọn." },
    { name: "note", message: "Ghi chú quá dài." },
  ]);
  assert.equal(firstRadio.getAttribute("aria-invalid"), "true");
  assert.equal(longText.getAttribute("aria-invalid"), "true");
  const change = new Event("change", { bubbles: true });
  Object.defineProperty(change, "target", { value: secondRadio });
  form.dispatchEvent(change);
  assert.equal(firstRadio.getAttribute("aria-invalid"), null);
  assert.equal(longText.getAttribute("aria-invalid"), "true");
});

test("Vietnam coordinates and real future dates share strict boundaries", () => {
  assert.equal(validVietnamLatitude(6.5), true);
  assert.equal(validVietnamLatitude(23.5), true);
  assert.equal(validVietnamLatitude(0), false);
  assert.equal(validVietnamLatitude(48.85), false);
  assert.equal(validVietnamLongitude(102), true);
  assert.equal(validVietnamLongitude(117.5), true);
  assert.equal(validVietnamLongitude(2.35), false);
  const now = new Date("2026-03-10T16:30:00.000Z");
  assert.equal(validFutureOrTodayDate("2026-03-11", now), true);
  assert.equal(validFutureOrTodayDate("2026-03-10", now), true);
  assert.equal(validFutureOrTodayDate("2026-03-09", now), false);
  assert.equal(validFutureOrTodayDate("2026-02-31", now), false);
  assert.equal(validFutureOrTodayDate("2026-13-01", now), false);
  assert.equal(validFutureOrTodayDate(["2026-03-11"], now), false);
  assert.equal(validFutureOrTodayDate("2028-02-29", now), true);
  assert.equal(validFutureOrTodayDate("2027-02-29", now), false);
  assert.equal(validFutureOrTodayDate("2026-03-10", new Date("2026-03-10T16:59:59.999Z")), true);
  assert.equal(validFutureOrTodayDate("2026-03-10", new Date("2026-03-10T17:00:00.000Z")), false);
});

test("positive prices accept the exact limit and reject invalid decimal formats", () => {
  assert.equal(validPositiveAmount("0.01", bidPriceMax), true);
  assert.equal(validPositiveAmount("9999999999.99", bidPriceMax), true);
  for (const value of ["1e2", "0.001", "0", -1, "10000000000.00", ["100"]]) {
    assert.equal(validPositiveAmount(value, bidPriceMax), false);
  }
});

test("image validation rejects empty, oversized, excessive and fake magic bytes", async () => {
  const file = (name, size, bytes, type = "image/jpeg") => ({
    name, size, type,
    slice: () => ({ arrayBuffer: async () => Uint8Array.from(bytes).buffer }),
  });
  await assert.rejects(validateImageFiles([file("empty.jpg", 0, [])]), /0 byte/);
  await assert.rejects(validateImageFiles([file("large.jpg", 5 * 1024 * 1024 + 1, [0xff, 0xd8, 0xff])]), /5 MB/);
  await assert.rejects(validateImageFiles(Array.from({ length: 5 }, (_, index) => file(`${index}.jpg`, 3, [0xff, 0xd8, 0xff])), { maxCount: 4 }), /tối đa 4/);
  await assert.rejects(validateImageFiles([file("fake.jpg", 10, [60, 104, 116, 109, 108], "image/jpeg")]), /định dạng|hợp lệ/);
});

test("blur-induced change during focusFirstInvalid preserves unedited field errors while real edits clear them", async t => {
  installDocument(t);
  const latitude = new FakeElement("input", "latitude");
  latitude.type = "number";
  latitude.value = "70";
  latitude.validity = { rangeOverflow: true };
  latitude.dataset.maxMessage = "Vĩ độ phải nằm trong phạm vi Việt Nam (6,5–23,5).";

  const longitude = new FakeElement("input", "longitude");
  longitude.type = "number";
  longitude.value = "5";
  longitude.validity = { rangeUnderflow: true };
  longitude.dataset.minMessage = "Kinh độ phải nằm trong phạm vi Việt Nam (102–117,5).";

  const form = new FakeForm(namedFields([latitude, longitude]));
  latitude.focus = options => {
    latitude.focused = options ?? true;
    const blurChange = new Event("change", { bubbles: true });
    Object.defineProperty(blurChange, "target", { value: longitude });
    form.dispatchEvent(blurChange);
  };

  bindFormErrors(form);
  for (const field of [latitude, longitude]) {
    const invalid = new Event("invalid", { bubbles: true, cancelable: true });
    Object.defineProperty(invalid, "target", { value: field });
    form.dispatchEvent(invalid);
  }

  await new Promise(resolve => setTimeout(resolve, 0));
  assert.ok(latitude.focused);
  assert.equal(latitude.getAttribute("aria-invalid"), "true");
  assert.equal(longitude.getAttribute("aria-invalid"), "true");
  assert.equal(form.children.filter(child => child.className === "field-error").length, 2);

  longitude.value = "105";
  const realChange = new Event("change", { bubbles: true });
  Object.defineProperty(realChange, "target", { value: longitude });
  form.dispatchEvent(realChange);
  assert.equal(longitude.getAttribute("aria-invalid"), null);
  assert.equal(latitude.getAttribute("aria-invalid"), "true");

  const budget = new FakeElement("input", "maxBudget");
  budget.type = "number";
  budget.value = "1e5";
  const deadline = new FakeElement("input", "deadline");
  deadline.type = "date";
  deadline.value = "2020-01-01";
  const quoteForm = new FakeForm(namedFields([deadline, budget]));
  deadline.focus = options => {
    deadline.focused = options ?? true;
    const blurChange = new Event("change", { bubbles: true });
    Object.defineProperty(blurChange, "target", { value: budget });
    quoteForm.dispatchEvent(blurChange);
  };

  bindFormErrors(quoteForm);
  showFormErrors(quoteForm, [
    { name: "deadline", message: "Chọn ngày cần hàng hợp lệ, từ hôm nay trở đi." },
    { name: "maxBudget", message: "Ngân sách không hợp lệ." },
  ]);
  assert.ok(deadline.focused);
  assert.equal(budget.getAttribute("aria-invalid"), "true");

  const budgetInput = new Event("input", { bubbles: true });
  Object.defineProperty(budgetInput, "target", { value: budget });
  quoteForm.dispatchEvent(budgetInput);
  assert.equal(budget.getAttribute("aria-invalid"), null);
});

test("an invalid field inside a closed details panel opens it before taking focus", t => {
  installDocument(t);
  const panel = { open: false };
  const budget = new FakeElement("input", "maxBudget");
  budget.closest = selector => selector === "details" ? panel : null;
  let openWhenFocused;
  budget.focus = () => { openWhenFocused = panel.open; };
  const form = new FakeForm(namedFields([budget]));
  bindFormErrors(form);
  showFormErrors(form, [{ name: "maxBudget", message: "Ngân sách không hợp lệ." }]);
  assert.equal(openWhenFocused, true);
});

test("datetime-local badInput uses localized Vietnamese message", t => {
  installDocument(t);
  const publishedAt = new FakeElement("input", "publishedAt");
  publishedAt.type = "datetime-local";
  publishedAt.validity = { badInput: true };
  const form = new FakeForm(namedFields([publishedAt]));

  bindFormErrors(form);
  const invalid = new Event("invalid", { bubbles: true, cancelable: true });
  Object.defineProperty(invalid, "target", { value: publishedAt });
  form.dispatchEvent(invalid);
  assert.equal(publishedAt.getAttribute("aria-invalid"), "true");
  assert.match(form.children.find(child => child.className === "field-error").textContent, /ngày giờ hợp lệ/);
});

test("lot lookup accepts pasted spaces and keeps the 50-character limit in the pattern", t => {
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const element = () => Object.assign(new EventTarget(), { childElementCount: 1, dataset: {}, replaceChildren() {} });
  const elements = new Map();
  const container = element();
  container.querySelector = selector => elements.get(selector) ?? elements.set(selector, element()).get(selector);
  Object.assign(globalThis, {
    window: new EventTarget(),
    document: { querySelector: () => null, createDocumentFragment: element },
  });
  mountWholesale(container, { resolveProfile: () => new Promise(() => {}), onChange() {} }, { journal: true });

  const input = { value: "" };
  const commit = value => {
    input.value = value;
    const event = new Event("change");
    Object.defineProperty(event, "target", { value: input });
    elements.get("[data-lookup-lot]").dispatchEvent(event);
    return input.value;
  };
  assert.equal(commit("  E2E-A-001 "), "E2E-A-001");
  assert.equal(commit("    "), "", "only spaces counts as empty");

  const field = container.innerHTML.match(/<input name="code"[^>]*>/)[0];
  assert.doesNotMatch(field, /maxlength/, "maxlength would cut a pasted code before it is trimmed");
  const pattern = new RegExp(`^(?:${field.match(/pattern="([^"]+)"/)[1]})$`, "v");
  assert.ok(pattern.test("L".repeat(50)));
  for (const invalid of ["L".repeat(51), "E2E A-001", "E2E@001"]) assert.ok(!pattern.test(invalid), invalid);
});
