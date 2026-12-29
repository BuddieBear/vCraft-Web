import { formatPrice, icon } from "../../components/ui.js";
import { saleUnitLabel } from "../../data/display-labels.js";
import { decimalFromCents, moneyCents } from "../../data/quote-pricing.js";
import { productPagePath } from "../../site-paths.js";
import { buyableLimit, NO_JOURNAL_LABEL } from "../../data/guest-cart.js";

const unavailableMessages = {
  HIDDEN: "Sản phẩm này đã bị xưởng ẩn khỏi danh mục. Hãy xóa khỏi giỏ để tiếp tục.",
  WORKSHOP_SUSPENDED: "Xưởng hiện đang tạm đình chỉ hoạt động. Hãy xóa món này khỏi giỏ để tiếp tục.",
  CONTACT_ONLY: "Sản phẩm đã chuyển sang giá liên hệ, không hỗ trợ đặt mua lẻ.",
  OUT_OF_STOCK: "Sản phẩm hiện đã hết hàng. Hãy xóa khỏi giỏ để tiếp tục.",
  NO_JOURNAL: NO_JOURNAL_LABEL + ". Hãy xóa khỏi giỏ để tiếp tục.",
};

export function available(product) {
  return !product.unavailableReason && product.isAvailable !== false && product.isPublished !== false &&
    product.price != null && buyableLimit(product) > 0;
}

export function cartChangeMessage(before, after, fallback) {
  if (!after.length) return "Giỏ hàng hiện trống. Hãy kiểm tra đơn đã đặt trước khi thêm hàng lại.";
  const previous = new Map(before.map(item => [item.product.id, item]));
  const changes = [];
  for (const { product, quantity } of after) {
    const old = previous.get(product.id);
    previous.delete(product.id);
    const details = [];
    if (!old) details.push("mới thêm vào giỏ");
    else {
      if (old.product.price != null && product.price != null && moneyCents(old.product.price) !== moneyCents(product.price)) {
        details.push(`giá từ ${formatPrice(old.product.price)} thành ${formatPrice(product.price)}`);
      }
      if (old.product.saleUnit !== product.saleUnit) {
        details.push(`đơn vị từ ${saleUnitLabel(old.product.saleUnit)} thành ${saleUnitLabel(product.saleUnit)}`);
      }
      if (old.quantity !== quantity) details.push(`số lượng từ ${old.quantity} thành ${quantity}`);
    }
    if (!available(product)) details.push("không thể đặt");
    else if (quantity > buyableLimit(product)) {
      details.push(`chỉ còn ${buyableLimit(product)} ${buyableLimit(product) < product.stockQuantity ? "có nhật ký sản xuất" : "trong kho"}`);
    }
    if (details.length) changes.push(`${product.name} · ${details.join(", ")}`);
  }
  for (const { product } of previous.values()) changes.push(`${product.name} · đã xóa khỏi giỏ`);
  return changes.length ? `${changes.join(". ")}. Hãy kiểm tra lại giỏ trước khi đặt hàng.` : fallback;
}

function renderCartItem({ product, quantity }, subtotal) {
  const line = document.createElement("li");
  line.dataset.product = product.id;
  const name = document.createElement(product.slug ? "a" : "strong");
  if (product.slug) {
    name.className = "text-link";
    name.href = productPagePath(product.slug);
  }
  name.textContent = product.name;
  const price = document.createElement("p");
  const unit = saleUnitLabel(product.saleUnit);
  price.textContent = formatPrice(product.price ?? null, unit);
  const sum = document.createElement("p");
  sum.className = "cart-line-subtotal";
  sum.textContent = subtotal === null ? "" : "Thành tiền · " + formatPrice(decimalFromCents(subtotal));
  const actions = document.createElement("div");
  actions.className = "quantity";
  actions.innerHTML = `<button type="button" data-action="decrease" aria-label="Giảm số lượng">${icon("minus")}</button>
    <span></span><button type="button" data-action="increase" aria-label="Tăng số lượng">${icon("plus")}</button>
    <button class="remove" type="button" data-action="remove">Xóa</button>`;
  actions.querySelector("span").textContent = quantity;
  const purchasable = available(product);
  const limit = buyableLimit(product);
  actions.querySelector('[data-action="increase"]').disabled = !purchasable || quantity >= limit;
  const description = document.createElement("div");
  description.className = "cart-item-description";
  description.append(name, price);
  line.append(description);
  if (subtotal !== null) line.append(sum);
  if (!purchasable || quantity > limit) {
    const warning = document.createElement("p");
    warning.className = "cart-item-warning";
    warning.textContent = purchasable
      ? limit < product.stockQuantity
        ? `Chỉ còn ${limit} có nhật ký sản xuất để bán. Hãy giảm số lượng hoặc xóa sản phẩm.`
        : `Tồn kho hiện chỉ còn ${limit}. Hãy giảm số lượng hoặc xóa sản phẩm.`
      : unavailableMessages[product.unavailableReason] || "Sản phẩm hiện không thể đặt. Hãy xóa khỏi giỏ để tiếp tục.";
    line.append(warning);
  }
  line.append(actions);
  return line;
}

export function renderCartGroups(list, items) {
  const groups = new Map();
  let grandTotal = 0n;
  let hasPriced = false;
  const blocked = [];
  let removable = false;
  for (const item of items) {
    const { product, quantity } = item;
    const key = product.artisan?.id || "default";
    let group = groups.get(key);
    if (!group) {
      const section = document.createElement("section");
      section.className = "cart-workshop-group";
      const header = document.createElement("div");
      header.className = "cart-workshop-header";
      const name = document.createElement("h3");
      name.textContent = product.artisan?.workshopName || "Xưởng lụa Nha Xá";
      const subtotalLabel = document.createElement("strong");
      header.append(name, subtotalLabel);
      const lines = document.createElement("ul");
      lines.className = "cart-items";
      section.append(header, lines);
      list.append(section);
      group = { lines, subtotalLabel, cents: 0n, hasPriced: false };
      groups.set(key, group);
    }
    const subtotal = product.price == null ? null : moneyCents(product.price) * BigInt(quantity);
    if (subtotal !== null) {
      group.cents += subtotal;
      group.hasPriced = true;
      grandTotal += subtotal;
      hasPriced = true;
    }
    const unavailable = !available(product);
    removable ||= unavailable;
    if (unavailable || quantity > buyableLimit(product)) blocked.push(product.name);
    group.lines.append(renderCartItem(item, subtotal));
  }
  for (const group of groups.values()) group.subtotalLabel.textContent = "Tạm tính xưởng · " + (group.hasPriced ? formatPrice(decimalFromCents(group.cents)) : "Liên hệ");
  return { grandTotal, hasPriced, workshopCount: groups.size, blocked, removable };
}
