import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { mountNotifications } from "../src/pages/notifications.page.js";
import { mountNotificationBell } from "../src/components/notification-bell.js";

class Element extends EventTarget {
  childNodes = [];
  dataset = {};
  isConnected = true;
  className = "";
  classList = {
    contains: name => this.className.split(" ").includes(name),
    remove: name => { this.className = this.className.split(" ").filter(n => n !== name).join(" "); },
  };
  slots = new Map();
  setAttribute() {}
  getAttribute() { return null; }
  removeAttribute() {}
  showModal() { this.open = true; }
  append(...nodes) { this.childNodes.push(...nodes); }
  prepend(node) { this.childNodes.unshift(node); }
  replaceChildren(...nodes) { this.childNodes = nodes; }
  querySelectorAll(selector) {
    return this.childNodes.filter(node => {
      if (selector === ".trade-card.is-unread") return node.classList.contains("is-unread");
      if (selector === "[data-id]") return node.dataset.id;
      return node.dataset.id && selector === '[data-id="' + node.dataset.id + '"]';
    });
  }
  querySelector(selector) { return this.slots.get(selector) ?? this.querySelectorAll(selector)[0]; }
  click() { this.dispatchEvent(new Event("click")); }
}

const timings = ["before commit", "after commit", "without SSE", "late SSE", "late SSE while closed", "stale count"];
for (const origin of ["page", "bell"]) for (const timing of timings) {
  test(origin + " read-all reconciles notifications " + timing, async t => {
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { createElement: () => new Element() });
    const page = new Element(), dialog = new Element(), trigger = new Element(), badge = new Element();
    for (const key of ["[role=status]", "[data-mark-all]", "[data-more]", ".trade-content"]) page.slots.set(key, new Element());
    for (const key of ["[data-close-drawer]", "[data-mark-all]", "[data-drawer-status]", ".notification-drawer-list"]) dialog.slots.set(key, new Element());
    const account = { profile: { id: "buyer", role: "BUYER" }, onChange() {} };
    const old = { id: "old", createdAt: "2026-12-20T00:00:00Z", isRead: false };
    const fresh = { ...old, id: "new" };
    let rows = [old], emit;
    const patch = Promise.withResolvers();
    const started = Promise.withResolvers();
    let staleCount;
    const api = async path => ({ data: path.endsWith("/unread-count")
      ? { unreadCount: rows.filter(row => !row.isRead).length }
      : structuredClone(rows) });
    const fetch = async path => {
      if (path.endsWith("/read-all")) {
        started.resolve();
        return patch.promise;
      }
      return Response.json(await api(path));
    };
    for (const [key, value] of Object.entries({ window: win, document: doc, CSS: { escape: String }, fetch })) {
      const before = Object.getOwnPropertyDescriptor(globalThis, key);
      Object.defineProperty(globalThis, key, { configurable: true, value });
      t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]);
    }
    const bell = mountNotificationBell(dialog, trigger, badge, account, null, {
      win, doc, isSignedIn: () => true, getToken: () => "session", onSession() {},
      fetchApi: path => staleCount && path.endsWith("/unread-count") ? staleCount.promise : api(path),
      openStream: (_, { onEvent, signal }) => new Promise(resolve => {
        emit = onEvent;
        signal.addEventListener("abort", resolve);
      }),
    });
    try {
      mountNotifications(page, account);
      emit("connected", { unreadCount: 1 });
      trigger.click();
      await flush();
      if (timing === "stale count") {
        staleCount = Promise.withResolvers();
        emit("notification", structuredClone(fresh));
      }
      (origin === "page" ? page : dialog).querySelector("[data-mark-all]").click();
      await started.promise;
      const late = timing.startsWith("late SSE");
      const staysUnread = timing === "after commit" || late;
      rows = [{ ...old, isRead: true }];
      if (late) {
        if (timing.endsWith("closed")) dialog.open = false;
        rows.unshift(fresh);
        emit("unread-count", { unreadCount: 1 });
      } else if (timing !== "without SSE" && !staleCount) {
        rows.unshift({ ...fresh, isRead: !staysUnread });
        if (staysUnread) emit("unread-count", { unreadCount: 0 });
        emit("notification", structuredClone(fresh));
        assert.equal(bell.getState().unreadCount, staysUnread ? 1 : 2);
      }
      patch.resolve(Response.json({ data: { updatedCount: 1, unreadCount: late ? 1 : 0 } }));
      await flush();
      if (staleCount) {
        staleCount.resolve({ data: { unreadCount: 2 } });
        await flush();
      }
      if (late) {
        emit("notification", structuredClone(fresh));
        await flush();
        assert.equal(bell.getState().unreadCount, 1);
        if (!dialog.open) {
          trigger.click();
          await flush();
        }
      }
      const unread = list => list.childNodes.filter(node => node.classList.contains("is-unread")).map(node => node.dataset.id);
      assert.deepEqual({
        count: bell.getState().unreadCount,
        page: unread(page.querySelector(".trade-content")),
        bell: unread(dialog.querySelector(".notification-drawer-list")),
      }, staysUnread
        ? { count: 1, page: ["new"], bell: ["new"] }
        : { count: 0, page: [], bell: [] });
    } finally {
      win.dispatchEvent(new Event("pagehide"));
      bell.destroy();
    }
  });
}
