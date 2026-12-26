import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { mountAccount } from "../src/pages/login.page.js";

test("guest account button opens sign-in with the current page as return destination", t => {
  const label = {};
  const attributes = new Map();
  const handlers = [];
  const trigger = {
    querySelector: () => label,
    setAttribute: (key, value) => attributes.set(key, value),
    removeAttribute: key => attributes.delete(key),
    addEventListener: (type, fn) => { if (type === "click") handlers.push(fn); },
  };
  const dialog = new EventTarget();
  let destination;
  const oldLocation = globalThis.location;
  t.after(() => {
    if (oldLocation === undefined) delete globalThis.location;
    else globalThis.location = oldLocation;
  });
  globalThis.location = {
    pathname: "/danh-muc", search: "?mua=1", hash: "#items",
    assign(url) { destination = new URL(url, "https://example.test"); },
  };
  mountAccount(dialog, trigger);
  assert.equal(label.textContent, "Đăng nhập");
  for (const handler of handlers) handler({ currentTarget: trigger });
  assert.equal(destination.pathname, "/dang-nhap");
  assert.equal(destination.searchParams.get("returnTo"), "/danh-muc?mua=1#items");
  assert.equal(attributes.has("aria-haspopup"), false);
  assert.equal(dialog.innerHTML, undefined);
});

test("account drawer offers only current-session logout", () => {
  const page = readFileSync(new URL("../src/pages/login.page.js", import.meta.url), "utf8");
  assert.equal(page.match(/<button[^>]*data-logout[^>]*>/g)?.length, 1);
  assert.match(page, /data-logout>Đăng xuất<\/button>/);
  assert.doesNotMatch(page, /logout-all|logout-confirm/);
});

test("account phone errors use profile wording", () => {
  const page = readFileSync(new URL("../src/pages/login.page.js", import.meta.url), "utf8");
  assert.match(page, /name: "phone", message: accountPhoneError/);
});

test("the manual recovery field shows the pasted token or link and suggests one-time codes", () => {
  const page = readFileSync(new URL("../login.html", import.meta.url), "utf8");
  const input = page.match(/<input\b[^>]*\bid="manual-reset-token"[^>]*>/)?.[0] ?? "";
  assert.match(input, /\btype="text"/);
  assert.match(input, /\bautocomplete="one-time-code"/);
  assert.match(input, /\bautocapitalize="none"/);
  assert.match(input, /\bspellcheck="false"/);
  assert.match(input, /\brequired\b/);
});
