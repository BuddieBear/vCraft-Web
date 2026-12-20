# P4 · Adapter và năm luồng bán lẻ

**SHA gốc** `4bca7e03207a4747324a637ae02135c81371c387`. **Phương pháp** đọc mã tại SHA này, lần theo route → controller → service → repository → Prisma và đối chiếu DDL MySQL. Các dòng bên dưới tham chiếu bản gốc, đường dẫn tính từ `backend/src/` trừ khi ghi rõ. Đây là phân tích tĩnh. Kết quả HTTP và dữ liệu sau giao dịch cần đo riêng trên mỗi hệ.

## Phạm vi kết nối

- `config/env.js:8–28` chỉ nhận URL PostgreSQL. `database/adapter.js:14–24,38–59` chọn provider một lần lúc import. `database/prisma.js:1–8` và `prisma/schema.prisma:7–14` ở gốc dự án dùng client PostgreSQL. Cần chọn riêng URL và client sinh từ schema MySQL trong tiến trình thử nghiệm, giữ PostgreSQL mặc định. Giữ lỗi cho thao tác chưa hỗ trợ, tránh gọi SQL PostgreSQL trên MySQL.
- `app.js:45–53` và `routes/index.js:18–29` gắn API. `routes/retail.routes.js:19–33` xác thực trước khi thao tác. Hai buyer dùng hai JWT có phiên hợp lệ trong `auth_sessions`. Việc tạo phiên bằng fixture không kiểm thử login. Login thật còn cần `locks.lockActiveUserPassword` vì `repositories/users.repository.js:183–188` so sánh `password_hash` dưới khóa.

## Bằng chứng và thay đổi tối thiểu

| Luồng qua HTTP | Điểm cần giữ hoặc thay đổi trên MySQL |
| --- | --- |
| Đọc danh mục · GET /api/categories và /api/products | `repositories/products.repository.js:13–29,48–86` đọc category trực tiếp. Khi có q, dùng `database/portable.js:15–60` vì `database/postgresql/product-search.js:8–32` dùng normalize, ép kiểu và MATERIALIZED. Khi thiếu q và storefront=true, thay bộ lọc mode insensitive bằng so khớp đuôi email sau khi chuyển về chữ thường, trước phân trang. `database/mysql/vcraft_mysql.sql:13` ở gốc dùng utf8mb4_0900_bin. |
| Thêm giỏ · PUT /api/retail/cart/:id và GET /api/retail/cart | `repositories/retail.repository.js:67–76,145–173` kiểm tra buyer, xưởng, giá cố định và tồn rồi upsert theo userId_productId. Giữ khóa ghép và xác minh thêm giỏ chưa trừ tồn. |
| Checkout · POST /api/retail/checkout | `controllers/retail.controller.js:33–35` buộc xác nhận. Gửi COD và confirmedItems gồm productId, quantity, saleUnit, unitPrice dạng chuỗi. `repositories/retail.repository.js:79–134` kiểm tra lại, trừ kho, phân lô, tạo đơn và phần đơn từng xưởng, ghi thông báo rồi xóa giỏ. Thay createManyAndReturn ở dòng 116 bằng create từng dòng trong cùng tx trên MySQL, giữ notificationSelect và phát sau commit. |
| Hủy · PATCH /api/retail/orders/:id/status | Buyer gửi CANCELLED cho đơn PENDING, UNPAID. `database/postgresql/row-locks.js:5–7` dùng ::uuid. MySQL cần SELECT id FROM retail_orders WHERE id = ? FOR UPDATE trong tx trước khi đọc đơn. `repositories/retail.repository.js:245–254,318–381` xóa phân lô, cộng tồn một lần, cập nhật trạng thái và tổng bằng 0. Dùng cùng cách ghi thông báo ở dòng 365. Thử hủy lại phải bị từ chối. |
| Hai buyer tranh tồn 1 · hai POST checkout song song | Giữ Serializable, thứ tự productId và updateMany với stockQuantity gte quantity, decrement, count = 1 tại `repositories/retail.repository.js:17–34,96–98,131`. `services/retail.service.js:58–68` chuyển P2034 hoặc hết hàng thành 409 CART_CHANGED. Kiểm tra một 201, một 409, một đơn, tồn 0, giỏ người thua còn nguyên. |

Giới hạn P4 theo [đầu vào](phase-inputs.md). Chỉ cần khóa đơn bán lẻ, kiểm tra kết nối và tìm sản phẩm. Không mở rộng thao tác tìm kiếm đơn quản trị, báo giá hay thống kê.
