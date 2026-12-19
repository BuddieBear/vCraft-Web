import assert from "node:assert/strict";
import test from "node:test";
import { createBreadcrumb, normalizeBreadcrumbItems } from "../src/components/breadcrumb.js";

test("breadcrumbs validate parent URLs, keep one current page and render labels as text", t => {
  class Element {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.attributes = new Map();
    }
    set innerHTML(_value) { throw new Error("Breadcrumb labels must not be parsed as HTML"); }
    append(node) { this.children.push(node); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute(name, value) { this.attributes.set(name, value); }
  }
  Object.assign(globalThis, {
    document: { createElement: tagName => new Element(tagName) },
    location: { origin: "https://vcraft.example" },
  });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
  });

  const catalog = "/danh-muc?co-so=nha-xa&loai=lua";
  const input = [
    { label: " Trang chủ ", href: "/" },
    null,
    { label: "  ", href: "/danh-muc" },
    { label: "Danh mục", href: catalog },
    { label: "Hồ sơ xưởng", href: "https://vcraft.example/ho-so-xuong?xuong=abc" },
    { label: " Chi tiết ", href: "/san-pham/chi-tiet" },
    { label: "" },
  ];
  assert.deepEqual(normalizeBreadcrumbItems(input), [
    { label: "Trang chủ", href: "/" },
    { label: "Danh mục", href: catalog },
    { label: "Hồ sơ xưởng", href: "https://vcraft.example/ho-so-xuong?xuong=abc" },
    { label: "Chi tiết" },
  ]);
  const unsafe = [
    "javascript:alert(1)", "data:text/html,hello", "//evil.example", "/\\evil.example",
    "/\t/evil.example", "https://evil.example", "http://vcraft.example",
    "https://user@vcraft.example", "https://[", "danh-muc",
  ];
  assert.deepEqual(normalizeBreadcrumbItems([
    ...unsafe.map(href => ({ label: "Không mở", href })),
    { label: "Bài viết" },
  ]), [...unsafe.map(() => ({ label: "Không mở" })), { label: "Bài viết" }]);

  const { element, update, setCurrent } = createBreadcrumb(input);
  assert.equal(element.tagName, "nav");
  assert.equal(element.attributes.get("aria-label"), "Đường dẫn trang");
  const [list] = element.children;
  assert.equal(list.tagName, "ol");
  assert.equal(list.children[1].children[0].href, catalog);
  const current = list.children.at(-1);
  assert.equal(current.className, "breadcrumb-current");
  assert.equal(current.attributes.get("aria-current"), "page");
  assert.equal(list.children.filter(li => li.attributes.has("aria-current")).length, 1);
  const markup = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  setCurrent(" " + markup + " ");
  setCurrent(" ");
  assert.equal(current.textContent, markup);
  assert.deepEqual(current.children, []);

  update([{ label: markup, href: "/tin-tuc" }, { label: "Bài viết" }]);
  assert.equal(list.children[0].children[0].textContent, markup);
  assert.equal(list.children[0].children[0].href, "/tin-tuc");
  assert.equal(list.children.at(-1).attributes.get("aria-current"), "page");
  assert.equal(list.children.at(-1).textContent, "Bài viết");
  update([]);
  assert.equal(element.hidden, true);
  assert.equal(list.children.length, 0);
});
