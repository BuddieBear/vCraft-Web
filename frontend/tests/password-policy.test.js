import assert from "node:assert/strict";
import test from "node:test";
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_BYTES,
  evaluatePasswordStrength,
  utf8ByteLength,
  validatePasswordBytes,
} from "../src/data/password-policy.js";
import { mountPasswordMeter } from "../src/components/password-meter.js";

class FakeElement extends EventTarget {
  constructor(tagName = "div") {
    super();
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.dataset = {};
    this.classList = {
      values: new Set(),
      add: (...names) => names.forEach(name => this.classList.values.add(name)),
      delete: name => this.classList.values.delete(name),
      has: name => this.classList.values.has(name),
      toggle: (name, force) => {
        const enabled = force === undefined ? !this.classList.values.has(name) : force;
        if (enabled) this.classList.values.add(name); else this.classList.values.delete(name);
        return enabled;
      },
    };
    this.parentNode = null;
    this._textContent = "";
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

  prepend(...nodes) {
    for (const node of [...nodes].reverse()) {
      node.parentNode = this;
      this.children.unshift(node);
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
  querySelector(selector) {
    if (selector === ".password-meter-count") return this.children.find(child => child.className === "password-meter-count") ?? null;
    return null;
  }
}

function installDocument(t) {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: tagName => new FakeElement(tagName),
  };
  t.after(() => { globalThis.document = previous; });
}

test("UTF-8 password policy counts bytes and reports exact boundaries", () => {
  assert.equal(PASSWORD_MIN_BYTES, 12);
  assert.equal(PASSWORD_MAX_BYTES, 72);
  assert.equal(utf8ByteLength("password"), 8);
  assert.equal(utf8ByteLength("Mật khẩu lụa"), Buffer.byteLength("Mật khẩu lụa", "utf8"));
  assert.equal(utf8ByteLength("😀".repeat(19)), 76);
  assert.equal(validatePasswordBytes("a".repeat(11)), "Mật khẩu phải có ít nhất 12 byte UTF-8.");
  assert.equal(validatePasswordBytes("a".repeat(12)), "");
  assert.equal(validatePasswordBytes("ế".repeat(4)), "");
  assert.equal(validatePasswordBytes("😀".repeat(18)), "");
  assert.equal(validatePasswordBytes("a".repeat(73)), "Mật khẩu không được vượt quá 72 byte UTF-8.");
});

test("password strength covers empty, boundary and quality levels", () => {
  assert.equal(evaluatePasswordStrength("").level, "empty");
  assert.equal(evaluatePasswordStrength("abc").level, "too-short");
  assert.equal(evaluatePasswordStrength("a".repeat(73)).level, "too-long");
  assert.equal(evaluatePasswordStrength("abcdefghijklm").level, "weak");
  assert.equal(evaluatePasswordStrength("abcdefghijk1").level, "fair");
  assert.equal(evaluatePasswordStrength("Abcdefghijk1").level, "good");
  assert.equal(evaluatePasswordStrength("Abcdefghijk1!xyz").level, "strong");
  assert.equal(evaluatePasswordStrength("lụa".repeat(3)).level, "weak");
  assert.equal(evaluatePasswordStrength(" ".repeat(12)).level, "weak");
});

test("password meter updates byte count, criteria and described-by without replacing existing IDs", t => {
  installDocument(t);
  const input = new FakeElement("input");
  input.value = "a";
  const existing = "existing-hint";
  input.setAttribute("aria-describedby", existing);
  const host = new FakeElement("div");
  host.append(input);

  const meter = mountPasswordMeter(input, { idPrefix: "registration-password" });
  assert.match(input.getAttribute("aria-describedby"), /existing-hint/);
  assert.match(input.getAttribute("aria-describedby"), /registration-password/);
  assert.match(meter.element.textContent, /1 \/ 72 byte UTF-8/);
  assert.match(meter.element.textContent, /Tối thiểu 12 byte UTF-8/);

  input.value = "Abcdefghijk1!xyz";
  input.dispatchEvent(new Event("input"));
  assert.match(meter.element.textContent, /Mạnh/);
  assert.match(meter.element.textContent, /16 \/ 72 byte UTF-8/);
  assert.equal(meter.segments.filter(segment => segment.classList.has("is-active")).length, 4);

  meter.destroy();
  assert.equal(input.getAttribute("aria-describedby"), existing);
  assert.equal(meter.element.parentNode, null);
});

test("a hidden meter is detached from the input description and follows form reset", async t => {
  installDocument(t);
  const input = new FakeElement("input");
  input.value = "ế".repeat(4);
  input.form = new EventTarget();
  input.setAttribute("aria-describedby", "hint");
  const host = new FakeElement();
  host.append(input);

  const meter = mountPasswordMeter(input, { hidden: true });
  assert.equal(meter.element.hidden, true);
  assert.equal(input.getAttribute("aria-describedby"), "hint");
  meter.setHidden(false);
  assert.equal(meter.element.hidden, false);
  assert.match(input.getAttribute("aria-describedby"), new RegExp(meter.element.id));
  assert.match(meter.element.textContent, /12 \/ 72 byte UTF-8/);

  input.form.dispatchEvent(new Event("reset"));
  input.value = "";
  await Promise.resolve();
  assert.match(meter.element.textContent, /0 \/ 72 byte UTF-8/);
  meter.setHidden(true);
  assert.equal(input.getAttribute("aria-describedby"), "hint");
  meter.destroy();
});
