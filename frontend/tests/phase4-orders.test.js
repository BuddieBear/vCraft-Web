import assert from "node:assert/strict";
import test from "node:test";
import { appendLotLinks } from "../src/components/public-lots.js";
import { renderOrderCard as renderBuyerOrderCard } from "../src/pages/cart/orders.js";
import { renderOrderCard as renderRetailOrderCard } from "../src/pages/retail/order-card.js";
import { metadata, pageInfo, robots, sitemap } from "../../backend/src/presenters/seo.js";
import { sitePaths } from "../src/site-paths.js";

class FakeElement {
  children = [];
  dataset = {};
  className = "";
  #text = "";
  attributes = new Map();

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

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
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

test("appendLotLinks includes saleUnitAtPurchase and handles missing unit safely", t => {
  setupDom(t);

  const meterRow = new FakeElement("li");
  appendLotLinks(meterRow, {
    quantity: 5,
    saleUnitAtPurchase: "METER",
    product: { slug: "lua-van-nha-xa" },
    lots: [{ batch: { batchCode: "NX-01" }, quantity: 3 }],
  });
  assert.equal(meterRow.children.length, 2);
  assert.equal(meterRow.children[0].textContent, "Lô NX-01 · 3 mét · Xem nhật ký");
  assert.equal(meterRow.children[1].textContent, "2 mét chưa có mã lô · Xem các lô của sản phẩm");

  const pieceRow = new FakeElement("li");
  appendLotLinks(pieceRow, {
    quantity: 2,
    saleUnitAtPurchase: "PIECE",
    product: { slug: "khan-lua" },
    lots: [{ batch: { batchCode: "NX-02" }, quantity: 2 }],
  });
  assert.equal(pieceRow.children.length, 1);
  assert.equal(pieceRow.children[0].textContent, "Lô NX-02 · 2 sản phẩm · Xem nhật ký");

  const legacyRow = new FakeElement("li");
  appendLotLinks(legacyRow, {
    quantity: 4,
    product: { slug: "lua-legacy" },
    lots: [{ batch: { batchCode: "NX-03" }, quantity: 1 }],
  });
  assert.equal(legacyRow.children.length, 2);
  assert.equal(legacyRow.children[0].textContent, "Lô NX-03 · 1 · Xem nhật ký");
  assert.equal(legacyRow.children[1].textContent, "3 chưa có mã lô · Xem các lô của sản phẩm");
});

test("a lot hidden after the sale stays on the order without a link", t => {
  setupDom(t);

  const row = new FakeElement("li");
  appendLotLinks(row, { quantity: 2, lots: [{ batch: { batchCode: "NX-04", isHidden: true }, quantity: 2 }] });
  assert.equal(row.children.length, 1);
  assert.equal(row.children[0].tagName, "SPAN");
  assert.equal(row.children[0].href, undefined);
  assert.equal(row.children[0].textContent, "Lô NX-04 · 2 · Nhật ký đang tạm ẩn");
});

test("cart/orders renderOrderCard shows financial breakdown on full-cancel, partial-cancel, and refunded orders", t => {
  setupDom(t);

  const fullCancel = renderBuyerOrderCard({
    id: "ord-full-cancel",
    orderCode: "ORD-001",
    status: "CANCELLED",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-01T08:00:00.000Z",
    totalAmount: "0",
    originalTotalAmount: "500000",
    cancelledAmount: "500000",
    refundedAmount: "0",
    fulfillments: [
      {
        artisanId: "a1",
        status: "CANCELLED",
        paymentStatus: "UNPAID",
        artisan: { workshopName: "Xưởng A" },
        originalAmount: "500000",
        activeAmount: "0",
        refundedAmount: "0",
      },
    ],
    items: [
      {
        artisanId: "a1",
        productId: "p1",
        quantity: 2,
        saleUnitAtPurchase: "METER",
        productNameAtPurchase: "Lụa Vân",
        subtotal: "500000",
        product: { name: "Lụa Vân", slug: "lua-van" },
        artisan: { workshopName: "Xưởng A" },
        lots: [{ batch: { batchCode: "LOT-1" }, quantity: 2 }],
      },
    ],
  }, { page: 1 });

  const fullSummary = fullCancel.findAll(el => el.className === "order-finance-summary");
  assert.equal(fullSummary.length, 1);
  assert.match(fullSummary[0].textContent, /Tổng ban đầu:.*500\.000/);
  assert.match(fullSummary[0].textContent, /Đã hủy:.*500\.000/);
  assert.match(fullSummary[0].textContent, /Còn hiệu lực:.*0/);
  assert.doesNotMatch(fullSummary[0].textContent, /Đã hoàn tiền/);
  assert.equal(fullCancel.findAll(el => el.className.includes("order-lot")).length, 0);
  assert.match(fullCancel.textContent, /Đã hủy · 500\.000.*không tính vào tổng/);

  const partialCancelRefunded = renderBuyerOrderCard({
    id: "ord-partial",
    orderCode: "ORD-002",
    status: "CONFIRMED",
    paymentMethod: "VNPAY",
    paymentStatus: "PAID",
    createdAt: "2026-12-02T08:00:00.000Z",
    totalAmount: "500000",
    originalTotalAmount: "800000",
    cancelledAmount: "300000",
    refundedAmount: "300000",
    fulfillments: [
      {
        artisanId: "a1",
        status: "CONFIRMED",
        paymentStatus: "PAID",
        artisan: { workshopName: "Xưởng A" },
        originalAmount: "500000",
        activeAmount: "500000",
        refundedAmount: "0",
      },
      {
        artisanId: "a2",
        status: "CANCELLED",
        paymentStatus: "REFUNDED",
        artisan: { workshopName: "Xưởng B" },
        originalAmount: "300000",
        activeAmount: "0",
        refundedAmount: "300000",
      },
    ],
    items: [
      {
        artisanId: "a1",
        productId: "p1",
        quantity: 2,
        saleUnitAtPurchase: "METER",
        productNameAtPurchase: "Lụa A",
        subtotal: "500000",
        product: { name: "Lụa A", slug: "lua-a" },
        artisan: { workshopName: "Xưởng A" },
        lots: [{ batch: { batchCode: "LOT-A" }, quantity: 2 }],
      },
      {
        artisanId: "a2",
        productId: "p2",
        quantity: 1,
        saleUnitAtPurchase: "PIECE",
        productNameAtPurchase: "Khăn B",
        subtotal: "300000",
        product: { name: "Khăn B", slug: "khan-b" },
        artisan: { workshopName: "Xưởng B" },
        lots: [{ batch: { batchCode: "LOT-B" }, quantity: 1 }],
      },
    ],
  }, { page: 1 });

  const partialSummary = partialCancelRefunded.findAll(el => el.className === "order-finance-summary");
  assert.equal(partialSummary.length, 1);
  assert.match(partialSummary[0].textContent, /Tổng ban đầu:.*800\.000/);
  assert.match(partialSummary[0].textContent, /Đã hủy:.*300\.000/);
  assert.match(partialSummary[0].textContent, /Còn hiệu lực:.*500\.000/);
  assert.match(partialSummary[0].textContent, /Đã hoàn tiền:.*300\.000/);

  const lots = partialCancelRefunded.findAll(el => el.className.includes("order-lot"));
  assert.equal(lots.length, 1);
  assert.equal(lots[0].textContent, "Lô LOT-A · 2 mét · Xem nhật ký");

  const progressItems = partialCancelRefunded.findAll(el => el.className === "cart-order-progress")[0].children;
  assert.equal(progressItems.length, 2);
  assert.match(progressItems[1].textContent, /Đã hoàn tiền:.*300\.000/);

  const normalOrder = renderBuyerOrderCard({
    id: "ord-normal",
    orderCode: "ORD-003",
    status: "PENDING",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-03T08:00:00.000Z",
    totalAmount: "200000",
    fulfillments: [
      {
        artisanId: "a1",
        status: "PENDING",
        paymentStatus: "UNPAID",
        artisan: { workshopName: "Xưởng A" },
      },
    ],
    items: [
      {
        artisanId: "a1",
        productId: "p1",
        quantity: 1,
        productNameAtPurchase: "Khăn trơn",
        subtotal: "200000",
        product: { name: "Khăn trơn", slug: "khan-tron" },
        artisan: { workshopName: "Xưởng A" },
        lots: [],
      },
    ],
  }, { page: 1 });
  assert.equal(normalOrder.findAll(el => el.className === "order-finance-summary").length, 0);
});

test("retail/order-card Admin view omits lot links on cancelled workshop lines (B-M09) and preserves active ones", t => {
  setupDom(t);

  const card = renderRetailOrderCard({
    id: "admin-ord-1",
    orderCode: "ORD-ADMIN-1",
    status: "CONFIRMED",
    paymentMethod: "BANK_TRANSFER",
    paymentStatus: "PAID",
    createdAt: "2026-12-04T09:00:00.000Z",
    totalAmount: "400000",
    originalTotalAmount: "700000",
    cancelledAmount: "300000",
    refundedAmount: "300000",
    recipientName: "Nguyễn Văn A",
    recipientPhone: "0901234567",
    shippingAddress: "Nha Xá, Duy Tân, Ninh Bình",
    fulfillments: [
      {
        artisanId: "active-w",
        status: "CONFIRMED",
        paymentStatus: "PAID",
        artisan: { workshopName: "Xưởng Hoạt Động" },
        originalAmount: "400000",
        activeAmount: "400000",
        refundedAmount: "0",
      },
      {
        artisanId: "cancelled-w",
        status: "CANCELLED",
        paymentStatus: "REFUNDED",
        artisan: { workshopName: "Xưởng Đã Hủy" },
        originalAmount: "300000",
        activeAmount: "0",
        refundedAmount: "300000",
      },
    ],
    items: [
      {
        artisanId: "active-w",
        quantity: 2,
        unitPrice: "200000",
        subtotal: "400000",
        saleUnitAtPurchase: "METER",
        productNameAtPurchase: "Lụa Xanh",
        product: { name: "Lụa Xanh", slug: "lua-xanh" },
        lots: [{ batch: { batchCode: "ACT-01" }, quantity: 2 }],
      },
      {
        artisanId: "cancelled-w",
        quantity: 1,
        unitPrice: "300000",
        subtotal: "300000",
        saleUnitAtPurchase: "SET",
        productNameAtPurchase: "Bộ Khăn Đỏ",
        product: { name: "Bộ Khăn Đỏ", slug: "bo-khan-do" },
        lots: [{ batch: { batchCode: "CAN-99" }, quantity: 1 }],
      },
    ],
  }, { seller: false, appendAction() {} });

  const finance = card.findAll(el => el.className === "order-finance-summary");
  assert.equal(finance.length, 1);
  assert.match(finance[0].textContent, /Tổng ban đầu:.*700\.000/);
  assert.match(finance[0].textContent, /Đã hủy:.*300\.000/);
  assert.match(finance[0].textContent, /Còn hiệu lực:.*400\.000/);
  assert.match(finance[0].textContent, /Đã hoàn tiền:.*300\.000/);

  const sections = card.findAll(el => el.className === "retail-order-part");
  assert.equal(sections.length, 2);

  const activeLots = sections[0].findAll(el => el.className.includes("order-lot"));
  assert.equal(activeLots.length, 1);
  assert.equal(activeLots[0].textContent, "Lô ACT-01 · 2 mét · Xem nhật ký");

  const cancelledLots = sections[1].findAll(el => el.className.includes("order-lot"));
  assert.equal(cancelledLots.length, 0);
  assert.match(sections[1].textContent, /Đã hủy · 300\.000.*không tính vào tổng/);
  assert.match(sections[1].textContent, /Đã hoàn tiền:.*300\.000/);

  const sellerCancelled = renderRetailOrderCard({
    id: "seller-ord-cancelled",
    orderCode: "ORD-SELL-C",
    status: "CANCELLED",
    paymentMethod: "COD",
    paymentStatus: "UNPAID",
    createdAt: "2026-12-05T09:00:00.000Z",
    totalAmount: "0",
    originalTotalAmount: "250000",
    cancelledAmount: "250000",
    items: [
      {
        artisanId: "a1",
        quantity: 1,
        unitPrice: "250000",
        subtotal: "250000",
        saleUnitAtPurchase: "PIECE",
        productNameAtPurchase: "Khăn Lụa",
        product: { name: "Khăn Lụa", slug: "khan-lua" },
        lots: [{ batch: { batchCode: "SELL-01" }, quantity: 1 }],
      },
    ],
  }, { seller: true, appendAction() {} });

  assert.equal(sellerCancelled.findAll(el => el.className.includes("order-lot")).length, 0);
  assert.match(sellerCancelled.textContent, /Đã hủy · 250\.000.*không tính vào tổng/);
});

test("SEO disallows /don-hang-cua-toi, marks it noindex, and keeps Vietnamese title", () => {
  assert.equal(sitePaths.myOrders, "/don-hang-cua-toi");
  assert.match(robots("https://shop.example"), /Disallow: \/don-hang-cua-toi\n/);
  const info = pageInfo(sitePaths.myOrders, new URLSearchParams());
  assert.equal(info.title, "Đơn hàng của tôi");
  const tags = metadata("https://shop.example", info);
  assert.match(tags, /<title>Đơn hàng của tôi · vCraft<\/title>/);
  assert.match(tags, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(tags, /canonical/);
  assert.doesNotMatch(sitemap("https://shop.example", { products: [], workshops: [], news: [] }), /don-hang-cua-toi/);
});
