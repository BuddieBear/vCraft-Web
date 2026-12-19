import assert from "node:assert/strict";
import test from "node:test";
import {
  CRAFT_PROCESS_STAGES,
  HERITAGE_METRICS,
  createCraftProcess,
  createHeritageStrip,
} from "../src/components/home-editorial.js";

test("home editorial renders accessible metrics and five illustrated stages as text", t => {
  class Element {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.dataset = {};
      this.attributes = new Map();
    }
    set innerHTML(_value) { throw new Error("Home editorial must render through the DOM"); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    append(...nodes) { this.children.push(...nodes); }
  }
  globalThis.document = { createElement: tagName => new Element(tagName) };
  t.after(() => { delete globalThis.document; });

  const heritage = createHeritageStrip();
  assert.equal(heritage.attributes.get("aria-label"), "Dấu mốc làng nghề Nha Xá");
  assert.equal(heritage.dataset.reveal, "");
  const [metrics] = heritage.children;
  assert.equal(metrics.tagName, "dl");
  assert.equal(metrics.children.length, 4);
  for (const [index, group] of metrics.children.entries()) {
    const [term, detail] = group.children;
    assert.deepEqual([term.tagName, detail.tagName], ["dt", "dd"]);
    assert.equal(term.textContent, HERITAGE_METRICS[index].description);
    assert.equal(detail.textContent, HERITAGE_METRICS[index].value);
  }

  const process = createCraftProcess();
  const [header, stages] = process.children;
  assert.equal(process.dataset.reveal, "");
  assert.equal(process.attributes.get("aria-labelledby"), header.children[0].children[0].id);
  assert.equal(header.children[1].href, "/nhat-ky-lo");
  assert.equal(stages.tagName, "ol");
  assert.equal(stages.children.length, 5);
  for (const [index, stage] of stages.children.entries()) {
    const [media, copy] = stage.children;
    const [image] = media.children;
    const expected = CRAFT_PROCESS_STAGES[index];
    assert.equal(stage.tagName, "li");
    assert.equal(copy.children[0].textContent, "0" + (index + 1));
    assert.equal(copy.children[1].textContent, expected.title);
    assert.equal(copy.children[2].textContent, expected.summary);
    assert.equal(image.tagName, "img");
    assert.equal(image.src, "/public/images/" + expected.image);
    assert.deepEqual([image.width, image.height, image.loading, image.decoding], [480, 360, "lazy", "async"]);
    assert.ok(image.alt.trim().length > 0);
  }

  const literal = "<img src=x onerror=alert(1)>";
  const customHeritage = createHeritageStrip([{ value: literal, description: literal }]);
  assert.equal(customHeritage.children[0].children[0].children[1].textContent, literal);
  const customProcess = createCraftProcess([{ ...CRAFT_PROCESS_STAGES[0], title: literal, summary: literal }]);
  const customCopy = customProcess.children[1].children[0].children[1];
  assert.equal(customCopy.children[1].textContent, literal);
  assert.equal(customCopy.children[2].textContent, literal);
});
