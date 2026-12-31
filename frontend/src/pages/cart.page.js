import { confirmAction, formatPrice, icon } from "../components/ui.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { getSessionToken, request, signedIn } from "../api/http.js";
import { isSafeExternalPaymentUrl, paymentMethodLabel } from "../data/payment-labels.js";
import { decimalFromCents } from "../data/quote-pricing.js";
import { bindFormErrors, clearFormErrors, showFormErrors } from "../components/form-errors.js";
import { normalizeVietnamesePhone, recipientPhoneError, shippingAddressMin, validRecipientPhone } from "../data/input-values.js";
import { paymentResultPath, signInPath, sitePaths } from "../site-paths.js";
import { renderBankTransferBox } from "../components/bank-transfer-box.js";
import { createEmptyState, createSkeleton } from "../components/ui-states.js";
import { enhanceDialog } from "../components/dialog-ux.js";
import { available, cartChangeMessage, renderCartGroups, selectable } from "./cart/items.js";
import { mountRecipients } from "./cart/recipients.js";
import { renderOrderHistory } from "./cart/orders.js";
import {
  addGuestCartItem,
  isPurchasableRetailProduct,
  buyableLimit,
  limitMessage,
  NO_JOURNAL_LABEL,
  isTransientGuestCartMergeError,
  readGuestCart,
  setGuestCartItemQuantity,
  writeGuestCart,
} from "../data/guest-cart.js";

const browseProducts = { label: "Khám phá sản phẩm đang bán", href: sitePaths.catalog + "?mua=1", primary: true };
function syncPayment(form, { selectedCount = 0, totalCount = 0, enabled = {} } = {}) {
  // Applied here, not in the template: a redraw reuses the existing form.
  for (const value of ["BANK_TRANSFER", "VNPAY"]) {
    const input = form.querySelector(`input[value="${value}"]`);
    if (!input) continue;
    input.disabled = input.closest("label").hidden = !enabled[value];
    if (input.disabled && input.checked) form.querySelector('input[value="COD"]').checked = true;
  }
  const method = form.elements.namedItem("paymentMethod")?.value || "COD";
  const transferNote = form.querySelector(".checkout-payment-note");
  if (transferNote) transferNote.hidden = method !== "BANK_TRANSFER";
  const vnpayNote = form.querySelector(".checkout-vnpay-note");
  if (vnpayNote) vnpayNote.hidden = method !== "VNPAY";
  const submit = form.querySelector(".cart-checkout");
  if (!submit) return;
  if (selectedCount <= 0) {
    submit.textContent = "Chọn sản phẩm để thanh toán";
  } else if (totalCount > 0 && selectedCount < totalCount) {
    submit.textContent = `Thanh toán ${selectedCount}/${totalCount} món đã chọn · ${paymentMethodLabel(method)}`;
  } else if (totalCount > 1) {
    submit.textContent = `Thanh toán toàn bộ (${totalCount} món) · ${paymentMethodLabel(method)}`;
  } else {
    submit.textContent = "Đặt hàng · " + paymentMethodLabel(method);
  }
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
  let selectedIds = new Set();
  let selectionInitialized = false;
  let lastPurchasableIds = [];
  let lastSelectedCount = 0;
  let lastTotalCount = 0;
  let merge = null;
  let ordersController = null;
  let ordersExpanded = false;
  const enabledPayments = { BANK_TRANSFER: false, VNPAY: false };
  let lastCheckoutResult = null;

  async function loadPaymentCapabilities() {
    try {
      const res = await request("/payments/capabilities");
      enabledPayments.BANK_TRANSFER = res?.data?.bankTransfer?.enabled === true;
      enabledPayments.VNPAY = res?.data?.vnpay?.enabled === true;
    } catch {
      // Keep previous capability state while offline or unavailable.
    }
  }

  const paymentState = () => ({ selectedCount: lastSelectedCount, totalCount: lastTotalCount, enabled: enabledPayments });

  function syncOrdersToggle() {
    const toggle = dialog.querySelector("[data-orders-toggle]");
    const panel = dialog.querySelector(".cart-orders");
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(ordersExpanded));
      toggle.textContent = ordersExpanded ? "Ẩn đơn hàng" : "Xem đơn hàng";
    }
    if (panel) panel.hidden = !ordersExpanded;
  }

  function setOrdersExpanded(expanded) {
    ordersExpanded = Boolean(expanded);
    syncOrdersToggle();
  }

  function isBuyer() {
    return signedIn() && account.profile?.role === "BUYER";
  }

  let checkout;
  const currentBuyerId = () => isBuyer() ? account.profile.id : null;

  function clearCheckout() {
    checkout?.destroy();
    checkout = undefined;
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
    const session = getSessionToken();
    const buyer = currentBuyerId();
    const current = () => buyer === currentBuyerId() && session === getSessionToken();
    if (merge?.session === session && merge.buyer === buyer) return merge.promise;
    const pending = readGuestCart();
    if (!pending.length) return;

    const task = { session, buyer };
    merge = task;
    task.promise = (async () => {
      let serverItems = [];
      try {
        const res = await request("/retail/cart", { auth: true });
        serverItems = Array.isArray(res.data) ? res.data : [];
      } catch {
        return;
      }

      const remaining = new Map(pending.map(item => [item.product.id, item]));
      const adjusted = [];
      const persist = () => writeGuestCart([...remaining.values()]);
      for (const guestItem of pending) {
        if (!current()) return;
        const { product } = guestItem;
        const existing = serverItems.find(entry => entry.product.id === product.id);
        const quantity = existing?.quantity ?? 0;
        // Retry the same absolute quantity after a lost response, never add it twice.
        const desired = guestItem.mergeTarget?.buyer === buyer
          ? guestItem.mergeTarget.quantity : quantity + guestItem.quantity;
        const put = async target => {
          if (!current() || target <= quantity) return false;
          guestItem.mergeTarget = { buyer, quantity: target };
          persist();
          await request(`/retail/cart/${encodeURIComponent(product.id)}`, {
            method: "PUT", body: { quantity: target }, auth: true,
          });
          return true;
        };
        let target = Math.min(desired, buyableLimit(existing?.product ?? product));
        let merged = desired <= quantity;
        try {
          if (!merged) merged = await put(target);
        } catch (error) {
          if (!current()) return;
          if (!isTransientGuestCartMergeError(error) && product.slug) {
            try {
              const { data } = await request("/products/by-slug/" + encodeURIComponent(product.slug));
              if (data?.id === product.id && isPurchasableRetailProduct(data)) {
                target = Math.min(desired, buyableLimit(data));
                merged = await put(target);
              }
            } catch { /* Keep this item for a later retry. */ }
          }
        }
        if (!current()) return;
        if (merged) {
          remaining.delete(product.id);
          if (target < desired) adjusted.push(`${product.name} còn ${target}`);
          persist();
        }
      }
      if (!current()) return;
      const details = [];
      if (adjusted.length) details.push("Đã điều chỉnh theo số lượng còn mua được: " + adjusted.join(", ") + ".");
      if (remaining.size) details.push("Chưa thể nhập vào giỏ tài khoản, đã giữ lại trong giỏ khách: "
        + [...remaining.values()].map(item => item.product.name).join(", ") + ".");
      if (details.length) notify(details.join(" "), "warning");
      else notify("Đã giữ nguyên giỏ hàng của bạn sau khi đăng nhập.", "success");
    })().finally(() => {
      if (merge === task) merge = null;
    });

    return task.promise;
  }

  function reconcileMerge(buyer, changed = new Set(), serverItems = []) {
    const pending = readGuestCart();
    const remaining = pending.filter(({ product, mergeTarget }) =>
      mergeTarget?.buyer !== buyer || (!changed.has(product.id) &&
        !serverItems.some(item => item.product.id === product.id && item.quantity >= mergeTarget.quantity)));
    if (remaining.length !== pending.length) writeGuestCart(remaining);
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
    if (version !== revision || !isBuyer()) return;
    const { data } = await request("/retail/cart", { auth: true });
    if (version !== revision) return;
    items = data;
    reconcileMerge(currentBuyerId(), new Set(), items);
    updateBadge(itemCount());
  }

  function itemCount() {
    return items.reduce((count, item) => count + item.quantity, 0);
  }

  function syncSelectionWithItems() {
    const validIds = items.filter(selectable).map(({ product }) => product.id);
    const validSet = new Set(validIds);
    if (!selectionInitialized) {
      selectedIds = new Set(validIds);
      selectionInitialized = true;
      return validIds;
    }
    for (const id of [...selectedIds]) {
      if (!validSet.has(id)) selectedIds.delete(id);
    }
    return validIds;
  }

  function render() {
    // Preserve even intentionally cleared fields and edits made during a cart request.
    if (!items.length || checkout?.buyerId !== currentBuyerId()) clearCheckout();
    ordersExpanded = false;
    const purchasableNow = syncSelectionWithItems();
    lastPurchasableIds = purchasableNow;
    confirmedItems = items.filter(({ product }) => product.price != null)
      .map(({ product, quantity }) => ({ productId: product.id, saleUnit: product.saleUnit, unitPrice: String(product.price), quantity }));
    dialog.innerHTML = `
      <div class="cart-header"><h2 id="cart-title">Giỏ hàng <small>(${itemCount()})</small></h2>
        <button type="button" class="icon-button" data-action="close" aria-label="Đóng giỏ hàng">${icon("close")}</button>
      </div>
      <p class="cart-footnote" role="status" tabindex="-1"></p>
      <div class="cart-workshops"></div>
      <div class="cart-total" hidden><span>Tổng cộng</span><strong></strong></div>
      <form class="account-form checkout-form" hidden>
        <div class="checkout-contact">
          <div><label>Tên người nhận<input name="recipientName" autocomplete="name" maxlength="120" required></label></div>
          <div><label>Số điện thoại<input name="recipientPhone" type="tel" autocomplete="tel" inputmode="tel" required></label></div>
        </div>
        <label>Địa chỉ giao hàng<textarea name="shippingAddress" autocomplete="street-address" minlength="${shippingAddressMin}" maxlength="2000" required></textarea></label>
        <label>Ghi chú giao hàng<textarea name="shippingNote" maxlength="2000"></textarea></label>
        <fieldset class="checkout-payment">
          <legend>Phương thức thanh toán</legend>
          <label><input type="radio" name="paymentMethod" value="COD" checked> ${paymentMethodLabel("COD")}</label>
          <label><input type="radio" name="paymentMethod" value="BANK_TRANSFER"> Chuyển khoản ngân hàng (quét mã QR, giao hàng sau khi xác nhận tiền)</label>
          <label><input type="radio" name="paymentMethod" value="VNPAY"> ${paymentMethodLabel("VNPAY")}</label>
          <p class="checkout-payment-note" hidden>Sau khi đặt đơn, bạn quét mã VietQR để chuyển khoản theo đúng mã đơn. Xưởng sẽ bắt đầu giao hàng sau khi thanh toán được xác nhận và chức năng chuyển khoản sẽ tự động đóng khi bước vào giao hàng.</p>
          <p class="checkout-vnpay-note" hidden>Sau khi tạo đơn, bạn sẽ được chuyển tới cổng VNPay để thanh toán và giữ kho trong thời gian quy định.</p>
        </fieldset>
        <button class="button button-primary cart-checkout" type="submit">Đặt hàng · ${paymentMethodLabel("COD")}</button>
        <p class="trade-feedback" data-checkout-status role="status" tabindex="-1"></p>
      </form>
      <div class="cart-orders-nav">
        <button class="text-button" type="button" data-action="orders" data-orders-toggle aria-expanded="false" aria-controls="cart-orders-panel" hidden>Xem đơn hàng</button>
        <a class="text-link cart-full-history-link" href="${sitePaths.myOrders}">Đơn hàng đã đặt</a>
      </div>
      <p class="cart-footnote" data-orders-status role="status"></p>
      <div class="cart-orders" id="cart-orders-panel" hidden></div>`;
    const list = dialog.querySelector(".cart-workshops");
    const orders = dialog.querySelector('[data-action="orders"]');
    const fullHistory = dialog.querySelector(".cart-full-history-link");
    if (orders) orders.hidden = true;
    if (fullHistory) fullHistory.hidden = !isBuyer();
    if (lastCheckoutResult && !items.length) {
      const resultPanel = document.createElement("div");
      resultPanel.className = "checkout-bank-confirmation";
      const heading = document.createElement("h3");
      heading.tabIndex = -1;
      heading.textContent = `Đã tạo đơn ${lastCheckoutResult.orderCode}`;
      const lead = document.createElement("p");
      lead.className = "checkout-bank-lead";
      lead.textContent = "Vui lòng quét mã QR hoặc chuyển khoản theo thông tin dưới đây để xưởng xác nhận đơn hàng.";
      const actions = document.createElement("div");
      actions.className = "checkout-bank-actions";
      const myOrdersLink = document.createElement("a");
      myOrdersLink.className = "button button-primary";
      myOrdersLink.setAttribute("href", sitePaths.myOrders);
      myOrdersLink.textContent = "Xem đơn hàng của tôi";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "button button-outline";
      closeBtn.dataset.action = "close";
      closeBtn.textContent = "Tiếp tục xem sản phẩm";
      actions.append(myOrdersLink, closeBtn);
      resultPanel.append(heading, lead, renderBankTransferBox(lastCheckoutResult, { notify }), actions);
      list.append(resultPanel);
      return;
    }
    if (!items.length) {
      const emptyActions = [{ ...browseProducts, className: "cart-empty-cta" }];
      if (isBuyer() && sitePaths.wholesale) {
        emptyActions.push({ label: "Đặt hàng sỉ", href: sitePaths.wholesale });
      }
      list.append(createEmptyState({
        compact: true,
        title: isBuyer() ? "Giỏ hàng mua lẻ đang trống" : "Giỏ hàng đang trống",
        description: isBuyer()
          ? "Chọn mẫu lụa đang mở bán hoặc gửi yêu cầu đặt dệt theo mẫu riêng."
          : "Chọn các mẫu lụa thủ công đang mở bán từ các xưởng Nha Xá.",
        actions: emptyActions,
      }));
      return;
    }
    if (lastCheckoutResult) {
      const banner = document.createElement("div");
      banner.className = "checkout-bank-confirmation cart-partial-confirmation";
      const heading = document.createElement("h3");
      heading.tabIndex = -1;
      heading.textContent = `Đã tạo đơn ${lastCheckoutResult.orderCode}`;
      const lead = document.createElement("p");
      lead.className = "checkout-bank-lead";
      lead.textContent = "Quét mã QR để thanh toán đơn vừa tạo. Các món chưa chọn vẫn đang được giữ trong giỏ hàng bên dưới.";
      const dismiss = document.createElement("button");
      dismiss.type = "button";
      dismiss.className = "button button-outline";
      dismiss.dataset.action = "dismiss-confirmation";
      dismiss.textContent = "Thanh toán tiếp các món còn lại";
      banner.append(heading, lead, renderBankTransferBox(lastCheckoutResult, { notify }), dismiss);
      list.before(banner);
    }
    const stats = renderCartGroups(list, items, { selectedIds });
    const {
      selectedTotal,
      selectedHasPriced,
      selectedWorkshopCount,
      purchasableIds,
      selectedCount,
      blocked,
      selectedBlocked,
      removable,
    } = stats;
    lastPurchasableIds = purchasableIds;
    lastSelectedCount = selectedCount;
    lastTotalCount = purchasableIds.length;

    if (purchasableIds.length > 0) {
      const allSelected = selectedCount === purchasableIds.length;
      const modeBar = document.createElement("div");
      modeBar.className = "cart-mode-bar";

      const modeTabs = document.createElement("div");
      modeTabs.className = "cart-mode-tabs";
      modeTabs.setAttribute("role", "group");
      modeTabs.setAttribute("aria-label", "Chế độ thanh toán giỏ hàng");

      const payAllBtn = document.createElement("button");
      payAllBtn.type = "button";
      payAllBtn.className = allSelected ? "button button-outline is-active" : "button button-outline";
      payAllBtn.dataset.action = "select-all";
      payAllBtn.setAttribute("aria-pressed", String(allSelected));
      payAllBtn.textContent = `Thanh toán toàn bộ (${purchasableIds.length})`;

      const payPartialBtn = document.createElement("button");
      payPartialBtn.type = "button";
      payPartialBtn.className = !allSelected ? "button button-outline is-active" : "button button-outline";
      payPartialBtn.dataset.action = "select-partial";
      payPartialBtn.setAttribute("aria-pressed", String(!allSelected));
      payPartialBtn.textContent = "Thanh toán từng món";

      modeTabs.append(payAllBtn, payPartialBtn);

      const selectAllLabel = document.createElement("label");
      selectAllLabel.className = "cart-select-all";
      const masterCheck = document.createElement("input");
      masterCheck.type = "checkbox";
      masterCheck.dataset.action = "toggle-all";
      masterCheck.checked = allSelected;
      const selectText = document.createElement("span");
      selectText.textContent = `Chọn tất cả (${selectedCount}/${purchasableIds.length} món)`;
      selectAllLabel.append(masterCheck, selectText);

      modeBar.append(modeTabs, selectAllLabel);
      if (!allSelected && purchasableIds.length > 1) {
        const hint = document.createElement("p");
        hint.className = "cart-mode-hint";
        hint.textContent = "Tích chọn các món bạn muốn thanh toán trước — các món chưa chọn vẫn được giữ lại trong giỏ.";
        modeBar.append(hint);
      }
      list.before(modeBar);
    }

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
    const totalLabel = total.querySelector("span");
    if (totalLabel) {
      totalLabel.textContent = selectedCount === purchasableIds.length && purchasableIds.length > 0
        ? `Tổng cộng toàn giỏ (${selectedCount} món)`
        : `Tổng cộng (${selectedCount}/${purchasableIds.length} món đã chọn)`;
    }
    total.querySelector("strong").textContent = selectedCount === 0
      ? "0 ₫"
      : (selectedHasPriced ? formatPrice(decimalFromCents(selectedTotal)) : "Liên hệ");
    if (selectedWorkshopCount > 1) {
      const note = document.createElement("p");
      note.className = "cart-footnote cart-workshop-note";
      note.textContent = `Đơn gồm ${selectedWorkshopCount} xưởng — mỗi xưởng sẽ xác nhận và giao phần hàng riêng.`;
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
    if (checkout) {
      checkout.restore(form);
    } else {
      form.hidden = false;
      bindFormErrors(form);
      checkout = mountRecipients(dialog, form, account.profile, currentBuyerId);
      form.addEventListener("change", event => {
        if (event.target.name === "paymentMethod") {
          syncPayment(form, paymentState());
        }
      });
    }
    syncPayment(checkout.form, paymentState());
    checkout.form.querySelector('[type="submit"]').disabled = selectedCount === 0 || selectedBlocked.length > 0;
  }

  async function updateQuantity(id, quantity, product) {
    if (!signedIn()) {
      items = setGuestCartItemQuantity(id, quantity);
      updateBadge(itemCount());
      return;
    }
    const buyer = account.profile;
    await request("/retail/cart/" + encodeURIComponent(id), { method: "PUT", body: { quantity }, auth: true });
    if (buyer !== account.profile) return;
    reconcileMerge(buyer.id, new Set([id]));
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
    reconcileMerge(buyer.id, removed);
    items = items.filter(({ product }) => !removed.has(product.id));
    updateBadge(itemCount());
    return results.find(result => result.status === "rejected")?.reason;
  }

  function report(error, checkout = false) {
    const message = checkout && dialog.querySelector(".checkout-form:not([hidden]) [data-checkout-status]");
    const status = message || dialog.querySelector(".cart-footnote[role=status]");
    if (status) {
      status.textContent = error.message;
      if (checkout) status.focus();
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
    const toggle = dialog.querySelector("[data-orders-toggle]");
    if (toggle) toggle.hidden = false;
    const target = dialog.querySelector(".cart-orders");
    const status = dialog.querySelector("[data-orders-status]");
    const profile = account.profile;
    setOrdersExpanded(true);
    ordersController?.abort();
    const controller = ordersController = new AbortController();
    const skeleton = createSkeleton("card-list", { count: id ? 1 : 2, compact: true });
    status.textContent = id ? "Đang tải chi tiết đơn hàng…" : "Đang tải lịch sử đơn hàng…";
    target.replaceChildren(skeleton);
    let result;
    let wholesaleRes = null;
    try {
      const retailReq = request(id ? `/retail/orders/${encodeURIComponent(id)}` : `/retail/orders?limit=24&page=${page}`, {
        auth: true,
        signal: controller.signal,
      });
      if (!id && page === 1) {
        const wholesaleReq = request("/wholesale/quotes?limit=10", {
          auth: true,
          signal: controller.signal,
        }).catch(() => ({ data: [], pagination: { total: 0 } }));
        [result, wholesaleRes] = await Promise.all([retailReq, wholesaleReq]);
      } else {
        result = await retailReq;
      }
    } catch (error) {
      if (controller.signal.aborted || ordersController !== controller || !target.isConnected || !dialog.open || account.profile !== profile) return;
      status.textContent = error.message;
      return;
    } finally {
      if (ordersController === controller) ordersController = null;
      skeleton.remove();
    }
    if (controller.signal.aborted || !target.isConnected || !dialog.open || account.profile !== profile) return;
    status.textContent = "";
    const { data, pagination } = result;
    const rows = id ? [data] : data;
    const wholesaleRows = Array.isArray(wholesaleRes?.data) ? wholesaleRes.data : [];
    const wholesaleTotal = Number(wholesaleRes?.pagination?.total ?? wholesaleRows.length);
    renderOrderHistory(target, { rows, page, id, pagination, browseProducts, wholesaleRows, wholesaleTotal });
  }

  dialog.addEventListener("click", async event => {
    const control = event.target.closest("[data-action]");
    if (!control) return;
    const action = control.dataset.action;
    if (action === "close") {
      dialog.close();
      return;
    }
    if (action === "toggle-item" || action === "toggle-all") return;
    if (busy || confirming || control.disabled) return;
    if (action === "dismiss-confirmation") {
      lastCheckoutResult = null;
      render();
      return;
    }
    if (action === "select-all") {
      selectedIds = new Set(lastPurchasableIds);
      render();
      return;
    }
    if (action === "select-partial") {
      if (lastPurchasableIds.length > 1 && selectedIds.size === lastPurchasableIds.length) {
        selectedIds = new Set([lastPurchasableIds[0]]);
      } else if (!selectedIds.size && lastPurchasableIds.length) {
        selectedIds = new Set([lastPurchasableIds[0]]);
      }
      render();
      return;
    }
    if (action === "pay-single") {
      const id = control.dataset.product || control.closest("[data-product]")?.dataset.product;
      if (!id) return;
      selectedIds = new Set([id]);
      render();
      const submitBtn = dialog.querySelector(".checkout-form .cart-checkout");
      if (submitBtn) {
        submitBtn.scrollIntoView({ block: "nearest", behavior: "smooth" });
        submitBtn.focus({ preventScroll: true });
      }
      return;
    }
    if (action === "orders" && control.hasAttribute("data-orders-toggle") && ordersExpanded && !control.dataset.detail) {
      ordersController?.abort();
      ordersController = null;
      const status = dialog.querySelector("[data-orders-status]");
      if (status) status.textContent = "";
      dialog.querySelector(".cart-orders")?.replaceChildren();
      setOrdersExpanded(false);
      return;
    }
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
    try {
      const pendingLabel = action === "cancel-order" ? "Đang hủy đơn…"
        : action === "remove-unavailable" ? "Đang dọn giỏ…" : action === "remove" ? "Đang xóa…" : null;
      await cartWrite.run(control, async () => {
        if (!cartMutation) {
          if (action === "cancel-order") {
            await request(`/retail/orders/${encodeURIComponent(control.dataset.order)}/status`, { method: "PATCH", auth: true, body: { status: "CANCELLED" } });
            if (buyer !== account.profile || !dialog.open) return;
            checkout?.reset();
            notify("Đã hủy đơn hàng.", "success");
          }
          await showOrders(Number(control.dataset.page || 1), control.dataset.detail);
          return;
        }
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
        render();
        if (partialFailure) report(partialFailure);
      }, { pendingLabel });
    } catch (error) {
      if (cartMutation && isBuyer() && error.status === 409 && dialog.open && buyer === account.profile) {
        try {
          await refresh();
          if (!dialog.open || buyer !== account.profile) return;
          render();
        } catch {
          // Keep the current cart view and still show the conflict message.
        }
      }
      if (dialog.open) report(error);
    } finally {
      busy = false;
      if (dialog.open && action === "orders") syncOrdersToggle();
    }
  });

  dialog.addEventListener("change", event => {
    const target = event.target;
    if (!target || busy || confirming) return;
    if (target.dataset?.action === "toggle-item") {
      const id = target.dataset.product;
      if (!id) return;
      if (target.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      render();
      return;
    }
    if (target.dataset?.action === "toggle-all") {
      selectedIds = target.checked ? new Set(lastPurchasableIds) : new Set();
      render();
    }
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
    values.recipientPhone = normalizeVietnamesePhone(values.recipientPhone);
    if (!validRecipientPhone(values.recipientPhone)) fields.push({ name: "recipientPhone", message: recipientPhoneError });
    if (values.shippingAddress.length < shippingAddressMin) {
      fields.push({ name: "shippingAddress", message: `Nhập địa chỉ giao hàng có ít nhất ${shippingAddressMin} ký tự.` });
    }
    if (fields.length) {
      showFormErrors(form, fields);
      return;
    }
    const selectedConfirmed = items
      .filter(({ product }) => selectedIds.has(product.id) && product.price != null)
      .map(({ product, quantity }) => ({ productId: product.id, saleUnit: product.saleUnit, unitPrice: String(product.price), quantity }));
    if (!selectedConfirmed.length) {
      report({ message: "Hãy chọn ít nhất một sản phẩm để thanh toán." }, true);
      return;
    }
    const isPartial = selectedConfirmed.length < items.length;
    const buyer = account.profile;
    busy = true;
    try {
      const { data } = await cartWrite.run(button, () => request("/retail/checkout", {
        method: "POST",
        auth: true,
        body: {
          ...values,
          shippingNote: values.shippingNote || null,
          confirmedItems: selectedConfirmed,
          ...(isPartial ? { partialSelection: true } : {}),
        },
      }), { inert: form, statusEl: feedback, pendingLabel: "Đang tạo đơn…" });
      if (buyer !== account.profile) return;
      const purchasedIds = new Set(selectedConfirmed.map(item => item.productId));
      reconcileMerge(buyer.id, purchasedIds);
      items = items.filter(({ product }) => !purchasedIds.has(product.id));
      for (const id of purchasedIds) selectedIds.delete(id);
      if (items.length && !selectedIds.size) {
        selectedIds = new Set(items.filter(selectable).map(({ product }) => product.id));
      }
      updateBadge(itemCount());
      clearCheckout();
      if (data.paymentMethod === "VNPAY") {
        if (isSafeExternalPaymentUrl(data.paymentUrl)) {
          window.location.assign(data.paymentUrl);
          return;
        }
        dialog.close();
        window.location.assign(paymentResultPath(data.id));
        return;
      }
      if (data.paymentMethod === "BANK_TRANSFER" && data.paymentInstructions) {
        lastCheckoutResult = data;
        render();
        dialog.querySelector(".checkout-bank-confirmation h3")?.focus({ preventScroll: true });
        notify("Đã tạo đơn " + data.orderCode + ". Vui lòng quét mã QR để chuyển khoản.", "success");
        return;
      }
      if (items.length > 0) {
        render();
        notify(`Đã tạo đơn ${data.orderCode}. Còn ${itemCount()} sản phẩm trong giỏ hàng.`, "success");
        return;
      }
      dialog.close();
      const transfer = data.paymentMethod === "BANK_TRANSFER";
      notify("Đã tạo đơn " + data.orderCode + "." + (transfer ? " Ghi mã đơn trong nội dung chuyển khoản." : ""), "success");
    } catch (error) {
      if (!dialog.open || buyer !== account.profile) return;
      if (error.status === 409 || error.code === "CART_CHANGED") {
        const before = items;
        try {
          await refresh();
          if (!dialog.open || buyer !== account.profile) return;
          render();
          if (error.code === "CART_CHANGED") {
            report({ message: cartChangeMessage(before, items, error.message) }, true);
            return;
          }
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

  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    clearCheckout();
    lastCheckoutResult = null;
    ordersExpanded = false;
    dialog.replaceChildren();
    ordersController?.abort();
    ordersController = null;
  });

  let buyerId = currentBuyerId();
  account.onChange(() => {
    const nextId = currentBuyerId();
    if (buyerId !== nextId) {
      clearCheckout();
      lastCheckoutResult = null;
      ordersExpanded = false;
      items = [];
      confirmedItems = [];
      selectedIds = new Set();
      selectionInitialized = false;
      updateBadge(0);
      ordersController?.abort();
      ordersController = null;
      if (dialog.open) dialog.close();
      dialog.replaceChildren();
      buyerId = nextId;
    }
    const owner = account.profile;
    refresh().then(async () => {
      if (owner !== account.profile) return;
      const url = new URL(location.href);
      if (isBuyer() && url.searchParams.get("openCart") === "1") {
        // Returning from sign-in renders the form without going through open().
        await loadPaymentCapabilities();
        if (owner !== account.profile) return;
        url.searchParams.delete("openCart");
        history.replaceState(history.state, "", url.pathname + (url.search || "") + (url.hash || ""));
        render();
        showCart(trigger);
      }
    }).catch(() => { /* Keep the last confirmed cart while the API is unreachable. */ });
  });

  refresh().catch(() => { /* Keep the last confirmed cart while the API is unreachable. */ });

  return {
    async add(product, quantity = 1) {
      if (busy || confirming) return false;
      if (!isPurchasableRetailProduct(product)) {
        if (!product || product.price === null || product.price === undefined || product.pricingMode === "CONTACT") {
          throw new Error("Sản phẩm giá liên hệ chỉ hỗ trợ yêu cầu báo giá / đặt sỉ.");
        }
        throw new Error(Number(product.stockQuantity) <= 0 ? "Sản phẩm hiện tạm hết hàng."
          : buyableLimit(product) <= 0 ? NO_JOURNAL_LABEL + "." : "Sản phẩm hiện không thể thêm vào giỏ hàng.");
      }
      const parsedQuantity = Number(quantity);
      const amount = Number.isFinite(parsedQuantity) ? Math.max(1, Math.floor(parsedQuantity)) : 1;
      lastCheckoutResult = null;
      busy = true;
      try {
        if (!signedIn()) {
          items = addGuestCartItem(product, undefined, amount);
          updateBadge(itemCount());
          if (dialog.open) render();
          return true;
        }
        const buyer = await requireBuyer();
        if (!buyer) return false;
        await refresh();
        if (buyer !== account.profile) return false;
        const existing = items.find(item => item.product.id === product.id);
        const currentQuantity = existing?.quantity || 0;
        const current = existing?.product ?? product;
        const nextQuantity = currentQuantity + amount;
        if (nextQuantity > buyableLimit(current)) {
          throw new Error(limitMessage(current));
        }
        await updateQuantity(product.id, nextQuantity, product);
        selectedIds.add(product.id);
        return true;
      } finally { busy = false; }
    },
    async open(orderId, { showHistory = false } = {}) {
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
        await Promise.all([refresh(), loadPaymentCapabilities()]);
        if (buyer !== account.profile) return;
        render();
        showCart(opener);
        if (typeof orderId === "string" || showHistory) {
          await showOrders(1, typeof orderId === "string" ? orderId : undefined);
          if (showHistory && dialog.open && buyer === account.profile) {
            const heading = dialog.querySelector(".cart-orders h3") ?? dialog.querySelector("[data-orders-status]");
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
            heading.scrollIntoView({ block: "start" });
          }
        }
      } catch (error) { notify(error.message, "error"); }
      finally { busy = false; }
    },
  };
}
