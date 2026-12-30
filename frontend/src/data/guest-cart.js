import { formatNumberVN } from "./formatters.js";

export const GUEST_CART_STORAGE_KEY = "vcraft-guest-cart-v1";

export function isTransientGuestCartMergeError(error) {
  return !error?.status || error.status >= 500 || error.code !== "INSUFFICIENT_STOCK";
}

export const NO_JOURNAL_LABEL = "Chưa có nhật ký sản xuất, chưa mở bán";

/** Số lượng khách mua được: máy chủ tính `buyableQuantity`; dữ liệu cũ chỉ có tồn kho. */
export const buyableLimit = product => Number(product.buyableQuantity ?? product.stockQuantity);

export function limitMessage(product) {
  const limit = buyableLimit(product);
  return limit < Number(product.stockQuantity)
    ? `Sản phẩm chỉ còn ${limit} có nhật ký sản xuất để bán.`
    : `Sản phẩm chỉ còn ${limit} trong kho.`;
}

/** Câu báo khi số lượng gõ vào bị hạ xuống mức mua được (`limit`), đúng lý do: nhật ký hay tồn kho. */
export function loweredMessage(limit, onHand, unit) {
  const reason = limit < onHand ? `chỉ ${formatNumberVN(limit)} ${unit} có nhật ký sản xuất` : `kho chỉ còn ${formatNumberVN(limit)} ${unit}`;
  return `Đã giảm còn ${formatNumberVN(limit)} vì ${reason}.`;
}

let temporaryCart;

function getStorage(storage) {
  return storage ?? globalThis.localStorage;
}

export function isPurchasableRetailProduct(product) {
  if (!product || typeof product.id !== "string" || !product.id.trim()) return false;
  if (product.price == null || !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(product.price).trim())) return false;
  if (product.pricingMode !== undefined && product.pricingMode !== "FIXED") return false;
  const limit = buyableLimit(product);
  if (!Number.isInteger(limit) || limit <= 0) return false;
  if (product.isPublished === false || product.isAvailable === false) return false;
  return true;
}

function sanitizeItem(entry) {
  const product = entry?.product;
  if (!isPurchasableRetailProduct(product)) return null;
  const rawQty = Number(entry?.quantity);
  if (!Number.isFinite(rawQty) || rawQty < 1) return null;
  const quantity = Math.min(Math.floor(rawQty), buyableLimit(product));
  if (quantity < 1) return null;
  const artisan = product.artisan;
  const hasWorkshop = typeof artisan?.id === "string" && artisan.id.trim() &&
    typeof artisan.workshopName === "string" && artisan.workshopName.trim();
  return {
    product: {
      id: product.id.trim(),
      slug: typeof product.slug === "string" ? product.slug : "",
      name: typeof product.name === "string" && product.name.trim() ? product.name.trim() : "Sản phẩm lụa Nha Xá",
      price: String(product.price).trim(),
      saleUnit: typeof product.saleUnit === "string" ? product.saleUnit : "PIECE",
      pricingMode: "FIXED",
      stockQuantity: Number(product.stockQuantity),
      ...(product.buyableQuantity !== undefined && { buyableQuantity: Number(product.buyableQuantity) }),
      isPublished: true,
      isAvailable: true,
      ...(hasWorkshop && { artisan: { id: artisan.id.trim(), workshopName: artisan.workshopName.trim() } }),
    },
    quantity,
    ...(typeof entry.mergeTarget?.buyer === "string" && Number.isSafeInteger(entry.mergeTarget.quantity)
      && entry.mergeTarget.quantity > 0 && entry.mergeTarget.quantity <= 2147483647
      && { mergeTarget: { buyer: entry.mergeTarget.buyer, quantity: entry.mergeTarget.quantity } }),
  };
}

function normalizeItems(items) {
  if (!Array.isArray(items)) return [];
  const merged = new Map();
  for (const entry of items) {
    const clean = sanitizeItem(entry);
    if (!clean) continue;
    const prev = merged.get(clean.product.id);
    if (prev) {
      prev.quantity = Math.min(prev.quantity + clean.quantity, buyableLimit(clean.product));
    } else {
      merged.set(clean.product.id, clean);
    }
  }
  return [...merged.values()];
}

export function readGuestCart(storage) {
  try {
    if (storage === undefined && temporaryCart) return normalizeItems(temporaryCart);
    const store = getStorage(storage);
    if (!store) return [];
    const raw = store.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    return normalizeItems(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeGuestCart(items, storage) {
  const normalized = normalizeItems(items);
  try {
    const store = getStorage(storage);
    if (store) {
      if (normalized.length) store.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(normalized));
      else store.removeItem(GUEST_CART_STORAGE_KEY);
    }
    if (storage === undefined) temporaryCart = store ? undefined : normalized;
  } catch {
    if (storage === undefined) temporaryCart = normalized;
  }
  return normalized;
}

export function clearGuestCart(storage) {
  writeGuestCart([], storage);
}

function assertRetailAddable(product) {
  if (!product || product.price === null || product.price === undefined || product.pricingMode === "CONTACT") {
    throw new Error("Sản phẩm giá liên hệ chỉ hỗ trợ yêu cầu báo giá / đặt sỉ.");
  }
  const stock = Number(product.stockQuantity);
  if (!Number.isInteger(stock) || stock <= 0) {
    throw new Error("Sản phẩm hiện tạm hết hàng.");
  }
  if (buyableLimit(product) <= 0) throw new Error(NO_JOURNAL_LABEL + ".");
  if (!isPurchasableRetailProduct(product)) {
    throw new Error("Sản phẩm hiện không thể thêm vào giỏ hàng.");
  }
}

const MAX_CART_QUANTITY = 2147483647;

export function addGuestCartItem(product, storage, quantity = 1) {
  assertRetailAddable(product);
  const addedQuantity = Math.floor(Number(quantity));
  if (!Number.isFinite(addedQuantity) || addedQuantity < 1) {
    throw new Error("Số lượng sản phẩm không hợp lệ.");
  }
  const items = readGuestCart(storage);
  const limit = Math.min(buyableLimit(product), MAX_CART_QUANTITY);
  const existing = items.find(entry => entry.product.id === product.id);
  const nextQuantity = (existing?.quantity || 0) + addedQuantity;
  if (nextQuantity > limit) {
    throw new Error(limitMessage(product));
  }
  if (existing) {
    delete existing.mergeTarget;
    existing.quantity = nextQuantity;
    existing.product = sanitizeItem({ product, quantity: nextQuantity }).product;
  } else {
    items.push(sanitizeItem({ product, quantity: nextQuantity }));
  }
  return writeGuestCart(items, storage);
}

export function setGuestCartItemQuantity(productId, quantity, storage) {
  const items = readGuestCart(storage);
  const index = items.findIndex(entry => entry.product.id === productId);
  if (index < 0) return items;

  const nextQuantity = Math.floor(Number(quantity));
  if (!Number.isFinite(nextQuantity) || nextQuantity < 0) {
    throw new Error("Số lượng sản phẩm không hợp lệ.");
  }
  if (nextQuantity === 0) {
    items.splice(index, 1);
    return writeGuestCart(items, storage);
  }

  const item = items[index];
  delete item.mergeTarget;
  assertRetailAddable(item.product);
  if (nextQuantity > buyableLimit(item.product)) {
    throw new Error(limitMessage(item.product));
  }
  item.quantity = nextQuantity;
  return writeGuestCart(items, storage);
}
