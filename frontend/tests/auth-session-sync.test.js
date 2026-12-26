import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mountNotificationBell } from "../src/components/notification-bell.js";
import { mountAccount } from "../src/pages/login.page.js";

function installFakeWindow(t) {
  const prev = globalThis.window;
  const win = new EventTarget();
  globalThis.window = win;
  t.after(() => {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  });
  return win;
}

function createFakeBroadcastChannelClass() {
  const peers = new Map();
  class FakeBroadcastChannel extends EventTarget {
    constructor(name) {
      super();
      this.name = name;
      this.sent = [];
      this.closed = false;
      let set = peers.get(name);
      if (!set) {
        set = new Set();
        peers.set(name, set);
      }
      set.add(this);
    }
    postMessage(data) {
      if (this.closed) return;
      this.sent.push(data);
      for (const peer of peers.get(this.name) ?? []) {
        if (peer === this || peer.closed) continue;
        peer.dispatchEvent(new MessageEvent("message", { data }));
      }
    }
    unref() {}
    close() {
      this.closed = true;
      peers.get(this.name)?.delete(this);
    }
  }
  return { FakeBroadcastChannel, peers };
}

test("setToken emits vcraft:session-expired for expiry/revocation, never for logout or password-changed", async t => {
  const win = installFakeWindow(t);
  const http = await import("../src/api/http.js?session-expired-reasons");
  const expiredEvents = [];
  const listener = event => expiredEvents.push(event.detail);
  win.addEventListener("vcraft:session-expired", listener);
  t.after(() => {
    win.removeEventListener("vcraft:session-expired", listener);
    http.setToken(null);
  });

  http.setToken("tok-1");
  http.setToken(null, "logout");
  assert.equal(expiredEvents.length, 0);

  http.setToken("tok-2");
  http.setToken(null, "password-changed");
  assert.equal(expiredEvents.length, 0);

  http.setToken("tok-3");
  http.setToken(null, "expired");
  assert.deepEqual(expiredEvents, [{ reason: "expired" }]);

  http.setToken("tok-4");
  http.setToken(null, "revoked");
  assert.deepEqual(expiredEvents, [{ reason: "expired" }, { reason: "revoked" }]);
});

test("401 UNAUTHENTICATED clears token and emits vcraft:session-expired once; other 401 codes do not", async t => {
  const win = installFakeWindow(t);
  const http = await import("../src/api/http.js?session-401-once");
  const expired = [];
  win.addEventListener("vcraft:session-expired", e => expired.push(e.detail));
  t.after(() => http.setToken(null));

  http.setToken("tok-custom");
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "INVALID_PASSWORD", message: "Sai mật khẩu." } }, { status: 401 }));
  await assert.rejects(http.request("/auth/password/change", { method: "POST", auth: true }), { status: 401 });
  assert.equal(http.getSessionToken(), "tok-custom");
  assert.equal(expired.length, 0);

  fetchMock.mock.mockImplementation(async () =>
    Response.json({ error: { code: "UNAUTHENTICATED", message: "Hết hạn." } }, { status: 401 }));
  http.setToken("tok-live");
  await Promise.all([
    assert.rejects(http.request("/auth/me", { auth: true }), { status: 401 }),
    assert.rejects(http.request("/notifications/unread-count", { auth: true }), { status: 401 }),
  ]);
  assert.equal(http.getSessionToken(), null);
  assert.equal(expired.length, 1);
  assert.equal(expired[0].reason, "expired");
});

test("BroadcastChannel sends only anonymous signal and revalidates other tabs via /auth/me", async t => {
  const win = installFakeWindow(t);
  const prevBC = globalThis.BroadcastChannel;
  const { FakeBroadcastChannel } = createFakeBroadcastChannelClass();
  globalThis.BroadcastChannel = FakeBroadcastChannel;
  t.after(() => {
    if (prevBC === undefined) delete globalThis.BroadcastChannel;
    else globalThis.BroadcastChannel = prevBC;
  });

  const http = await import("../src/api/http.js?broadcast-sync");
  t.after(() => http.setToken(null));

  const observer = new FakeBroadcastChannel("vcraft-session-events");
  const received = [];
  observer.addEventListener("message", event => received.push(event.data));
  t.after(() => observer.close());

  http.setToken("secret-token-should-never-leak");
  assert.equal(http.notifySessionRevoked("other"), true);
  assert.deepEqual(received, [{ type: "session-revoked", scope: "other" }]);
  assert.equal(JSON.stringify(received).includes("secret-token"), false);

  const expired = [];
  win.addEventListener("vcraft:session-expired", event => expired.push(event.detail));

  let authMeStatus = 200;
  const calls = [];
  t.mock.method(globalThis, "fetch", async path => {
    calls.push(path);
    if (authMeStatus === 200) return Response.json({ data: { id: "user-1" } });
    return Response.json({ error: { code: "UNAUTHENTICATED", message: "Đã thu hồi." } }, { status: 401 });
  });

  // Valid tab stays signed in after /auth/me returns 200.
  observer.postMessage({ type: "session-revoked", scope: "other" });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(calls, ["/api/auth/me"]);
  assert.equal(http.getSessionToken(), "secret-token-should-never-leak");
  assert.equal(expired.length, 0);

  // Revoked tab signs out and emits vcraft:session-expired after /auth/me returns 401.
  authMeStatus = 401;
  observer.postMessage({ type: "session-revoked", scope: "other" });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(calls.length, 2);
  assert.equal(http.getSessionToken(), null);
  assert.equal(expired.length, 1);
  assert.equal(expired[0].reason, "expired");
});

test("http.js degrades safely when BroadcastChannel is unavailable", async t => {
  const prevBC = globalThis.BroadcastChannel;
  delete globalThis.BroadcastChannel;
  t.after(() => {
    if (prevBC === undefined) delete globalThis.BroadcastChannel;
    else globalThis.BroadcastChannel = prevBC;
  });

  const http = await import("../src/api/http.js?no-broadcast");
  assert.equal(http.notifySessionRevoked("other"), false);
});

test("notification bell cleans up stream, badge and pending fetches on vcraft:session-expired even when paused", async () => {
  const win = new EventTarget();
  const doc = new EventTarget();
  doc.hidden = true;
  const nav = { onLine: true };

  const makeEl = () => {
    const el = new EventTarget();
    el.hidden = false;
    el.open = false;
    el.textContent = "";
    el.attrs = new Map();
    el.setAttribute = (k, v) => el.attrs.set(k, String(v));
    el.getAttribute = k => el.attrs.get(k) ?? null;
    el.contains = () => false;
    el.querySelector = () => null;
    el.close = () => {
      el.open = false;
      el.dispatchEvent(new Event("close"));
    };
    el.showModal = () => { el.open = true; };
    return el;
  };

  const dialog = makeEl();
  dialog.open = true;
  const trigger = makeEl();
  const badge = makeEl();
  let token = "tok-hidden";
  const sessionListeners = new Set();
  const account = {
    profile: { id: "u1", role: "BUYER" },
    revokingSelf: false,
    onChange: () => () => {},
  };

  let fallbackSignal = null;
  const bell = mountNotificationBell(dialog, trigger, badge, account, () => {}, {
    openStream: () => new Promise(() => {}),
    fetchApi: (_path, { signal } = {}) => new Promise(() => { fallbackSignal = signal; }),
    onSession: fn => { sessionListeners.add(fn); return () => sessionListeners.delete(fn); },
    isSignedIn: () => Boolean(token),
    getToken: () => token,
    clearToken: next => {
      token = next;
      for (const fn of [...sessionListeners]) fn();
    },
    win,
    doc,
    nav,
  });

  bell.setUnreadCount(5);
  assert.equal(bell.getState().pausedForHidden, true);
  assert.equal(badge.textContent, "5");
  void bell.refresh();
  assert.equal(fallbackSignal?.aborted, false);

  win.dispatchEvent(new CustomEvent("vcraft:session-expired", { detail: { reason: "expired" } }));
  await Promise.resolve();

  assert.equal(fallbackSignal?.aborted, true);
  assert.equal(bell.getState().unreadCount, 0);
  assert.equal(bell.getState().pausedForHidden, false);
  assert.equal(bell.getState().streamState, "idle");
  assert.equal(bell.getState().hasActiveStream, false);
  assert.equal(badge.textContent, "0");
  assert.equal(badge.hidden, true);
  assert.equal(trigger.hidden, true);
  assert.equal(dialog.open, false);
  assert.equal(token, null);
  bell.destroy();
});

test("login.page.js keeps single logout button, session accordion, sessionStorage only, and shows expiry warning", t => {
  const page = readFileSync(new URL("../src/pages/login.page.js", import.meta.url), "utf8");
  const httpSource = readFileSync(new URL("../src/api/http.js", import.meta.url), "utf8");

  // Hard constraint B#3: single logout button, no logout-all UI, sessionStorage only.
  assert.equal(page.match(/<button[^>]*data-logout[^>]*>/g)?.length, 1);
  assert.match(page, /data-logout>Đăng xuất<\/button>/);
  assert.doesNotMatch(page, /Đăng xuất mọi thiết bị/);
  assert.doesNotMatch(httpSource, /\blocalStorage\b/);
  assert.match(httpSource, /\bsessionStorage\b/);

  // Personal session accordion (B#4).
  assert.match(page, /data-sessions-accordion/);
  assert.match(page, /Phiên đăng nhập đang hoạt động/);
  assert.match(page, /Thu hồi phiên này/);
  assert.match(page, /notifySessionRevoked\("other"\)/);
  assert.match(page, /confirmAction\(/);

  // Lifecycle listener for vcraft:session-expired.
  const win = installFakeWindow(t);
  const label = {};
  const trigger = {
    querySelector: () => label,
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
  };
  const dialog = new EventTarget();
  const notices = [];
  const account = mountAccount(dialog, trigger, { notify: (msg, tone) => notices.push({ msg, tone }) });
  t.after(() => account.destroy());

  win.dispatchEvent(new CustomEvent("vcraft:session-expired", { detail: { reason: "expired" } }));
  win.dispatchEvent(new CustomEvent("vcraft:session-expired", { detail: { reason: "expired" } }));
  assert.deepEqual(notices, [{
    msg: "Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.",
    tone: "warning",
  }]);
});
