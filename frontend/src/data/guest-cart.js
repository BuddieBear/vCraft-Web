export const GUEST_CART_STORAGE_KEY = "vcraft-guest-cart-v1";

export function isTransientGuestCartMergeError(error) {
  return !error?.status || error.status >= 500 || error.code !== "INSUFFICIENT_STOCK";
}

function getStorage(storage) {
  return storage ?? globalThis.localStorage;
}

export function isPurchasableRetailProduct(product) {
  if (!product || typeof product.id !== "string" || !product.id.trim()) return false;
  if (product.price === null || product.price === undefined) return false;
  if (product.pricingMode !== undefined && product.pricingMode !== "FIXED") return false;
  const price = Number(product.price);
  if (!Number.isFinite(price) || price < 0) return false;
  const stock = Number(product.stockQuantity);
  if (!Number.isInteger(stock) || stock <= 0) return false;
  if (product.isPublished === false || product.isAvailable === false) return false;
  return true;
}

function sanitizeItem(entry) {
  const product = entry?.product;
  if (!isPurchasableRetailProduct(product)) return null;
  const rawQty = Number(entry?.quantity);
  if (!Number.isFinite(rawQty) || rawQty < 1) return null;
  const stock = Number(product.stockQuantity);
  const quantity = Math.min(Math.floor(rawQty), stock);
  if (quantity < 1) return null;
  return {
    product: {
      id: product.id.trim(),
      slug: typeof product.slug === "string" ? product.slug : "",
      name: typeof product.name === "string" && product.name.trim() ? product.name.trim() : "Sản phẩm lụa Nha Xá",
      price: String(product.price),
      saleUnit: typeof product.saleUnit === "string" ? product.saleUnit : "PIECE",
      pricingMode: "FIXED",
      stockQuantity: stock,
      isPublished: true,
      isAvailable: true,
    },
    quantity,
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
      prev.quantity = Math.min(prev.quantity + clean.quantity, clean.product.stockQuantity);
    } else {
      merged.set(clean.product.id, clean);
    }
  }
  return [...merged.values()];
}

export function readGuestCart(storage = globalThis.localStorage) {
  try {
    const store = getStorage(storage);
    if (!store) return [];
    const raw = store.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    return normalizeItems(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeGuestCart(items, storage = globalThis.localStorage) {
  const normalized = normalizeItems(items);
  try {
    const store = getStorage(storage);
    if (store) {
      if (normalized.length) store.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(normalized));
      else store.removeItem(GUEST_CART_STORAGE_KEY);
    }
  } catch {
    // Guest-cart persistence is best effort when storage is blocked.
  }
  return normalized;
}

export function clearGuestCart(storage = globalThis.localStorage) {
  try {
    getStorage(storage)?.removeItem(GUEST_CART_STORAGE_KEY);
  } catch {
    // Guest-cart persistence is best effort when storage is blocked.
  }
}

function assertRetailAddable(product) {
  if (!product || product.price === null || product.price === undefined || product.pricingMode === "CONTACT") {
    throw new Error("Sản phẩm giá liên hệ chỉ hỗ trợ yêu cầu báo giá / đặt sỉ.");
  }
  const stock = Number(product.stockQuantity);
  if (!Number.isInteger(stock) || stock <= 0) {
    throw new Error("Sản phẩm hiện tạm hết hàng.");
  }
  if (!isPurchasableRetailProduct(product)) {
    throw new Error("Sản phẩm hiện không thể thêm vào giỏ hàng.");
  }
}

export function addGuestCartItem(product, storage = globalThis.localStorage) {
  assertRetailAddable(product);
  const items = readGuestCart(storage);
  const stock = Number(product.stockQuantity);
  const existing = items.find(entry => entry.product.id === product.id);
  const nextQuantity = (existing?.quantity || 0) + 1;
  if (nextQuantity > stock) {
    throw new Error(`Sản phẩm chỉ còn ${stock} trong kho.`);
  }
  if (existing) {
    existing.quantity = nextQuantity;
    existing.product = sanitizeItem({ product, quantity: nextQuantity }).product;
  } else {
    items.push(sanitizeItem({ product, quantity: 1 }));
  }
  return writeGuestCart(items, storage);
}

export function setGuestCartItemQuantity(productId, quantity, storage = globalThis.localStorage) {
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
  assertRetailAddable(item.product);
  const stock = Number(item.product.stockQuantity);
  if (nextQuantity > stock) {
    throw new Error(`Sản phẩm chỉ còn ${stock} trong kho.`);
  }
  item.quantity = nextQuantity;
  return writeGuestCart(items, storage);
}
