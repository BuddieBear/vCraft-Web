import assert from "node:assert/strict";
import test from "node:test";
import {
  applyResponsiveImage,
  responsiveImageSrcset,
  uploadThumbnailUrl,
} from "../src/data/media-url.js";

const SAMPLE_UUID = "24990901-d029-4cde-b6d7-7826f5666815.webp";
const SAMPLE_UPLOAD = `/uploads/${SAMPLE_UUID}`;

function fakeImg() {
  const attrs = new Map();
  return {
    get srcset() { return attrs.get("srcset") ?? ""; },
    set srcset(value) { attrs.set("srcset", value); },
    get sizes() { return attrs.get("sizes") ?? ""; },
    set sizes(value) { attrs.set("sizes", value); },
    get src() { return attrs.get("src") ?? ""; },
    set src(value) { attrs.set("src", value); },
    removeAttribute(name) { attrs.delete(name); },
  };
}

test("uploadThumbnailUrl maps only valid /uploads/<uuid>.webp paths", () => {
  assert.equal(uploadThumbnailUrl(SAMPLE_UPLOAD), `/uploads/thumbs/${SAMPLE_UUID}`);
  assert.equal(uploadThumbnailUrl("/uploads/thumbs/" + SAMPLE_UUID), null);
  assert.equal(uploadThumbnailUrl("/uploads/not-a-uuid.webp"), null);
  assert.equal(uploadThumbnailUrl("/public/images/silk-rose.webp"), null);
  assert.equal(uploadThumbnailUrl("https://cdn.example.com/a.webp"), null);
  assert.equal(uploadThumbnailUrl(null), null);
});

test("responsiveImageSrcset builds 480w and 1600w descriptors only for uploads", () => {
  assert.equal(
    responsiveImageSrcset(SAMPLE_UPLOAD),
    `/uploads/thumbs/${SAMPLE_UUID} 480w, ${SAMPLE_UPLOAD} 1600w`,
  );
  assert.equal(responsiveImageSrcset("/public/images/silk-rose.webp"), "");
  assert.equal(responsiveImageSrcset("https://cdn.example.com/a.webp"), "");
});

test("applyResponsiveImage sets and clears srcset/sizes when switching sources", () => {
  const img = fakeImg();
  applyResponsiveImage(img, SAMPLE_UPLOAD, "(max-width: 640px) 50vw, 280px");
  assert.equal(img.srcset, `/uploads/thumbs/${SAMPLE_UUID} 480w, ${SAMPLE_UPLOAD} 1600w`);
  assert.equal(img.sizes, "(max-width: 640px) 50vw, 280px");
  assert.equal(img.src, SAMPLE_UPLOAD);

  // Switching to a bundled or external image must clear stale srcset/sizes.
  applyResponsiveImage(img, "/public/images/silk-rose.webp", "280px");
  assert.equal(img.srcset, "");
  assert.equal(img.sizes, "");
  assert.equal(img.src, "/public/images/silk-rose.webp");
});
