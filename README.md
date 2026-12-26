# vCraft - Nền Tảng Triển Lãm Số & Giao Thương Làng Nghề Truyền Thống

> **Học phần**: INT3306 - Phát triển ứng dụng Web (Fall 2026, VNU-UET)  
> **Bối cảnh demo** là **làng lụa Nha Xá, phường Duy Tân, tỉnh Ninh Bình**.<br>
> **Repository**: [https://github.com/BuddieBear/vCraft-Web](https://github.com/BuddieBear/vCraft-Web)  
> **Quy ước Commit**: [Conventional Commits](https://gist.github.com/qoomon/5dfcdf8eec66a051ecd85625518cfd13)

---

## 1. Giới Thiệu Tổng Quan

**vCraft** là nền tảng web được thiết kế riêng cho Ban quản lý (BQL) và các hộ gia đình nghệ nhân của một làng nghề truyền thống. Thay vì chỉ là sàn thương mại điện tử thông thường, hệ thống tập trung vào:
1. **Triển lãm số (Digital Exhibition)**: Tôn vinh câu chuyện văn hóa, tác phẩm độc bản và tiểu sử các nghệ nhân lão thành.
2. **Nhật ký lô và mã QR**. Khách có thể quét QR hoặc nhập mã tại [/nhat-ky-lo](http://127.0.0.1:5000/nhat-ky-lo) để xem công đoạn, ngày ghi và ảnh. Dữ liệu seed không còn tạo sẵn lô mặc định `NX-001`..`NX-004`; để thử tra cứu, dùng mã lô thật do nghệ nhân tạo tại [/xuong-cua-toi](http://127.0.0.1:5000/xuong-cua-toi) rồi mở nhanh bằng `/nhat-ky-lo?lo=<mã>` hoặc `/trace/batch/<mã>`. Xem [hướng dẫn nâng cấp](docs/api.md#cập-nhật-truy-xuất-lô-công-khai).
3. **Bản đồ tương tác làng nghề (Interactive Map)**: Định vị GPS các xưởng dệt, hỗ trợ du khách xem thông tin, giờ mở cửa và trạng thái đón khách trải nghiệm.
4. **Song hành 2 mô hình giao thương**:
   - **B2C (Bán lẻ)**: Giỏ hàng, đơn hàng lẻ, theo dõi giao hàng và đánh giá chất lượng sản phẩm.
   - **B2B (Mua sỉ / Đặt may lớn)**: Xử lý chu trình trạng thái đấu thầu phức tạp (*Quotation State Machine: Draft $\rightarrow$ Sent $\rightarrow$ Bidding $\rightarrow$ Buyer Accepted $\rightarrow$ In Production $\rightarrow$ Delivered*) và cơ chế phân bổ đơn hàng cho nhiều hộ dệt cùng thực hiện.

---

## 🏆 Đối chiếu 9 tiêu chí chấm điểm INT3306

**P.1 · Hướng dẫn chấm nhanh.** Sau khi [khởi tạo PostgreSQL](#4-khởi-tạo-postgresql-phát-triển) và [chạy ứng dụng](#5-chạy-api-danh-mục), mở [trang chủ](http://127.0.0.1:5000/) hoặc [đăng nhập](http://127.0.0.1:5000/dang-nhap). Các liên kết demo dùng cổng mặc định 5000. Nếu dùng máy chủ khác, mở đường dẫn tương ứng trên máy chủ đó. Thay `:slug` hoặc `:code` bằng định danh lấy từ giao diện. Dữ liệu seed không còn tạo sẵn lô mặc định `NX-001`..`NX-004`; để thử tra cứu nhật ký lô, dùng mã lô thật do nghệ nhân tạo tại [/xuong-cua-toi](http://127.0.0.1:5000/xuong-cua-toi) (có thể mở nhanh qua `/nhat-ky-lo?lo=<mã>` hoặc `/trace/batch/<mã>`).

### Bảng đối chiếu

| Tiêu chí | Trọng số | Nội dung đã triển khai | URL kiểm tra | File chứng minh | Test liên quan | Vai trò |
| --- | ---: | --- | --- | --- | --- | --- |
| 1. Chức năng và các tính năng đã cài đặt | 0.35 | Theo dõi đơn qua nhật ký lô, mua lẻ, đặt sỉ, chào giá và quản trị | `/nhat-ky-lo`, `/dat-si` | [Giỏ hàng](frontend/src/pages/cart.page.js) · [Đặt sỉ](frontend/src/pages/wholesale.page.js) | [Bán lẻ](backend/tests/integration/retail-checkout-1-9.test.js) · [Đơn sỉ và QR](backend/tests/integration/wholesale-batch-e2e.test.js) | Guest, BUYER, ARTISAN, ADMIN |
| 2. Thiết kế logic và dễ sử dụng | 0.10 | Xác nhận thao tác, thông báo, điều hướng bằng phím | `/danh-muc` → giỏ hàng | [Hộp thoại](frontend/src/components/dialog-ux.js) · [Thông báo](frontend/src/components/toast.js) | [Focus và Escape](frontend/tests/dialog-ux.test.js) | Tất cả |
| 3. Giao diện responsive, hiện đại và có bản sắc | 0.20 | Họa tiết lụa, thanh đầu trang khi cuộn, menu di động | `/`, `/ban-do` | [Huy hiệu lụa](frontend/src/components/silk-emblem.js) · [CSS](frontend/src/styles/main.css) | [Menu](frontend/tests/mobile-menu.test.js) · [Tương phản](frontend/tests/contrast-tokens.test.js) | Tất cả |
| 4. Hiệu năng AJAX, Fetch và cập nhật DOM | 0.10 | Hủy tìm kiếm cũ, cập nhật danh sách tại chỗ, nhận thông báo SSE | `/danh-muc?mua=1`, `/thong-bao` | [Điều phối request](frontend/src/components/async-control.js) · [DOM](frontend/src/components/partial-updates.js) | [Tìm kiếm](frontend/tests/async-control.test.js) · [SSE](frontend/tests/sse-lifecycle.test.js) | Guest tìm kiếm, tài khoản đã đăng nhập xem thông báo |
| 5. Phong cách lập trình và kiến trúc | 0.05 | Tách giao diện, nghiệp vụ, truy vấn và định dạng kết quả | `/api/products` | [Kiến trúc](ARCHITECTURE.md) · [Sản phẩm](backend/src/routes/products.routes.js) | [Ranh giới tầng](backend/tests/unit/architecture-boundaries.test.js) | Guest, người đọc mã |
| 6. Xử lý nhập liệu | 0.05 | Kiểm tra, tự điền, gợi ý, chuyển đổi dữ liệu | `/dang-nhap`, `/dat-si`, giỏ hàng | [Lỗi từng ô](frontend/src/components/form-errors.js) · [Người nhận](frontend/src/pages/cart/recipients.js) | [Validation](backend/tests/integration/input-validation-6-1.test.js) · [Tự điền](frontend/tests/recent-recipients.test.js) | Guest, BUYER, ARTISAN |
| 7. An ninh | 0.05 | Xác thực, thu hồi phiên, phân quyền theo vai trò và tài nguyên | `/dang-nhap`, `/trace/batch/:code` | [Phiên](backend/src/services/auth.service.js) · [Quyền xem lô](backend/src/repositories/traceability.repository.js) | [Phiên](backend/tests/integration/account-lifecycle-1-8.test.js) · [QR công khai](backend/tests/integration/traceability-private-qr.test.js) | Khách xem nhật ký, xưởng phụ trách cập nhật |
| 8. Viết lại và định tuyến URL | 0.05 | Chuẩn hóa đường dẫn, tương thích URL cũ, 404 và SEO | `/Danh-Muc`, `/sitemap.xml` | [Định tuyến](backend/src/routes/site.routes.js) · [Metadata](backend/src/presenters/seo.js) | [HTTP](backend/tests/integration/features.test.js) · [SEO](backend/tests/integration/seo.test.js) | Guest |
| 9. Thao tác cơ sở dữ liệu và độc lập hệ quản trị | 0.05 | Prisma, Repository và bộ điều hợp truy vấn theo hệ quản trị | `/api/health`, `/quan-tri` | [Adapter](backend/src/database/adapter.js) · [SQL PostgreSQL](backend/src/database/postgresql/) | [Adapter](backend/tests/unit/database-adapter.test.js) · [Giao dịch](backend/tests/integration/persistence.test.js) | Guest, ADMIN |

**Tổng trọng số 1.00.** Xem [tài khoản demo](#tài-khoản-và-dữ-liệu-demo), [10 bước kiểm tra](#kịch-bản-kiểm-tra-nhanh-cho-giảng-viên) và [kết quả đo](#bằng-chứng-kiểm-thử).

### Tài khoản và dữ liệu demo

Trên cơ sở dữ liệu demo riêng, đặt `SEED_DEMO_PASSWORD` (12–72 byte UTF-8) theo [hướng dẫn triển khai](docs/deploy.md) rồi chạy `npm run db:seed` ở môi trường phát triển. Người phụ trách demo cung cấp mật khẩu qua kênh riêng. [Seed](prisma/seed.js) giữ mật khẩu và trạng thái hồ sơ đã có khi chạy lại.

| Vai trò | Định danh | Cách lấy mật khẩu |
| --- | --- | --- |
| ADMIN | `admin@nhaxa.example` hoặc `admin` | Giá trị `SEED_DEMO_PASSWORD` lúc tạo tài khoản |
| BUYER | `buyer@nhaxa.example` hoặc `buyer` | Giá trị `SEED_DEMO_PASSWORD` lúc tạo tài khoản |
| ARTISAN | `nep-van@nhaxa.example` hoặc `nep-van` | Giá trị `SEED_DEMO_PASSWORD` lúc tạo tài khoản |

Xưởng Nếp Vân được tạo với trạng thái `APPROVED`. Trước khi chào giá, kiểm tra tài khoản còn hoạt động và xưởng còn được phép giao dịch. Dùng chung một tab cho Guest và BUYER để kiểm tra chuyển giỏ. Mở ARTISAN và ADMIN trong hai hồ sơ trình duyệt riêng.

**Chuẩn bị bán lẻ.** [Danh mục mở bán](frontend/src/pages/catalog.page.js) gửi `storefront=true`. [Bộ lọc sản phẩm](backend/src/repositories/products.repository.js) loại các xưởng có email kết thúc bằng `@nhaxa.example`. ADMIN cấp tài khoản xưởng thử với miền email khác. ARTISAN hoàn thiện hồ sơ, chờ duyệt rồi đăng một sản phẩm công khai giá `FIXED` còn hàng. Dùng dữ liệu tổng hợp cho đơn và hồ sơ.

**Tổng duyệt nhiều vai trò.** Dùng bốn hồ sơ trình duyệt độc lập cho Guest chuyển sang BUYER, hai ARTISAN và ADMIN. Chuẩn bị hai xưởng đã duyệt có thể chào giá, một hồ sơ khác chờ duyệt, một bài tin công khai và một đơn lẻ chưa hủy có địa chỉ hợp lệ. Để thử chia đơn ở bước 5 và 7, gửi trực tiếp tới cả hai xưởng, nhận hai báo giá rồi chia 20 và 30 trên tổng 50. Xưởng nhận việc bắt đầu sản xuất, tạo lô và ghi công đoạn. BUYER mở nhật ký từ yêu cầu đã chốt. Thử mở QR bằng một phiên khách để kiểm tra nhật ký và ảnh công khai.

**Kiểm tra thay đổi giá.** BUYER mở giỏ bằng biểu tượng túi trên thanh đầu trang. ARTISAN đổi giá trước khi BUYER đặt hàng. Khi nhận `409 CART_CHANGED`, kiểm tra lại từng món, tổng tiền, địa chỉ và phương thức thanh toán. Chỉ đặt lại khi đồng ý và giỏ đủ hàng. Nếu giỏ đã trống, chọn **Xem đơn hàng** trong giỏ để kiểm tra trước. Trang `/don-ban-le` dành cho ARTISAN và ADMIN.

**Khôi phục sau demo.** Dùng PostgreSQL riêng và thư mục tải lên riêng. Trước buổi diễn tập, lưu bản sao DB và thư mục ảnh cùng thời điểm. Khi cần làm lại, dừng máy chủ demo, khôi phục bản sao vào DB mới và sao chép ảnh sang thư mục mới. Nếu bắt đầu từ DB rỗng, kiểm tra cả `DATABASE_URL` và `MIGRATION_DATABASE_URL` cùng trỏ đến DB demo mới, chạy `npm run db:migrate` rồi `npm run db:seed` và chuẩn bị lại dữ liệu bổ sung ở trên. Kiểm tra cấu hình ảnh, khởi động lại và mở `/api/health`. Seed lại trên DB cũ vẫn giữ các đơn đã tạo.

### Kịch bản kiểm tra nhanh cho giảng viên

| Bước | Vai trò | URL | Thao tác | Kết quả cần thấy |
| ---: | --- | --- | --- | --- |
| 1 | Guest | [Trang chủ](http://127.0.0.1:5000/) → [Mẫu](http://127.0.0.1:5000/danh-muc) → [Mở bán](http://127.0.0.1:5000/danh-muc?mua=1) | So sánh mẫu tham khảo với hàng mở bán. Thêm sản phẩm đã chuẩn bị vào giỏ. | Số lượng trong giỏ tăng. Khách có thể xem và thêm hàng trước khi đăng nhập. |
| 2 | Guest → BUYER | [/nhat-ky-lo](http://127.0.0.1:5000/nhat-ky-lo) | Nhập mã lô thật do nghệ nhân tạo tại [/xuong-cua-toi](http://127.0.0.1:5000/xuong-cua-toi) (hoặc mở nhanh `/nhat-ky-lo?lo=<mã>`, `/trace/batch/<mã>`) khi chưa đăng nhập; dữ liệu seed không còn tạo sẵn lô mặc định `NX-001`..`NX-004`. Sau đó đăng nhập bằng tài khoản đã chốt đơn sỉ. | Khách xem được lô theo mã. Tài khoản chỉ thấy danh sách đơn của mình. |
| 3 | Guest | [/tin-tuc](http://127.0.0.1:5000/tin-tuc) | ADMIN đăng trước một bài bằng **Đăng ngay**. Khách mở bài từ danh sách. | Trang `/tin-tuc/:slug` hiện tiêu đề và nội dung đã công bố. |
| 4 | BUYER | [/dang-nhap](http://127.0.0.1:5000/dang-nhap) → giỏ hàng | Đăng nhập từ giỏ. Bấm **Chọn thông tin từ đơn trước**, chọn người nhận, sửa địa chỉ và đặt hàng. Nếu chưa có lịch sử, đặt đơn đầu bằng tay rồi thêm hàng lần nữa. | Giỏ được đồng bộ. Người mua kiểm tra được thông tin trước khi gửi và thấy đơn trong lịch sử. |
| 5 | BUYER | [/dat-si](http://127.0.0.1:5000/dat-si) | Nhập tên và yêu cầu sản phẩm, chọn nhanh 50, đặt ngày cần hàng trong tương lai. Chọn trực tiếp Nếp Vân và gửi. | Yêu cầu đã gửi xuất hiện trong danh sách. Xưởng được chọn có thể chào giá. |
| 6 | ARTISAN | [/xuong-cua-toi](http://127.0.0.1:5000/xuong-cua-toi) | Mở sản phẩm của xưởng, tạo lô với mã mới, ghi ngày, tên và ghi chú của công đoạn đầu. | Lô hiển thị công đoạn vừa ghi. Có thể tra mã công khai khi sản phẩm đủ điều kiện. |
| 7 | ARTISAN | [/dau-thau](http://127.0.0.1:5000/dau-thau) | Dùng Nếp Vân mở yêu cầu còn hạn ở bước 5, nhập giá và thời gian sản xuất rồi gửi. | BUYER mở lại yêu cầu và thấy báo giá của xưởng. |
| 8 | ADMIN | [/quan-tri](http://127.0.0.1:5000/quan-tri) | Đổi kỳ từ 7 sang 30 ngày, tải CSV hoặc JSON. | Chỉ số cập nhật theo kỳ. Tệp tải xuống chứa dữ liệu báo cáo. |
| 9 | ADMIN | [/quan-ly-xuong](http://127.0.0.1:5000/quan-ly-xuong) | Chuẩn bị một hồ sơ thử đang chờ duyệt. Lọc theo trạng thái, tìm tên xưởng rồi duyệt hoặc từ chối kèm lý do. | Trạng thái và bộ đếm cập nhật. Xưởng xem được kết quả xử lý. |
| 10 | Guest | [robots.txt](http://127.0.0.1:5000/robots.txt) · [Sitemap](http://127.0.0.1:5000/sitemap.xml) · [Thử 404](http://127.0.0.1:5000/san-pham/khong-ton-tai) | Mở từng URL và xem mã HTTP trong thẻ Network. Dùng slug chưa tồn tại. | Hai tài liệu đầu trả 200, trang lỗi tiếng Việt trả 404. |

### Kiểm tra sâu theo tiêu chí

- **Tiêu chí 1.** Khách xem [hỏi đáp](frontend/src/data/village-faq.js) ở `/gioi-thieu`, hồ sơ ở `/ho-so-xuong` và [bản đồ](frontend/src/pages/artisan-map.page.js) ở `/ban-do`. BUYER có đơn đã giao có thể [đánh giá giao dịch đã xác minh](backend/tests/integration/verified-reviews-1-13.test.js). Ở `/don-ban-le`, [nghệ nhân xem phần hàng của xưởng, ADMIN xem toàn đơn](backend/tests/integration/retail-order-filter-1-6.test.js). ADMIN còn có thể [quản lý tin](frontend/src/pages/news.page.js) và [điều phối yêu cầu sỉ](frontend/src/pages/wholesale/admin.js) khi người mua chọn phương án này.
- **Tiêu chí 2.** Dùng Tab để quan sát viền focus, mở giỏ rồi nhấn Escape để kiểm tra nơi nhận lại focus. Với đơn có thể hủy, mở [hộp xác nhận](frontend/src/components/confirm-modal.js) rồi chọn quay lại. Kiểm tra [điều hướng theo vai trò](frontend/src/components/backoffice-nav.js), [đường dẫn phân cấp](frontend/src/components/breadcrumb.js), [nút về đầu trang](frontend/src/components/scroll-to-top.js), [khung chờ và trạng thái rỗng](frontend/src/components/ui-states.js). Trong giỏ BUYER, kiểm tra `aria-expanded` của nút gợi ý và `role="status"` của thông báo trong cây trợ năng.
- **Tiêu chí 3.** Cuộn trang để xem [thanh đầu trang](frontend/src/components/sticky-header.js), bật `prefers-reduced-motion: reduce` để kiểm tra chuyển động của huy hiệu. Thu hẹp cửa sổ để thử menu, bản đồ và [trang 404](frontend/404.html). Các bài [kiểm tra nhãn tiếng Việt](frontend/tests/vietnamese-consistency.test.js) và tương phản chỉ bao phủ các trường hợp nêu trong test.
- **Tiêu chí 4.** Trong Network, gõ nhanh rồi xóa từ khóa. Kiểm tra debounce, hủy request cũ bằng AbortController và kết quả cuối trên DOM. Xem [cơ chế ngăn gửi trùng](frontend/src/components/submit-guard.js), [tải ảnh trì hoãn](frontend/tests/media-performance.test.js), [chuyển sang WebP](backend/src/services/media.service.js), [nén và cache](backend/src/app.js), [tải module theo trang](frontend/src/main.js). [Chuông thông báo](frontend/src/components/notification-bell.js) quản lý luồng SSE khi đổi phiên và rời trang.
- **Tiêu chí 5.** Theo đường đi của `GET /api/products` trong [backend](backend/src/), từ route, middleware và Zod qua controller, service, repository đến Prisma. Presenter chuẩn hóa dữ liệu trả về. Ở [frontend](frontend/src/), `pages/` điều phối màn hình, `components/` quản lý tương tác, `api/` gọi HTTP và `data/` chứa logic thuần.
- **Tiêu chí 6.** Thử mật khẩu có dấu để xem [giới hạn 12–72 byte UTF-8](frontend/src/data/password-policy.js) và [thanh đo](frontend/src/components/password-meter.js). Đối chiếu lỗi tại ô với [schema backend](backend/src/routes/schemas.js). Giỏ dùng hồ sơ và [gợi ý tối đa 5 người nhận từ 20 đơn gần nhất](frontend/src/data/recent-recipients.js). Gõ `lua` rồi dùng ↓ và Enter trong [gợi ý tìm kiếm](frontend/src/components/search-suggestions.js). Thử [chọn nhanh](frontend/src/components/quick-picks.js), [chuẩn hóa số điện thoại](frontend/src/data/input-values.js) và [xem trước tiền VND](frontend/src/components/money-preview.js).
- **Tiêu chí 7.** Đối chiếu băm bcrypt, [kiểm tra khóa ký JWT](backend/src/config/security.js), thu hồi phiên, [header bảo mật](backend/src/middlewares/security-headers.js) và [giới hạn tần suất](backend/src/middlewares/rate-limit.js). Nhật ký và ảnh đã lưu là công khai. Dữ liệu đơn hàng và quyền ghi nhật ký vẫn kiểm tra theo tài khoản. Xem thêm [kiểm tra ảnh tải lên](backend/src/services/media.service.js), [nhật ký thao tác](backend/src/repositories/audit-log.repository.js), [xử lý ô CSV](backend/src/services/csv.js) và [kiểm tra hiển thị văn bản và URL](frontend/tests/safe-rendering.test.js). Hàm [escapeHtml](frontend/src/data/formatters.js) mã hóa ký tự đặc biệt để văn bản hiển thị đúng khi chèn vào HTML.
- **Tiêu chí 8.** `/Danh-Muc` và `/danh-muc/` trả 308 về `/danh-muc`. `/login.html?next=/danh-muc` trả 302 đến `/dang-nhap?next=/danh-muc`. Trình duyệt chuyển `/#san-pham` đến danh mục. `/san-pham/%E0%A4%A` trả 400. Xem mã nguồn HTML của bài tin công khai để đối chiếu tiêu đề, mô tả và canonical với sitemap. [Quy tắc URL](frontend/src/site-paths.js) · [Nguồn gốc URL công khai](backend/src/config/site-pages.js)
- **Tiêu chí 9.** PostgreSQL 18 là hệ quản trị mặc định và là môi trường nghiệm thu chính. Con số 18 bảng ở mục 2 thuộc thiết kế ban đầu. Bản có [thanh toán giả lập](docs/p5-results.md) gồm 26 model trong [schema Prisma](prisma/schema.prisma) và 26 bảng nghiệp vụ trong [các migration](prisma/migrations/). Repository dùng Prisma hoặc gọi adapter. Đối chiếu [repository kiểm tra kết nối](backend/src/repositories/health.repository.js) với [truy vấn tương ứng](backend/src/database/postgresql/health.js), [báo cáo](backend/src/repositories/admin-analytics.repository.js) với [SQL analytics](backend/src/database/postgresql/analytics.js) và [khóa giao dịch](backend/src/database/postgresql/row-locks.js). Chế độ `portable` hỗ trợ một phần truy vấn trên Prisma PostgreSQL, còn thiếu khóa hàng và một số truy vấn theo quyền. [DDL MySQL](database/mysql/vcraft_mysql.sql) phục vụ [đối chiếu và chuyển đổi](docs/persistence-layer.md). [Test schema](backend/tests/unit/mysql-schema.test.js) kiểm tra tĩnh. Đã chạy [5 luồng bán lẻ qua HTTP trên MySQL 8.0.43](docs/p4-results.md) trong môi trường thử riêng.

### Bằng chứng kiểm thử

Kết quả cú pháp và unit test được xác nhận tại `f12798e`; lượt tích hợp PostgreSQL 18 và Chrome đa kích thước được xác nhận trước đó trên `6ae20f3` cùng 7 tệp UX đặt sỉ (`f12798e` chỉ bổ sung thêm hiển thị xung đột giỏ hàng phía frontend và tài liệu). Các dòng chuyên đề nằm trong bộ unit hoặc tích hợp tương ứng. Khi chạy lại `db:test`, dùng [PostgreSQL trống dành riêng cho kiểm thử](#kiểm-thử-orm).

| Bộ kiểm thử | Lệnh hoặc URL | Kết quả | Bằng chứng |
| --- | --- | --- | --- |
| Cú pháp | `npm run check:syntax` | PASS | 245/245 tệp JavaScript (`f12798e`) |
| Unit | `npm run test:unit` | PASS | 190/190 bài, 0 bỏ qua (`f12798e`) |
| PostgreSQL 18 | `npm run db:test` | PASS | [26/26 nhóm, 35 bài con](backend/tests/integration/orm.test.js), ORM kết thúc với mã 0 trên PostgreSQL 18.6 |
| Ranh giới kiến trúc | `node --test backend/tests/unit/architecture-boundaries.test.js` | PASS | [14/14 bài](backend/tests/unit/architecture-boundaries.test.js) |
| Header bảo mật | `node --test backend/tests/unit/security-headers.test.js` | PASS | [2/2 bài](backend/tests/unit/security-headers.test.js) |
| SEO và định tuyến | `node --test backend/tests/unit/seo.test.js frontend/tests/error-states.test.js` | PASS | [4 bài SEO](backend/tests/unit/seo.test.js) và [4 bài về URL cũ, trang lỗi](frontend/tests/error-states.test.js). Kiểm tra HTTP trong [features](backend/tests/integration/features.test.js) và [SEO](backend/tests/integration/seo.test.js) thuộc lượt PostgreSQL. |
| Chrome | `/`, `/#san-pham`, `/danh-muc?mua=1`, `/nhat-ky-lo`, `/tin-tuc`, `/ban-do`, hộp thoại giỏ hàng (`#cart-dialog`), `/dat-si`, `/dau-thau`, `/xuong-cua-toi`, `/quan-tri`, `/quan-ly-xuong`, `/san-pham/khong-ton-tai` | PASS | 97/97 kiểm tra (12 URL thực + hộp thoại giỏ hàng `#cart-dialog`, không có route `/gio-hang`; bao gồm trang công khai, 4 vai trò Guest/BUYER/ARTISAN/ADMIN, URL cũ, 404, reduced-motion) trên 4 kích thước 360 × 800, 430 × 932, 768 × 1024, 1440 × 900; 0 tràn ngang, 0 lỗi console ngoài dự kiến |

Lượt Chrome tổng duyệt P.3 kiểm tra đồng thời các trang công khai, chuyển hướng từ URL/hash cũ, tra cứu lô theo quyền truy cập, toàn bộ luồng 4 vai trò (Guest, BUYER, ARTISAN, ADMIN), trang lỗi 404, chế độ giảm chuyển động và chiều rộng tài liệu trên 4 kích thước màn hình. Kịch bản 10 bước ở trên dành cho giảng viên thao tác theo từng vai trò.

---

## 2. Kiến Trúc Cơ Sở Dữ Liệu (PostgreSQL 18 - Chuẩn Hóa 3NF)

CSDL có **18 bảng**, phân thành 5 phân hệ nghiệp vụ; bảng `quote_recipients` hỗ trợ điều phối yêu cầu tới nhóm xưởng.

![vCraft Database ERD Schema](docs/erd/images/vcraft_schema.png)

Bộ ERD và SQL tham chiếu ghi lại thiết kế ban đầu. Môi trường phát triển dùng [Prisma migrations](prisma/migrations/) và [seed Nha Xá](prisma/seed.js).

### Tài Liệu & Công Cụ CSDL Đi Kèm:
- 📊 **Sơ đồ ERD chi tiết & Ma trận bản số:** [docs/erd/erd-draft.md](docs/erd/erd-draft.md)
- 💾 **SQL tham chiếu của bản thiết kế:** [database/postgresql/relational-schema.sql](database/postgresql/relational-schema.sql)
- 🌐 **Trang Web Trực Quan Tương Tác (Zoom/Pan & Tra Cứu):** [docs/erd/visualizers/schema_visualizer.html](docs/erd/visualizers/schema_visualizer.html)
- 🗄️ **Mô hình Prisma ORM:** [prisma/schema.prisma](prisma/schema.prisma)

---

## 3. Cấu Trúc Thư Mục Dự Án

```text
vCraft/
├── backend/                   # Bộ khung REST API Node.js phân tầng
├── frontend/                  # Giao diện demo và dữ liệu mẫu
├── database/                  # Script SQL, tách theo hệ quản trị
│   ├── postgresql/            # DDL và dữ liệu mẫu cho môi trường local
│   └── mysql/                 # Script SQL cho MySQL
├── docs/
│   ├── requirements/          # Yêu cầu nghiệp vụ
│   └── erd/                   # Báo cáo, ảnh, trang HTML và công cụ tạo sơ đồ
├── prisma/                    # Cấu hình ORM Prisma cho PostgreSQL
│   └── schema.prisma          # Các model và enum PostgreSQL
├── ARCHITECTURE.md             # Kiến trúc và quy ước thư mục
├── docker-compose.yml         # Container PostgreSQL 18, Redis 7 & pgAdmin 4
├── .env.example               # Biến môi trường mẫu
└── .gitignore                 # Cấu hình bỏ qua file nhạy cảm và cache
```


Xem [hướng dẫn chạy frontend demo](frontend/README.md) và [kiến trúc API phân tầng](ARCHITECTURE.md).

---

## 4. Khởi tạo PostgreSQL phát triển

Sao chép `.env.example` thành `.env` nếu chưa có. Tạo database trống `vcraft_nhaxa_dev` trên PostgreSQL local hoặc chạy `docker compose up -d postgres` để tạo database trong container. Kết nối Docker dùng cổng máy chủ `5433` mặc định và tài khoản quản trị ban đầu `vcraft_admin`.

Tạo hai login PostgreSQL một lần bằng tài khoản quản trị. Trong `psql`, đặt mật khẩu bằng `\password`.

```sql
CREATE ROLE vcraft_migrator LOGIN;
CREATE ROLE vcraft_app LOGIN;
\password vcraft_migrator
\password vcraft_app
```

Trên PostgreSQL cài sẵn, chạy lệnh sau từ thư mục gốc. Với Docker, dùng `-p 5433 -U vcraft_admin`.

```powershell
psql -h localhost -U postgres -d vcraft_nhaxa_dev -v target_db=vcraft_nhaxa_dev -v migration_role=vcraft_migrator -v app_role=vcraft_app -f database/postgresql/configure-roles.sql
```

Đặt `DATABASE_URL` bằng thông tin của `vcraft_app` và `MIGRATION_DATABASE_URL` bằng thông tin của `vcraft_migrator`. Hai URL trỏ về cùng database. Khi triển khai, cấp URL runtime cho tiến trình backend và cấp cả hai URL cho bước chạy migration.

Chạy các lệnh sau từ thư mục gốc.

```powershell
npm ci
npm run db:validate
npm run db:generate
npm run db:migrate
npm run db:status
psql -h localhost -U vcraft_migrator -d vcraft_nhaxa_dev -v target_db=vcraft_nhaxa_dev -v app_role=vcraft_app -f database/postgresql/grant-runtime.sql
```

Chạy lại `grant-runtime.sql` sau migration thêm bảng để cấp quyền đọc/ghi cho backend. Bảng lịch sử Prisma thuộc quyền của tài khoản migration.

Đặt `SEED_DEMO_PASSWORD` trong `.env` rồi chạy `npm run db:seed` trong môi trường phát triển. Seed dùng kết nối migration. Tài khoản mẫu gồm `admin@nhaxa.example`, `buyer@nhaxa.example` và một tài khoản cho mỗi xưởng, ví dụ `nep-van@nhaxa.example`. Seed giữ các bản ghi đã có khi chạy lại và hoàn tác toàn bộ lượt chạy nếu slug sản phẩm hoặc mã lô xung đột.

### Giá và đơn vị bán

- `FIXED` lưu giá VND dạng `Decimal`, từ 0 trở lên. Khi trả JSON, biểu diễn giá bằng chuỗi thập phân.
- `CONTACT` lưu `price = null` và hiển thị **Liên hệ**.
- `saleUnit` nhận `METER`, `PIECE`, `SET` hoặc `BOX`. Số lượng là số nguyên theo đơn vị đã chọn, kể cả mét.

### Kiểm thử ORM

Tạo database PostgreSQL trống riêng có tên bắt đầu bằng `vcraft_orm_test_`, ví dụ `vcraft_orm_test_dev`, với quyền đủ để chạy migration. Đặt `ORM_TEST_DATABASE_URL` trỏ vào database này rồi chạy `npm test` hoặc `npm run db:test`. Cả hai lệnh kiểm tra database đích trước khi chạy migration, seed và các bài kiểm thử tích hợp. Mỗi lượt dùng một database trống. Dữ liệu kiểm thử được giữ lại để đối chiếu.

## 5. Chạy API danh mục

Có thể đọc dữ liệu trực tiếp từ PostgreSQL bằng CLI. Cách này dùng cùng repository và hợp đồng JSON với API. Xem [tài liệu Persistence Layer](docs/persistence-layer.md).

```powershell
npm run --silent db:json -- hong-dat
```

Sau khi cấu hình PostgreSQL và chạy `npm run db:generate`, đặt `JWT_SECRET` trong `.env` bằng một chuỗi ngẫu nhiên ít nhất 32 byte rồi khởi động API từ thư mục gốc. Ví dụ, tạo secret bằng `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` và lưu kết quả vào `.env`.

```powershell
npm start
```

API mặc định lắng nghe trên `127.0.0.1:5000`. Có thể cấu hình bằng `HOST`, `PORT` và `TRUST_PROXY`; kiểm tra trạng thái dịch vụ qua `GET /api/health`. Khi triển khai bản chạy thử qua Cloudflare Tunnel hoặc đóng gói bằng [Dockerfile](Dockerfile) cho Docker/PaaS, xem [hướng dẫn triển khai](docs/deploy.md).

Xem [danh sách API và cách xác thực](docs/api.md) cho tài khoản, giỏ hàng, đơn, báo giá, đánh giá và các tài nguyên công khai.

- `GET /api/products` trả `{ data, pagination }`. Tham số tùy chọn gồm `page` (mặc định 1, tối đa 10000), `limit` (mặc định 24, tối đa 100) và `category` (slug danh mục). `pagination` gồm `page`, `limit` và `hasNext`.
- `GET /api/products/:slug` trả `{ data }` cho chi tiết sản phẩm, hoặc HTTP 404 nếu sản phẩm không có trong danh mục công khai.
- Cả hai API chỉ lấy sản phẩm đã công bố của xưởng được duyệt và có tài khoản đang hoạt động. JSON chứa danh mục và thông tin công khai của xưởng. Giá là chuỗi thập phân hoặc `null` khi cần liên hệ. Chi tiết có ngày giờ ISO 8601.

```powershell
curl.exe "http://127.0.0.1:5000/api/products?category=vai-to-tam&limit=2"
curl.exe "http://127.0.0.1:5000/api/products/hong-dat"
```
