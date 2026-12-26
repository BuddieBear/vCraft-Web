import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";

test("validation responses localize Zod messages while preserving the API error code", async () => {
  process.env.DATABASE_URL ??= "postgresql://localhost/vcraft_validation_unit";
  const { errorHandler } = await import("../../src/middlewares/error-handler.js");
  const result = z.object({
    price: z.number().refine(price => price > 0, "Invalid pricing"),
    pricingMode: z.enum(["FIXED", "CONTACT"]),
    productId: z.uuid(),
    title: z.string().min(1),
    note: z.string().min(3),
    summary: z.string().max(2),
    recipient: z.string(),
    phone: z.string(),
    recipientPhone: z.string(),
  }).safeParse({
    price: 0, pricingMode: "UNKNOWN", productId: "not-a-uuid",
    title: "", note: "a", summary: "abc", phone: 123, recipientPhone: 123,
  });
  assert.equal(result.success, false);
  let status;
  let body;
  errorHandler(result.error, {}, {
    status(code) { status = code; return this; },
    json(payload) { body = payload; },
  });
  assert.equal(status, 400);
  assert.deepEqual(body.error, {
    code: "VALIDATION_ERROR",
    message: "Dữ liệu gửi lên không hợp lệ.",
    fields: [
      { name: "price", message: "Giá sản phẩm không hợp lệ với chế độ niêm yết đã chọn." },
      { name: "pricingMode", message: "Chọn một giá trị hợp lệ trong danh sách." },
      { name: "productId", message: "Mã định danh không hợp lệ." },
      { name: "title", message: "Vui lòng điền mục này." },
      { name: "note", message: "Nhập ít nhất 3 ký tự." },
      { name: "summary", message: "Nhập tối đa 2 ký tự." },
      { name: "recipient", message: "Kiểm tra định dạng hoặc giá trị của mục này." },
      { name: "phone", message: "Số điện thoại phải có từ 8 đến 15 chữ số." },
      { name: "recipientPhone", message: "Số điện thoại người nhận phải có từ 8 đến 15 chữ số." },
    ],
  });
});
