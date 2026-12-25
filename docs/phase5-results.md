# Kết quả triển khai và kiểm thử Phase 5 · Đánh giá, duyệt xưởng và quản trị

Nhánh làm việc: `feat/nha-xa-storefront-and-qa` (trên nền Phase 4 chưa commit trong worktree `vCraft-Web`).
Schema CSDL: **không thay đổi Prisma schema / không cần migration mới**, giữ tương thích `mysql-schema.test.js`.

## 1. Hạng mục đã triển khai

### Đánh giá (`B-M02`, `B#9`, `B#10`, `B#11`)
- **`B-M02` (Hiển thị lỗi validation trong giỏ & trang đơn hàng):** `frontend/src/pages/reviews.page.js` cuộn chính phần tử `.field-error` vào tầm nhìn (`scrollIntoView({ block: "nearest" })`) khi gửi nhận xét rỗng/khoảng trắng; bổ sung spacing/scroll-margin trong `frontend/src/styles/phase3-cart.css`.
- **`B#10` (Đơn nhiều xưởng theo từng phần xưởng):** bỏ kiểm tra cứng `status === "DELIVERED"` và `paymentStatus === "PAID"` ở cấp đơn cha `RetailOrder`; đồng bộ cả `backend/src/repositories/reviews.repository.js` và `frontend/src/pages/cart/orders.js` chỉ kiểm tra trực tiếp từng `RetailFulfillment` (`DELIVERED` & `PAID`).
- **`B#9` (Đánh giá cho Nghệ nhân trong `/xuong-cua-toi`):** bổ sung `GET /api/reviews/mine` (role `ARTISAN`, `Cache-Control: private, no-store`, không lọc `tradingWorkshop` để xưởng bị đình chỉ/chờ duyệt vẫn xem được đánh giá); mở rộng `frontend/src/components/public-reviews.js` hỗ trợ `{ mine: true }` và gắn vào `frontend/src/pages/my-workshop.page.js`.
- **`B#11` (Sửa / xóa đánh giá & kiểm duyệt Admin):** bổ sung `PATCH /api/reviews/:id` (tác giả `BUYER`) và `DELETE /api/reviews/:id` (tác giả `BUYER` hoặc `ADMIN` có ghi `AuditLog` `REVIEW_DELETED` trong cùng transaction). Trigger DB hiện có tự cập nhật lại điểm trung bình và tổng số đánh giá. Hỗ trợ nút `Xóa đánh giá` với `ConfirmModal` cho `ADMIN`.

### Duyệt xưởng & Hồ sơ xưởng (`A-M04/B-M07`, `A-L09/B-M17`, `A-L10`, `B-L05`, `B-L06`)
- **`B-L05` (Bảng so sánh Trước/Sau & thông báo từ chối đổi định danh):** `frontend/src/pages/admin.page.js` hiển thị bảng so sánh `Hiện tại` vs `Đề nghị mới` (highlight dòng thay đổi + badge `Thay đổi`), nút `Từ chối thay đổi` và thông báo `"Đã từ chối thay đổi định danh. Xưởng vẫn giữ trạng thái đang hoạt động."`. `frontend/src/components/workshop-status.js` hiển thị lý do từ chối đổi định danh khi xưởng vẫn `APPROVED`.
- **`B-L06` (Xác nhận trước khi mở lại xưởng):** bắt buộc mở `ConfirmModal` cho cả `Đình chỉ xưởng` và `Mở lại xưởng` trong `frontend/src/pages/admin.page.js`.
- **`A-L09/B-M17` (Chống request ghi lặp & xung đột hai phiên):** thêm cờ guard `confirming` chống bấm đúp mở chồng modal/gửi lặp trên `admin.page.js`; mở rộng `POST /api/artisans/me/resubmit` nhận `expectedVersion` tùy chọn (`409 WORKSHOP_CHANGED` khi lệch `reviewVersion`).
- **`A-M04/B-M07` (Feedback form hồ sơ xưởng):** `my-workshop.page.js` phân biệt thông báo lưu thường vs gửi đề nghị đổi định danh chờ BQL duyệt, hiển thị inline feedback ngay cạnh form sau khi reload.
- **`A-L10` (Công cụ chọn tọa độ):** thêm `frontend/src/components/coordinate-picker.js` dùng chung cho form hồ sơ xưởng (`my-workshop.page.js`) và form cấp tài khoản nghệ nhân (`admin.page.js`), có nút chọn nhanh trung tâm làng lụa Nha Xá (`20.66024`, `106.02325`) kèm nhãn rõ là tọa độ khu vực và nút lấy vị trí hiện tại.

### Tin tức & Bản nháp (`B-L04`)
- **`backend/src/routes/news.routes.js`, `news.service.js`, `news.repository.js`:** thêm `PATCH /api/news/:id`, khóa điều kiện hiển thị công khai `publishedAt: { not: null, lte: now }`, và bảo toàn nguyên vẹn `publishedAt` gốc (đủ giây/ms) khi cập nhật không gửi trường `publishedAt`.
- **`frontend/src/pages/news.page.js`:** tách rõ hai nút `Lưu nháp` (luôn gửi `publishedAt: null`) và `Đăng bài` / `Cập nhật bài viết` (dùng chung `submit-guard`), phân biệt thông báo `"Đã lưu bản nháp."`, `"Đã đăng bài viết."`, `"Đã cập nhật bài viết."`.

### Quản trị mở rộng (`B#17`)
- Bổ sung `backend/src/repositories/admin-ops.repository.js`, `backend/src/services/admin-ops.service.js`, mở rộng `backend/src/repositories/audit-log.repository.js` và `backend/src/routes/admin.routes.js` với 9 endpoint quản trị (`ADMIN`, `Cache-Control: private, no-store`, phân trang đúng biên):
  1. `GET /api/admin/audit-logs` (đọc nhật ký hệ thống có phân trang và lọc).
  2. `GET /api/admin/buyers`, `PATCH /api/admin/buyers/:id/status` (khóa/mở khóa tài khoản `BUYER`, thu hồi toàn bộ phiên và token đặt lại mật khẩu khi khóa, ghi `AuditLog`).
  3. `GET /api/admin/products`, `PATCH /api/admin/products/:id/visibility` (ẩn/hiện sản phẩm vi phạm, tăng `revision`, ghi `AuditLog`, gửi thông báo chủ xưởng).
  4. `GET/POST/PATCH/DELETE /api/admin/categories` (CRUD danh mục, kiểm tra trùng `slug`/`name`, chặn xóa `409 CATEGORY_IN_USE` khi còn sản phẩm, ghi `AuditLog`).
- Bổ sung trang `/quan-tri-he-thong` (`frontend/src/pages/admin-system.page.js`), mục `Hệ thống` trong `backoffice-nav.js`, route trong `site-paths.js` và `main.js`.

## 2. Lỗi phát hiện và đã sửa trong lúc tích hợp / kiểm thử
1. **Thứ tự middleware `Cache-Control` trên `reviews.routes.js`:** chuyển `privateNoStore` chạy sau `authenticate` để phản hồi đã xác thực trả `private, no-store` (trong khi `401 UNAUTHENTICATED` giữ `no-store`).
2. **Fixture cũ `artisan-workshop-1-10.test.js`:** sửa `stockQuantity: 5` thành `1` (giữ `isUniquePiece: true`) để khớp ràng buộc tồn kho độc bản từ Phase 4 (`B#16`).
3. **Test `confirm-modal.test.js`:** cập nhật assertion theo yêu cầu `B-L06` (cả đình chỉ lẫn mở lại xưởng đều yêu cầu xác nhận `ConfirmModal`).
4. **Ràng buộc `chk_artisan_suspension_requires_approval` trong `phase5-reviews.test.js`:** tách ca kiểm thử xưởng `APPROVED` + `isSuspended: true` và xưởng `PENDING` + `isSuspended: false`.
5. **Tràn ngang `360×800` trên `/quan-tri-he-thong`:** bổ sung class `phase4-dashboard-page` cho section và đặt `grid-template-columns: minmax(0, 1fr)` cho `.dashboard-panel`, `min-width: 0; max-width: 100%` cho `.dashboard-panel > *`, `flex-wrap: wrap` cho `.dashboard-panel .trade-toolbar`, và `overflow-x: auto` cho `.dashboard-table-wrap` trong `frontend/src/styles/phase4-workspaces.css`.

## 3. Kết quả kiểm thử thực tế
- **`npm run check:syntax`:** **318/318** file JS đạt.
- **`npm run test:unit`** (với `DATABASE_URL` trỏ PostgreSQL 18 `127.0.0.1:55439`): **321/321** bài đạt (`0` fail, `0` skipped).
- **Kiểm thử tích hợp PostgreSQL 18 cô lập (`vcraft_orm_test_phase5_run`, 25/25 migrations, đã xóa DB sau khi chạy):** **8/8 suite đạt**:
  - `phase5-reviews.test.js`: PASS
  - `phase5-workshop-review.test.js`: PASS
  - `phase5-news-draft.test.js`: PASS (3/3)
  - `phase5-admin-ops.test.js`: PASS
  - `verified-reviews-1-13.test.js`: PASS
  - `admin-artisan-filter-1-5.test.js`: PASS
  - `admin-dashboard-news-1-11.test.js`: PASS (3/3)
  - `artisan-workshop-1-10.test.js`: PASS
- **Kiểm thử trình duyệt Chrome thật (`http://127.0.0.1:5196`, DB tạm `vcraft_phase5_ui`, `1440×900` & `360×800`):**
  - Buyer (`VC-P5-UI-01`): `B#10` chỉ mở form đánh giá cho `Xưởng Nếp Vân` (đã giao & đã thu tiền), `B-M02` báo lỗi rõ khi gửi toàn khoảng trắng trên cả 2 viewport.
  - Artisan (`/xuong-cua-toi`): `B#9` hiện `5 / 5` và nhận xét vừa gửi; `A-L10` điền `20.66024`, `106.02325` kèm nhãn tọa độ khu vực.
  - Admin (`/quan-ly-xuong`, `/tin-tuc`, `/quan-tri-he-thong`) & Guest (`/tin-tuc`): `B-L05` bảng Trước/Sau + từ chối giữ hoạt động, `B-L06` `ConfirmModal` khi `Mở lại xưởng` (nút đóng `Quay lại`), `A-L10` trên form cấp tài khoản, `B-L04` lưu nháp ẩn khỏi Guest, `B#17` đủ 4 tab phân trang đúng biên.
  - Kiểm tra lại `/quan-tri-he-thong` sau sửa CSS tại `360×800`: **0 tràn ngang toàn trang** trên cả 4 tab (`html/body/main = 345px`, `.dashboard-table-wrap = 279px` cuộn ngang nội bộ).
  - **0 lỗi console / JS chưa bắt** xuyên suốt phiên.

## 4. Hạng mục chưa chạy trong lượt này
- Chưa chạy toàn bộ `backend/tests/integration/orm.test.js` (toàn bộ 30+ suite end-to-end trong một lần). Đã đăng ký đủ 4 suite Phase 5 mới vào `orm.test.js`.
- Chưa chạy kiểm thử runtime trực tiếp trên MySQL 8 (chỉ giữ tương thích schema qua `mysql-schema.test.js` trong `npm run test:unit`).
- Chưa triển khai tính năng Nghệ nhân phản hồi công khai dưới đánh giá (cần thêm 2 cột nullable vào Prisma + MySQL DDL nếu làm ở lượt mở rộng sau).
