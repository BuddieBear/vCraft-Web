# Kết quả triển khai và kiểm thử Phase 7 · Chuyển khoản và VNPay sandbox

Nhánh làm việc: `feat/nha-xa-storefront-and-qa` (nối tiếp trực tiếp trên thay đổi Phase 4, Phase 5 và Phase 6 trong worktree `vCraft-Web`).
Schema CSDL: thêm **1 migration nhỏ không phá vỡ dữ liệu cũ** (`prisma/migrations/20261224000000_phase7_payment_snapshots/migration.sql`) gồm 2 cột nullable `payment_instructions` và `transfer_reconciliation` trên bảng `retail_orders`, đồng bộ đầy đủ vào `database/mysql/vcraft_mysql.sql`. Giữ nguyên cấu trúc `RetailPaymentAttempt` và `RetailPaymentRefund` từ P5.

## 1. Hạng mục đã triển khai

### Chuyển khoản ngân hàng & VietQR cục bộ (`B#1`)
- **`backend/src/config/bank-transfer.js`:** đọc cấu hình `BANK_TRANSFER_BANK_BIN` (6 chữ số NAPAS BIN), `BANK_TRANSFER_BANK_CODE`, `BANK_TRANSFER_BANK_NAME`, `BANK_TRANSFER_ACCOUNT_NUMBER`, `BANK_TRANSFER_ACCOUNT_NAME`, `BANK_TRANSFER_COLLECTION_SCOPE` (mặc định `ORDER`).
- **`backend/src/services/vietqr.service.js`:** sinh chuỗi EMVCo NAPAS 247 (`QRIBFTTA`) kèm checksum CRC16-CCITT và xuất ảnh QR cục bộ dạng `data:image/png;base64,...` bằng thư viện `qrcode` (không gọi API ngoài, tuân thủ Strict CSP). Lưu snapshot ngân hàng gốc bất biến lúc checkout; khi đơn hủy một phần xưởng, chỉ tính lại `payableAmount` và tái sinh QR theo số tiền mới trên tài khoản gốc trong snapshot.
- **`backend/src/repositories/bank-transfer.repository.js`:** đối chiếu đủ/thiếu/thừa tiền (`EXACT` | `UNDERPAID` | `OVERPAID`) trong transaction có `db.locks.lockRetailOrder`, nối `history`, giữ `UNPAID` khi thiếu tiền, chuyển `PAID` cho đơn và các phần xưởng chưa `CANCELLED` khi đủ/thừa tiền, ghi `AuditLog` (`BANK_TRANSFER_RECONCILED`).

### VNPay PAY 2.1.0 Protocol & Payment API (`B#2`)
- **`.env.example` & `backend/src/config/payment.js`:** giữ nguyên `mockPaymentsEnabled()`, bổ sung `vnpayConfig()`, `vnpayPaymentsEnabled()`, `onlinePaymentsEnabled()`, `paymentCapabilities()`.
- **`backend/src/services/vnpay.service.js`:** chuẩn VNPay PAY 2.1.0 — encode RFC (`%20` → `+`), sắp xếp key ASCII, ký HMAC-SHA512, kiểm tra `timingSafeEqual`, chống duplicate query keys, format thời gian `Asia/Ho_Chi_Minh`, map thông báo tiếng Việt cho các mã phản hồi VNPay.
- **`backend/src/repositories/payment.repository.js`, `payment.service.js`, `routes/payments.routes.js`, `routes/index.js`, `server.js`:**
  - Luôn mount `/api/payments` với capability guard theo từng route.
  - Bổ sung `GET /api/payments/capabilities`, `GET /api/payments/vnpay/return` (chỉ xác thực chữ ký & đọc DB, không tự thu), `GET /api/payments/vnpay/ipn` (idempotent webhook trả `{ RspCode, Message }`: `00`/`01`/`02`/`04`/`97`), `POST /api/payments/vnpay/url/:id` (`BUYER`), `POST /api/payments/bank-transfer/:id/reconcile` (`ADMIN`).
  - Chuẩn hóa `vnp_TransactionNo="0"` → `null` khi giao dịch thất bại/hủy để tránh đụng unique constraint.
  - Chạy timer quét hết hạn giữ kho khi `onlinePaymentsEnabled()`.

### Retail Checkout, Site Routing & Frontend UI
- **`backend/src/controllers/retail.controller.js`, `retail.service.js`, `retail.repository.js`:** truyền `clientIp`, gắn `paymentInstructions` snapshot khi checkout `BANK_TRANSFER`, gắn `paymentUrl` khi checkout `VNPAY` (chế độ sandbox), trả thêm `paymentInstructions`, `transferReconciliation`, `paymentAttempt` (mới nhất).
- **`backend/src/routes/site.routes.js` & `backend/src/presenters/seo.js`:** phục vụ SPA `/thanh-toan` với `Cache-Control: private, no-store`, `noindex, nofollow`, `Disallow: /thanh-toan`.
- **`frontend/src/components/bank-transfer-box.js`:** hiển thị ngân hàng, chủ TK, số TK + nút `Sao chép`, nội dung chuyển khoản + nút `Sao chép`, số tiền còn hiệu lực, ảnh QR `data:image/png;base64,...`, và badge đối chiếu (`Khớp đủ số tiền`, `Chuyển thiếu tiền`, `Chuyển thừa tiền`).
- **`frontend/src/pages/payment-result.page.js` (`/thanh-toan`):** xác thực VNPay return qua backend, tra cứu trạng thái theo `?don=`, hiển thị hạn giữ kho, nút `Kiểm tra lại trạng thái`, nút `Thanh toán lại qua VNPay` (dùng `window.location.assign`, tuân Strict CSP `form-action 'self'`), và liên kết về `/don-hang-cua-toi`.
- **`frontend/src/pages/cart.page.js`, `cart/orders.js`, `retail/order-card.js`, `retail-orders.page.js` & CSS:** hiển thị radio `VNPay` khi `/api/payments/capabilities` bật; gắn `bank-transfer-box` trên checkout/đơn hàng; thêm form `Đối chiếu chuyển khoản` cho Admin trên `/don-ban-le`.

## 2. Lỗi phát hiện và đã sửa trong lúc kiểm thử Chrome
- **Lệch khóa `matchStatus` vs `status`:** backend trả `transferReconciliation.matchStatus` (`EXACT` / `UNDERPAID` / `OVERPAID`) kèm `deltaAmount`, trong khi frontend đọc `reconciliation.status`, khiến badge hiển thị `"Chưa đối chiếu chuyển khoản"`. Đã sửa `frontend/src/components/bank-transfer-box.js` và `frontend/src/pages/retail-orders.page.js` đọc `matchStatus ?? status` và fallback `deltaAmount`.
- **Cập nhật trạng thái thu tiền cấp xưởng sau đối chiếu tại `/don-ban-le`:** đã đồng bộ `fulfillments` chưa hủy sang `PAID` ngay trong DOM khi API đối chiếu trả `paymentStatus: "PAID"`.
- Bổ sung assertion cho payload `matchStatus` + `deltaAmount` trong `frontend/tests/payment-ui.test.js`.

## 3. Kết quả kiểm thử thực tế
- **`npx prisma validate`:** PASS (`The schema at prisma\schema.prisma is valid`).
- **`npm run check:syntax`:** **336/336** file JS đạt.
- **`npm run test:unit`:** **375/375** đạt (`0` fail, `0` skipped), gồm `vietqr.test.js`, `vnpay.test.js`, `payment-ui.test.js`, `mysql-schema.test.js`, `architecture-boundaries.test.js`.
- **Tích hợp PostgreSQL 18 cô lập (`vcraft_orm_test_phase7_run`, 26/26 migrations, đã xóa DB sau khi chạy):** **6/6 suite đạt**:
  - `bank-transfer-p7.test.js`: PASS (1/1)
  - `vnpay-p7.test.js`: PASS (3/3)
  - `retail-payments-p5.test.js`: PASS (14/14)
  - `retail-checkout-1-9.test.js`: PASS (1/1)
  - `retail-phase4.test.js`: PASS (1/1)
  - `seo.test.js`: PASS (1/1)
- **Kiểm thử Chrome thật (`http://127.0.0.1:5198`, DB tạm `vcraft_phase7_ui`, `1440×900` & `360×800`):**
  - Buyer `/don-hang-cua-toi`: `VC-P7-BT-01` hiển thị đủ thông tin ngân hàng, 2 nút `Sao chép`, ảnh QR cục bộ `data:image/png;base64,...` (`140×140`), `0` lỗi CSP; `VC-P7-VNP-01` hiển thị trạng thái `Đang chờ thanh toán`, hạn giữ kho và liên kết `/thanh-toan`.
  - Buyer `/thanh-toan`: hiển thị đầy đủ mã đơn, trạng thái, số tiền, hạn giữ kho, các nút `Kiểm tra lại trạng thái`, `Thanh toán lại qua VNPay`, `Xem đơn hàng của tôi`.
  - `GET /api/payments/capabilities`: `bankTransfer.enabled = true`, `vnpay: { enabled: true, mode: "sandbox" }`.
  - Admin `/don-ban-le`: đối chiếu `500000` giữ `Chưa thu tiền`; đối chiếu `890000` chuyển `Đã thu tiền`.
  - Sau sửa `matchStatus`, tải lại Chrome `/don-hang-cua-toi`: xác nhận `VC-P7-BT-01` hiển thị đúng badge xanh **`Khớp đủ số tiền`** (`.reconcile-badge.is-exact`) kèm **`Đã thu tiền`**.
  - **0 lỗi console / JS / CSP**, **0 tràn ngang toàn trang** ở cả `1440×900` và `360×800`.

## 4. Trạng thái VNPay Sandbox thật & giới hạn chưa chạy
- **Chuyển khoản + VietQR cục bộ + đối chiếu + VNPay PAY 2.1.0 giả lập/signed-callback:** **ĐẠT** trên PostgreSQL 18 cô lập và Chrome thật.
- **VNPay Sandbox thật:** **CHƯA chạy** do chưa có credentials merchant sandbox thật. Khi sẵn sàng, cấu hình qua `.env` / biến bí mật:
  - Chuyển khoản: `BANK_TRANSFER_BANK_BIN`, `BANK_TRANSFER_BANK_CODE`, `BANK_TRANSFER_BANK_NAME`, `BANK_TRANSFER_ACCOUNT_NUMBER`, `BANK_TRANSFER_ACCOUNT_NAME`, `BANK_TRANSFER_COLLECTION_SCOPE` (`ORDER`).
  - VNPay Sandbox: `PAYMENT_PROVIDER=vnpay`, `VNP_TMN_CODE`, `VNP_HASH_SECRET`, `VNP_URL`, `VNP_RETURN_URL`, `VNP_IPN_URL` (HTTPS công khai cho IPN sandbox thật).
- Lưu ý môi trường Windows: `npx prisma generate` đã sinh lại toàn bộ client JS/TS (`index.js`, `index.d.ts`, `client.js`), riêng bước thay thế `query_engine-windows.dll.node` báo `EPERM` do một tiến trình `node.exe` nền cũ đang giữ lock DLL.
- Chưa chạy toàn bộ `orm.test.js` một lượt và chưa chạy runtime trực tiếp trên MySQL 8.
