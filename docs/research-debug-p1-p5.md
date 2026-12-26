# Kiểm tra nghiệp vụ P1–P5 ngày 23/12/2026

Đối chiếu [đầu vào năm phase](phase-inputs.md) với mã ở `c48737e`, tái hiện bằng trình duyệt và cơ sở dữ liệu cục bộ, sau đó chạy lại trên bản sửa trong working tree. Dùng tài khoản demo, 24 sản phẩm và 5 xưởng có email thử nghiệm để hiện sản phẩm trên cửa hàng. Dữ liệu đo tải nằm trong một database riêng.

## P1 · Quản trị

Ở [dashboard](../frontend/src/pages/admin-dashboard.page.js), giả lập yêu cầu xuất CSV chậm 350 ms và đổi kỳ 30 ngày thành 7 ngày sau 50 ms. Trước sửa, lỗi của lượt xuất cũ hiện trong kỳ mới. Sau sửa, tín hiệu hủy được gửi, vùng thông báo trống và nút xuất hoạt động trở lại. Đây là ca mô phỏng độ trễ trên trình duyệt.

Đã loại giả thuyết về hạn đơn sỉ. [Schema](../prisma/schema.prisma) lưu deadline kiểu DATE. [Thống kê](../backend/src/repositories/admin-analytics.repository.js) tính cả ngày đến hạn theo ngày Việt Nam là phù hợp. Vẫn giữ tương thích với client cũ thiếu expectedVersion như [P1](p1-results.md).

## P2 · Bản đồ

[Tìm xưởng](../frontend/src/pages/artisan-map.page.js) trước đây vẫn báo 2/8 xưởng có ghim đang đón khách khi bộ lọc không có kết quả. Sau sửa, tìm chuỗi vô nghĩa chỉ báo 0/10 cơ sở, tìm “son thuy” báo 0/1 có ghim đang đón khách và 1/10 cơ sở hiển thị. [Kiểm thử](../frontend/tests/artisan-map.test.js) gồm cả ghim trùng tọa độ, xưởng không tọa độ và lọc đón khách. Giữ cơ chế nhóm ghim. Nền bản đồ đã tải ở localhost. Chưa kiểm tra tên miền triển khai hay cảm ứng đa điểm trên máy thật.

## P3 · Danh mục và đo tải

[Bộ lọc](../frontend/src/pages/catalog.page.js) từng bỏ sót 499999.99 và 1500000.01 khi chọn khoảng nhanh. [Ca hồi quy](../frontend/tests/catalog-prices.test.js) và trình duyệt xác nhận mỗi biên thuộc đúng một khoảng giá. Nhập -1 nay có thể xóa ngay bằng nút xóa bộ lọc. Chặn đổi trang khi giá sai.

Hai lượt [đo API](../scripts/perf/measure.js) với 500 sản phẩm giả lập, 10 xưởng, 42 trang, 6 tình huống, 1 và 10 kết nối, 100 mẫu mỗi nhóm sau khởi động. Không có lỗi HTTP trong 2.400 mẫu. Với 10 kết nối, p95 trang đầu là 46,066 và 52,997 ms, dưới mục tiêu 500 ms của [P3](p3-results.md). P95 trang cuối là 126,877 và 32,790 ms. Mức trễ cao ở lượt đầu không lặp lại. Chưa đo lại LCP hoặc CLS.

[Dữ liệu lượt 1](debug-p1-p5/run-1.json) và [lượt 2](debug-p1-p5/run-2.json) ghi HEAD gốc. File product-search.js đã sửa có Git blob `3e23ea55266bfd93285d2552afeb6f3f84297da2`. Tái tạo với PostgreSQL trống đã migrate theo P3, chạy dataset.js seed p3r01 500, measure.js p3r01 500 <thư-mục> api và dataset.js clean p3r01 trong scripts/perf cho mỗi lượt.

## P4 · PostgreSQL và MySQL

[Tìm sản phẩm trên PostgreSQL](../backend/src/database/postgresql/product-search.js) từng bỏ sót “khăn lụa” khi đầu từ khóa có dấu sắc rời và khoảng trắng. Nay từ khóa dùng cùng hàm chuẩn hóa với [adapter portable](../backend/src/database/portable.js). [Năm luồng bán lẻ](../backend/tests/parity/retail.test.js) đạt trên từng hệ, gồm kiểm tra bổ sung cho Unicode NFD, dấu rời, khän lua, giá 11.99 và trang tiếp theo. Chưa kiểm tra toàn bộ miền quản trị, đăng nhập mật khẩu hoặc hiệu năng trên MySQL. Việc đồng nhất từ khóa chưa chứng minh tương đương mọi ký tự Unicode trong dữ liệu lưu trữ.

## P5 · Thanh toán giả lập

[API đọc giao dịch](../backend/src/repositories/payment.repository.js) từng trả PENDING sau expiresAt cho tới khi quét. Nay tra mã trả EXPIRED, tìm phiên còn hiệu lực theo đơn trả 404. [Kiểm thử HTTP](../backend/tests/integration/retail-payments-p5.test.js) xác nhận GET giữ nguyên bản ghi và tồn kho 3, tác vụ quét mới hoàn về 5, quét lại và callback muộn không hoàn thêm. Đạt 14/14 ca. Chưa kết nối VNPay sandbox hay thực hiện giao dịch thật, theo [phạm vi P5](p5-results.md).

## Hồi quy và ảnh thực tế

- npm test trên PostgreSQL mới đạt 49 ca thuộc 27 nhóm, gồm 14 ca P5. npm run test:unit đạt 242/242. npm run check:syntax đạt 269 tệp.
- npm run test:parity đạt 5/5 trên mỗi hệ với database thử riêng.
- Khung 1440 × 960 gồm [quản trị](debug-p1-p5/01-admin.webp), [bản đồ](debug-p1-p5/02-map.webp), [danh mục](debug-p1-p5/03-catalog.webp), [sản phẩm](debug-p1-p5/04-product.webp) và [xưởng](debug-p1-p5/07-workshop.webp).
- Khung 390 × 844 gồm [giỏ hàng sau khi thêm Đêm Lam](debug-p1-p5/05-cart.webp) và [đặt sỉ](debug-p1-p5/06-wholesale.webp). Ảnh ghi lại giao diện, chưa chứng minh mọi biểu mẫu hoặc mọi thiết bị đều hoạt động.
