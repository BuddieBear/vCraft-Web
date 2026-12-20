# Nghiên cứu giai đoạn 2 — ISSUES

Nhánh `fix/business-flows-c3f0ff7`, HEAD `c3f0ff76dac37f91f9033e56f2f7be341c9f5049`. Đối chiếu tĩnh `docs/kiem-tra-nghiep-vu-c3f0ff7.md:33-36,56` với UI, API, Prisma, SQL và kiểm thử. Đã chạy `node --test frontend/tests/guest-cart.test.js` (6/6 qua). Chưa chạy lại API, trình duyệt hay PostgreSQL.

Đường dẫn dưới đây tính từ gốc repo. F = `frontend/src`, B = `backend/src`, T = `backend/tests/integration`, R = `backend/src/repositories/retail.repository.js`, S = `prisma/schema.prisma`.

## 02 — Checkout bỏ qua đơn vị bán

GET giỏ trả đơn vị (R:116–130), UI hiển thị nhưng bỏ khi gửi POST checkout (F/pages/cart/items.js:50–53, F/pages/cart.page.js:175–176,448–449). Schema strict cũng loại yêu cầu có trường mới (B/routes/retail.routes.js:13,30). Controller buộc xác nhận (B/controllers/retail.controller.js:33–34, B/services/retail.service.js:45–65), nhưng cả truy vấn, so sánh và điều kiện trừ kho đều thiếu đơn vị (R:17–31,59–74).

- Thêm `saleUnit` theo S:28–35,314 vào UI, validator, truy vấn và điều kiện trừ kho. Thiếu hoặc đổi đơn vị thì yêu cầu xác nhận lại, trả 409 CART_CHANGED và nêu đơn vị cũ/mới (F/pages/cart/items.js:22–34). Không cần migration riêng.
- Cập nhật dữ liệu POST ở T/retail-checkout-1-9.test.js:53–55, api.test.js:164, features.test.js:828, spec-audit-fixes.test.js:240, edge-cases-section-1-5.test.js:296 và admin-analytics-and-sse.test.js:286. Mở rộng ca xung đột (T/retail-checkout-1-9.test.js:190–216) với METER → BOX cùng giá, kiểm tra giỏ và kho nguyên vẹn, không tạo đơn, xác nhận lại thành công.

## 03 — Lịch sử lấy tên hiện tại

R:74–81 chỉ ghi mã, lượng và tiền (S:452–468). GET danh sách và chi tiết (F/pages/cart.page.js:328, B/routes/retail.routes.js:31–32) đọc quan hệ Product hiện tại (R:134–153), UI dùng `line.product.name` (F/pages/cart/orders.js:48–51). Xưởng cũng chọn tên hiện tại (R:165–172).

- Tạo migration mới thêm tên và đơn vị lúc mua, ban đầu cho phép null. Ghi từ Product trong giao dịch checkout, ưu tiên giá trị đã lưu ở cả ba vai trò. Dữ liệu cũ chỉ có thể dùng tên/đơn vị hiện tại làm thông tin tham khảo, cần ghi rõ nguồn. Đồng bộ DDL MySQL đối chiếu (README.md:87, database/mysql/vcraft_mysql.sql:314–329).
- Thử nâng cấp đơn cũ và tạo đơn mới rồi đổi tên, đơn vị. Kiểm tra danh sách, chi tiết và đơn của xưởng. Các fixture tạo dòng trực tiếp như T/admin-analytics-and-sse.test.js:105–120 cần cập nhật trước khi ép NOT NULL.

## 04 — Mất dòng giỏ khách khi thiếu tồn

Nếu tài khoản chưa có SKU, UI lấy tồn cũ, PUT lượng tuyệt đối (F/pages/cart.page.js:97–119, B/routes/retail.routes.js:28–29). R:40–49 từ chối vượt tồn hoặc ngừng bán, cùng trả 409 INSUFFICIENT_STOCK (B/middlewares/error-handler.js:80). Lỗi này bị loại khỏi danh sách giữ lại rồi giỏ bị ghi đè hoặc xóa (F/data/guest-cart.js:3–5, F/pages/cart.page.js:120–139).

- Giữ dòng chưa nhập để sửa và báo cụ thể từng SKU. Nếu tự giảm lượng, đọc lại tồn và lượng tài khoản trước khi thử lại, chỉ xóa phần đã nhập thành công. Không cần migration.
- Đổi kỳ vọng frontend/tests/guest-cart.test.js:35–40, bổ sung đăng nhập với 3 món khi tồn 4 → 2, tồn 0, SKU ngừng bán, giỏ nhiều dòng và thử lại không cộng trùng. Giữ kiểm tra đổi tài khoản ở dòng 84 trở đi.

## 05 — Chi tiết vẫn cộng trực quan phần đã hủy

PATCH theo xưởng (F/pages/retail-orders.page.js:363–366, B/routes/retail.routes.js:22–25) hoàn kho và tính lại tổng cho xưởng còn hiệu lực (R:251–268). GET vẫn trả đủ dòng và tiến độ (R:138–150). UI tách tiến độ khỏi dòng hàng (F/pages/cart/orders.js:24–51).

- Ghép theo artisanId trong từng đơn, hiển thị xưởng và nhãn “Đã hủy”, tách tiền hủy khỏi số phải trả. Không xóa dòng hay đổi DB. Bổ sung kiểm tra giao diện vào kịch bản hủy T/features.test.js:885–893, kể cả hủy toàn đơn.

## 15 — Thu một phần bị báo bằng 0

Khi giao có xác nhận thu, R:228–236,255–267 ghi PAID từng xưởng nhưng giữ UNPAID toàn đơn tới khi mọi phần còn hiệu lực đã thu. Nhãn chung dựa vào trạng thái này (F/data/payment-labels.js:8–14). Dashboard và CSV dùng chung paidRevenue (F/pages/admin-dashboard.page.js:211,338,374, B/routes/admin.routes.js:12–16, B/services/admin.service.js:89), hiện chỉ cộng tổng đơn PAID theo ngày tạo (B/repositories/admin-analytics.repository.js:75–78,167).

- Cộng Decimal subtotal của phần DELIVERED và PAID, nối đúng cả orderId và artisanId như B/database/postgresql/analytics.js:15–28. Bổ sung phép tính tương ứng cho B/database/portable.js:80–105. Giữ kỳ theo ngày tạo, suy ra nhãn “Đã thu một phần” từ các phần còn hiệu lực. Không cần đổi enum hay migration. S:438–460 và prisma/migrations/20261123000000_retail_workshop_fulfillment/migration.sql:1–12 đã có khóa và trạng thái, không có ngày thu thực tế.
- T/retail-checkout-1-9.test.js:149–159 kỳ vọng UNPAID giữa hai lần giao. T/admin-analytics-and-sse.test.js:124–138 kiểm tra kỳ, hủy và hai adapter nhưng chưa kiểm paidRevenue. Dùng cùng đơn COD để so API, CSV, dashboard và chi tiết người mua ở ba mốc sau.

| Mốc | Tổng còn hiệu lực | Đã thu | Còn phải thu |
|---|---:|---:|---:|
| Trước giao | 1.300.000 | 0 | 1.300.000 |
| A giao và thu | 1.300.000 | 740.000 | 560.000 |
| B hủy | 740.000 | 740.000 | 0 |

Thử thêm nhiều dòng cùng xưởng, cùng xưởng ở đơn khác và B giao thu đủ để phát hiện cộng trùng hoặc bỏ sót.
