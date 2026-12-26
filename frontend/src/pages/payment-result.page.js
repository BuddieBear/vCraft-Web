import { request, signedIn } from "../api/http.js";
import { bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { formatPrice } from "../components/ui.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { formatDateTimeVN } from "../data/formatters.js";
import {
  isSafeExternalPaymentUrl,
  paymentAttemptStateLabel,
  paymentMethodLabel,
  paymentStateLabel,
} from "../data/payment-labels.js";
import { retailStatusLabel } from "../data/retail-status.js";
import { sitePaths } from "../site-paths.js";

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function isExpired(expiresAt) {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).valueOf();
  return Number.isFinite(ts) && ts <= Date.now();
}

function statusToneClass(status, expired) {
  if (status === "PAID") return "is-paid";
  if (status === "FAILED") return "is-failed";
  if (status === "EXPIRED" || (status === "PENDING" && expired)) return "is-expired";
  if (status === "REFUNDED" || status === "PARTIALLY_REFUNDED") return "is-refunded";
  return "is-pending";
}

function statusSummaryMessage(data, { fromReturn = false, expired = false } = {}) {
  if (fromReturn && data.signatureValid === false) {
    return "Chữ ký giao dịch không hợp lệ. Vui lòng không thực hiện lại và liên hệ Ban quản lý để kiểm tra đơn hàng.";
  }
  if (data.status === "PAID") {
    return "Thanh toán đã được xác nhận. Đơn hàng của bạn đang được xưởng chuẩn bị.";
  }
  if (data.status === "EXPIRED" || (data.status === "PENDING" && expired)) {
    return "Thời gian giữ kho đã hết hạn. Vui lòng kiểm tra lại đơn hàng hoặc đặt lại đơn mới.";
  }
  if (data.status === "FAILED") {
    return "Thanh toán chưa thành công. Bạn có thể bấm thanh toán lại qua VNPay hoặc kiểm tra đơn hàng.";
  }
  if (data.status === "REFUNDED" || data.status === "PARTIALLY_REFUNDED") {
    return "Giao dịch đã được ghi nhận hoàn tiền theo trạng thái đơn hàng.";
  }
  return "Giao dịch đang chờ hệ thống ngân hàng xác nhận. Bạn có thể kiểm tra lại sau ít giây hoặc thanh toán lại.";
}

function appendDetail(dl, label, value) {
  if (value === null || value === undefined || value === "") return;
  dl.append(makeEl("dt", "", label), makeEl("dd", "", value));
}

export function renderPaymentResultCard(data, {
  fromReturn = false,
  canRetryVnpay = false,
  onRecheck,
  onRetryVnpay,
} = {}) {
  const expired = isExpired(data.expiresAt);
  const displayStatus = data.status === "PENDING" && expired ? "EXPIRED" : data.status;
  const card = makeEl("article", `payment-result-card ${statusToneClass(data.status, expired)}`);

  const header = makeEl("header", "payment-result-header");
  const titleText = data.status === "PAID"
    ? "Thanh toán thành công"
    : data.status === "FAILED"
      ? "Thanh toán thất bại"
      : displayStatus === "EXPIRED"
        ? "Giao dịch đã hết hạn"
        : data.status === "REFUNDED" || data.status === "PARTIALLY_REFUNDED"
          ? "Trạng thái hoàn tiền"
          : "Đang chờ xác nhận thanh toán";
  const badge = makeEl("span", `payment-result-badge ${statusToneClass(data.status, expired)}`, paymentAttemptStateLabel(displayStatus));
  badge.setAttribute("role", "status");
  if (displayStatus) badge.dataset.paymentStatus = displayStatus;
  header.append(makeEl("h2", "payment-result-heading", titleText), badge);
  card.append(header);

  const summary = makeEl("p", "payment-result-message", statusSummaryMessage(data, { fromReturn, expired }));
  card.append(summary);

  if (data.message && typeof data.message === "string" && data.message !== summary.textContent) {
    card.append(makeEl("p", "payment-result-server-note", data.message));
  }

  const details = makeEl("dl", "payment-result-details");
  appendDetail(details, "Mã đơn hàng", data.orderCode);
  appendDetail(details, "Mã tham chiếu", data.reference);
  appendDetail(details, "Phương thức", paymentMethodLabel(data.provider || "VNPAY"));
  if (data.amount !== null && data.amount !== undefined) {
    appendDetail(details, "Số tiền", formatPrice(data.amount));
  }
  if (data.expiresAt) {
    appendDetail(details, "Hạn giữ kho", formatDateTimeVN(data.expiresAt));
  }
  if (data.settledAt) {
    appendDetail(details, "Thời điểm thanh toán", formatDateTimeVN(data.settledAt));
  }
  if (data.orderStatus) {
    appendDetail(details, "Trạng thái đơn hàng", retailStatusLabel(data.orderStatus));
  }
  if (data.orderPaymentStatus) {
    appendDetail(details, "Trạng thái thu tiền", paymentStateLabel(data.orderPaymentStatus));
  }
  card.append(details);

  if (Array.isArray(data.refunds) && data.refunds.length > 0) {
    const refundSection = makeEl("section", "payment-result-refunds");
    refundSection.append(makeEl("h3", "", "Lịch sử hoàn tiền"));
    const list = makeEl("ul", "");
    for (const refund of data.refunds) {
      const parts = [];
      if (refund.amount !== null && refund.amount !== undefined) parts.push(formatPrice(refund.amount));
      if (refund.status) parts.push(paymentAttemptStateLabel(refund.status));
      if (refund.reason) parts.push(refund.reason);
      if (refund.createdAt) parts.push(formatDateTimeVN(refund.createdAt));
      list.append(makeEl("li", "", parts.join(" · ")));
    }
    refundSection.append(list);
    card.append(refundSection);
  }

  const feedback = makeEl("p", "trade-feedback payment-result-feedback");
  feedback.setAttribute("role", "status");

  const actions = makeEl("div", "payment-result-actions");
  if (typeof onRecheck === "function") {
    const recheckBtn = makeEl("button", "button button-outline", "Kiểm tra lại trạng thái");
    recheckBtn.type = "button";
    recheckBtn.dataset.action = "recheck-payment";
    recheckBtn.addEventListener?.("click", () => onRecheck(recheckBtn, feedback));
    actions.append(recheckBtn);
  }

  if (canRetryVnpay && (data.status === "PENDING" || data.status === "FAILED") && !expired && data.orderId && typeof onRetryVnpay === "function") {
    const retryBtn = makeEl("button", "button button-primary", "Thanh toán lại qua VNPay");
    retryBtn.type = "button";
    retryBtn.dataset.action = "retry-vnpay";
    retryBtn.addEventListener?.("click", () => onRetryVnpay(retryBtn, feedback));
    actions.append(retryBtn);
  }

  const ordersLink = makeEl("a", "button button-outline", "Xem đơn hàng của tôi");
  ordersLink.setAttribute("href", sitePaths.myOrders);
  actions.append(ordersLink);

  card.append(actions, feedback);
  return card;
}

export function mountPaymentResult(section, account, notify) {
  const headingWrap = makeEl("div", "section-heading");
  const headingInner = makeEl("div");
  const eyebrow = makeEl("p", "eyebrow");
  eyebrow.append(makeEl("span"), "Thanh toán đơn hàng");
  const title = makeEl("h1", "page-title", "Kết quả thanh toán");
  title.id = "payment-result-title";
  headingInner.append(eyebrow, title);
  headingWrap.append(headingInner);

  const body = makeEl("div", "payment-result-body");
  section.replaceChildren(headingWrap, body);

  const requests = createLatestRequest();
  const guard = createSubmitGuard();
  let paused = false;
  let lastOrderId = "";

  const params = new URLSearchParams(location.search);
  const hasVnpayReturn = params.has("vnp_TxnRef");
  const queryOrderId = (params.get("don") || "").trim();

  async function retryVnpay(orderId, button, feedback) {
    feedback.textContent = "";
    try {
      await guard.run(button, async () => {
        const res = await request(`/payments/vnpay/url/${encodeURIComponent(orderId)}`, {
          method: "POST",
          auth: true,
        });
        const paymentUrl = res?.data?.paymentUrl;
        if (!isSafeExternalPaymentUrl(paymentUrl)) {
          throw new Error("Không nhận được đường dẫn thanh toán VNPay hợp lệ.");
        }
        window.location.assign(paymentUrl);
      }, { statusEl: feedback, pendingLabel: "Đang chuyển sang VNPay…" });
    } catch (error) {
      feedback.textContent = error.message || "Không thể khởi tạo lại thanh toán VNPay.";
      notify?.(feedback.textContent, "error");
    }
  }

  async function load({ forceOrderApi = false } = {}) {
    if (paused) return;
    const { signal, isCurrent } = requests.next();

    if (!hasVnpayReturn && !queryOrderId) {
      body.replaceChildren(createEmptyState({
        title: "Chưa có thông tin giao dịch",
        description: "Bạn có thể mở danh sách đơn hàng để kiểm tra trạng thái thanh toán của từng đơn.",
        actions: [
          { label: "Xem đơn hàng của tôi", href: sitePaths.myOrders, primary: true },
          { label: "Khám phá sản phẩm đang bán", href: sitePaths.catalog + "?mua=1" },
        ],
      }));
      return;
    }

    if (!account.profile && signedIn()) {
      try {
        await account.resolveProfile();
      } catch {
        // Still allow VNPay return verification if the return signature is present.
      }
      if (!isCurrent()) return;
    }

    if (!hasVnpayReturn && queryOrderId && !signedIn()) {
      body.replaceChildren(createErrorState({
        kind: "auth",
        title: "Đăng nhập để xem trạng thái thanh toán",
        returnTo: location.pathname + location.search,
        live: "assertive",
      }));
      return;
    }

    body.replaceChildren(createSkeleton("detail"));

    try {
      let data;
      let fromReturn = false;

      if (hasVnpayReturn && !forceOrderApi) {
        const res = await request(`/payments/vnpay/return${location.search}`, { signal });
        if (!isCurrent()) return;
        data = res?.data;
        fromReturn = true;
        if (data?.orderId) lastOrderId = data.orderId;
      } else {
        const targetId = lastOrderId || queryOrderId;
        const res = await request(`/payments/order/${encodeURIComponent(targetId)}`, { auth: true, signal });
        if (!isCurrent()) return;
        data = res?.data;
        if (data?.orderId) lastOrderId = data.orderId;
      }

      if (!data) {
        throw new Error("Không tìm thấy thông tin giao dịch thanh toán.");
      }

      const targetOrderId = data.orderId || lastOrderId || queryOrderId;
      const canRetryVnpay = signedIn() && Boolean(targetOrderId);

      body.replaceChildren(renderPaymentResultCard(data, {
        fromReturn,
        canRetryVnpay,
        onRecheck: (btn, fb) => guard.run(btn, async () => {
          fb.textContent = "Đang kiểm tra trạng thái mới nhất…";
          await load({ forceOrderApi: signedIn() && Boolean(targetOrderId) });
        }, { pendingLabel: "Đang kiểm tra…" }),
        onRetryVnpay: (btn, fb) => retryVnpay(targetOrderId, btn, fb),
      }));
    } catch (error) {
      if (!isCurrent()) return;
      body.replaceChildren(createErrorState({
        error,
        live: "assertive",
        onRetry: () => load({ forceOrderApi }),
        actions: [{ label: "Xem đơn hàng của tôi", href: sitePaths.myOrders }],
      }));
    }
  }

  account.onChange(() => {
    if (!hasVnpayReturn) load();
  });

  bindPageLifecycle(() => {
    paused = true;
    requests.abort();
  }, () => {
    paused = false;
    load();
  });

  load();
}
