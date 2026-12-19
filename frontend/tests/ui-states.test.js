import assert from "node:assert/strict";
import test from "node:test";
import { createEmptyState, createSkeleton } from "../src/components/ui-states.js";

test("UI states render accessible skeletons and safe, actionable empty messages", t => {
  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.dataset = {};
      this.attributes = new Map();
    }
    get childElementCount() { return this.children.length; }
    set innerHTML(_value) { throw new Error("UI states must not parse caller markup"); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    append(...children) { this.children.push(...children); }
  }
  Object.assign(globalThis, {
    document: {
      createElement: tag => new Element(tag),
      createElementNS(namespace, tag) {
        assert.equal(namespace, "http://www.w3.org/2000/svg");
        return new Element(tag);
      },
    },
    location: { origin: "https://vcraft.example" },
  });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
  });

  for (const [variant, size] of [["product-grid", 6], ["card-list", 3], ["dashboard", 2], ["detail", 2]]) {
    const skeleton = createSkeleton(variant);
    assert.equal(skeleton.attributes.get("aria-hidden"), "true");
    assert.equal(skeleton.dataset.skeleton, "true");
    assert.equal(skeleton.dataset.variant, variant);
    assert.equal(skeleton.childElementCount, size);
  }
  const [kpis, charts] = createSkeleton("dashboard").children;
  assert.equal(kpis.childElementCount, 4);
  assert.equal(charts.childElementCount, 2);
  for (const [count, size] of [[0, 1], [-3, 1], [99, 12], [NaN, 3]]) {
    const compact = createSkeleton("card-list", { count, compact: true });
    assert.equal(compact.childElementCount, size);
    assert.match(compact.className, /\bis-compact\b/);
  }

  let clicks = 0;
  const markup = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const empty = createEmptyState({
    title: markup,
    description: "  ",
    compact: true,
    actions: [
      { label: "Trang chủ", href: "/" },
      { label: "Đang bán", href: "/danh-muc?mua=1", className: "cart-empty-cta" },
      { label: "Hồ sơ", href: "https://vcraft.example/ho-so-xuong" },
      { label: markup, primary: true, onClick() { clicks++; } },
      ...["javascript:alert(1)", "data:text/html,hello", "//evil.example", "/\\evil.example",
        "/\t/evil.example", "https://evil.example"].map(href => ({ label: "Bỏ qua", href })),
      { label: "  ", href: "/" },
      { label: "Thiếu hành động" },
    ],
  });
  assert.equal(empty.className, "empty-results empty-state is-compact");
  assert.equal(empty.dataset.emptyState, "true");
  assert.equal(empty.childElementCount, 3);
  const [icon, title, actions] = empty.children;
  assert.equal(icon.children[0].attributes.get("aria-hidden"), "true");
  assert.equal(title.textContent, markup);
  assert.equal(title.childElementCount, 0);
  assert.deepEqual(actions.children.map(control => control.href), ["/", "/danh-muc?mua=1", "https://vcraft.example/ho-so-xuong", undefined]);
  assert.match(actions.children[1].className, /\bcart-empty-cta\b/);
  const button = actions.children.at(-1);
  assert.equal(button.type, "button");
  assert.equal(button.tagName, "button");
  assert.equal(button.textContent, markup);
  assert.match(button.className, /\bbutton-primary\b/);
  button.dispatchEvent(new Event("click"));
  assert.equal(clicks, 1);
  const noActions = createEmptyState({ title: "Trống", description: markup });
  assert.equal(noActions.children.at(-1).className, "empty-state-description");
  assert.equal(noActions.children.at(-1).textContent, markup);
  const nullFields = createEmptyState({ title: null, description: null, actions: [{ label: 123, href: "/" }] });
  assert.equal(nullFields.children[1].textContent, "");
  assert.equal(nullFields.childElementCount, 2);
});
