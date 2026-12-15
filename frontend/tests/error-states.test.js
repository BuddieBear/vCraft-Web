import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classifyError, createErrorState } from "../src/components/ui-states.js";
import { signInDestination, signInReturnUrl } from "../src/site-paths.js";

test("legacy next uses the same login flow and never overrides returnTo", () => {
  const target = query => signInDestination(new URLSearchParams(query));
  assert.equal(target("next=%2Fdanh-muc%3Fmua%3D1"), "/danh-muc?mua=1");
  assert.equal(target("next=/tin-tuc&returnTo=/dat-si"), "/dat-si");
  assert.equal(target("returnTo=&next=/tin-tuc"), "");
  assert.equal(target(""), null);
});

test("error classification recognizes HTTP and transport failures", () => {
  for (const [error, kind] of [
    [{ status: 401 }, "auth"], [{ code: "UNAUTHENTICATED" }, "auth"],
    [{ status: 403 }, "forbidden"], [{ code: "FORBIDDEN" }, "forbidden"],
    [{ status: 404 }, "not-found"],
    [{ status: 500 }, "server"], [{ status: 503 }, "server"],
    [{ code: "NETWORK_ERROR" }, "offline"], [{ cause: new TypeError() }, "offline"],
    [new Error("unexpected"), "server"],
  ]) assert.equal(classifyError(error, { online: true }), kind);
  assert.equal(classifyError(undefined, { online: false }), "offline");
  assert.equal(classifyError({ status: 401 }, { online: false }), "auth");
});

test("error cards offer safe return links, localized access copy and retry controls", t => {
  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.dataset = {};
      this.attributes = new Map();
    }
    get childElementCount() { return this.children.length; }
    set innerHTML(_value) { throw new Error("Error cards must use DOM text"); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    append(...children) { this.children.push(...children); }
  }
  globalThis.document = { createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag) };
  globalThis.location = new URL("https://vcraft.example/danh-muc?mua=1#catalog-search");
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
  });
  const signIn = target => new URL(signInReturnUrl(target), location.origin);
  assert.equal(signIn().searchParams.get("returnTo"), "/danh-muc?mua=1#catalog-search");
  assert.equal(signIn("/dat-si?status=DRAFT#form").searchParams.get("returnTo"), "/dat-si?status=DRAFT#form");
  for (const href of ["//evil.example", "javascript:alert(1)", "https://evil.example", "/dang-nhap?returnTo=/",
    "/%64ang-nhap/", "/login.html", "/.//evil.example", "/\\evil.example"]) {
    assert.equal(signInReturnUrl(href), "/dang-nhap");
  }

  const markup = "<img src=x onerror=alert(1)>";
  const auth = createErrorState({
    kind: "auth", title: markup, description: markup, live: "assertive",
    actions: [{ label: "Liên kết", href: "javascript:alert(1)" }],
  });
  const [icon, copy, actions] = auth.children;
  assert.equal(auth.dataset.errorState, "true");
  assert.equal(auth.dataset.errorKind, "auth");
  assert.equal(auth.attributes.get("role"), "alert");
  assert.equal(icon.children[0].attributes.get("aria-hidden"), "true");
  assert.equal(copy.children[1].textContent, markup);
  assert.equal(copy.children[2].textContent, markup);
  assert.equal(actions.children.length, 1);
  assert.equal(actions.children[0].textContent, "Đăng nhập");
  assert.equal(actions.children[0].href, signInReturnUrl());

  const forbidden = createErrorState({ kind: "forbidden", requiredRole: "Ban quản lý" });
  assert.match(forbidden.children[1].children[2].textContent, /Ban quản lý/);
  assert.equal(forbidden.children[2].children[0].href, "/");
  assert.equal(forbidden.attributes.get("role"), "status");

  let retries = 0;
  for (const error of [{ status: 503, message: "Internal credentials: private-fixture" }, { code: "NETWORK_ERROR" }]) {
    const state = createErrorState({ error, onRetry() { retries++; } });
    const button = state.children[2].children[0];
    assert.equal(button.textContent, "Thử lại");
    assert.doesNotMatch(state.children[1].children[2].textContent, /private-fixture/);
    button.dispatchEvent(new Event("click"));
  }
  assert.equal(retries, 2);
});

test("the static 404 works with a script-free content security policy", () => {
  const html = readFileSync(new URL("../404.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /<script\b|\s(?:style|on\w+)\s*=|(?:href|src)\s*=\s*["']data:/i);
  assert.match(html, /<h1 class="page-title">Không tìm thấy trang<\/h1>/);
  const nav = html.match(/<nav class="not-found-actions"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
  assert.deepEqual(Array.from(nav.matchAll(/href="([^"]+)"/g), match => match[1]), ["/", "/danh-muc", "/nhat-ky-lo"]);
});
