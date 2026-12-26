# Phase 4 · Bán lẻ, tồn kho, lịch sử và truy xuất lô

Phạm vi theo [lộ trình](roadmap-fix-bao-cao-2026-12-23.md#L53) trên nhánh `feat/nha-xa-storefront-and-qa` (nối từ Phase 3 tại `9a414a7`). Bao phủ đầy đủ `B-M01`, `B-M08 / A-M05`, `B-M09`, `B-M13 / A-M08`, `B-M14 / A-M09`, `B#6`, `B#13`, và `B#16`.

## Tóm tắt thay đổi

### 1. Tổng tiền lịch sử, hủy từng phần & hoàn tiền (`B-M01`)
- Giữ nguyên cột `retail_orders.total_amount` (`totalAmount`) ở vai trò số tiền còn hiệu lực / phải thanh toán để giữ tương thích toàn bộ test thanh toán P5 và parity.
- `backend/src/repositories/retail.repository.js`: tính trường dẫn xuất bằng `Prisma.Decimal` từ `RetailOrderItem.subtotal`, `RetailFulfillment` và `paymentAttempts.refunds` (bỏ trường nội bộ `paymentAttempts` khỏi JSON trả về):
  - Cấp đơn: `originalTotalAmount`, `cancelledAmount`, `refundedAmount`.
  - Cấp từng xưởng (`fulfillments[]`): `originalAmount`, `activeAmount`, `refundedAmount`.
  - View `artisanOrders`: thêm `originalTotalAmount`, `cancelledAmount`, `refundedAmount` theo phạm vi xưởng.
- Giao diện `frontend/src/pages/cart/orders.js` và `frontend/src/pages/retail/order-card.js`: hiển thị `.order-finance-summary` (`Tổng ban đầu`, `Đã hủy`, `Còn hiệu lực`, và `Đã hoàn tiền` khi `> 0`) cùng số tiền theo từng xưởng.

### 2. Đơn vị tính & link lô trên đơn đã hủy (`B-M08`, `B-M09`)
- `frontend/src/components/public-lots.js`: dùng `saleUnitLabel(line.saleUnitAtPurchase)` để hiển thị `Lô <code> · <qty> <đơn vị> · Xem nhật ký` và `<remaining> <đơn vị> chưa có mã lô · Xem các lô của sản phẩm`.
- `frontend/src/pages/retail/order-card.js`: ở view Admin, đối chiếu từng dòng với `fulfillment` của đúng xưởng đó; khi `part.status === "CANCELLED"` (hoặc `order.status === "CANCELLED"` ở view Seller), hiển thị `Đã hủy · <subtotal> không tính vào tổng` và **không** gắn link lô.

### 3. Trang lịch sử đơn bán lẻ riêng cho Buyer (`B#13`, `B-M13`)
- Thêm tuyến `sitePaths.myOrders` (`/don-hang-cua-toi`) trong `frontend/src/site-paths.js`, đánh dấu `restricted` (`robots.txt` `Disallow` + `noindex`, không gắn `canonical`) trong `backend/src/presenters/seo.js`.
- Mở rộng `GET /api/retail/orders` nhận tham số tùy chọn `status` (`ALL`, `PENDING`, `CONFIRMED`, `SHIPPING`, `DELIVERED`, `CANCELLED`), `q` (tìm theo `orderCode`, `recipientName`, `productNameAtPurchase`, tối đa 120 ký tự), `sort` (`newest`, `oldest`, `total_desc`, `total_asc`) và trả kèm `counts` theo phạm vi Buyer.
  - *Ghi chú locale:* Tìm kiếm `ILIKE` của Prisma trên PostgreSQL `C` locale (`--no-locale`) gấp chữ hoa/thường ASCII nhưng chưa gấp tiếng Việt có dấu (`Á` ≠ `á`). Khi cần tìm kiếm không dấu toàn diện cho đơn Buyer có thể tái sử dụng pattern `retail-order-search.js` ở giai đoạn sau.
- Thêm trang `frontend/src/pages/buyer-orders.page.js` (guard `401`/`403`, tab trạng thái kèm số đếm, tìm kiếm debounce + `AbortController`, sắp xếp, đồng bộ query URL, hủy đơn qua `ConfirmModal`, phân trang giữ focus bàn phím, đánh giá đơn đã giao).
- Giữ nguyên ngăn kéo Giỏ hàng (`/?don-hang=<id>` và nút `Theo dõi đơn bán lẻ` trên `/nhat-ky-lo` để tương thích test Phase 0 `B-M13`), bổ sung liên kết sang `/don-hang-cua-toi` từ cả ngăn kéo Giỏ hàng lẫn `/nhat-ky-lo`.

### 4. Dọn `/nhat-ky-lo` & chip mã lô công khai thật (`B-M14`)
- Thêm endpoint công khai `GET /api/traceability/public/recent` trả tối đa 6 lô hợp lệ (`status IN ("IN_PROGRESS", "COMPLETED")`, có ít nhất 1 công đoạn, sản phẩm công bố, xưởng hoạt động) với đúng `{ batchCode, status, product: { name }, logCount }` — không lộ dữ liệu đơn hàng hay `orderAssignmentId`.
- `frontend/src/pages/wholesale.page.js`: bỏ placeholder hardcode `NX-004`, hiển thị `.lot-quick-chips` khi API trả lô thật, và ẩn `.trade-toolbar` / `[data-wholesale-error]` khi rỗng (null-safe với `textContent`).

### 5. Sửa / hủy lô độc lập có kiểm toán (`B#6`)
- `backend/src/database/mysql.js`: bổ sung `lockProductBatch` đồng bộ với PostgreSQL (`row-locks.js`).
- `listOwnedBatches`: trả thêm `allocatedQuantity` từ `retailItemLot` theo từng lô.
- `PATCH /api/traceability/batches/:id`: sửa `totalQuantity` cho lô độc lập (`orderAssignmentId = null`) trong transaction `Serializable` + `lockProductBatch`, chặn `totalQuantity < allocatedQuantity` (`409 BATCH_QUANTITY_BELOW_ALLOCATED`); với lô `COMPLETED` bắt buộc `reason` (`5–500` ký tự) và ghi `AuditLog` (`BATCH_CORRECTED`).
- `POST /api/traceability/batches/:id/cancel`: giữ nguyên luồng lô đặt sỉ; với lô độc lập, chặn hủy khi đã phân bổ bán lẻ (`409 BATCH_ALLOCATED_TO_ORDERS`), bắt buộc `reason` + ghi `AuditLog` (`BATCH_CANCELLED`) khi lô đã `COMPLETED`.
- Giao diện `frontend/src/pages/my-workshop.page.js` & `frontend/src/pages/wholesale/artisan.js`: hiển thị `Đã phân bổ bán lẻ`, form điều chỉnh số lượng, khóa nút hủy khi đã phân bổ, xác nhận `ConfirmModal` cho `IN_PROGRESS` và form lý do cho `COMPLETED`.

### 6. Ràng buộc tồn kho sản phẩm độc bản (`B#16`)
- Thêm migration PostgreSQL `prisma/migrations/20261223020000_unique_piece_stock_check/migration.sql` và đồng bộ `CHECK` constraint `chk_products_unique_piece_stock` vào `database/mysql/vcraft_mysql.sql`.
- Chặn `isUniquePiece && stockQuantity > 1` trong `backend/src/routes/products.routes.js`, truyền đúng thông điệp tiếng Việt trong `backend/src/middlewares/error-handler.js`, chặn vượt `1` khi hoàn kho trong `backend/src/repositories/retail-stock.js`.
- Đồng bộ `stockQuantity.max = "1"`, gợi ý và validate ở `productForm` (`frontend/src/pages/my-workshop.page.js`).

## Kết quả kiểm thử

- **Cú pháp:** `npm run check:syntax` → **306/306** tệp JavaScript đạt.
- **Unit test:** `npm run test:unit` (với `DATABASE_URL` hợp lệ) → **302/302** bài đạt (`0` lỗi, `0` bỏ qua).
- **PostgreSQL 18.6 Integration (DB cô lập `vcraft_orm_test_phase4_run`, 25/25 migration):**
  - `backend/tests/integration/retail-phase4.test.js`: **PASS (1/1)**
  - `backend/tests/integration/traceability-standalone-lots.test.js`: **PASS (1/1)**
  - `backend/tests/integration/retail-checkout-1-9.test.js`: **PASS (1/1)**
  - `backend/tests/integration/retail-payments-p5.test.js`: **PASS (14/14)**
  - `backend/tests/integration/seo.test.js`: **PASS (1/1)**
- **Chrome thật (`/browser`, `1440×900` & `360×800`, DB tạm `vcraft_phase4_ui`):**
  - **Guest `/nhat-ky-lo`:** hiển thị 4 chip thật (`NX-001`–`NX-004`), toolbar/error rỗng bị ẩn (`visible: false`), bấm `NX-001` mở `/trace/batch/NX-001` HTTP `200`, 0 tràn ngang.
  - **Artisan `/xuong-cua-toi`:** tick `Sản phẩm độc bản` giới hạn `max=1` và chặn giá trị `2`; lô `COMPLETED` (`NX-001`) bắt buộc lý do >= 5 ký tự; lô `IN_PROGRESS` (`P4-LOT-01`) tạo mới → sửa `5 → 8` → hủy qua `ConfirmModal` thành công.
  - **Buyer `/nhat-ky-lo` → `/don-hang-cua-toi`:** đủ 2 nút/link lịch sử, nav `"Đơn của tôi"` active, đủ 6 tab trạng thái kèm số đếm, tìm kiếm debounce, dropdown sắp xếp, empty state CTA, 0 tràn ngang, **0 lỗi console**, **0 lỗi HTTP `>= 400`**.

## Chưa chạy trong đợt này
- Chưa chạy lại bộ `orm.test.js` tổng 31 nhóm (đã đăng ký 2 suite mới vào `orm.test.js` và chạy trực tiếp 5 suite liên quan Phase 4 xanh toàn bộ).
- Chưa chạy trực tiếp `backend/tests/parity/retail.test.js` trên MySQL 8 thật (đã kiểm tra tĩnh DDL qua `mysql-schema.test.js`).
