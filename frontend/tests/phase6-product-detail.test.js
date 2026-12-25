import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { addGuestCartItem, readGuestCart } from "../src/data/guest-cart.js";
import { getDetailRoleNote, parseSafeReferrer } from "../src/pages/product-detail.page.js";

const frontendDir = fileURLToPath(new URL("../", import.meta.url));
const readFrontend = rel => readFileSync(`${frontendDir}/${rel}`, "utf8");

function memoryStorage() {
  const map = new Map();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: key => map.delete(key),
  };
}

test("addGuestCartItem keeps storage as 2nd parameter and adds requested quantity within stock", () => {
  const storage = memoryStorage();
  const product = { id: "silk-1", slug: "lua-van", name: "Lụa vân Nha Xá", price: "250000", saleUnit: "METER", pricingMode: "FIXED", stockQuantity: 5 };

  addGuestCartItem(product, storage, 2);
  assert.equal(readGuestCart(storage)[0].quantity, 2);

  addGuestCartItem(product, storage, 1.9);
  assert.equal(readGuestCart(storage)[0].quantity, 3);

  addGuestCartItem(product, storage);
  assert.equal(readGuestCart(storage)[0].quantity, 4);

  assert.throws(() => addGuestCartItem(product, storage, 2), /chỉ còn 5/);
  assert.equal(readGuestCart(storage)[0].quantity, 4);

  for (const badQty of [0, -2, NaN, Infinity, "abc"]) {
    assert.throws(() => addGuestCartItem(product, storage, badQty), /không hợp lệ/);
  }
  assert.equal(readGuestCart(storage)[0].quantity, 4);
});

test("parseSafeReferrer handles invalid referrers without throwing", () => {
  assert.equal(parseSafeReferrer(""), null);
  assert.equal(parseSafeReferrer(null), null);
  assert.equal(parseSafeReferrer(undefined), null);
  assert.equal(parseSafeReferrer("http://[invalid"), null);
  assert.equal(parseSafeReferrer("://bad-referrer"), null);
  const parsed = parseSafeReferrer("https://vcraft.local/products?mua=1");
  assert.equal(parsed?.origin, "https://vcraft.local");
  assert.equal(parsed?.pathname, "/products");
});

test("getDetailRoleNote gives accurate role-specific copy for CONTACT, FIXED, and reference products", () => {
  for (const role of ["ARTISAN", "ADMIN"]) {
    const contactNote = getDetailRoleNote({ role, reference: false, isContact: true });
    assert.ok(contactNote.length > 0);
    assert.doesNotMatch(contactNote, /mua lẻ/i);
    assert.doesNotMatch(contactNote, /\bLiên hệ\b/i);
    assert.match(contactNote, /báo giá|đặt sỉ/i);

    const fixedNote = getDetailRoleNote({ role, reference: false, isContact: false });
    assert.match(fixedNote, /mua lẻ/i);

    const refNote = getDetailRoleNote({ role, reference: true, isContact: false, hasReferencePrice: false });
    assert.match(refNote, /đặt sỉ/i);
    assert.doesNotMatch(refNote, /mua lẻ/i);
  }

  for (const role of [undefined, "BUYER"]) {
    const contactNote = getDetailRoleNote({ role, reference: false, isContact: true });
    assert.ok(contactNote.length > 0);
    assert.doesNotMatch(contactNote, /\bLiên hệ\b/i);
    assert.match(contactNote, /báo giá/i);

    assert.equal(getDetailRoleNote({ role, reference: false, isContact: false }), "");
    assert.ok(getDetailRoleNote({ role, reference: true, isContact: false, hasReferencePrice: false }).length > 0);
    assert.equal(getDetailRoleNote({ role, reference: true, isContact: false, hasReferencePrice: true }), "");
  }
});

test("product detail and catalog avoid empty src attributes and render Vietnamese placeholders", () => {
  const detailJs = readFrontend("src/pages/product-detail.page.js");
  const catalogJs = readFrontend("src/pages/catalog.page.js");
  const detailCss = readFrontend("src/styles/product-detail.css");
  const catalogCss = readFrontend("src/styles/catalog.css");

  for (const source of [detailJs, catalogJs]) {
    assert.doesNotMatch(source, /\.src\s*=\s*["']["']/);
    assert.doesNotMatch(source, /\bsrc=["']["']/);
    assert.doesNotMatch(source, /\bconsole\.(?:log|debug)\s*\(/);
    assert.doesNotMatch(source, /\sstyle=/i);
  }

  assert.match(detailJs, /detail-image-placeholder/);
  assert.match(detailJs, /Chưa có ảnh sản phẩm/);
  assert.match(detailJs, /figure\.hidden = false/);
  assert.match(detailCss, /\.detail-image-placeholder/);

  assert.match(catalogJs, /product-image-placeholder/);
  assert.match(catalogJs, /Chưa có ảnh sản phẩm/);
  assert.match(catalogCss, /\.product-image-placeholder/);
  assert.match(catalogCss, /:has\(\.product-image-placeholder\)::before\s*\{\s*content:\s*none;/);
});

test("product detail implements stock label, quantity picker, and listener cleanup", () => {
  const detailJs = readFrontend("src/pages/product-detail.page.js");
  const detailCss = readFrontend("src/styles/product-detail.css");

  assert.match(detailJs, /product\.pricingMode === "FIXED" && product\.price !== null/);
  assert.match(detailJs, /detail-stock/);
  assert.match(detailJs, /Còn \$\{formatNumberVN\(stock\)\} \$\{unitLabel\}/);
  assert.match(detailJs, /Tạm hết hàng/);
  assert.match(detailJs, /Số lượng/);
  assert.match(detailJs, /Giảm số lượng/);
  assert.match(detailJs, /Tăng số lượng/);
  assert.match(detailJs, /product\.isUniquePiece && stock === 1/);
  assert.match(detailJs, /addToCart\(product, selectedQuantity\)/);
  assert.match(detailJs, /unsubscribeAccount = account\.onChange\(syncBuyerActions\)/);
  assert.match(detailJs, /activeCleanups\.get\(section\)\?\.\(\)/);
  assert.match(detailJs, /bindPageLifecycle/);
  assert.match(detailCss, /\.detail-quantity-controls/);
  assert.match(detailCss, /\.detail-stock/);
});
