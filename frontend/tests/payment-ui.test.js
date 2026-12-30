import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderBankTransferBox } from "../src/components/bank-transfer-box.js";
import {
  isSafeExternalPaymentUrl,
  isSafeQrDataUrl,
  paymentAttemptStateLabel,
  paymentAttemptStates,
  reconciliationStateLabel,
  reconciliationStates,
  retailPaymentMethods,
} from "../src/data/payment-labels.js";
import { renderOrderCard as renderBuyerOrderCard } from "../src/pages/cart/orders.js";
import { renderPaymentResultCard } from "../src/pages/payment-result.page.js";
import { renderOrderCard as renderRetailOrderCard } from "../src/pages/retail/order-card.js";
import { paymentResultPath, sitePaths } from "../src/site-paths.js";

class FakeElement {
  children = [];
  dataset = {};
  className = "";
  hidden = false;
  disabled = false;
  value = "";
  type = "";
  required = false;
  #text = "";
  attributes = new Map();
  listeners = new Map();

  constructor(tag) {
    this.tagName = tag.toUpperCase();
  }

  get textContent() {
    return this.#text + this.children.map(child => (typeof child === "string" ? child : child.textContent)).join("");
  }

  set textContent(value) {
    this.#text = String(value ?? "");
    this.children = [];
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.#text = "";
    this.children = [...nodes];
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }

  findAll(predicate, results = []) {
    if (predicate(this)) results.push(this);
    for (const child of this.children) {
      if (child instanceof FakeElement) child.findAll(predicate, results);
    }
    return results;
  }
}

function setupDom(t) {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: tag => new FakeElement(tag),
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
}

function readSource(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8");
}

test("sitePaths registers /thanh-toan and paymentResultPath encodes order id", () => {
  assert.equal(sitePaths.paymentResult, "/thanh-toan");
  assert.equal(paymentResultPath(), "/thanh-toan");
  assert.equal(paymentResultPath("ord-123"), "/thanh-toan?don=ord-123");
  assert.equal(paymentResultPath("ord 1&2"), "/thanh-toan?don=ord+1%262");
});

test("payment-labels preserves retailPaymentMethods and adds Vietnamese attempt & reconciliation labels", () => {
  assert.deepEqual(retailPaymentMethods, ["COD", "BANK_TRANSFER"]);
  assert.deepEqual(
    Object.keys(paymentAttemptStates).sort(),
    ["EXPIRED", "FAILED", "PAID", "PARTIALLY_REFUNDED", "PENDING", "REFUNDED"],
  );
  assert.deepEqual(
    Object.keys(reconciliationStates).sort(),
    ["EXACT", "OVERPAID", "UNDERPAID"],
  );
  assert.equal(paymentAttemptStateLabel("PENDING"), "Đang chờ thanh toán");
  assert.equal(paymentAttemptStateLabel("PAID"), "Đã thanh toán");
  assert.equal(paymentAttemptStateLabel("FAILED"), "Thanh toán thất bại");
  assert.equal(paymentAttemptStateLabel("EXPIRED"), "Hết hạn giữ kho");
  assert.equal(paymentAttemptStateLabel("REFUNDED"), "Đã hoàn tiền");
  assert.equal(paymentAttemptStateLabel("PARTIALLY_REFUNDED"), "Hoàn tiền một phần");
  assert.equal(reconciliationStateLabel("EXACT"), "Khớp đủ số tiền");
  assert.equal(reconciliationStateLabel("UNDERPAID"), "Chuyển thiếu tiền");
  assert.equal(reconciliationStateLabel("OVERPAID"), "Chuyển thừa tiền");
  assert.equal(paymentAttemptStateLabel("UNKNOWN"), "Chưa rõ trạng thái giao dịch");
  assert.equal(reconciliationStateLabel("UNKNOWN"), "Chưa đối chiếu chuyển khoản");
});

test("QR data URL and external VNPay URL validators reject unsafe inputs", () => {
  const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  assert.equal(isSafeQrDataUrl(validPng), true);
  assert.equal(isSafeQrDataUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isSafeQrDataUrl("data:image/png;base64,"), false);
  assert.equal(isSafeQrDataUrl("https://evil.example/qr.png"), false);
  assert.equal(isSafeQrDataUrl("javascript:alert(1)"), false);

  assert.equal(isSafeExternalPaymentUrl("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?a=1"), true);
  assert.equal(isSafeExternalPaymentUrl("http://localhost:3000/mock"), true);
  assert.equal(isSafeExternalPaymentUrl("javascript:alert(1)"), false);
  assert.equal(isSafeExternalPaymentUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isSafeExternalPaymentUrl("https://user:pass@sandbox.vnpayment.vn/"), false);
  assert.equal(isSafeExternalPaymentUrl(""), false);
});

test("renderBankTransferBox renders instructions, VietQR PNG, copy buttons, adjusted note and reconciliation badges", t => {
  setupDom(t);

  const validQr = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
  const box = renderBankTransferBox({
    orderCode: "NX-1001",
    totalAmount: "500000",
    originalTotalAmount: "800000",
    cancelledAmount: "300000",
    paymentInstructions: {
      bankName: "Vietcombank",
      accountName: "BAN QUAN LY LANG LUA NHA XA",
      accountNumber: "0123456789",
      transferContent: "NX-1001",
      payableAmount: "500000",
      qrDataUrl: validQr,
    },
    transferReconciliation: {
      status: "UNDERPAID",
      receivedAmount: "400000",
      payableAmount: "500000",
      bankRef: "FT2612240001",
      note: "Khách chuyển đợt 1",
    },
  });

  assert.match(box.textContent, /Vietcombank/);
  assert.match(box.textContent, /0123456789/);
  assert.match(box.textContent, /NX-1001/);
  assert.match(box.textContent, /500\.000/);
  assert.match(box.textContent, /điều chỉnh giảm/);
  assert.match(box.textContent, /Chuyển thiếu tiền · Thiếu 100\.000/);
  assert.match(box.textContent, /FT2612240001/);
  assert.match(box.textContent, /Khách chuyển đợt 1/);

  const imgs = box.findAll(el => el.tagName === "IMG");
  assert.equal(imgs.length, 1);
  assert.equal(imgs[0].getAttribute("src"), validQr);
  assert.equal(imgs[0].getAttribute("alt"), "Mã QR chuyển khoản VietQR");
  assert.equal(imgs[0].getAttribute("width"), "180");
  assert.equal(imgs[0].getAttribute("height"), "180");

  const copyBtns = box.findAll(el => el.className.includes("bank-transfer-copy-btn"));
  assert.equal(copyBtns.length, 2);

  const badge = box.findAll(el => el.className.includes("reconcile-badge"))[0];
  assert.match(badge.className, /is-underpaid/);

  // Unsafe QR data URL must be omitted
  const unsafeQrBox = renderBankTransferBox({
    orderCode: "NX-1002",
    totalAmount: "200000",
    paymentInstructions: {
      bankName: "BIDV",
      accountName: "BQL",
      accountNumber: "999",
      transferContent: "NX-1002",
      qrDataUrl: "data:image/svg+xml;base64,PHN2Zz4=",
    },
    transferReconciliation: {
      status: "OVERPAID",
      receivedAmount: "250000",
      payableAmount: "200000",
    },
  });
  assert.equal(unsafeQrBox.findAll(el => el.tagName === "IMG").length, 0);
  const overBadge = unsafeQrBox.findAll(el => el.className.includes("reconcile-badge"))[0];
  assert.match(overBadge.className, /is-overpaid/);
  assert.match(overBadge.textContent, /Chuyển thừa tiền · Thừa 50\.000/);

  // Missing instructions shows fallback Vietnamese note
  const missingBox = renderBankTransferBox({
    orderCode: "NX-1003",
    totalAmount: "100000",
    paymentInstructions: null,
    transferReconciliation: { status: "EXACT", receivedAmount: "100000", payableAmount: "100000" },
  });
  assert.match(missingBox.textContent, /Ban quản lý xác nhận/);

  // Backend reconciliation payload uses matchStatus + deltaAmount
  const backendPayloadBox = renderBankTransferBox({
    orderCode: "NX-1004",
    totalAmount: "890000",
    paymentInstructions: null,
    transferReconciliation: { matchStatus: "UNDERPAID", receivedAmount: 500000, expectedAmount: 890000, deltaAmount: -390000 },
  });
  const backendBadge = backendPayloadBox.findAll(el => el.className.includes("reconcile-badge"))[0];
  assert.match(backendBadge.className, /is-underpaid/);
  assert.match(backendBadge.textContent, /Chuyển thiếu tiền · Thiếu 390\.000/);
  const exactBadge = missingBox.findAll(el => el.className.includes("reconcile-badge"))[0];
  assert.match(exactBadge.className, /is-exact/);
  assert.equal(exactBadge.textContent, "Khớp đủ số tiền");

  // Shipping/Delivered orders close bank transfer instructions and hide QR + copy buttons
  for (const closedStatus of ["SHIPPING", "DELIVERED"]) {
    const closedBox = renderBankTransferBox({
      orderCode: "NX-1005",
      status: closedStatus,
      totalAmount: "500000",
      paymentInstructions: {
        bankName: "Vietcombank",
        accountName: "VCRAFT",
        accountNumber: "0123456789",
        transferContent: "VCRAFT NX-1005",
        qrDataUrl: validQr,
      },
      transferReconciliation: { matchStatus: "EXACT", receivedAmount: 500000, expectedAmount: 500000 },
    });
    assert.match(closedBox.textContent, /đã đóng/);
    assert.equal(closedBox.findAll(el => el.tagName === "IMG").length, 0);
    assert.equal(closedBox.findAll(el => el.className.includes("bank-transfer-copy-btn")).length, 0);
    assert.equal(closedBox.findAll(el => el.className.includes("reconcile-badge")).length, 1);
  }
});

test("cart/orders renderOrderCard renders BANK_TRANSFER box and VNPAY pending retry link", t => {
  setupDom(t);

  const bankCard = renderBuyerOrderCard({
    id: "ord-bt",
    orderCode: "NX-BT-1",
    status: "PENDING",
    paymentMethod: "BANK_TRANSFER",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-24T05:00:00.000Z",
    totalAmount: "300000",
    paymentInstructions: {
      bankName: "ACB",
      accountName: "BQL NHA XA",
      accountNumber: "112233",
      transferContent: "NX-BT-1",
      payableAmount: "300000",
    },
    fulfillments: [],
    items: [],
  }, { page: 1 });
  assert.equal(bankCard.findAll(el => el.className.includes("bank-transfer-box")).length, 1);

  const futureExpiry = new Date(Date.now() + 15 * 60_000).toISOString();
  const vnpayCard = renderBuyerOrderCard({
    id: "ord-vp",
    orderCode: "NX-VP-1",
    status: "PENDING",
    paymentMethod: "VNPAY",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-24T05:00:00.000Z",
    totalAmount: "450000",
    paymentAttempt: {
      status: "PENDING",
      expiresAt: futureExpiry,
    },
    fulfillments: [],
    items: [],
  }, { page: 1 });
  const statusBox = vnpayCard.findAll(el => el.className === "order-payment-status-box")[0];
  assert.ok(statusBox);
  assert.match(statusBox.textContent, /Đang chờ thanh toán/);
  assert.match(statusBox.textContent, /Hạn giữ kho:/);
  const link = statusBox.findAll(el => el.tagName === "A")[0];
  assert.equal(link.getAttribute("href"), "/thanh-toan?don=ord-vp");
  assert.equal(link.textContent, "Xem trạng thái / Thanh toán lại");
});

test("retail/order-card shows Admin reconcile form only for non-cancelled BANK_TRANSFER orders", t => {
  setupDom(t);
  let captured = null;
  const order = {
    id: "ord-rec-1",
    orderCode: "NX-REC-1",
    status: "PENDING",
    paymentMethod: "BANK_TRANSFER",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-24T05:00:00.000Z",
    totalAmount: "500000",
    paymentInstructions: { bankName: "VCB", accountName: "BQL", accountNumber: "123", transferContent: "NX-REC-1" },
    fulfillments: [],
    items: [],
  };

  const adminCard = renderRetailOrderCard(order, {
    seller: false,
    appendAction() {},
    onReconcile(arg) { captured = arg; },
  });
  assert.equal(adminCard.findAll(el => el.className.includes("bank-transfer-box")).length, 1);
  const form = adminCard.findAll(el => el.className.includes("reconcile-form"))[0];
  assert.ok(form);
  assert.match(form.textContent, /Đối chiếu chuyển khoản/);
  assert.match(form.textContent, /Ghi nhận đối chiếu/);

  // Simulate submit
  const handler = form.listeners.get("submit")[0];
  handler({ preventDefault() {} });
  assert.ok(captured);
  assert.equal(captured.payload.receivedAmount, 500000);

  // Seller view must NOT show reconcile form
  const sellerCard = renderRetailOrderCard(order, {
    seller: true,
    appendAction() {},
    onReconcile() {},
  });
  assert.equal(sellerCard.findAll(el => el.className.includes("reconcile-form")).length, 0);

  // Cancelled, shipping, and delivered orders must NOT show reconcile form
  for (const closedStatus of ["CANCELLED", "SHIPPING", "DELIVERED"]) {
    const closedCard = renderRetailOrderCard({ ...order, status: closedStatus }, {
      seller: false,
      appendAction() {},
      onReconcile() {},
    });
    assert.equal(closedCard.findAll(el => el.className.includes("reconcile-form")).length, 0);
  }

  // An order from before pay-before-ship: on the road and unpaid, so it can still be paid and reconciled
  const part = paymentStatus => ({ artisanId: "a", status: "SHIPPING", paymentStatus, artisan: { workshopName: "Xưởng A" } });
  for (const [paymentStatus, forms] of [["UNPAID", 1], ["PAID", 0]]) {
    const card = renderRetailOrderCard({ ...order, status: "SHIPPING", paymentStatus, fulfillments: [part(paymentStatus)] }, {
      seller: false,
      appendAction() {},
      onReconcile() {},
    });
    assert.equal(card.findAll(el => el.tagName === "FORM").length, forms);
    assert.equal(/đã đóng/.test(card.textContent), forms === 0);
  }
});

test("renderPaymentResultCard displays verified status, expiry, recheck, retry VNPay, and orders link", t => {
  setupDom(t);
  const futureExpiry = new Date(Date.now() + 15 * 60_000).toISOString();

  const pendingCard = renderPaymentResultCard({
    orderId: "ord-p1",
    orderCode: "NX-VP-99",
    provider: "VNPAY",
    reference: "REF-99",
    amount: "600000",
    status: "PENDING",
    expiresAt: futureExpiry,
    signatureValid: true,
  }, {
    fromReturn: true,
    canRetryVnpay: true,
    onRecheck() {},
    onRetryVnpay() {},
  });
  assert.match(pendingCard.textContent, /Đang chờ thanh toán/);
  assert.match(pendingCard.textContent, /NX-VP-99/);
  assert.match(pendingCard.textContent, /REF-99/);
  assert.match(pendingCard.textContent, /600\.000/);
  assert.match(pendingCard.textContent, /Hạn giữ kho/);
  assert.equal(pendingCard.findAll(el => el.dataset.action === "recheck-payment").length, 1);
  assert.equal(pendingCard.findAll(el => el.dataset.action === "retry-vnpay").length, 1);
  assert.ok(pendingCard.findAll(el => el.tagName === "A" && el.getAttribute("href") === "/don-hang-cua-toi").length >= 1);

  const invalidSigCard = renderPaymentResultCard({
    orderId: "ord-p2",
    orderCode: "NX-VP-100",
    status: "FAILED",
    signatureValid: false,
    expiresAt: futureExpiry,
  }, {
    fromReturn: true,
    canRetryVnpay: false,
    onRecheck() {},
  });
  assert.match(invalidSigCard.textContent, /Chữ ký giao dịch không hợp lệ/);
  assert.equal(invalidSigCard.findAll(el => el.dataset.action === "retry-vnpay").length, 0);
});

test("payment modules satisfy Strict CSP and architecture boundaries", () => {
  const paymentLabels = readSource("../src/data/payment-labels.js");
  assert.doesNotMatch(paymentLabels, /\b(document|window)\.|(?<!\w)fetch\(/);

  for (const rel of [
    "../src/components/bank-transfer-box.js",
    "../src/components/retail-progress-stepper.js",
    "../src/pages/payment-result.page.js",
    "../src/pages/cart.page.js",
    "../src/pages/cart/orders.js",
    "../src/pages/retail/order-card.js",
    "../src/pages/retail-orders.page.js",
  ]) {
    const src = readSource(rel);
    assert.doesNotMatch(src, /<form[^>]*action\s*=\s*["']https?:/i, rel);
    assert.doesNotMatch(src, /\bconsole\.(log|debug)\s*\(/, rel);
    assert.doesNotMatch(src, /\bstyle\s*=/i, rel);
  }
});

test("renderOrderCard renders Shopee-style retail progress stepper for COD, prepaid, delivered, and cancelled orders", t => {
  setupDom(t);

  const codPending = renderBuyerOrderCard({
    id: "ord-step-cod",
    orderCode: "NX-COD-1",
    status: "PENDING",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-30T02:00:00.000Z",
    totalAmount: "250000",
    fulfillments: [],
    items: [],
  }, { page: 1 });
  const codList = codPending.findAll(el => el.className === "retail-order-stepper")[0];
  assert.ok(codList);
  assert.equal(codList.dataset.stepCount, "4");
  const codSteps = codList.children;
  assert.equal(codSteps.length, 4);
  assert.equal(codSteps[0].className, "retail-step is-done");
  assert.equal(codSteps[0].textContent, "✓Đặt hàng");
  assert.equal(codSteps[1].className, "retail-step is-current");
  assert.equal(codSteps[1].getAttribute("aria-current"), "step");
  assert.match(codSteps[1].textContent, /Chờ xác nhận/);
  assert.equal(codSteps[2].className, "retail-step is-pending");
  assert.equal(codSteps[3].className, "retail-step is-pending");

  const btConfirmedUnpaid = renderBuyerOrderCard({
    id: "ord-step-bt",
    orderCode: "NX-BT-2",
    status: "CONFIRMED",
    paymentMethod: "BANK_TRANSFER",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-30T02:00:00.000Z",
    totalAmount: "300000",
    fulfillments: [],
    items: [],
  }, { page: 1 });
  const btList = btConfirmedUnpaid.findAll(el => el.className === "retail-order-stepper")[0];
  assert.ok(btList);
  assert.equal(btList.dataset.stepCount, "5");
  assert.equal(btList.children[1].className, "retail-step is-done");
  assert.match(btList.children[1].textContent, /Đã xác nhận/);
  assert.equal(btList.children[2].className, "retail-step is-current");
  assert.equal(btList.children[2].getAttribute("aria-current"), "step");
  assert.match(btList.children[2].textContent, /Chờ thanh toán/);

  const btShippingPaid = renderBuyerOrderCard({
    id: "ord-step-ship",
    orderCode: "NX-BT-3",
    status: "SHIPPING",
    paymentMethod: "BANK_TRANSFER",
    paymentStatus: "PAID",
    createdAt: "2026-12-30T02:00:00.000Z",
    totalAmount: "300000",
    fulfillments: [],
    items: [],
  }, { page: 1 });
  const shipList = btShippingPaid.findAll(el => el.className === "retail-order-stepper")[0];
  assert.equal(shipList.children[0].className, "retail-step is-done");
  assert.equal(shipList.children[1].className, "retail-step is-done");
  assert.equal(shipList.children[2].className, "retail-step is-done");
  assert.match(shipList.children[2].textContent, /Đã thanh toán/);
  assert.equal(shipList.children[3].className, "retail-step is-current");
  assert.equal(shipList.children[3].getAttribute("aria-current"), "step");
  assert.match(shipList.children[3].textContent, /Đang giao/);

  const deliveredPaid = renderBuyerOrderCard({
    id: "ord-step-done",
    orderCode: "NX-BT-4",
    status: "DELIVERED",
    paymentMethod: "BANK_TRANSFER",
    paymentStatus: "PAID",
    createdAt: "2026-12-30T02:00:00.000Z",
    totalAmount: "300000",
    fulfillments: [],
    items: [],
  }, { page: 1 });
  const doneList = deliveredPaid.findAll(el => el.className === "retail-order-stepper")[0];
  assert.equal(doneList.children.length, 5);
  assert.ok(doneList.children.every(step => step.className.includes("is-done")));
  assert.equal(doneList.children[4].getAttribute("aria-current"), "step");
  assert.match(doneList.children[4].textContent, /Giao thành công/);

  const cancelledOrder = renderBuyerOrderCard({
    id: "ord-step-cancel",
    orderCode: "NX-CN-1",
    status: "CANCELLED",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-30T02:00:00.000Z",
    totalAmount: "0",
    fulfillments: [],
    items: [],
  }, { page: 1 });
  const cancelledBox = cancelledOrder.findAll(el => el.className === "retail-order-stepper is-cancelled")[0];
  assert.ok(cancelledBox);
  assert.match(cancelledBox.textContent, /Đơn hàng đã hủy/);
});
