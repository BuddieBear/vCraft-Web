import assert from "node:assert/strict";
import test from "node:test";
import { confirmAction } from "../src/components/ui.js";
import { buildWorkshopCard } from "../src/pages/admin.page.js";

function mockDocument() {
  const document = { activeElement: null };
  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this.open = false;
    }
    get isConnected() { return this === document.body || Boolean(this.parent?.isConnected); }
    set innerHTML(_value) { throw new Error("Dialog text must not be parsed as HTML"); }
    setAttribute(name, value) { this.attributes[name] = value; }
    append(...nodes) {
      for (const node of nodes) {
        node.parent = this;
        this.children.push(node);
      }
    }
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter(child => child !== this);
      this.parent = null;
    }
    querySelectorAll() { return []; }
    showModal() { this.open = true; }
    getBoundingClientRect() { return { left: 30, top: 30, right: 330, bottom: 230 }; }
    close() {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    }
    focus() { document.activeElement = this; }
    scrollIntoView() { this.scrolled = true; }
  }
  document.createElement = tag => new Element(tag);
  document.createElementNS = (_namespace, tag) => new Element(tag);
  document.querySelector = () => document.body.children.find(node => node.tagName === "dialog" && node.open);
  document.body = new Element("body");
  return { document, Element, window: new EventTarget() };
}

function dispatch(dialog, type, target = dialog, extra = {}) {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, "target", { value: target });
  Object.assign(event, { clientX: 10, clientY: 10 }, extra);
  dialog.dispatchEvent(event);
  return event;
}

test("confirmation handles dialog lifecycle, safe text, focus, cancellation and overlapping requests", async t => {
  const { document, Element, window } = mockDocument();
  t.after(() => {
    window.dispatchEvent(new Event("pagehide"));
    delete globalThis.HTMLElement;
    delete globalThis.document;
    delete globalThis.window;
  });
  Object.assign(globalThis, { document, window, HTMLElement: Element });
  const trigger = document.createElement("button");
  document.body.append(trigger);
  trigger.focus();
  const dialogs = () => document.body.children.filter(node => node.tagName === "dialog");
  const current = () => {
    assert.equal(dialogs().length, 1);
    const dialog = dialogs()[0];
    assert.equal(dialog.open, true);
    const panel = dialog.children[0];
    const [header, message, actions] = panel.children;
    const [, heading] = header.children;
    const [iconNode] = header.children;
    const [cancel, confirm] = actions.children;
    return { dialog, panel, iconNode, heading, message, cancel, confirm };
  };
  async function expectClosed(result, accepted = false) {
    assert.equal(await result, accepted);
    assert.equal(dialogs().length, 0);
    assert.equal(document.activeElement, trigger);
  }

  const markup = '<img alt="Ảnh thử"><em>Tiêu đề thử</em>';
  let result = confirmAction({ title: markup, message: markup, confirmLabel: markup, cancelLabel: markup, tone: "other" });
  const first = current();
  assert.equal(first.dialog.dataset.tone, "primary");
  assert.equal(document.activeElement, first.confirm);
  assert.equal(first.dialog.attributes.role, "alertdialog");
  assert.equal(first.dialog.attributes["aria-modal"], "true");
  assert.equal(first.dialog.attributes["aria-labelledby"], first.heading.id);
  assert.equal(first.dialog.attributes["aria-describedby"], first.message.id);
  assert.equal(first.iconNode.attributes.width, "24");
  assert.equal(first.iconNode.attributes.height, "24");
  assert.equal(first.iconNode.attributes["aria-hidden"], "true");
  assert.equal(first.message.hidden, false);
  for (const text of [first.heading, first.message, first.cancel, first.confirm]) {
    assert.equal(text.textContent, markup);
    assert.deepEqual(text.children, []);
  }
  assert.equal(await confirmAction({ title: "Không được mở chồng" }), false);
  assert.equal(dialogs()[0], first.dialog);
  dispatch(first.confirm, "click");
  await expectClosed(result, true);

  for (const tone of ["danger", "warning"]) {
    result = confirmAction({ trigger, tone });
    const { dialog, heading, message, cancel } = current();
    assert.notEqual(heading.id, first.heading.id);
    assert.equal(dialog.dataset.tone, tone);
    assert.equal(message.hidden, true);
    assert.equal(dialog.attributes["aria-describedby"], undefined);
    assert.equal(document.activeElement, cancel);
    dispatch(cancel, "click");
    await expectClosed(result);
  }

  result = confirmAction({ trigger });
  assert.equal(dispatch(current().dialog, "cancel").defaultPrevented, true);
  await expectClosed(result);

  result = confirmAction({ trigger });
  const { dialog, panel } = current();
  dispatch(dialog, "pointerdown", panel);
  dispatch(dialog, "click");
  assert.equal(dialog.open, true);
  dispatch(dialog, "pointerdown", dialog, { clientX: 32, clientY: 32 });
  dispatch(dialog, "click", dialog, { clientX: 32, clientY: 32 });
  assert.equal(dialog.open, true);
  dispatch(dialog, "pointerdown");
  dispatch(dialog, "pointercancel");
  dispatch(dialog, "click");
  assert.equal(dialog.open, true);
  dispatch(dialog, "pointerdown", dialog, { button: 2 });
  dispatch(dialog, "click");
  assert.equal(dialog.open, true);
  dispatch(dialog, "pointerdown");
  dispatch(dialog, "click");
  await expectClosed(result);

  assert.equal(await confirmAction({ signal: AbortSignal.abort() }), false);
  assert.equal(dialogs().length, 0);
  const controller = new AbortController();
  result = confirmAction({ signal: controller.signal });
  current();
  controller.abort();
  await expectClosed(result);

  result = confirmAction({ trigger });
  current().dialog.close();
  await expectClosed(result);
  result = confirmAction({ trigger });
  window.dispatchEvent(new Event("pagehide"));
  await expectClosed(result);
});

test("suspending and reopening a workshop both ask for confirmation first", async t => {
  const { document, Element, window } = mockDocument();
  t.after(() => {
    delete globalThis.HTMLElement;
    delete globalThis.document;
    delete globalThis.window;
  });
  Object.assign(globalThis, { document, window, HTMLElement: Element });
  const saved = [];
  const status = Object.assign(document.createElement("p"), { textContent: "" });
  let confirmations = new AbortController();
  const open = () => document.body.children.filter(node => node.tagName === "dialog");
  const buttons = node => [node, ...node.children.flatMap(buttons)].filter(child => child.tagName === "button");
  const mount = isSuspended => {
    const card = buildWorkshopCard({
      id: "w1", workshopName: "Xưởng Thử", verificationStatus: "APPROVED", isSuspended, user: { isActive: true },
    }, { cardSnapshots: new WeakMap(), status, onSave: button => saved.push(button), confirmSignal: () => confirmations.signal });
    document.body.append(card);
    return buttons(card).at(-1);
  };
  const idle = () => new Promise(resolve => setImmediate(resolve));

  const suspend = mount(false);
  suspend.dispatchEvent(new Event("click"));
  suspend.dispatchEvent(new Event("click"));
  assert.equal(open().length, 1, "one dialog for a double activation");
  assert.equal(saved.length, 0);
  const [dialog] = open();
  assert.match(dialog.children[0].children[1].textContent, /Xưởng Thử/);
  dispatch(dialog, "cancel");
  await idle();
  assert.equal(saved.length, 0, "Escape sends nothing");
  assert.equal(document.activeElement, suspend);
  suspend.dispatchEvent(new Event("click"));
  buttons(open()[0]).at(-1).dispatchEvent(new Event("click"));
  await idle();
  assert.deepEqual(saved, [suspend]);

  const reopen = mount(true);
  reopen.dispatchEvent(new Event("click"));
  reopen.dispatchEvent(new Event("click"));
  assert.equal(open().length, 1, "reopening requires confirmation and ignores double clicks");
  assert.deepEqual(saved, [suspend], "reopening sends nothing before confirmation");
  const [reopenDialog] = open();
  assert.match(reopenDialog.children[0].children[1].textContent, /Xưởng Thử/);
  dispatch(reopenDialog, "cancel");
  await idle();
  assert.deepEqual(saved, [suspend], "cancelling reopen sends nothing");
  assert.equal(document.activeElement, reopen);
  reopen.dispatchEvent(new Event("click"));
  buttons(open()[0]).at(-1).dispatchEvent(new Event("click"));
  await idle();
  assert.deepEqual(saved, [suspend, reopen]);

  // The list reloads behind the dialog, replacing the card that opened it.
  const answerAfterReload = async answer => {
    const button = mount(false);
    button.dispatchEvent(new Event("click"));
    document.body.children.find(node => node.tagName === "article" && buttons(node).includes(button)).remove();
    answer(open()[0]);
    await idle();
  };
  await answerAfterReload(node => dispatch(node, "cancel"));
  assert.equal(status.textContent, "", "cancel stays quiet");
  await answerAfterReload(() => { confirmations.abort(); confirmations = new AbortController(); });
  assert.equal(status.textContent, "", "account change stays quiet");
  await answerAfterReload(() => window.dispatchEvent(new Event("pagehide")));
  assert.equal(status.textContent, "", "leaving the page stays quiet");
  await answerAfterReload(node => buttons(node).at(-1).dispatchEvent(new Event("click")));
  assert.equal(status.textContent, "Danh sách vừa tải lại. Hãy kiểm tra và thử lại.");
  assert.equal(document.activeElement, status, "the message takes focus");
  assert.equal(status.scrolled, true, "and is scrolled into view");
  assert.deepEqual(saved, [suspend, reopen], "nothing is sent for a replaced card");
});
