import { confirmAction, formatPrice, icon } from "../components/ui.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { request, signedIn } from "../api/http.js";
import { paymentLabel, paymentMethodLabel } from "../data/payment-labels.js";
import { saleUnitLabel } from "../data/display-labels.js";
import { decimalFromCents, moneyCents } from "../data/quote-pricing.js";
import { reviewForm } from "./reviews.page.js";
import { bindFormErrors, clearFormErrors, showFormErrors } from "../components/form-errors.js";
import { recipientPhoneError, shippingAddressMin, validRecipientPhone } from "../data/input-values.js";
import { retailStatusLabel } from "../data/retail-status.js";
import { productPagePath, signInPath, sitePaths } from "../site-paths.js";
import { createEmptyState, createSkeleton } from "../components/ui-states.js";
import { enhanceDialog } from "../components/dialog-ux.js";
import {
  addGuestCartItem,
  clearGuestCart,
  isPurchasableRetailProduct,
  isTransientGuestCartMergeError,
  readGuestCart,
  setGuestCartItemQuantity,
  writeGuestCart,
} from "../data/guest-cart.js";

const browseProducts = { label: "Khám phá sản phẩm đang bán", href: sitePaths.catalog + "?mua=1", primary: true };

const unavailableMessages = {
  HIDDEN: "Sản phẩm này đã bị xưởng ẩn khỏi danh mục. Hãy xóa khỏi giỏ để tiếp tục.",
  WORKSHOP_SUSPENDED: "Xưởng hiện đang tạm đình chỉ hoạt động. Hãy xóa món này khỏi giỏ để tiếp tục.",
  CONTACT_ONLY: "Sản phẩm đã chuyển sang giá liên hệ, không hỗ trợ đặt mua lẻ.",
  OUT_OF_STOCK: "Sản phẩm hiện đã hết hàng. Hãy xóa khỏi giỏ để tiếp tục.",
};
const orderDate = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function available(product) {
  return !product.unavailableReason && product.isAvailable !== false && product.isPublished !== false &&
    product.price != null && product.stockQuantity > 0;
}

function syncPayment(form) {
  const transfer = form.elements.namedItem("paymentMethod").value === "BANK_TRANSFER";
  form.querySelector(".checkout-payment-note").hidden = !transfer;
  form.querySelector(".cart-checkout").textContent = "Đặt hàng · " + paymentMethodLabel(transfer ? "BANK_TRANSFER" : "COD");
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
  if (subtotal !== null && unit && unit !== "mét") price.textContent += " / " + unit;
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
  actions.querySelector('[data-action="increase"]').disabled = !purchasable || quantity >= product.stockQuantity;
  line.append(name, price);
  if (subtotal !== null) line.append(sum);
  if (!purchasable || quantity > product.stockQuantity) {
    const warning = document.createElement("p");
    warning.className = "cart-item-warning";
    warning.textContent = purchasable
      ? `Tồn kho hiện chỉ còn ${product.stockQuantity}. Hãy giảm số lượng hoặc xóa sản phẩm.`
      : unavailableMessages[product.unavailableReason] || "Sản phẩm hiện không thể đặt. Hãy xóa khỏi giỏ để tiếp tục.";
    line.append(warning);
  }
  line.append(actions);
  return line;
}

function renderCartGroups(list, items) {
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
    if (unavailable || quantity > product.stockQuantity) blocked.push(product.name);
    group.lines.append(renderCartItem(item, subtotal));
  }
  for (const group of groups.values()) group.subtotalLabel.textContent = "Tạm tính xưởng · " + (group.hasPriced ? formatPrice(decimalFromCents(group.cents)) : "Liên hệ");
  return { grandTotal, hasPriced, workshopCount: groups.size, blocked, removable };
}

export function mountCart(dialog, updateBadge, notify, account, trigger) {
  const dialogUx = enhanceDialog(dialog, { trigger });
  function showCart(opener) {
    if (dialog.open) return;
    dialogUx.recordOpener(opener);
    dialog.showModal();
  }

  let items = [];
  let busy = false;
  let confirming = false;
  const cartWrite = createSubmitGuard();
  let revision = 0;
  let confirmedItems = [];
  let mergePromise = null;

  function isBuyer() {
    return signedIn() && account.profile?.role === "BUYER";
  }

  function currentPathWithOpenCart() {
    const url = new URL(location.href);
    url.searchParams.set("openCart", "1");
    return url.pathname + (url.search || "") + (url.hash || "");
  }

  function checkoutLoginHref() {
    return `${signInPath}?${new URLSearchParams({
      returnTo: currentPathWithOpenCart(),
      reason: "checkout",
    })}`;
  }

  async function mergeGuestCart() {
    if (!isBuyer()) return;
    if (mergePromise) return mergePromise;
    const pending = readGuestCart();
    if (!pending.length) return;

    mergePromise = (async () => {
      let serverItems = [];
      try {
        const res = await request("/retail/cart", { auth: true });
        serverItems = Array.isArray(res.data) ? res.data : [];
      } catch {
        return;
      }

      const transientFailures = [];
      let mergedCount = 0;
      let adjustedOrSkipped = 0;

      for (const guestItem of pending) {
        const existingServer = serverItems.find(entry => entry.product.id === guestItem.product.id);
        const existingQty = existingServer?.quantity || 0;
        const maxStock = existingServer?.product?.stockQuantity ?? Number(guestItem.product.stockQuantity) ?? 0;
        const desiredQty = existingQty + guestItem.quantity;
        const targetQty = Math.min(desiredQty, maxStock);

        if (!targetQty || targetQty <= existingQty) {
          adjustedOrSkipped += 1;
          continue;
        }
        if (targetQty < desiredQty) {
          adjustedOrSkipped += 1;
        }

        try {
          await request(`/retail/cart/${encodeURIComponent(guestItem.product.id)}`, {
            method: "PUT",
            body: { quantity: targetQty },
            auth: true,
          });
          mergedCount += 1;
        } catch (error) {
          if (isTransientGuestCartMergeError(error)) {
            transientFailures.push(guestItem);
          } else {
            adjustedOrSkipped += 1;
          }
        }
      }

      if (transientFailures.length) {
        writeGuestCart(transientFailures);
      } else {
        clearGuestCart();
      }

      if (mergedCount > 0 && adjustedOrSkipped === 0) {
        notify("Đã giữ nguyên giỏ hàng của bạn sau khi đăng nhập.", "success");
      } else if (adjustedOrSkipped > 0) {
        notify("Đã đồng bộ giỏ hàng; một số sản phẩm không còn đủ tồn kho đã được điều chỉnh.", "warning");
      }
    })().finally(() => {
      mergePromise = null;
    });

    return mergePromise;
  }

  async function refresh() {
    const version = ++revision;
    if (!signedIn()) {
      items = readGuestCart();
      updateBadge(itemCount());
      return;
    }
    if (account.profile?.role !== "BUYER") {
      items = [];
      updateBadge(0);
      return;
    }
    await mergeGuestCart();
    const { data } = await request("/retail/cart", { auth: true });
    if (version !== revision) return;
    items = data;
    updateBadge(itemCount());
  }

  function itemCount() {
    return items.reduce((count, item) => count + item.quantity, 0);
  }

  function render(draft) {
    confirmedItems = items.filter(({ product }) => product.price != null)
      .map(({ product, quantity }) => ({ productId: product.id, unitPrice: String(product.price), quantity }));
    dialog.innerHTML = `
      <div class="cart-header"><h2 id="cart-title">Giỏ hàng <small>(${itemCount()})</small></h2>
        <button type="button" class="icon-button" data-action="close" aria-label="Đóng giỏ hàng">${icon("close")}</button>
      </div>
      <p class="cart-footnote" role="status"></p>
      <div class="cart-workshops"></div>
      <div class="cart-total" hidden><span>Tổng cộng</span><strong></strong></div>
      <form class="account-form checkout-form" hidden>
        <label>Tên người nhận<input name="recipientName" autocomplete="name" maxlength="120" required></label>
        <label>Số điện thoại<input name="recipientPhone" type="tel" autocomplete="tel" inputmode="tel" maxlength="20" required></label>
        <label>Địa chỉ giao hàng<textarea name="shippingAddress" autocomplete="street-address" minlength="${shippingAddressMin}" maxlength="2000" required></textarea></label>
        <label>Ghi chú giao hàng<textarea name="shippingNote" maxlength="2000"></textarea></label>
        <fieldset class="checkout-payment">
          <legend>Phương thức thanh toán</legend>
          <label><input type="radio" name="paymentMethod" value="COD" checked> ${paymentMethodLabel("COD")}</label>
          <label><input type="radio" name="paymentMethod" value="BANK_TRANSFER"> Chuyển khoản ngân hàng (xác nhận khi giao)</label>
          <p class="checkout-payment-note" hidden>Sau khi tạo đơn, vui lòng ghi đúng mã đơn hàng trong nội dung chuyển khoản. Xưởng sẽ xác nhận đã nhận tiền trước khi hoàn tất giao hàng.</p>
        </fieldset>
        <button class="button button-primary cart-checkout" type="submit">Đặt hàng · ${paymentMethodLabel("COD")}</button>
        <p class="trade-feedback" data-checkout-status role="status" tabindex="-1"></p>
      </form>
      <button class="text-button" type="button" data-action="orders">Xem đơn hàng</button>
      <p class="cart-footnote" data-orders-status role="status"></p>
      <div class="cart-orders"></div>`;
    const list = dialog.querySelector(".cart-workshops");
    const orders = dialog.querySelector('[data-action="orders"]');
    orders.hidden = !isBuyer();
    if (!items.length) {
      list.append(createEmptyState({
        compact: true,
        title: "Giỏ hàng đang trống",
        description: "Chọn các mẫu lụa thủ công đang mở bán từ các xưởng Nha Xá.",
        actions: [{ ...browseProducts, className: "cart-empty-cta" }],
      }));
      return;
    }
    const { grandTotal, hasPriced, workshopCount, blocked, removable } = renderCartGroups(list, items);
    if (blocked.length) {
      const banner = document.createElement("div");
      banner.className = "cart-unavailable-banner";
      const warning = document.createElement("p");
      warning.textContent = "Cần kiểm tra trước khi đặt hàng: " + blocked.join(", ") + ".";
      banner.append(warning);
      if (removable) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button button-outline";
        remove.dataset.action = "remove-unavailable";
        remove.textContent = "Xóa các món không khả dụng";
        banner.append(remove);
      }
      list.before(banner);
    }
    const total = dialog.querySelector(".cart-total");
    total.hidden = false;
    total.querySelector("strong").textContent = hasPriced ? formatPrice(decimalFromCents(grandTotal)) : "Liên hệ";
    if (workshopCount > 1) {
      const note = document.createElement("p");
      note.className = "cart-footnote";
      note.textContent = `Đơn hàng gồm ${workshopCount} xưởng — mỗi xưởng sẽ xác nhận và giao phần hàng riêng.`;
      total.before(note);
    }
    const form = dialog.querySelector(".checkout-form");
    if (!isBuyer()) {
      form.hidden = true;
      const guestCheckout = document.createElement("div");
      guestCheckout.className = "cart-guest-checkout";
      guestCheckout.innerHTML = `
        <strong>Đăng nhập để thanh toán</strong>
        <p>Đăng nhập tài khoản người mua để hoàn tất đặt hàng — giỏ hàng của bạn sẽ được tự động giữ nguyên.</p>
        <a class="button button-primary cart-checkout" href="${checkoutLoginHref()}">Đăng nhập để thanh toán</a>`;
      total.after(guestCheckout);
      return;
    }
    bindFormErrors(form);
    form.hidden = false;
    form.querySelector('[type="submit"]').disabled = blocked.length > 0;
    form.elements.namedItem("recipientName").value = account.profile?.fullName || "";
    const phone = account.profile?.phone;
    form.elements.namedItem("recipientPhone").value = phone && validRecipientPhone(phone) ? phone : "";
    for (const [key, value] of draft ?? []) {
      const field = form.elements.namedItem(key);
      if (field) field.value = value;
    }
    form.addEventListener("change", event => {
      if (event.target.name === "paymentMethod") syncPayment(form);
    });
    syncPayment(form);
  }

  async function updateQuantity(id, quantity, product) {
    if (!signedIn()) {
      items = setGuestCartItemQuantity(id, quantity);
      updateBadge(itemCount());
      return;
    }
    const buyer = account.profile;
    await request("/retail/cart/" + encodeURIComponent(id), { method: "PUT", body: { quantity }, auth: true });
    try {
      await refresh();
    } catch {
      if (buyer !== account.profile) return;
      const item = items.find(entry => entry.product.id === id);
      if (quantity === 0) items = items.filter(entry => entry !== item);
      else if (item) item.quantity = quantity;
      else if (product) items.push({ product: { ...product, isAvailable: true }, quantity });
      updateBadge(itemCount());
      notify("Đã cập nhật giỏ hàng. Danh sách sẽ được tải lại khi mở giỏ.", "info");
    }
  }

  async function removeUnavailable() {
    const buyer = account.profile;
    const unavailable = items.filter(({ product }) => !available(product));
    const results = await Promise.allSettled(unavailable.map(({ product }) => request(
      "/retail/cart/" + encodeURIComponent(product.id), { method: "PUT", auth: true, body: { quantity: 0 } },
    )));
    if (buyer !== account.profile) return;
    const removed = new Set(unavailable.filter((_, index) => results[index].status === "fulfilled").map(({ product }) => product.id));
    items = items.filter(({ product }) => !removed.has(product.id));
    updateBadge(itemCount());
    return results.find(result => result.status === "rejected")?.reason;
  }

  function report(error, checkout = false) {
    const message = checkout && dialog.querySelector(".checkout-form:not([hidden]) [data-checkout-status]");
    const status = message || dialog.querySelector(".cart-footnote[role=status]");
    if (status) {
      status.textContent = error.message;
      if (message) status.focus();
    }
  }

  async function requireBuyer() {
    const profile = await account.resolveProfile();
    if (profile?.role === "BUYER") return profile;
    if (signedIn()) throw new Error("Giỏ hàng dành cho tài khoản người mua.");
    account.open();
    return false;
  }

  async function showOrders(page = 1, id) {
    const target = dialog.querySelector(".cart-orders");
    const status = dialog.querySelector("[data-orders-status]");
    const profile = account.profile;
    const skeleton = createSkeleton("card-list", { count: id ? 1 : 2, compact: true });
    status.textContent = id ? "Đang tải chi tiết đơn hàng…" : "Đang tải lịch sử đơn hàng…";
    target.replaceChildren(skeleton);
    let result;
    try {
      result = await request(id ? `/retail/orders/${encodeURIComponent(id)}` : `/retail/orders?limit=24&page=${page}`, { auth: true });
    } catch (error) {
      if (!target.isConnected || !dialog.open || account.profile !== profile) return;
      status.textContent = error.message;
      return;
    } finally {
      skeleton.remove();
    }
    if (!target.isConnected || !dialog.open || account.profile !== profile) return;
    status.textContent = "";
    const { data, pagination } = result;
    const rows = id ? [data] : data;
    const heading = document.createElement("h3");
    heading.textContent = id ? "Chi tiết đơn hàng" : "Lịch sử đơn hàng";
    const orders = document.createElement("ul");
    orders.className = "cart-order-list";
    for (const order of rows) {
      const item = document.createElement("li");
      item.className = "cart-order-card";
      const header = document.createElement("div");
      header.className = "cart-order-header";
      const code = document.createElement("strong");
      code.textContent = order.orderCode;
      const badge = document.createElement("span");
      badge.className = "cart-order-badge";
      badge.dataset.state = order.status;
      badge.textContent = retailStatusLabel(order.status);
      header.append(code, badge);
      const date = document.createElement("time");
      date.dateTime = order.createdAt;
      date.textContent = "Ngày đặt · " + orderDate.format(new Date(order.createdAt));
      const payment = document.createElement("p");
      payment.textContent = formatPrice(order.totalAmount) + " · " + paymentLabel(order);
      item.append(header, date, payment);
      if (order.fulfillments.length > 1 || id) {
        const progress = document.createElement("ul");
        progress.className = "cart-order-progress";
        for (const part of order.fulfillments) {
          const row = document.createElement("li");
          row.textContent = `${part.artisan.workshopName} · ${retailStatusLabel(part.status)} · ${paymentLabel({ ...part, paymentMethod: order.paymentMethod })}`;
          progress.append(row);
        }
        item.append(progress);
      }
      const details = document.createElement("details");
      details.className = "cart-order-detail";
      details.open = Boolean(id);
      const summary = document.createElement("summary");
      summary.textContent = "Xem chi tiết món hàng & giao nhận";
      const lines = document.createElement("ul");
      for (const line of order.items) {
        const row = document.createElement("li");
        row.textContent = `${line.quantity} × ${line.product.name} · ${formatPrice(line.subtotal)}`;
        lines.append(row);
      }
      const shipping = document.createElement("dl");
      for (const [label, value] of [
        ["Người nhận", order.recipientName], ["Số điện thoại", order.recipientPhone],
        ["Địa chỉ giao hàng", order.shippingAddress], ["Ghi chú", order.shippingNote],
      ]) {
        if (!value) continue;
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = label;
        description.textContent = value;
        shipping.append(term, description);
      }
      details.append(summary, lines, shipping);
      item.append(details);
      if (order.status === "PENDING" && order.paymentStatus === "UNPAID" && order.fulfillments.every(part => ["PENDING", "CANCELLED"].includes(part.status))) {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "button button-danger-outline";
        cancel.dataset.action = "cancel-order";
        cancel.dataset.order = order.id;
        cancel.dataset.page = page;
        if (id) cancel.dataset.detail = id;
        cancel.textContent = "Hủy đơn";
        item.append(cancel);
      }
      if (order.status === "DELIVERED" && order.paymentStatus === "PAID") {
        const delivered = new Set(order.fulfillments.filter(part => part.status === "DELIVERED").map(part => part.artisanId));
        const review = reviewForm(order, "retailOrderId", order.items.filter(line => delivered.has(line.artisanId)).map(line => ({
          productId: line.productId, productName: line.product.name,
          artisanId: line.artisanId, workshopName: line.artisan.workshopName,
        })));
        if (review) item.append(review);
      }
      orders.append(item);
    }
    target.replaceChildren(heading, rows.length ? orders : createEmptyState({
      compact: true,
      title: "Bạn chưa có đơn hàng nào",
      description: "Các đơn mua lẻ bạn đặt sẽ được theo dõi tiến độ giao nhận tại đây.",
      actions: [browseProducts],
    }));
    if (!pagination || (page <= 1 && !pagination.hasNext)) return;
    const pager = document.createElement("div");
    pager.className = "cart-orders-pagination";
    for (const [available, next, label] of [[page > 1, page - 1, "Trang trước"], [pagination.hasNext, page + 1, "Trang sau"]]) {
      if (!available) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-outline";
      button.dataset.action = "orders";
      button.dataset.page = next;
      button.textContent = label;
      pager.append(button);
    }
    target.append(pager);
  }

  dialog.addEventListener("click", async event => {
    const control = event.target.closest("[data-action]");
    if (!control) return;
    const action = control.dataset.action;
    if (action === "close") {
      dialog.close();
      return;
    }
    if (busy || confirming || control.disabled) return;
    const buyer = account.profile;
    if (action === "cancel-order") {
      const closeSignal = new AbortController();
      const abortOnClose = () => closeSignal.abort();
      dialog.addEventListener("close", abortOnClose, { once: true });
      let confirmed = false;
      confirming = true;
      try {
        confirmed = await confirmAction({
          title: "Hủy đơn hàng lẻ",
          message: "Bạn có chắc muốn hủy đơn hàng này? Số lượng sản phẩm sẽ được hoàn về kho.",
          confirmLabel: "Xác nhận hủy đơn",
          cancelLabel: "Giữ lại đơn",
          tone: "danger",
          trigger: control,
          signal: closeSignal.signal,
        });
      } finally {
        confirming = false;
        dialog.removeEventListener("close", abortOnClose);
      }
      if (!confirmed || busy || !dialog.open || buyer !== account.profile || !control.isConnected) return;
    }
    busy = true;
    const cartMutation = action !== "orders" && action !== "cancel-order";
    let draft = null;
    try {
      const pendingLabel = action === "cancel-order" ? "Đang hủy đơn…"
        : action === "remove-unavailable" ? "Đang dọn giỏ…" : action === "remove" ? "Đang xóa…" : null;
      await cartWrite.run(control, async () => {
        if (!cartMutation) {
          if (action === "cancel-order") {
            await request(`/retail/orders/${encodeURIComponent(control.dataset.order)}/status`, { method: "PATCH", auth: true, body: { status: "CANCELLED" } });
            if (buyer !== account.profile || !dialog.open) return;
            notify("Đã hủy đơn hàng.", "success");
          }
          await showOrders(Number(control.dataset.page || 1), control.dataset.detail);
          return;
        }
        const form = dialog.querySelector(".checkout-form");
        draft = form && !form.hidden ? new FormData(form) : null;
        let partialFailure;
        if (action === "remove-unavailable") {
          if (!isBuyer()) return;
          partialFailure = await removeUnavailable();
        } else {
          const id = control.closest("[data-product]")?.dataset.product;
          const item = items.find(entry => entry.product.id === id);
          if (!item) return;
          await updateQuantity(id, action === "remove" ? 0 : item.quantity + (action === "increase" ? 1 : -1));
        }
        if (!dialog.open || buyer !== account.profile) return;
        render(draft);
        if (partialFailure) report(partialFailure);
      }, { pendingLabel });
    } catch (error) {
      if (cartMutation && isBuyer() && error.status === 409 && dialog.open && buyer === account.profile) {
        try {
          await refresh();
          if (!dialog.open || buyer !== account.profile) return;
          render(draft);
        } catch {
          // Keep the current cart view and still show the conflict message.
        }
      }
      if (dialog.open) report(error);
    } finally { busy = false; }
  });

  dialog.addEventListener("submit", async event => {
    if (!event.target.matches(".checkout-form")) return;
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('[type="submit"]');
    if (busy || confirming || button.disabled) return;
    clearFormErrors(form);
    const feedback = form.querySelector("[data-checkout-status]");
    feedback.textContent = "";
    const draft = new FormData(form);
    const values = Object.fromEntries([...draft].map(([name, value]) => [name, value.trim()]));
    const fields = [];
    if (!values.recipientName) fields.push({ name: "recipientName", message: "Nhập tên người nhận." });
    if (!validRecipientPhone(values.recipientPhone)) fields.push({ name: "recipientPhone", message: recipientPhoneError });
    if (values.shippingAddress.length < shippingAddressMin) {
      fields.push({ name: "shippingAddress", message: `Nhập địa chỉ giao hàng có ít nhất ${shippingAddressMin} ký tự.` });
    }
    if (fields.length) {
      showFormErrors(form, fields);
      return;
    }
    const buyer = account.profile;
    busy = true;
    try {
      const { data } = await cartWrite.run(button, () => request("/retail/checkout", {
        method: "POST", auth: true, body: { ...values, shippingNote: values.shippingNote || null, confirmedItems },
      }), { inert: form, statusEl: feedback, pendingLabel: "Đang tạo đơn…" });
      if (buyer !== account.profile) return;
      items = [];
      updateBadge(0);
      dialog.close();
      const transfer = data.paymentMethod === "BANK_TRANSFER";
      notify("Đã tạo đơn " + data.orderCode + "." + (transfer ? " Ghi mã đơn trong nội dung chuyển khoản." : ""), "success");
    } catch (error) {
      if (!dialog.open || buyer !== account.profile) return;
      if (error.code === "CART_CHANGED" && dialog.open) {
        try {
          await refresh();
          if (!dialog.open || buyer !== account.profile) return;
          render(draft);
        } catch (refreshError) {
          if (dialog.open && buyer === account.profile) report(refreshError, true);
          return;
        }
      }
      const renderedForm = dialog.querySelector(".checkout-form");
      if (!renderedForm || renderedForm.hidden || !showFormErrors(renderedForm, error.fields)) report(error, true);
      else renderedForm.querySelector("[data-checkout-status]").textContent = "";
    } finally { busy = false; }
  });

  let wasBuyerSession = isBuyer();
  account.onChange(() => {
    const nowBuyer = isBuyer();
    if (wasBuyerSession && !nowBuyer && dialog.open) dialog.close();
    wasBuyerSession = nowBuyer;
    refresh().then(() => {
      const url = new URL(location.href);
      if (isBuyer() && url.searchParams.get("openCart") === "1") {
        url.searchParams.delete("openCart");
        history.replaceState(history.state, "", url.pathname + (url.search || "") + (url.hash || ""));
        render();
        showCart(trigger);
      }
    }).catch(() => { /* Keep the last confirmed cart while the API is unreachable. */ });
  });

  refresh().catch(() => { /* Keep the last confirmed cart while the API is unreachable. */ });

  return {
    async add(product) {
      if (busy || confirming) return false;
      if (!isPurchasableRetailProduct(product)) {
        if (!product || product.price === null || product.price === undefined || product.pricingMode === "CONTACT") {
          throw new Error("Sản phẩm giá liên hệ chỉ hỗ trợ yêu cầu báo giá / đặt sỉ.");
        }
        throw new Error(Number(product.stockQuantity) <= 0 ? "Sản phẩm hiện tạm hết hàng." : "Sản phẩm hiện không thể thêm vào giỏ hàng.");
      }
      busy = true;
      try {
        if (!signedIn()) {
          items = addGuestCartItem(product);
          updateBadge(itemCount());
          if (dialog.open) render();
          return true;
        }
        const buyer = await requireBuyer();
        if (!buyer) return false;
        await refresh();
        if (buyer !== account.profile) return false;
        const quantity = items.find(item => item.product.id === product.id)?.quantity || 0;
        await updateQuantity(product.id, quantity + 1, product);
        return true;
      } finally { busy = false; }
    },
    async open(orderId) {
      if (busy || confirming) return;
      const opener = typeof orderId === "string" ? trigger : orderId?.currentTarget ?? document.activeElement;
      busy = true;
      try {
        if (!signedIn()) {
          if (typeof orderId === "string") {
            account.open();
            return;
          }
          items = readGuestCart();
          updateBadge(itemCount());
          render();
          showCart(opener);
          return;
        }
        const buyer = await requireBuyer();
        if (!buyer) return;
        await refresh();
        if (buyer !== account.profile) return;
        render();
        showCart(opener);
        if (typeof orderId === "string") await showOrders(1, orderId);
      } catch (error) { notify(error.message, "error"); }
      finally { busy = false; }
    },
  };
}
