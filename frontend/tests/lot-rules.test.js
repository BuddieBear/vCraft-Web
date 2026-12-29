import assert from "node:assert/strict";
import test from "node:test";
import { renderPublicTimeline } from "../src/components/public-lots.js";
import { qrTargetWarning } from "../src/data/qr-target.js";
import { addGuestCartItem, readGuestCart, setGuestCartItemQuantity } from "../src/data/guest-cart.js";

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
