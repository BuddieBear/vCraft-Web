import assert from "node:assert/strict";
import test from "node:test";
import { createSilkSeal, createSilkShowcase, SILK_SHOWCASE_ITEMS } from "../src/components/silk-emblem.js";

test("the Nha Xá seal responds to motion controls and the gallery switches complete accessible panels", t => {
  class Element extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.attributes = new Map();
      this.dataset = {};
    }
    set innerHTML(_value) { throw new Error("The seal and gallery must render text through the DOM"); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    append(...nodes) { this.children.push(...nodes); }
    focus() { document.activeElement = this; }
  }
  function findAll(root, predicate) {
    return [root, ...root.children.flatMap(child => findAll(child, predicate))].filter(predicate);
  }
  const select = (root, name) => findAll(root, node => node.className === name)[0];
  const preference = Object.assign(new EventTarget(), { matches: false });
  Object.assign(globalThis, {
    document: {
      createElement: tag => new Element(tag),
      createElementNS(namespace, tag) {
        assert.equal(namespace, "http://www.w3.org/2000/svg");
        return new Element(tag);
      },
    },
    window: {
      matchMedia(query) {
        assert.equal(query, "(prefers-reduced-motion: reduce)");
        return preference;
      },
    },
  });
  t.after(() => {
    delete globalThis.document;
    delete globalThis.window;
  });

  const seal = createSilkSeal();
  const otherSeal = createSilkSeal({ paused: true });
  const [toggle] = seal.element.children;
  const [svg] = toggle.children;
  const ring = node => findAll(node, element => element.tagName === "textPath")[0].getAttribute("href");
  assert.notEqual(ring(seal.element), ring(otherSeal.element));
  assert.equal(svg.children[0].children[0].getAttribute("id"), ring(seal.element).slice(1));
  assert.equal(svg.getAttribute("aria-hidden"), "true");
  assert.equal(svg.getAttribute("width"), "104");
  assert.equal(svg.getAttribute("height"), "104");
  assert.equal(toggle.type, "button");
  const checkPause = paused => {
    assert.equal(seal.isPaused(), paused);
    assert.equal(seal.element.dataset.paused, String(paused));
    assert.equal(toggle.getAttribute("aria-pressed"), String(paused));
  };
  checkPause(false);
  assert.match(toggle.getAttribute("aria-label"), /^Tạm dừng/);
  toggle.dispatchEvent(new Event("click"));
  checkPause(true);
  assert.match(toggle.getAttribute("aria-label"), /^Tiếp tục/);
  toggle.dispatchEvent(new Event("click"));
  checkPause(false);
  preference.matches = true;
  preference.dispatchEvent(new Event("change"));
  checkPause(true);
  assert.equal(toggle.disabled, true);
  const reduced = createSilkSeal();
  assert.equal(reduced.isPaused(), true);
  assert.equal(reduced.element.children[0].getAttribute("aria-pressed"), "true");
  preference.matches = false;
  preference.dispatchEvent(new Event("change"));
  checkPause(false);
  assert.equal(otherSeal.isPaused(), true);

  const gallery = createSilkShowcase();
  const buttons = findAll(gallery, element => element.tagName === "button");
  const panels = findAll(gallery, element => element.className === "silk-showcase-panel");
  assert.equal(gallery.getAttribute("aria-labelledby"), "home-showcase-title");
  assert.equal(buttons.length, 4);
  assert.equal(panels.length, 4);
  function checkActive(index) {
    const item = SILK_SHOWCASE_ITEMS[index];
    buttons.forEach((button, position) => {
      assert.equal(button.getAttribute("aria-pressed"), String(position === index));
      assert.equal(panels[position].getAttribute("aria-hidden"), String(position !== index));
      assert.equal(panels[position].inert, position !== index);
      assert.equal(button.getAttribute("aria-controls"), panels[position].id);
    });
    const panel = panels[index];
    assert.equal(panel.children[0].children[0].src, "/public/images/" + item.image);
    assert.equal(findAll(panel, node => node.tagName === "h3")[0].textContent, item.name);
    assert.equal(select(panel, "silk-showcase-tag").textContent, item.craftTag);
    assert.equal(select(panel, "silk-showcase-summary").textContent, item.summary);
    const [cta] = findAll(panel, node => node.tagName === "a");
    assert.equal(cta.href, item.href);
    assert.equal(cta.textContent, item.ctaLabel);
  }
  checkActive(0);
  buttons.slice(1).forEach((button, index) => {
    button.dispatchEvent(new Event("click"));
    checkActive(index + 1);
  });
  const choicesGroup = select(gallery, "silk-showcase-tabs");
  const liveStatus = findAll(gallery, element => element.getAttribute("role") === "status")[0];
  const pressArrow = (key, target) => {
    const event = new Event("keydown", { cancelable: true });
    Object.defineProperty(event, "target", { value: target });
    Object.assign(event, { key });
    choicesGroup.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
  };
  pressArrow("ArrowRight", buttons[3]);
  checkActive(0);
  assert.equal(globalThis.document.activeElement, buttons[0]);
  assert.match(liveStatus.textContent, /^Đang xem Lụa gấm hoa văn/);
  pressArrow("ArrowLeft", buttons[0]);
  checkActive(3);
  assert.equal(globalThis.document.activeElement, buttons[3]);
  assert.match(liveStatus.textContent, /^Đang xem Lụa sắc nhuộm tự nhiên/);
  const images = findAll(gallery, element => element.tagName === "img");
  assert.equal(images.length, 8);
  for (const image of images) {
    assert.ok(image.width > 0 && image.height > 0);
    assert.equal(image.loading, "lazy");
    assert.equal(image.decoding, "async");
    assert.ok(image.alt.trim());
  }
  const markup = '<img src=x onerror="alert(1)">';
  const safe = createSilkShowcase([{ ...SILK_SHOWCASE_ITEMS[0], name: markup, href: "javascript:alert(1)" }]);
  const [safePanel] = findAll(safe, element => element.tagName === "article");
  assert.equal(findAll(safePanel, element => element.tagName === "h3")[0].textContent, markup);
  assert.equal(findAll(safePanel, element => element.tagName === "a")[0].href, "/danh-muc");
});
