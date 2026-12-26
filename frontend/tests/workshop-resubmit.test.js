import assert from "node:assert/strict";
import test from "node:test";
import { workshopView } from "../src/pages/my-workshop.page.js";

class Element {
  children = [];
  dataset = {};
  classList = { add() {} };

  get childElementCount() { return this.children.length; }
  setAttribute() {}
  append(...nodes) {
    this.children.push(...nodes);
    for (const node of nodes) node.parent = this;
  }
  replaceWith(node) {
    const siblings = this.parent.children;
    siblings[siblings.indexOf(this)] = node;
    node.parent = this.parent;
  }
}

test("a workshop resubmission ignores duplicate activations and retries only failed writes", async t => {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: () => new Element(),
    createElementNS: () => new Element(),
  };
  t.after(() => { globalThis.document = previousDocument; });

  const root = new Element();
  const workshop = {
    workshopName: "Xưởng kiểm thử", address: "Nha Xá", latitude: 20.4, longitude: 105.9,
    verificationStatus: "REJECTED", certificates: [], galleryImages: [],
  };
  const pending = Promise.withResolvers();
  let posts = 0;
  t.mock.method(globalThis, "fetch", (url, { method }) => {
    if (method === "GET") {
      assert.equal(url, "/api/artisans/me");
      return Response.json({ data: workshop });
    }
    assert.equal(method, "POST");
    assert.equal(url, "/api/artisans/me/resubmit");
    posts++;
    return posts === 1
      ? Response.json({ error: { message: "Thử lại." } }, { status: 500 })
      : pending.promise;
  });

  const tools = {
    signal: new AbortController().signal,
    button: (textContent, activate) => Object.assign(new Element(), { textContent, activate }),
    form: () => Object.assign(new Element(), { elements: { namedItem: () => ({}) } }),
    expand() {},
  };
  await workshopView(root, tools);
  const button = root.children[0].children.at(-1);
  assert.equal(button.textContent, "Nộp lại hồ sơ để duyệt");

  await assert.rejects(button.activate(), /Thử lại/);
  const resubmission = button.activate();
  assert.equal(await button.activate(), false);
  assert.equal(posts, 2);
  pending.resolve(Response.json({ data: { ...workshop, verificationStatus: "PENDING" } }));
  await resubmission;
  assert.match(root.children[0].className, /is-pending/);
  assert.equal(await button.activate(), false);
  assert.equal(posts, 2);
});
