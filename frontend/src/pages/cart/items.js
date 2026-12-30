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

function renderCartItem({ product, quantity }, subtotal, { checked = false, canSelect = false, showSinglePay = false } = {}) {
  const line = document.createElement("li");
  line.dataset.product = product.id;
  line.dataset.selected = String(Boolean(checked && canSelect));

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "cart-item-check";
  checkbox.dataset.action = "toggle-item";
  checkbox.dataset.product = product.id;
  checkbox.checked = Boolean(checked && canSelect);
  checkbox.disabled = !canSelect;
  checkbox.setAttribute("aria-label", `Chọn ${product.name} để thanh toán`);

  const content = document.createElement("div");
  content.className = "cart-item-content";

  const name = document.createElement(product.slug ? "a" : "strong");
  if (product.slug) {
    name.className = "text-link";
    name.href = productPagePath(product.slug);
  }
  name.textContent = product.name;

  const workshop = document.createElement("p");
  workshop.className = "cart-item-workshop";
  workshop.textContent = "Xưởng · " + (product.artisan?.workshopName || "Xưởng lụa Nha Xá");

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

  if (showSinglePay && canSelect) {
    const paySingle = document.createElement("button");
    paySingle.type = "button";
    paySingle.className = "button button-outline cart-pay-single";
    paySingle.dataset.action = "pay-single";
    paySingle.dataset.product = product.id;
    paySingle.textContent = "Thanh toán riêng";
    actions.append(paySingle);
  }

  const description = document.createElement("div");
  description.className = "cart-item-description";
  description.append(name, workshop, price);
  content.append(description);
  if (subtotal !== null) content.append(sum);
  if (!purchasable || quantity > limit) {
    const warning = document.createElement("p");
    warning.className = "cart-item-warning";
    warning.textContent = purchasable
      ? limit < product.stockQuantity
        ? `Chỉ còn ${limit} có nhật ký sản xuất để bán. Hãy giảm số lượng hoặc xóa sản phẩm.`
        : `Tồn kho hiện chỉ còn ${limit}. Hãy giảm số lượng hoặc xóa sản phẩm.`
      : unavailableMessages[product.unavailableReason] || "Sản phẩm hiện không thể đặt. Hãy xóa khỏi giỏ để tiếp tục.";
    content.append(warning);
  }
  content.append(actions);

  line.append(checkbox, content);
  return line;
}

export function renderCartGroups(list, items, { selectedIds = null } = {}) {
  const workshops = new Set();
  const selectedWorkshops = new Set();
  const purchasableIds = [];
  const blocked = [];
  const selectedBlocked = [];
  let grandTotal = 0n;
  let selectedTotal = 0n;
  let hasPriced = false;
  let selectedHasPriced = false;
  let removable = false;
  let selectedCount = 0;

  for (const item of items) {
    const { product, quantity } = item;
    const isAvail = available(product);
    const overStock = quantity > buyableLimit(product);
    const canSelect = isAvail && !overStock;
    if (canSelect) purchasableIds.push(product.id);
    else {
      blocked.push(product.name);
      if (!isAvail) removable = true;
    }
  }

  const unifiedList = document.createElement("ul");
  unifiedList.className = "cart-items cart-unified-list";
  const showSinglePay = purchasableIds.length > 1;

  for (const item of items) {
    const { product, quantity } = item;
    const key = product.artisan?.id || "default";
    workshops.add(key);

    const isAvail = available(product);
    const overStock = quantity > buyableLimit(product);
    const canSelect = isAvail && !overStock;
    const isSelected = selectedIds instanceof Set ? (selectedIds.has(product.id) && canSelect) : canSelect;

    const subtotal = product.price == null ? null : moneyCents(product.price) * BigInt(quantity);
    if (subtotal !== null) {
      grandTotal += subtotal;
      hasPriced = true;
    }
    if (isSelected) {
      selectedCount += 1;
      selectedWorkshops.add(key);
      if (subtotal !== null) {
        selectedTotal += subtotal;
        selectedHasPriced = true;
      }
      if (!canSelect) selectedBlocked.push(product.name);
    }

    unifiedList.append(renderCartItem(item, subtotal, {
      checked: isSelected,
      canSelect,
      showSinglePay,
    }));
  }

  list.append(unifiedList);

  return {
    grandTotal,
    selectedTotal,
    hasPriced,
    selectedHasPriced,
    workshopCount: workshops.size,
    selectedWorkshopCount: selectedWorkshops.size,
    purchasableIds,
    selectedCount,
    blocked,
    selectedBlocked,
    removable,
  };
}
