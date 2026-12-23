import assert from "node:assert/strict";
import test from "node:test";
import { workshopCover } from "../src/components/workshop-cover.js";

test("workshop cover shows its image and falls back when the image fails", t => {
  const previous = globalThis.document;
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  globalThis.document = { createElement(tag) {
    const node = new EventTarget();
    node.tagName = tag;
    node.children = [];
    node.append = (...children) => { for (const child of children) { node.children.push(child); if (typeof child !== "string") child.parent = node; } };
    node.prepend = child => { node.children.unshift(child); child.parent = node; };
    node.remove = () => { node.parent.children = node.parent.children.filter(child => child !== node); };
    return node;
  } };
  const cover = workshopCover({ workshopName: "Xưởng Nếp Vân", coverImageUrl: "/public/images/artisan-van.webp" });
  const photo = cover.children[0];
  assert.equal(photo.children[0].src, "/public/images/workshop-silk-hadong-2.webp");
  assert.equal(photo.children[0].alt, "Ảnh tư liệu dệt lụa tại Hà Đông");
  assert.equal(cover.children[1].children[1].href, "https://commons.wikimedia.org/wiki/File:Silk_weaving,_2003_Ha_Dong_2.jpg");
  photo.children[0].dispatchEvent(new Event("error"));
  assert.equal(photo.children[0].textContent, "Xưởng chưa cập nhật ảnh");
  assert.equal(cover.children.length, 1);
  assert.equal(workshopCover({ workshopName: "Xưởng", coverImageUrl: "javascript:alert(1)" }).children[0].children.length, 1);
});
