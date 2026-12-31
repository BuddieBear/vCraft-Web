import assert from "node:assert/strict";
import test from "node:test";
import { renderPublicTimeline } from "../src/components/public-lots.js";
import { qrTargetWarning } from "../src/data/qr-target.js";
import { addGuestCartItem, loweredMessage, readGuestCart, setGuestCartItemQuantity } from "../src/data/guest-cart.js";
import { selectable } from "../src/pages/cart/items.js";
import { renderBatchPage } from "../../backend/src/presenters/traceability.presenter.js";

test("QR target warning covers loopback and private addresses only (#77)", () => {
  for (const host of ["localhost:3000", "127.0.0.1", "[::1]", "0.0.0.0"]) {
    assert.match(qrTargetWarning(`http://${host}/trace/batch/A`), /chính máy chủ/, host);
  }
  for (const host of ["10.0.0.5", "192.168.1.20:8080", "172.16.0.1", "172.31.9.9", "169.254.1.1", "may-xuong", "xuong.local"]) {
    assert.match(qrTargetWarning(`http://${host}/trace`), /mạng nội bộ/, host);
  }
  for (const url of ["https://vcraft.example.vn/trace", "http://172.32.0.1/", "http://8.8.8.8/", "https://10.example.com/", "không phải URL"]) {
    assert.equal(qrTargetWarning(url), "", url);
  }
});

test("QR target warning reads trailing dots, mapped IPv6 and carrier-grade NAT (#77)", () => {
  for (const host of ["localhost.", "a.localhost.", "[::]", "[::ffff:127.0.0.1]", "[::ffff:0.0.0.0]", "[::ffff:7f00:1]"]) {
    assert.match(qrTargetWarning(`http://${host}/trace`), /chính máy chủ/, host);
  }
  for (const host of ["[::ffff:192.168.1.5]", "[::ffff:10.1.2.3]", "[fd00::1]", "[fe80::1]", "xuong.local.", "100.64.0.0", "100.100.1.2", "100.127.255.255", "[::ffff:100.64.0.1]"]) {
    assert.match(qrTargetWarning(`http://${host}/trace`), /mạng nội bộ/, host);
  }
  for (const host of ["100.63.255.255", "100.128.0.0", "[::ffff:8.8.8.8]", "[2001:db8::1]", "vcraft.example.vn."]) {
    assert.equal(qrTargetWarning(`http://${host}/trace`), "", host);
  }
});

test("a start date later than a stage is left out of the public journal, not rewritten (#71)", () => {
  const batch = {
    batchCode: "A", status: "COMPLETED", startedAt: "2031-12-20T00:00:00.000Z", createdAt: "2031-12-22T03:00:00.000Z",
    logs: [{ loggedAt: "2031-12-10T03:00:00.000Z", createdAt: "2031-12-22T03:00:00.000Z", stageTitle: "Dệt", description: "x", evidenceImageUrls: [] }],
  };
  const html = renderPublicTimeline(batch);
  assert.doesNotMatch(html, /Bắt đầu sản xuất:/);
  assert.match(html, /Lập lô trên hệ thống: /);
  assert.equal(batch.startedAt, "2031-12-20T00:00:00.000Z");
});

test("a lowered quantity is explained by the journal or by the stock, whichever set the limit (#69)", () => {
  assert.equal(loweredMessage(6, 10, "mét"), "Đã giảm còn 6 vì chỉ 6 mét có nhật ký sản xuất.");
  assert.equal(loweredMessage(6, 6, "mét"), "Đã giảm còn 6 vì kho chỉ còn 6 mét.");
});

test("only the workshop is told not to print labels for an unreachable address (#77)", t => {
  const previous = process.env.QR_BASE_URL;
  process.env.QR_BASE_URL = "http://localhost:3000/trace";
  t.after(() => { if (previous === undefined) delete process.env.QR_BASE_URL; else process.env.QR_BASE_URL = previous; });
  const page = renderBatchPage({ product: { slug: "lua", name: "Lụa", artisan: { workshopName: "Xưởng" } }, batchCode: "A", logs: [] }, "https://vcraft.test");
  assert.match(page, /Địa chỉ khi quét: http:\/\/localhost:3000\/trace\/batch\/A/);
  assert.doesNotMatch(page, /Đừng in tem|quản trị viên/);
});

test("the public journal says when a stage was entered after the Vietnam day it describes (#71)", () => {
  const render = createdAt => renderPublicTimeline({
    batchCode: "A", status: "COMPLETED", startedAt: "2031-12-20T00:00:00.000Z", createdAt,
    logs: [{ loggedAt: "2031-12-31T17:00:00.000Z", createdAt, stageTitle: "Dệt", description: "x", evidenceImageUrls: [] }],
  });
  const sameDay = render("2032-01-01T16:30:00.000Z"); // 23:30 ngày 01/01
  assert.match(sameDay, /Bắt đầu sản xuất: 20 thg 12, 2031/);
  assert.match(sameDay, /Ghi vào nhật ký ngày/);
  assert.doesNotMatch(sameDay, /khai bổ sung/);
  assert.match(render("2032-01-01T17:30:00.000Z"), /khai bổ sung sau ngày làm/); // 00:30 ngày 02/01
});

test("the guest cart stops at the quantity covered by completed lots (#69)", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const product = { id: "p", name: "Lụa", price: "100", stockQuantity: 10, buyableQuantity: 6 };
  assert.throws(() => addGuestCartItem({ ...product, buyableQuantity: 0 }, storage), /Chưa có nhật ký sản xuất, chưa mở bán/);
  assert.throws(() => addGuestCartItem(product, storage, 7), /chỉ còn 6 có nhật ký sản xuất/);
  addGuestCartItem(product, storage, 6);
  assert.throws(() => setGuestCartItemQuantity("p", 7, storage), /chỉ còn 6/);
  setGuestCartItemQuantity("p", 2, storage);
  assert.equal(readGuestCart(storage)[0].quantity, 2);
});

test("#69: a cart line above the covered quantity is never selected for checkout (stock 10, covered 6, cart 8)", () => {
  const line = (id, quantity) => ({ product: { id, price: "100", stockQuantity: 10, buyableQuantity: 6 }, quantity });
  assert.equal(selectable(line("over", 8)), false);
  assert.equal(selectable(line("within", 6)), true);
});
