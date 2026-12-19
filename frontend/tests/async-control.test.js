import assert from "node:assert/strict";
import test from "node:test";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../src/components/async-control.js";
import { mountSearchSuggestions } from "../src/components/search-suggestions.js";

test("a late response cannot overwrite a newer request, even if it ignores abort", async () => {
  const requests = createLatestRequest();
  const writes = [];
  const first = requests.next();
  const slow = Promise.withResolvers();
  const completed = slow.promise.then(result => { if (first.isCurrent()) writes.push(result); });
  const second = requests.next();
  assert.equal(first.signal.aborted, true);
  assert.equal(requests.isCurrent(first.token), false);
  assert.equal(requests.isCurrent(second.token), true);
  if (second.isCurrent()) writes.push("mới");
  slow.resolve("cũ");
  await completed;
  assert.deepEqual(writes, ["mới"]);
  requests.abort();
  assert.equal(second.signal.aborted, true);
  assert.equal(second.isCurrent(), false);
  assert.equal(requests.isCurrent(second.token), false);
});

function inputEvent(input, value, isComposing = false) {
  input.value = value;
  input.dispatchEvent(Object.assign(new Event("input"), { isComposing }));
}

test("typing invalidates each previous request immediately and searches once for the final value", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const input = new EventTarget();
  const searches = [];
  const requests = createLatestRequest();
  const original = requests.next();
  let invalidations = 0;
  bindDebouncedSearch(input, {
    onImmediate() { requests.abort(); invalidations++; },
    onSearch: () => searches.push(input.value),
  });
  for (const value of ["k", "kh", "khă", "khăn", "khăn l"]) {
    inputEvent(input, value);
    t.mock.timers.tick(20);
  }
  assert.equal(original.signal.aborted, true);
  assert.equal(invalidations, 5);
  t.mock.timers.tick(229);
  assert.deepEqual(searches, []);
  t.mock.timers.tick(1);
  assert.deepEqual(searches, ["khăn l"]);
  inputEvent(input, "lụa tơ tằm");
  t.mock.timers.tick(90);
  inputEvent(input, "");
  t.mock.timers.tick(250);
  assert.deepEqual(searches, ["khăn l", ""]);
});

test("IME waits for compositionend and absorbs the following final input event", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const input = new EventTarget();
  const searches = [];
  let invalidations = 0;
  bindDebouncedSearch(input, {
    onImmediate: () => invalidations++,
    onSearch: () => searches.push(input.value),
  });
  inputEvent(input, "l");
  input.dispatchEvent(new Event("compositionstart"));
  inputEvent(input, "lu", true);
  // A browser can report false while the composition is still active.
  inputEvent(input, "lụ", false);
  t.mock.timers.tick(300);
  assert.deepEqual(searches, []);
  assert.equal(invalidations, 2);
  input.value = "lụa";
  input.dispatchEvent(new Event("compositionend"));
  assert.equal(invalidations, 3);
  inputEvent(input, "lụa");
  t.mock.timers.tick(250);
  assert.deepEqual(searches, ["lụa"]);
});

test("ignore, cancel, flush and dispose respect the pending search lifecycle", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const input = new EventTarget();
  let saving = true;
  const searches = [];
  const search = bindDebouncedSearch(input, {
    shouldIgnore: () => saving,
    onSearch: () => searches.push(input.value),
  });
  inputEvent(input, "đang lưu");
  t.mock.timers.tick(250);
  saving = false;
  inputEvent(input, "hủy");
  search.cancel();
  search.flush();
  t.mock.timers.tick(250);
  assert.deepEqual(searches, []);
  inputEvent(input, "chạy ngay");
  search.flush();
  search.flush();
  inputEvent(input, "rời trang");
  search.dispose();
  inputEvent(input, "sau khi rời trang");
  t.mock.timers.tick(250);
  assert.deepEqual(searches, ["chạy ngay"]);
});

test("IME compositionstart and compositionend respect shouldIgnore", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const input = new EventTarget();
  let saving = true;
  let immediateCalls = 0;
  const searches = [];
  bindDebouncedSearch(input, {
    shouldIgnore: () => saving,
    onImmediate: () => { immediateCalls++; },
    onSearch: () => searches.push(input.value),
  });
  input.dispatchEvent(new Event("compositionstart"));
  inputEvent(input, "đang lưu", true);
  input.value = "đang lưu";
  input.dispatchEvent(new Event("compositionend"));
  t.mock.timers.tick(250);
  assert.equal(immediateCalls, 0);
  assert.deepEqual(searches, []);
  saving = false;
  input.dispatchEvent(new Event("compositionstart"));
  assert.equal(immediateCalls, 1);
  input.value = "đã xong";
  input.dispatchEvent(new Event("compositionend"));
  t.mock.timers.tick(250);
  assert.deepEqual(searches, ["đã xong"]);
});

test("pagehide cleans up pending work and only a persisted page resumes", t => {
  const previous = globalThis.window;
  const window = globalThis.window = new EventTarget();
  t.after(() => { globalThis.window = previous; });
  const changes = [];
  bindPageLifecycle(persisted => changes.push(persisted), () => changes.push("đã quay lại"));
  const lifecycleEvent = (name, persisted) => window.dispatchEvent(Object.assign(new Event(name), { persisted }));
  lifecycleEvent("pagehide", true);
  lifecycleEvent("pageshow", true);
  lifecycleEvent("pagehide", false);
  lifecycleEvent("pageshow", true);
  assert.deepEqual(changes, [true, "đã quay lại", false]);
});

test("suggestions ignore a response for a different search term", t => {
  class Element extends EventTarget {
    get textContent() { return this.children.map(child => child.textContent ?? child).join(""); }
    set textContent(value) { this.children = [value]; }
    attributes = new Map();
    children = [];
    value = "";
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    replaceWith() {}
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
  }
  const field = new Element();
  const input = Object.assign(new Element(), { id: "catalog-search", closest: () => field });
  const created = [];
  const previous = globalThis.document;
  globalThis.document = {
    activeElement: input,
    createElement(tag) {
      const element = new Element();
      created.push([tag, element]);
      return element;
    },
  };
  t.after(() => { globalThis.document = previous; });
  const showMatches = mountSearchSuggestions(input, () => {});
  const [, list] = created.find(([tag]) => tag === "ul");
  input.value = " khăn ";
  showMatches([{ name: "Lụa tơ tằm" }], "lụa tơ");
  assert.equal(list.hidden, true);
  assert.equal(input.attributes.get("aria-expanded"), "false");
  showMatches([{ name: "Khăn lụa" }], "khăn");
  assert.equal(list.hidden, false);
  assert.equal(list.children[0].textContent, "Khăn lụa");
  showMatches([{ name: "Lụa tơ tằm" }], "lụa tơ");
  assert.equal(list.children[0].textContent, "Khăn lụa");
});
