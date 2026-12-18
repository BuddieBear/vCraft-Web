import assert from "node:assert/strict";
import test from "node:test";
import { computeBackoffDelay, mountNotificationBell } from "../src/components/notification-bell.js";

function createElementStub() {
  const target = new EventTarget();
  target.hidden = false;
  target.open = false;
  target.textContent = "";
  target.attributes = new Map();
  target.setAttribute = (name, value) => target.attributes.set(name, String(value));
  target.getAttribute = (name) => target.attributes.get(name) ?? null;
  target.contains = () => false;
  target.querySelector = () => null;
  target.close = () => {
    target.open = false;
    target.dispatchEvent(new Event("close"));
  };
  target.showModal = () => { target.open = true; };
  return target;
}

function createHarness({ hiddenPauseMs = 40 } = {}) {
  const win = new EventTarget();
  const doc = new EventTarget();
  doc.hidden = false;
  doc.querySelector = () => null;
  doc.body = {};
  const nav = { onLine: true };

  const dialog = createElementStub();
  const trigger = createElementStub();
  const badge = createElementStub();

  const sessionListeners = new Set();
  const accountListeners = new Set();
  let token = "token-user-a";
  const account = {
    profile: { id: "user-a", role: "ARTISAN" },
    revokingSelf: false,
    onChange(listener) {
      accountListeners.add(listener);
      return () => accountListeners.delete(listener);
    },
  };

  const notifications = [];
  const streams = [];
  const fallbackCalls = [];
  let nextStreamBehavior = "stay-open"; // "stay-open" | "drop-immediately"

  const openStream = (_path, { signal, onEvent }) => new Promise((resolve, reject) => {
    const entry = {
      token,
      signal,
      aborted: false,
      onEvent,
      emit(name, payload) { onEvent(name, payload); },
      drop() { resolve(); },
      fail(err) { reject(err); },
    };
    streams.push(entry);
    signal.addEventListener("abort", () => {
      entry.aborted = true;
      resolve();
    }, { once: true });

    if (nextStreamBehavior === "drop-immediately") {
      queueMicrotask(() => {
        if (!signal.aborted) resolve();
      });
    }
  });

  const fetchApi = async (path, { signal } = {}) => {
    fallbackCalls.push({ path, aborted: signal?.aborted ?? false });
    return { data: { unreadCount: 7 } };
  };

  const bell = mountNotificationBell(
    dialog,
    trigger,
    badge,
    account,
    (message, level) => notifications.push({ message, level }),
    {
      hiddenPauseMs,
      random: () => 0.5,
      openStream,
      fetchApi,
      onSession(listener) {
        sessionListeners.add(listener);
        return () => sessionListeners.delete(listener);
      },
      isSignedIn: () => Boolean(token),
      getToken: () => token,
      clearToken(next) {
        token = next;
        for (const listener of [...sessionListeners]) listener();
      },
      win,
      doc,
      nav,
    },
  );

  return {
    bell,
    win,
    doc,
    nav,
    dialog,
    trigger,
    badge,
    account,
    notifications,
    streams,
    fallbackCalls,
    sessionListeners,
    accountListeners,
    setBehavior(mode) { nextStreamBehavior = mode; },
    setToken(next) {
      token = next;
      for (const listener of [...sessionListeners]) listener();
    },
    emitProfile(nextProfile) {
      account.profile = nextProfile;
      for (const listener of [...accountListeners]) listener();
    },
  };
}

async function flushMicrotasks(turns = 4) {
  for (let i = 0; i < turns; i++) await Promise.resolve();
}

test("computeBackoffDelay scales exponentially with +-20% jitter and caps at 30_000 ms", () => {
  assert.equal(computeBackoffDelay(0, () => 0), 1600);
  assert.equal(computeBackoffDelay(0, () => 0.5), 2000);
  assert.equal(computeBackoffDelay(0, () => 1), 2400);

  assert.equal(computeBackoffDelay(1, () => 0), 3200);
  assert.equal(computeBackoffDelay(2, () => 1), 9600);
  assert.equal(computeBackoffDelay(3, () => 0.5), 15000);

  assert.equal(computeBackoffDelay(4, () => 0), 24000);
  assert.equal(computeBackoffDelay(4, () => 1), 30000);
  assert.equal(computeBackoffDelay(12, () => 1), 30000);
});

test("repeated syncSession with same token never opens duplicate streams; direct token swap switches cleanly", async () => {
  const h = createHarness();
  assert.equal(h.streams.length, 1);
  h.streams[0].emit("connected", { unreadCount: 2 });
  assert.equal(h.bell.getState().streamState, "live");
  assert.equal(h.badge.textContent, "2");

  // Re-notify with the exact same token -> no duplicate stream.
  h.setToken("token-user-a");
  assert.equal(h.streams.length, 1);
  assert.equal(h.streams[0].aborted, false);

  // Swap directly to another account token -> abort A immediately and open 1 stream for B.
  h.setToken("token-user-b");
  assert.equal(h.streams[0].aborted, true);
  assert.equal(h.streams.length, 2);
  assert.equal(h.streams[1].token, "token-user-b");
  h.bell.destroy();
});

test("offline pauses stream with 0 reconnect spam and online reconnects once with unread resync", async () => {
  const h = createHarness();
  h.streams[0].emit("connected", { unreadCount: 1 });

  h.nav.onLine = false;
  h.win.dispatchEvent(new Event("offline"));
  assert.equal(h.streams[0].aborted, true);
  assert.equal(h.bell.getState().streamState, "idle");
  assert.equal(h.bell.getState().hasRetryTimer, false);

  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(h.streams.length, 1);

  h.nav.onLine = true;
  h.win.dispatchEvent(new Event("online"));
  await flushMicrotasks();
  assert.equal(h.streams.length, 2);
  assert.equal(h.fallbackCalls.length, 1);
  h.bell.destroy();
});

test("visibilitychange pauses hidden stream after hiddenPauseMs and resumes once on visible", async () => {
  const h = createHarness({ hiddenPauseMs: 30 });
  h.streams[0].emit("connected", { unreadCount: 0 });
  assert.equal(h.bell.getState().streamState, "live");

  h.doc.hidden = true;
  h.doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(h.streams[0].aborted, false);

  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(h.streams[0].aborted, true);
  assert.equal(h.bell.getState().pausedForHidden, true);
  assert.equal(h.bell.getState().hasActiveStream, false);

  h.doc.hidden = false;
  h.doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(h.streams.length, 2);
  assert.equal(h.bell.getState().pausedForHidden, false);
  h.bell.destroy();
});

test("pagehide closes active stream and pageshow recovers BFCache cleanly without duplicating initial load", async () => {
  const h = createHarness();
  // Normal initial page load fires pageshow with persisted=false while stream is connecting -> must NOT abort or duplicate.
  h.win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
  assert.equal(h.streams.length, 1);
  assert.equal(h.streams[0].aborted, false);

  h.streams[0].emit("connected", { unreadCount: 4 });

  h.win.dispatchEvent(new Event("pagehide"));
  assert.equal(h.streams[0].aborted, true);
  assert.equal(h.bell.getState().streamState, "idle");

  h.win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  assert.equal(h.streams.length, 2);
  h.bell.destroy();
});

test("revoked event closes stream, clears token, warns once, and schedules 0 retries", async () => {
  const h = createHarness();
  h.streams[0].emit("connected", { unreadCount: 1 });
  h.streams[0].emit("revoked", { reason: "session_revoked" });
  await flushMicrotasks();

  assert.equal(h.streams.length, 1);
  assert.equal(h.streams[0].aborted, true);
  assert.equal(h.bell.getState().hasRetryTimer, false);
  assert.equal(h.bell.getState().streamState, "idle");
  assert.equal(h.notifications.length, 1);
  assert.equal(h.notifications[0].level, "warning");
  h.bell.destroy();
});

test("destroy removes all listeners so subsequent events open zero streams or fallback requests", async () => {
  const h = createHarness();
  h.streams[0].emit("connected", { unreadCount: 3 });
  assert.equal(h.sessionListeners.size, 1);
  assert.equal(h.accountListeners.size, 1);

  h.bell.destroy();
  assert.equal(h.streams[0].aborted, true);
  assert.equal(h.sessionListeners.size, 0);
  assert.equal(h.accountListeners.size, 0);

  h.win.dispatchEvent(new Event("pagehide"));
  h.win.dispatchEvent(new Event("pageshow"));
  h.win.dispatchEvent(new Event("online"));
  h.doc.hidden = false;
  h.doc.dispatchEvent(new Event("visibilitychange"));
  h.trigger.dispatchEvent(new Event("click"));
  await flushMicrotasks();

  assert.equal(h.streams.length, 1);
  assert.equal(h.fallbackCalls.length, 0);
});
