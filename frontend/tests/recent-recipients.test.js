import test from "node:test";
import assert from "node:assert/strict";
import { recentRecipients, findRecipients } from "../src/data/recent-recipients.js";
import { mountRecipients } from "../src/pages/cart/recipients.js";

const sample = { recipientName: "Đỗ An", recipientPhone: "0900 000 001", shippingAddress: "12 Đường Lụa\nNha Xá" };
const tick = () => new Promise(resolve => setImmediate(resolve));

test("reject malformed, cancelled and out-of-bounds recipients and retain only delivery fields", () => {
  const bad = [{ status: "CANCELLED" }, { recipientName: "  " }, { recipientName: null },
    { recipientName: "a".repeat(121) }, { recipientPhone: 90000001 }, { recipientPhone: "123" },
    { recipientPhone: "09............00000001" }, { shippingAddress: [] }, { shippingAddress: "1234567" },
    { shippingAddress: "a".repeat(2001) }];
  assert.deepEqual(recentRecipients([null, ...bad.map(o => ({ ...sample, ...o })), {},
    { ...sample, shippingNote: "private", paymentMethod: "COD" }]), [sample]);
  assert.deepEqual(recentRecipients(null), []);
  assert.equal(recentRecipients([{ ...sample, recipientName: "a".repeat(120), shippingAddress: "x".repeat(2000) },
    { ...sample, shippingAddress: "12345678", recipientPhone: "+84900000001" }]).length, 2);
});

test("deduplicate NFC and spacing without removing accents or changing the newest spelling", () => {
  const other = { ...sample, recipientName: "Đô An" };
  const phone = { ...sample, recipientPhone: "0900000002" };
  assert.deepEqual(recentRecipients([sample, { recipientName: " đỗ   AN ".normalize("NFD"),
    shippingAddress: "12 ĐƯỜNG LỤA  nha xá".normalize("NFD"), recipientPhone: "0900000001" }, other, phone]),
  [sample, other, phone]);
});

test("search all twenty before limiting to five, using literal, accent-insensitive text", () => {
  const rows = Array.from({ length: 21 }, (_, i) => ({ ...sample, recipientName: "Đỗ An " + i }));
  rows[18].shippingAddress = "<b>Phố & [1]</b>";
  const all = recentRecipients(rows);
  assert.deepEqual(findRecipients(all, "  "), rows.slice(0, 5));
  for (const q of ["DO   an 19", "đỗ AN 19"]) assert.deepEqual(findRecipients(all, q), [rows[19]]);
  assert.deepEqual(findRecipients(all, "PHO & [1]"), [rows[18]]);
  assert.deepEqual(findRecipients(all, "An 20"), []);
  assert.deepEqual(findRecipients(all, ".*"), []);
});

class NodeStub extends EventTarget {
  children = [];
  value = "";
  isConnected = true;
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  contains(node) { return this.children.includes(node); }
  setAttribute(key, value) { this[key] = value; }
  focus() { this.focused = true; }
  remove() { this.isConnected = false; }
  click() { this.dispatchEvent(new Event("click")); }
}

function setup(t, load, confirm) {
  if (!globalThis.document) {
    globalThis.document = { createElement: () => new NodeStub() };
    t.after(() => { delete globalThis.document; });
  }
  const dialog = new NodeStub();
  dialog.open = true;
  const form = new NodeStub();
  const fields = Object.fromEntries(["recipientName", "recipientPhone", "shippingAddress", "shippingNote", "paymentMethod"]
    .map(name => [name, Object.assign(new NodeStub(), { name })]));
  form.elements = { namedItem: name => fields[name] };
  form.before = root => dialog.append(root, form);
  let buyer = 1;
  const picker = mountRecipients(dialog, form, { id: buyer, fullName: "QA", phone: "invalid" }, () => buyer, { load, confirm });
  const [toggle, panel, status] = dialog.children[0].children;
  const [label, results, retry] = panel.children;
  return { dialog, picker, fields, toggle, panel, status, results, retry, search: label.children[0], change: () => { buyer++; } };
}

test("lazy load once, ignore late responses after close or buyer change even without abort support", async t => {
  for (const action of ["close", "switch"]) {
    const pending = Promise.withResolvers();
    const requests = [];
    const ui = setup(t, (path, options) => { requests.push({ path, ...options }); return pending.promise; });
    assert.equal(requests.length, 0);
    ui.toggle.click(); ui.toggle.click(); ui.toggle.click();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].path, "/retail/orders?page=1&limit=20");
    assert.equal(requests[0].auth, true);
    if (action === "close") {
      ui.picker.destroy();
      assert.ok(requests[0].signal.aborted);
    } else ui.change();
    pending.resolve({ data: [sample] });
    await tick();
    assert.equal(ui.results.children.length, 0);
    assert.equal(ui.fields.recipientName.value, "QA");
  }
});

test("retry, IME, literal markup, local reopening and keyboard isolation", async t => {
  let calls = 0;
  const ui = setup(t, async () => {
    if (++calls === 1) throw new Error();
    return { data: [{ ...sample, recipientName: "<em>QA</em>" }] };
  });
  ui.toggle.click(); await tick();
  assert.equal(ui.retry.hidden, false);
  ui.retry.click(); await tick();
  assert.equal(ui.results.children[0].children[0].textContent, "<em>QA</em>");
  assert.equal(ui.results.children[0].children[1].textContent, "•••• 0001");
  ui.search.dispatchEvent(new Event("compositionstart"));
  ui.search.value = "zzz";
  ui.search.dispatchEvent(new Event("input"));
  assert.equal(ui.results.children.length, 1);
  ui.search.dispatchEvent(new Event("compositionend"));
  assert.equal(ui.results.children.length, 0);
  for (const key of ["Enter", "Escape"]) {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { key });
    Object.defineProperty(event, "target", { value: ui.search });
    ui.dialog.dispatchEvent(event);
    assert.ok(event.defaultPrevented);
  }
  assert.ok(ui.toggle.focused && ui.panel.hidden);
  ui.toggle.click();
  assert.equal(ui.results.children.length, 1);
  assert.equal(calls, 2);
});

test("retain edits, intentional blanks, notes and payment through redraw and conflict, confirm replacement", async t => {
  const response = Promise.withResolvers();
  let prompts = 0;
  const ui = setup(t, () => response.promise, async () => ++prompts === 2);
  const f = ui.fields;
  assert.equal(f.recipientPhone.value, "");
  ui.toggle.click();
  f.recipientName.value = "";
  f.shippingNote.value = "Giữ nguyên";
  f.paymentMethod.value = "BANK_TRANSFER";
  f.shippingAddress.value = "Địa chỉ tự điền";
  for (const reason of ["quantity", "409"]) {
    ui.dialog.replaceChildren();
    ui.picker.restore({ replaceWith: (...nodes) => ui.dialog.append(...nodes) });
    assert.equal(ui.dialog.children[1].elements.namedItem("recipientName").value, "", reason);
  }
  response.resolve({ data: [sample] }); await tick();
  const option = ui.results.children[0];
  assert.equal(option.type, "button");
  assert.equal(f.recipientName.value, "");
  option.click(); await tick();
  assert.equal(f.shippingAddress.value, "Địa chỉ tự điền");
  assert.equal(f.recipientName.value, "");
  option.click(); await tick();
  for (const [key, value] of Object.entries(sample)) assert.equal(f[key].value, value);
  assert.ok(f.shippingAddress.focused && ui.panel.hidden);
  assert.equal(f.shippingNote.value, "Giữ nguyên");
  assert.equal(f.paymentMethod.value, "BANK_TRANSFER");
});

test("ignore confirmation after session changes and clear private choices on reset", async t => {
  const confirmation = Promise.withResolvers();
  const ui = setup(t, async () => ({ data: [sample] }), () => confirmation.promise);
  ui.toggle.click(); await tick();
  ui.fields.recipientName.value = "Edited";
  ui.results.children[0].click();
  ui.change(); confirmation.resolve(true); await tick();
  assert.equal(ui.fields.recipientName.value, "Edited");
  ui.picker.reset();
  assert.equal(ui.results.children.length, 0);
  assert.ok(ui.panel.hidden);
});

test("a stale response cannot replace a newer list or undo a permission error", async t => {
  for (const status of [200, 401, 403]) {
    const first = Promise.withResolvers();
    let calls = 0;
    const ui = setup(t, async () => {
      if (++calls === 1) return first.promise;
      if (status !== 200) throw Object.assign(new Error(), { status });
      return { data: [{ ...sample, recipientName: "Mới" }] };
    });
    ui.toggle.click();
    ui.picker.reset();
    ui.toggle.click();
    await tick();
    first.resolve({ data: [sample] });
    await tick();
    assert.equal(calls, 2);
    if (status === 200) {
      assert.equal(ui.results.children.length, 1);
      assert.equal(ui.results.children[0].children[0].textContent, "Mới");
    } else {
      assert.equal(ui.results.children.length, 0);
      assert.equal(ui.toggle["aria-expanded"], "false");
      assert.match(ui.status.textContent, /quyền/);
    }
  }
});

test("clearing an initially blank field still requires consent even after returning to its default", async t => {
  let prompts = 0;
  const ui = setup(t, async () => ({ data: [sample] }), async () => { prompts++; return false; });
  const address = ui.fields.shippingAddress;
  ui.toggle.click();
  for (const value of ["Địa chỉ tạm", ""]) {
    address.value = value;
    address.dispatchEvent(new Event("input"));
  }
  await tick();
  ui.results.children[0].click();
  await tick();
  assert.equal(prompts, 1);
  assert.equal(address.value, "");
  assert.equal(ui.fields.recipientName.value, "QA");
  assert.equal(ui.fields.recipientPhone.value, "");
});
