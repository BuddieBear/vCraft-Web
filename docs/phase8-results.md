# Kết quả triển khai và kiểm thử Phase 8 · Vận hành và mở rộng có điều kiện

Nhánh làm việc: `feat/nha-xa-storefront-and-qa` (nối tiếp trực tiếp trên thay đổi Phase 4–7 trong worktree `vCraft-Web`).
Schema CSDL: **không cần migration mới** (`AuthSession`, `ArtisanProfile.id`, `retail_orders` từ Phase 7 đã đáp ứng đầy đủ).

## 1. Hạng mục đã triển khai

### Phiên đăng nhập & Đa tab (`B#3–#4`)
- **Backend (`users.repository.js`, `auth.service.js`, `auth.routes.js`):**
  - Bổ sung `GET /api/auth/sessions` (`Cache-Control: private, no-store`): trả danh sách phiên đang hoạt động của chính người dùng (`{ id, isCurrent, createdAt, expiresAt }`, không lộ `jti`).
  - Bổ sung `DELETE /api/auth/sessions/:id` (`Cache-Control: private, no-store`): thu hồi một phiên khác của chính người dùng và gọi `revokeSessionStreams(userId, jti)` ngắt SSE ngay lập tức; chặn `400 CANNOT_REVOKE_CURRENT_SESSION` khi cố thu hồi phiên hiện tại (bảo đảm dùng nút `Đăng xuất` duy nhất).
- **Frontend (`http.js`, `login.page.js`, `notification-bell.js`):**
  - **Giữ đúng 1 nút `Đăng xuất`** trong drawer tài khoản (không thêm nút "Đăng xuất mọi thiết bị"), tiếp tục lưu access token trong `sessionStorage` (không lưu token vào `localStorage`).
  - Thêm accordion **`Phiên đăng nhập đang hoạt động`** hiển thị `Phiên hiện tại` / `Phiên khác` kèm nút `Thu hồi phiên này` (xác nhận qua `ConfirmModal`) chỉ cho phiên khác.
  - Đồng bộ sự kiện thu hồi vô danh qua `BroadcastChannel("vcraft-session-events")` (không chứa token/userId) và sự kiện `vcraft:session-expired` giúp các tab còn lại tự kiểm tra lại `/auth/me`, đóng SSE (kể cả khi đang `pausedForHidden`), dọn badge về `0` và hiện thông báo hết hạn/thu hồi rõ ràng.

### MySQL Adapter & Parity (`B#18`)
- **`backend/src/database/mysql.js` & `backend/src/database/adapter.js`:**
  - Giữ PostgreSQL làm mặc định và giữ nguyên guard bảo mật chỉ chạy test cục bộ cho MySQL.
  - Bổ sung 8 row locks InnoDB an toàn (tổng **10/11 locks** cùng `lockRetailOrder` và `lockProductBatch`): `lockQuotation`, `lockArtisanAssignment`, `lockAssignment`, `lockActiveUserPassword`, `lockTradingArtisan`, `lockWorkshopForUser`, `lockWorkshopStates`, `lockBidWorkshops` (dùng `Prisma.join` và trả `[]` ngay khi mảng rỗng).
  - Nối `analytics: portable.analytics` cho dialect `mysql` (thuần Prisma + `Decimal` + `vietnamToday`).
  - Giữ `UNSUPPORTED_DATABASE_OPERATION` có chủ đích cho `lockBatchCode` (tránh session-level `GET_LOCK`) và 4 nhóm `*Search` đặc thù chưa kiểm thử runtime trên MySQL 8.
- **`docs/persistence-layer.md`:** cập nhật bảng đối chiếu tách bạch:
  - **5 luồng đã đạt parity runtime trên MySQL 8.0.43** (`catalog`, `cart`, `checkout`, `cancellation restores stock once`, `concurrent checkout on two live connections`).
  - **Các operation mới kiểm chứng unit test** (`10/11` row locks InnoDB + `portable.analytics` + `productSearch` + `health`).
  - **Các luồng chưa kiểm thử runtime trên MySQL 8** (đặt sỉ/đấu thầu/phân bổ, quản trị xưởng & tin tức, tìm kiếm theo vai trò, dashboard thống kê runtime, tạo lô `lockBatchCode`, thanh toán VNPay/chuyển khoản).

### SEO Hồ sơ xưởng đã xác minh & Sitemap (`B#18`)
- **URL chuẩn:** `/ho-so-xuong/:id` (UUID chuẩn RFC), tách biệt với `/ho-so-xuong/co-so/:slug` của cơ sở tham khảo.
- **Backend (`artisans.repository.js`, `artisans.service.js`, `sitemap.service.js`, `presenters/seo.js`, `routes/site.routes.js`):**
  - Chỉ đưa các xưởng thỏa `publicStorefront` (`APPROVED`, `!isSuspended`, `isActive`, `ARTISAN`, loại bỏ hoàn toàn dữ liệu thử `@nhaxa.example`) vào `sitemap.xml` và trang `/ho-so-xuong/:id` (`200` + `<title>` + `<meta description>` + `<link rel="canonical">`).
  - Xưởng demo hoặc UUID lỗi trả HTTP `404` kèm `noindex` và vắng mặt khỏi `sitemap.xml`.
  - `GET /ho-so-xuong?xuong=:id` tự động chuyển hướng **`308 Permanent Redirect`** sang `/ho-so-xuong/:id` nếu là xưởng storefront hợp lệ.
- **Frontend (`site-paths.js`, `main.js` và 6 trang):** bổ sung helper `verifiedWorkshopPath(id)` và cập nhật đủ 6 liên kết hồ sơ xưởng xác minh (`artisan-profile`, `admin-dashboard`, `artisan-map`, `my-workshop`, `product-detail`, `workshop-reference`), giữ nguyên các link bộ lọc danh mục `/danh-muc?mua=1&xuong=...`.

### Nghiệm thu chung, Diễn tập Migration & Kiểm tra cấu hình triển khai
- Đồng bộ `backend/tests/integration/guest-public-access-1-2.test.js:181` theo đặc tả Phase 4 (`GET /api/traceability/public/recent` trả `200` + mảng `data`; 4 đường dẫn cũ còn lại vẫn trả `404`).
- Thêm `scripts/check-deploy-env.js` (`npm run ops:check-env`): kiểm tra biến bắt buộc, `JWT_SECRET`, `TRUST_PROXY`, `CORS_ALLOWED_ORIGINS`, `SITE_CSP_REPORT_ONLY`, `PUBLIC_APP_URL`, `QR_BASE_URL`, `RESEND_API_KEY` + `PASSWORD_RESET_FROM`, `UPLOAD_DIR`, `BANK_TRANSFER_*`, `PAYMENT_PROVIDER`/`VNP_*`; tuyệt đối không in giá trị bí mật ra output.
- Thêm `scripts/rehearse-migration.js` (`npm run ops:rehearse-migration`): chỉ chấp nhận DB cục bộ có tiền tố `vcraft_orm_test_` / `vcraft_rehearsal_`, đếm số dòng các bảng lõi trước/sau `prisma migrate deploy` và in hướng dẫn khôi phục `pg_dump`/`pg_restore`.
- Cập nhật `docs/deploy.md`.

## 2. Kết quả kiểm thử thực tế
- **`npm run check:syntax`:** **341/341** file JS đạt.
- **`npm run test:unit`:** **391/391** đạt (`0` fail, `0` skipped), gồm `auth-session-sync.test.js`, `database-adapter.test.js`, `seo.test.js`, `deploy-env-check.test.js`, `architecture-boundaries.test.js`.
- **Tích hợp PostgreSQL 18 cô lập (`vcraft_orm_test_phase8_run`, 26/26 migrations, đã xóa DB sau khi chạy):** **6/6 suite đạt**:
  - `auth-sessions-phase8.test.js`: PASS (1/1)
  - `seo.test.js`: PASS (1/1)
  - `guest-public-access-1-2.test.js`: PASS (1/1)
  - `account-lifecycle-1-8.test.js`: PASS (1/1)
  - `artisan-map-1-12.test.js`: PASS (1/1)
  - `deploy-readiness.test.js`: PASS (3/3)
- **Diễn tập migration (`npm run ops:rehearse-migration` trên `vcraft_rehearsal_phase8`, đã xóa DB sau khi chạy):** PASS (`users: 7→7`, `artisan_profiles: 5→5`, `products: 24→24`, `product_batches: 4→4`, 0 mất dòng).
- **Kiểm tra cấu hình (`npm run ops:check-env` với mock production env):** `13 OK, 1 WARN (QR_BASE_URL), 0 ERROR`, không lộ secret.
- **Kiểm thử Chrome thật (`http://127.0.0.1:5199`, DB tạm `vcraft_phase8_ui`, `1440×900` & `360×800`):**
  - Guest: `/ho-so-xuong?xuong=63ee5fab-...` redirect chuẩn sang `/ho-so-xuong/63ee5fab-...` (HTTP `200`, canonical khớp, tiêu đề `Xưởng Lụa Xác Minh P8 · vCraft`); `/sitemap.xml` chứa xưởng xác minh công khai và loại bỏ xưởng demo `@nhaxa.example`.
  - Buyer: drawer tài khoản có **đúng 1 nút `Đăng xuất`**, accordion **`Phiên đăng nhập đang hoạt động`** gọi `GET /api/auth/sessions` (HTTP `200`), hiện `Phiên hiện tại` và 0 nút thu hồi trên phiên hiện tại.
  - Smoke Artisan (`/xuong-cua-toi`) và Admin (`/quan-tri`): tải sạch ở cả `1440×900` và `360×800`.
  - **0 lỗi console / JS**, **0 tràn ngang toàn trang**.

## 3. Hạng mục chưa chạy trong lượt này
- Chưa chạy toàn bộ `orm.test.js` (toàn bộ 30+ suite trong 1 lần) sau khi gộp tất cả thay đổi Phase 4–8.
- Chưa chạy runtime trực tiếp trên MySQL 8 cho các luồng ngoài 5 luồng P4 đã xác nhận.
- Chưa chạy kiểm thử preview trên môi trường triển khai thật với cấu hình domain HTTPS (`QR_BASE_URL`, `RESEND_API_KEY`, `VNP_*` sandbox thật).
