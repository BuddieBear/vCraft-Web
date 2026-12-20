# Phase 3 – Đo hiệu năng danh mục bán

**PASS cho nghiên cứu tĩnh** tại `5069be682a754699453f61a8830be05507f50096`. Đã đối chiếu yêu cầu với đường gọi từ trình duyệt đến PostgreSQL. Chưa chạy tải. Các chi phí dưới đây là giả thuyết cần đo. Chưa có kết luận đạt hay trượt hiệu năng.

## Chuẩn bị và kiểm tra dữ liệu

Theo [đầu vào P3](phase-inputs.md#L44-L54) và [mục 3 của lộ trình](roadmap-bao-ve.md#L44-L49), chỉ đo trên máy rảnh, dịch vụ và CSDL thử riêng, tách cổng và thư mục ảnh. Không đo trên hệ thống công khai. Đề xuất lưu mã lần chạy, hạt giống ngẫu nhiên, danh sách ID, slug, xưởng, tệp và nguồn cấp phép ảnh. Dọn theo danh sách của đúng lần chạy, kiểm tra lại số bản ghi và tệp còn lại.

Tạo riêng từng mức 100, 500 và 1.000 sản phẩm mô phỏng, chia đều cho 10 xưởng. Dùng nhiều loại lụa, chất liệu, giá trùng nhau, giá trống, mặt hàng hết hàng và ảnh thật được phép sử dụng với nhiều dung lượng. Ghi tỷ lệ dùng lại URL ảnh vì bộ nhớ đệm có thể làm giảm mạnh số byte truyền.

Điều kiện hiển thị ở cả hai nhánh truy vấn là sản phẩm đã đăng, xưởng APPROVED, không đình chỉ, tài khoản ARTISAN hoạt động. Giữ nguyên bộ lọc loại email đuôi `@nhaxa.example`, kể cả khi tìm kiếm. Xem [điều kiện xưởng](../backend/src/repositories/artisans.repository.js#L9-L11), [miền demo](../backend/src/data/demo-workshop.js#L2), [bộ lọc sản phẩm](../backend/src/repositories/products.repository.js#L8-L22) và [SQL tìm kiếm](../backend/src/database/postgresql/product-search.js#L17-L40).

Trước khi lấy mẫu, mở `/danh-muc?mua=1`, xác nhận 10 xưởng trong bộ lọc và đối chiếu thẻ sản phẩm với API. Duyệt `GET /api/products?storefront=true&limit=12&page=1` rồi tăng trang đến khi `pagination.hasNext=false`. So tập ID, số lần xuất hiện, thứ tự và 10 ID xưởng với danh sách đã tạo. Kỳ vọng lần lượt 9, 42, 84 trang với 4, 8, 4 sản phẩm ở trang cuối. Lặp kiểm tra theo từng bộ lọc và thứ tự với tập kỳ vọng tương ứng. Cố định dữ liệu trong lúc duyệt. [Service](../backend/src/services/products.service.js#L12-L17) lấy tối đa 13 hàng để trả tối đa 12, không trả tổng số. [Giao diện](../frontend/src/pages/catalog.page.js#L274-L301) tự lùi khi trang rỗng nên cần kiểm tra cả phản hồi gốc.

## Đường tải đã xác nhận

1. [Điểm vào](../frontend/src/main.js#L274-L279) chọn danh mục bán khi có `mua=1` và không có `co-so`. [Trang danh mục](../frontend/src/pages/catalog.page.js#L345-L434) khởi động tải bộ lọc và sản phẩm mà không chờ nhau. Ngoài products còn có `/api/categories` và [danh sách xưởng](../frontend/src/data/storefront-workshops.js#L3-L12) theo từng trang 100 xưởng, thường chỉ một lần ở P3. Khi vào theo xưởng có thêm yêu cầu chi tiết xưởng. [Thẻ sản phẩm](../frontend/src/pages/catalog.page.js#L153-L167) dùng ảnh đầu tiên, kích thước 414 × 414, đã có lazy loading và giải mã bất đồng bộ.
2. [Tài liệu API](api.md#L24-L30) mô tả một phần tham số. Dùng [tham số thực tế](../frontend/src/pages/catalog.page.js#L235-L274) và [controller](../backend/src/controllers/products.controller.js#L20-L57) để dựng mẫu. URL giao diện dùng `xuong` và `inStock=1`, API dùng `artisanId` và `inStock=true`. Luôn gửi `storefront=true` và limit 12 vì mặc định API là 24.
3. [Repository](../backend/src/repositories/products.repository.js#L31-L103) gọi findMany khi không có q. Với q, giao dịch RepeatableRead tìm ID bằng SQL rồi chỉ khi có kết quả mới đọc chi tiết tóm tắt theo ID và khôi phục thứ tự. Cả hai nhánh dùng offset, lấy quan hệ xưởng và danh mục. [Presenter](../backend/src/presenters/product.presenter.js#L1-L25) rút mô tả sau khi đọc từ DB, vẫn trả cả mảng mediaUrls.
4. Khi mở trực tiếp `/san-pham/:slug`, [route HTML](../backend/src/routes/site.routes.js#L37-L45) đã [đọc sản phẩm](../backend/src/routes/site.routes.js#L85). Trình duyệt [gọi lại](../frontend/src/api/catalog.js#L3-L6) `/api/products/by-slug/:slug?storefront=true`. Sau đó [trang chi tiết](../frontend/src/pages/product-detail.page.js#L52-L120) tải ảnh và danh sách lô, chỉ tải timeline khi có lô có nhật ký. [Đánh giá](../frontend/src/pages/product-detail.page.js#L217) có [API riêng](../frontend/src/components/public-reviews.js#L83).
5. [Giỏ hàng](../frontend/src/pages/cart.page.js#L157-L176) đọc dữ liệu cục bộ cho khách. BUYER có thể hợp nhất giỏ khách trước khi gọi `GET /api/retail/cart`. Tách [lúc khởi tạo](../frontend/src/pages/cart.page.js#L517-L529) khỏi lúc bấm mở giỏ.

## Ma trận đề xuất

Với từng cỡ dữ liệu, ghi SHA, CPU, RAM, hệ điều hành, phiên bản Node, PostgreSQL, trình duyệt, số kết nối, mạng, kích thước màn hình và trạng thái cache. Giữ nguyên cấu hình và dữ liệu khi đo lại sau mỗi thay đổi.

| Ca | Thao tác | Đối chiếu |
|---|---|---|
| Danh mục | Mở trang đầu, chờ thẻ và bộ lọc, sau đó cuộn hết trang | Tách byte ảnh trước và sau cuộn, phần tử LCP, thời điểm bộ lọc dùng được |
| Tìm kiếm | Chạy riêng `lụa`, `lua`, tên xưởng hiếm và chuỗi không khớp | Hai cách viết cho cùng tập ID, tách nhánh không đọc thêm sản phẩm |
| Lọc | Chọn category, artisanId, minPrice, maxPrice, inStock, lần lượt sort asc, desc, newest. Thử lại với q | Chọn khoảng giá có kết quả. Còn hàng yêu cầu FIXED, giá khác null và tồn kho dương |
| Phân trang | Trang đầu, giữa và cuối với cùng thứ tự | So chi phí offset và thứ tự slug khi bằng giá hoặc ngày tạo |
| Chi tiết | Slug cố định có một hoặc nhiều ảnh, có và không có nhật ký | Tách HTML, API sản phẩm, ảnh, lô, timeline và đánh giá |
| Giỏ | Mở giỏ khách và BUYER có sẵn cùng số món, không trộn phiên | Thời gian đến khi thấy đúng món, số lần đọc giỏ, lỗi xác thực |

**Trình duyệt.** Chạy 5 lượt mỗi cấu hình, tách cache lạnh và nóng. Thu LCP và CLS theo lần điều hướng bằng PerformanceObserver hoặc công cụ Web Vitals, báo trung vị và giữ số từng lượt. Đo riêng từ thao tác lọc, chuyển trang hoặc mở giỏ tới khi nội dung đúng hiển thị. Ghi tổng byte ảnh thực truyền qua bảng mạng, đánh dấu cache và yêu cầu bị hủy. Khi gõ nhanh, kiểm tra kết quả cuối sau thời gian chờ tìm kiếm.

**API.** Chạy riêng từng endpoint và bộ tham số ở 1 rồi 10 người dùng đồng thời. Đề xuất khởi động 20 yêu cầu rồi thu ít nhất 100 mẫu mỗi tổ hợp, không tính khởi động. Ghi thời gian đến khi nhận hết phản hồi, p50, p95 theo hạng làm tròn lên, số mẫu, tỷ lệ lỗi, 429, 5xx, timeout và phản hồi sai dữ liệu. Không loại lỗi khỏi báo cáo. [Giới hạn chung](../backend/src/middlewares/rate-limit.js#L19-L23) áp dụng [trên /api](../backend/src/app.js#L45) ở mức 600 yêu cầu/phút. Chia đợt, tính cả khởi động và kiểm tra dữ liệu, chờ cửa sổ mới giữa các đợt nếu cần. Đánh dấu và đo lại đợt bị giới hạn.

## Đếm SQL và kiểm chứng giả thuyết

[PrismaClient hiện tại](../backend/src/database/prisma.js#L1-L4) chưa cấu hình sự kiện query. Đề xuất ở bản đo riêng bật `log: [{ level: "query", emit: "event" }]` và đăng ký `prisma.$on("query", ...)` một lần. Chỉ lưu thời điểm, thời lượng và mẫu SQL đã bỏ giá trị. Tách BEGIN, SET TRANSACTION, COMMIT, ROLLBACK khỏi số câu đọc dữ liệu. Đếm cả SQL thô và truy vấn quan hệ. Một lần gọi findMany có thể sinh nhiều câu SQL.

- Với một người dùng, cô lập tiến trình, tắt tác vụ nền của môi trường đo, ghi chênh lệch bộ đếm trước và sau từng yêu cầu tuần tự. Đối chiếu theo route và mã yêu cầu. Đếm riêng HTML và API.
- Với 10 người dùng, chạy một ca đồng nhất mỗi đợt, chờ hoàn tất hết rồi lấy tổng SQL chia số yêu cầu đã xử lý. Đây là trung bình mỗi yêu cầu. Không gán sự kiện Prisma cho yêu cầu theo thời gian chồng lấn. Muốn phân vị theo yêu cầu cần xác minh liên kết trace HTTP và SQL trước. Đo đối chứng khi tắt ghi log.

| Giả thuyết | Bằng chứng cần có trước khi sửa |
|---|---|
| Chuẩn hóa tiếng Việt và strpos trên bốn trường làm tăng CPU | So q phổ biến, hiếm, không khớp với ca không q. [Schema](../prisma/schema.prisma#L268-L336) có GIN trigram trên tên xưởng và sản phẩm, chỉ mục giá, xưởng, danh mục và slug duy nhất. Kiểm tra kế hoạch thực tế của biểu thức đã chuẩn hóa trước khi đề xuất chỉ mục. |
| Offset hoặc sắp xếp tốn chi phí ở trang sâu | Chạy riêng EXPLAIN (ANALYZE, BUFFERS) trên SQL đọc thực tế trong CSDL thử. So thời gian, hàng đã đọc, bộ đệm, kiểu quét và sắp xếp giữa trang đầu và cuối. Quét tuần tự ở bảng nhỏ chưa đủ để kết luận. |
| Truy vấn quan hệ tăng theo số thẻ hoặc lặp ở chi tiết | So mẫu SQL khi limit 1, 12, 24 trên cùng dữ liệu đủ hàng. Kiểm tra số lần lặp theo ID và chi phí đọc cùng slug ở HTML và API. |
| Ảnh đầu bị tải muộn hoặc ảnh lớn chi phối LCP | Xác định phần tử LCP, thời điểm bắt đầu tải, byte ảnh và thời gian giải mã. So với thời gian chờ products, kích thước JSON và chuỗi yêu cầu phụ trước khi đổi cách tải ảnh. |

**Quyết định sau đo.** Mục tiêu nhóm đề xuất ở 500 sản phẩm là LCP trung vị ≤ 2,5 giây, CLS ≤ 0,1, p95 API danh mục ≤ 500 ms với 10 người dùng, không có 5xx và phân trang không thiếu hoặc lặp. Báo riêng mức 1.000. Ghi ISSUES nếu sai dữ liệu hoặc vượt mục tiêu, BLOCKED nếu thiếu điều kiện đo tái lập. Chỉ chọn sửa khi có bằng chứng và đo lại cùng ma trận.
