# Kết quả triển khai và kiểm thử Phase 6 · Danh mục, bản đồ, giao diện và thông báo

Nhánh làm việc: `feat/nha-xa-storefront-and-qa` (nối tiếp trực tiếp trên thay đổi Phase 4 và Phase 5 trong worktree `vCraft-Web`).
Schema CSDL: **không thay đổi Prisma schema / không cần migration mới**.

## 1. Hạng mục đã triển khai

### Trang công khai, Danh mục, Tồn kho/Số lượng & Dữ liệu 13 cơ sở (`A-M11/B-M16`, `B-M03`, `B-M10`, `B-L07`, `B-L14`, `B#15`)
- **`backend/src/data/workshop-references.js`:** sửa 3 mẫu khăn Vũ Việt Silk từ `unit: "mét dài"` sang `unit: "chiếc"`; sửa URL ảnh Thực Liên Silk bỏ dấu gạch chéo kép (`//uploadvnnews/...` → `/uploadvnnews/...`) và URL nguồn `/sunday/features/` → `/sunday-features/`; thêm `visitorStatusUnknown: true` cho `nhaxasilk`, `son-thuy-silk`, `thuc-lien-silk`. Giữ nguyên quy tắc không bịa tọa độ chưa có nguồn.
- **`frontend/src/pages/product-detail.page.js`, `catalog.page.js` & CSS tương ứng:** giữ khung placeholder tiếng Việt (`"Chưa có ảnh sản phẩm"`) khi thiếu ảnh, tuyệt đối không sinh `src=""`.
- **`frontend/src/pages/product-detail.page.js` & `frontend/src/data/guest-cart.js`:** hiển thị tồn kho còn lại và bộ chọn số lượng thân thiện bàn phím (`−`, `<input type="number" min="1" max="...">`, `+`) cho sản phẩm `FIXED`; mở rộng `addGuestCartItem(product, storage, quantity = 1)` giữ tương thích ngược.
- **Copy `CONTACT` theo vai trò & an toàn referrer/listener:** tách `getDetailRoleNote` (không báo nhầm `"mua lẻ"` cho Artisan/Admin, bỏ lặp nhãn `"Liên hệ"`), bọc `new URL(document.referrer)` trong `try/catch`, hủy đăng ký `account.onChange` và lifecycle listener khi retry hoặc rời trang.

### Bản đồ, Số đếm KPI & Cơ sở tham khảo (`A-M02/B-M05`, `A-M10/B-M15`, `A-L01`, `B#12`)
- **`backend/src/repositories/admin-analytics.repository.js` & `frontend/src/pages/admin-dashboard.page.js`:** bổ sung `storefrontVisible` và `referenceCount` (giữ nguyên toàn bộ trường cũ của `workshops`), ghi rõ phạm vi trên KPI: **Xưởng có tài khoản đã duyệt** / **Hiển thị công khai trên gian hàng** / **Cơ sở tham khảo làng nghề** / **Đón khách (tài khoản xác minh)**.
- **`frontend/src/pages/artisan-map.page.js` & `frontend/src/styles/phase5-discovery.css`:** tách class `.map-visitor-badge.is-unknown` màu trung tính cho `"Chưa xác minh lịch đón khách"`; cấu hình `popupOptions` thích ứng màn hẹp (`<= 250px` trên 360px, `autoPan`, tránh che ghim #3 và địa danh); chống rớt lẻ chữ ở `.map-visit-filter`.
- **`frontend/src/pages/workshop-reference.page.js` & `frontend/src/pages/artisan-profile.page.js`:** chuẩn hóa khung logo `.is-workshop-logo` (`aspect-ratio: 16 / 9`, `object-fit: contain`), chỉ gộp hồ sơ tham khảo khi có `verifiedAccountId` tường minh và hiển thị ghi chú tách biệt minh bạch `.reference-verification-note`.

### Trang chủ, Điều hướng, Chuông & Phân trang Thông báo (`A-M07/B-M12/B-L13`, `A-L02–L08`, `B-L08`, `B-L09`, `B-L11`, `B-L12`, `B-L14`)
- **`frontend/src/pages/home.page.js` & `frontend/src/styles/main.css`:** chỉ slide 1 dùng `<h1>`, slide 2–3 dùng `<h2>` (giữ `inert`); bỏ delay ẩn `opacity: 0` trên slide đầu để tránh flash nền; chuyển breakpoint ẩn nhãn `"Đăng nhập"` từ `1360px` xuống `960px`.
- **`backend/src/routes/site.routes.js`:** sửa HTTP `Link` preload của `/` sang ảnh LCP slide 1 (`hero-loom.webp`, `imagesrcset` 640w/1280w).
- **`frontend/src/main.js`, `components/notification-bell.js`, `pages/wholesale.page.js`, `pages/wholesale/artisan.js`, `pages/wholesale/journal.js`:** sửa `aria-current` của `"Đặt sỉ"` không gạch nhầm khi `BUYER` mở `/dau-thau`; thống nhất nhãn `"Đơn bán lẻ"`; CTA empty state của chuông theo đúng vai trò (`ADMIN`/`ARTISAN`/`BUYER`); ẩn nút thừa trên thẻ lỗi 403; empty state nghệ nhân trỏ `/dau-thau#dau-thau`; thêm link trực tiếp `/trace/batch/:code` trên `/nhat-ky-lo/don-si/:id`.
- **`backend/src/routes/notifications.routes.js` & `frontend/src/pages/notifications.page.js`:** hợp nhất phân trang thông báo với `listPage` trả `{ data, pagination: { page, limit, hasNext } }`.

### Form, Dialog, Toast, Seller Order Card & QR Base URL (`A-H03/B-H06`, `A-M06/B-M11`, `B-L01`, `B-L07`, `A-L07`, `B-L10`, `B-L15`, `B-L16`)
- **`frontend/src/pages/my-workshop.page.js` & `phase4-workspaces.css`:** bọc `Xem trang sản phẩm` / `Ẩn sản phẩm` trong `.trade-toolbar.product-manage-actions`; bỏ lặp `"Liên hệ"` (chỉ hiện badge `"Báo giá liên hệ"`); thêm gợi ý tiếng Việt cho 4 `<input type="file">`; căn thẳng checkbox `.trade-list-section .trade-choice`; căn giữa `.quote-detail`.
- **`frontend/src/pages/cart.page.js` & `phase3-cart.css`:** mở rộng `cart.add(product, quantity = 1)`, thêm `aria-expanded` cho nút `"Xem đơn hàng"` / `"Ẩn đơn hàng"`; neo `#cart-dialog .toast-stack` lên góc trên để không che ô ghi chú và nút đặt hàng.
- **`frontend/src/pages/retail-orders.page.js`, `account-orders.css` & `retail/order-card.js`:** hiện nhãn `"Sắp xếp"` thoáng cho `<select>`; giữ chính sách tối thiểu hóa dữ liệu (không hiển thị email tài khoản Buyer trên thẻ đơn của Seller).
- **`backend/src/config/trace-url.js`:** ưu tiên `QR_BASE_URL` → `publicOrigin(parsePort()) + "/trace"` (từ `PUBLIC_APP_URL`) → fallback loopback dev/test.

## 2. Lỗi cập nhật trong lúc tích hợp
- Cập nhật assertion preload trên `/` trong `backend/tests/unit/asset-caching.test.js:59` từ `nha-xa-weaver.webp` sang `hero-loom.webp`.

## 3. Kết quả kiểm thử thực tế
- **`npm run check:syntax`:** **325/325** file JS đạt.
- **`npm run test:unit`** (với `DATABASE_URL` trỏ PostgreSQL 18 `127.0.0.1:55439`): **353/353** bài đạt (`0` fail, `0` skipped).
- **Kiểm thử tích hợp PostgreSQL 18 cô lập (`vcraft_orm_test_phase6_run`, 25/25 migrations, đã xóa DB sau khi chạy):** **6/7 suite đạt**:
  - `admin-analytics-and-sse.test.js`: PASS (2/2)
  - `admin-dashboard-news-1-11.test.js`: PASS (3/3)
  - `artisan-map-1-12.test.js`: PASS
  - `traceability-private-qr.test.js`: PASS
  - `retail-checkout-1-9.test.js`: PASS
  - `catalog-filter-1-4.test.js`: PASS
  - `guest-public-access-1-2.test.js`: **lệch kỳ vọng có sẵn từ Phase 4** tại dòng 181 (`/traceability/public/recent` đã trả `200` sau khi Phase 4 mở danh sách lô công khai, trong khi test cũ từ Phase 1 còn assert `404`). Không phải lỗi hồi quy của Phase 6.
- **Kiểm thử Chrome thật (`http://127.0.0.1:5197`, DB tạm `vcraft_phase6_ui`, `1440×900` & `360×800`):**
  - **0 lỗi console / JS chưa bắt** và **0 tràn ngang toàn trang** ở mọi trang đã kiểm tra trên cả 2 viewport (`<= 1424.8px` ở 1440px, `<= 344.8px` ở 360px).
  - Guest `/`: đúng 1 `<h1>`, hiện rõ nút `"Đăng nhập"` ở `1440×900`.
  - Guest `/ban-do`: hiển thị 11 nhãn `.is-unknown`, popup `"Vũ Việt Silk"` gọn trong khung ở cả 2 viewport.
  - Guest `/ho-so-xuong`: 13 khung ảnh/logo đều tỷ lệ (`291×163.7px`), trang chi tiết hiện rõ ghi chú tách biệt minh bạch.
  - Buyer `/dau-thau` (403): ẩn nút thừa, `"Đặt sỉ"` không có `aria-current`; giỏ hàng đồng bộ `aria-expanded` cho `"Xem đơn hàng"` / `"Ẩn đơn hàng"`.
  - Artisan `/xuong-cua-toi`: nút `.product-manage-actions` thẳng hàng, checkbox thẳng hàng, chuông trống CTA về `/xuong-cua-toi`.
  - Admin `/quan-tri`: tách rõ phạm vi KPI (`5` tài khoản đã duyệt, `0` công khai gian hàng, `13` tham khảo, `0` đón khách); `/don-ban-le` thống nhất tiêu đề & `<select>` `"Sắp xếp"`; `/thong-bao` hiển thị sạch.

## 4. Ghi chú giới hạn kiểm thử trực tiếp
- Dữ liệu seed mặc định có `0` xưởng bật hiển thị storefront công khai và `0` sản phẩm `CONTACT` của `Xưởng Nếp Vân`, nên các luồng UI tương tác trên trang `/san-pham/:slug` (`FIXED` stepper, thêm `2` vào giỏ, toast góc trên `#cart-dialog`) và chống lặp chữ `"Liên hệ"` được kiểm chứng qua unit test (`phase6-product-detail.test.js`, `phase6-forms-toast-cart.test.js`).
- Chưa chạy toàn bộ `orm.test.js` một lượt và chưa chạy runtime trực tiếp trên MySQL 8.
- Lưu ý nhỏ khi resize live từ desktop xuống 360px không reload trên `/ban-do`: Leaflet giữ tooltip/popup cũ ở vị trí trước khi resize; khi tải trực tiếp ở `360×800` popup hiển thị gọn trong khung.
