import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  captureDetails, preserveScroll, readListPages, refreshLists, restoreDetails,
} from "../src/components/partial-updates.js";

test("frontend JavaScript does not refresh the document through location or history", () => {
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  const reload = /\b(?:location\s*\.\s*reload\s*\(|history\s*\.\s*go\s*\(\s*0\s*\))/;
  const files = readdirSync(root, { recursive: true }).filter(file => file.endsWith(".js"));
  assert.ok(files.includes("main.js"));
  for (const file of files) {
    const source = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(source, reload, file);
  }
});

test("restoring a list keeps open and closed details by ID after reordering", () => {
  const details = (contextKey, open) => ({ dataset: { contextKey }, open });
  const root = (...nodes) => ({
    querySelectorAll(selector) {
      assert.equal(selector, "details[data-context-key]");
      return nodes;
    },
  });
  const state = captureDetails(root(details("xưởng-a", true), details("xưởng-b", false), details("xưởng-c", true)));
  const first = details("xưởng-b", true);
  const second = details("xưởng-a", false);
  const fresh = details("xưởng-d", false);
  restoreDetails(root(first, second, fresh), state);
  assert.deepEqual([first.open, second.open, fresh.open], [false, true, false]);
});

test("a partial write refreshes only the selected mounted lists and waits for all", async () => {
  const wait = Promise.withResolvers();
  const calls = [];
  const lists = new Map([
    ["my-products", () => { calls.push("products"); return wait.promise; }],
    ["assignments", () => { calls.push("assignments"); return "ready"; }],
  ]);
  let finished = false;
  const requested = refreshLists(lists, ["my-products", "missing", "my-products"])
    .then(() => { finished = true; });
  assert.deepEqual(calls, ["products"]);
  assert.equal(finished, false);
  wait.resolve();
  await requested;
  assert.equal(finished, true);
  assert.equal(refreshLists(lists, ["missing"]), undefined);
  assert.equal(refreshLists(new Map(), "lists"), undefined);
  await refreshLists(lists, "lists");
  assert.deepEqual(calls, ["products", "products", "assignments"]);
});

test("refreshing appended pages keeps visible rows and recovers when the last page becomes empty", async () => {
  const calls = [];
  const rows = [[{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }], []];
  const result = await readListPages(async page => {
    calls.push(page);
    return { data: rows[page - 1], pagination: { page, hasNext: page === 1 }, counts: { ALL: 3 } };
  }, 3);
  assert.deepEqual(calls, [1, 2, 3]);
  assert.deepEqual(result.data.map(row => row.id), ["a", "b", "c"]);
  assert.deepEqual(result.pagination, { page: 2, hasNext: false });
  assert.deepEqual(result.counts, { ALL: 3 });
});

test("local DOM updates restore the current scroll position only if it changed", t => {
  const oldWindow = globalThis.window;
  const restores = [];
  const window = globalThis.window = { scrollY: 650, scrollTo: target => restores.push(target) };
  t.after(() => { globalThis.window = oldWindow; });
  preserveScroll(() => {});
  assert.deepEqual(restores, []);
  preserveScroll(() => { window.scrollY = 100; });
  assert.deepEqual(restores, [{ top: 650, behavior: "instant" }]);
});
