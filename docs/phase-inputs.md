# Đầu vào triển khai nhanh vCraft

Khi giao việc, sao chép prompt chung và đúng một mục P1–P5. Tích các ô khi đầu vào đã sẵn sàng. Các ô này không thay thế kết quả kiểm thử. [Roadmap](roadmap-bao-ve.md) là danh sách nghiệm thu đầy đủ. Các giá trị dưới đây là dữ liệu thử đề xuất, chưa phải kết quả chạy.

## Prompt chung

> Làm việc trong vCraft-Web. Ghi SHA, đọc mục tương ứng trong docs/roadmap-bao-ve.md và đối chiếu docs/requirements/gdoc_requirements.txt. Dùng dữ liệu thử riêng, không sửa dữ liệu demo đang dùng để bảo vệ. Tái hiện trước khi sửa. Chỉ thay đổi phần thuộc phase, thêm kiểm thử hồi quy và chạy lại ca vừa sửa. Báo cáo mỗi ca theo mẫu cuối tài liệu. Nếu thiếu dịch vụ ngoài, tiếp tục các ca độc lập và ghi rõ phần chưa xác minh. Không đưa bí mật vào mã, ảnh hoặc log.

## Chia việc

- **Đợt 1** chạy P1, P2 và phần tạo dữ liệu P3 cùng lúc. Dùng phiên trình duyệt riêng. P1 sở hữu các trang quản trị, P2 sở hữu bản đồ, P3 sở hữu danh mục và công cụ đo. Không chạy tải nặng khi đang đo giao diện trên cùng máy.
- **Đợt 2** chạy benchmark P3 khi máy rảnh. P4 chuẩn bị MySQL, P5 chuẩn bị ca thanh toán giả lập. Tách database, cổng, thư mục ảnh và cấu hình cho mỗi dịch vụ.
- **Đợt 3** hợp nhất các thay đổi dùng chung theo thứ tự P1 → P4 → P5. P4 và P5 cùng liên quan đến lưu đơn, nên thống nhất cấu trúc dữ liệu trước khi tạo migration. Chạy một lượt hồi quy đầy đủ trên bản hợp nhất.

## P1 · Quản trị

**Checklist đầu vào**

- [ ] Đã ghi SHA, URL ứng dụng thử và mã bộ dữ liệu. Có hồ sơ chờ duyệt và tin nháp.
- [ ] Có bốn phiên riêng cho admin, buyer và hai xưởng. Có thể mở thêm phiên khách để kiểm tra quyền.
- [ ] Có hàng A và B ở hai xưởng khác nhau, đã ghi tồn từng lô và doanh thu đầu kỳ. Chuẩn bị đơn riêng cho COD và chuyển khoản.
- [ ] Có danh sách biểu mẫu, hai kích thước màn hình và cách đối chiếu đơn với API hoặc CSDL.

**Prompt thực hiện**

> Dùng agent-browser kiểm tra /quan-ly-xuong, /dat-si, /don-ban-le, /quan-tri và /tin-tuc ở 390 và 1366 px. Chuẩn bị 1 admin, 1 buyer, 2 xưởng đã duyệt, 1 xưởng chờ duyệt. Mở phiên riêng cho từng vai trò. Tạo đơn 2 sản phẩm A giá 100.000 đồng và 1 sản phẩm B giá 150.000 đồng ở hai xưởng. Tổng trước khi hủy là 350.000 đồng. Hủy phần B, kiểm tra hoàn đúng 1 sản phẩm B và số tiền còn lại là 200.000 đồng. Giao A, kiểm tra lịch sử, số đơn chờ, phần tiền đã thu và báo cáo cùng kỳ. Lặp lại với chuyển khoản thủ công. Thử thao tác trùng, sai quyền và phiên cũ theo roadmap. Lập ma trận từng biểu mẫu, sửa lỗi tái hiện được và bổ sung ca hồi quy.

Điểm bắt đầu gồm [trang bán lẻ](../frontend/src/pages/retail-orders.page.js) và [kiểm thử quản trị, SSE](../backend/tests/integration/admin-analytics-and-sse.test.js).

## P2 · Bản đồ

**Checklist đầu vào**

- [ ] Có danh sách ba xưởng công khai với tọa độ, giờ mở cửa và URL hồ sơ để đối chiếu.
- [ ] Có phiên trình duyệt sạch, cấu hình chặn riêng từng nguồn bản đồ và cách khôi phục mạng. API ứng dụng vẫn truy cập được.
- [ ] Đã chuẩn bị bảng 6 ca gồm 3 chế độ mạng × 2 kích thước màn hình. Nếu thiếu mạng ngoài, để ca trực tuyến ở trạng thái chưa xác minh.

**Prompt thực hiện**

> Chuẩn bị 2 xưởng gần nhau và 1 xưởng tách biệt, có tọa độ, giờ mở cửa và hồ sơ công khai. Kiểm tra /ban-do ở 390 và 1366 px, xóa cache giữa các ca. Lần lượt dùng mạng bình thường, chặn riêng nền vector và chặn cả hai nguồn nền trong phiên thử. Giữ API local hoạt động. Thử zoom, ghim nhóm, popup, tìm theo tên, mở hồ sơ và khôi phục mạng. Sửa lỗi nền trắng, chờ vô hạn hoặc nhân đôi ghim nếu có. Ghi kết quả riêng cho từng chế độ và chụp bằng chứng nền hiển thị.

Điểm bắt đầu gồm [lớp nền](../frontend/src/pages/map/basemap.js) và [kiểm thử bản đồ](../backend/tests/integration/artisan-map-1-12.test.js).

## P3 · Hiệu năng

**Checklist đầu vào**

- [x] Có CSDL thử, thư mục ảnh riêng, mã lần chạy và quy tắc dọn đúng dữ liệu của lần đó.
- [x] Có 10 xưởng được hiển thị trên danh mục, ảnh được phép sử dụng và cấu hình tạo 100, 500, 1.000 sản phẩm.
- [x] Đã cố định cấu hình máy, mạng, cache và truy vấn mẫu. Có công cụ đo trình duyệt, API và lịch chạy không trùng tác vụ nặng.

**Prompt thực hiện**

> Tạo script sinh và dọn dữ liệu theo mã lần chạy trên CSDL thử. Dùng 100, 500 và 1.000 sản phẩm, 10 xưởng công khai và ảnh được phép sử dụng. Xác minh số sản phẩm thực sự hiện trên /danh-muc?mua=1 trước khi đo. Đo danh mục, tìm kiếm tiếng Việt, lọc, phân trang và mở chi tiết. Chạy 5 lượt trình duyệt cho từng cỡ dữ liệu, đo API ở 1 và 10 người dùng đồng thời với ít nhất 100 mẫu mỗi kịch bản sau khởi động. Ghi LCP, CLS, p95 API, byte ảnh, số truy vấn và lỗi 5xx. Sửa nút thắt có bằng chứng rồi đo lại cùng cấu hình. Không chạy benchmark trên hệ thống công khai.

Điểm bắt đầu gồm [danh mục](../frontend/src/pages/catalog.page.js) và [truy vấn sản phẩm](../backend/src/database/postgresql/product-search.js). Bàn giao lệnh tái tạo, lệnh dọn và bảng trước/sau.

## P4 · MySQL

[Đã đối chiếu đủ năm luồng qua HTTP trên cả hai hệ](p4-results.md).

**Checklist đầu vào**

- [x] Có PostgreSQL đối chứng và MySQL 8 thử nghiệm riêng, URL kết nối tách biệt, không dùng CSDL demo.
- [x] Đã rà soát DDL và xác định cách tạo schema, client thử nghiệm mà không ghi đè Prisma Client mặc định.
- [x] Có hai buyer, hai giỏ độc lập, một sản phẩm tồn 1 và dữ liệu khởi tạo lại trước từng ca. Dùng cùng giá và số lượng trên hai hệ.
- [x] Đã chuẩn bị 5 dòng đối chiếu gồm danh mục, giỏ hàng, checkout, hủy hoàn kho và tranh mua món cuối. Mỗi dòng ghi rõ mức SQL hay ứng dụng.

**Prompt thực hiện**

> Dùng PostgreSQL làm chuẩn, dựng MySQL 8 riêng. Rà soát DDL trước khi chạy trên database mới. Kiểm tra đọc danh mục, thêm giỏ, checkout, hủy hoàn kho và hai phiên cùng tranh mua sản phẩm tồn 1. Kỳ vọng một phiên mua thành công, phiên còn lại bị từ chối, tồn không âm. Dùng cùng dữ liệu và so sánh kết quả nghiệp vụ qua ứng dụng trên hai hệ. Ghi riêng ca mới chạy được ở mức SQL. Dừng sau 5 luồng này. Không mở rộng sang báo giá, thống kê hay chuyển hệ CSDL chính. Giữ nguyên cấu hình PostgreSQL mặc định.

Điểm bắt đầu gồm [adapter](../backend/src/database/adapter.js), [schema Prisma](../prisma/schema.prisma) và [DDL MySQL](../database/mysql/vcraft_mysql.sql). Bàn giao ma trận đạt, lỗi và chưa hỗ trợ theo từng hệ.

## P5 · Thanh toán

[Kết quả giả lập](p5-results.md). Sandbox chưa chạy.

**Checklist đầu vào**

- [x] Có bộ giao dịch giả lập với mã tham chiếu riêng, số tiền kỳ vọng và trạng thái kho ban đầu. Có ca COD và chuyển khoản để kiểm tra hồi quy.
- [x] Đã kiểm tra sự hiện diện của mã đơn vị, bí mật ký, địa chỉ sandbox, URL trả về và URL nhận thông báo máy chủ. Chỉ ghi có hoặc thiếu, không sao chép giá trị bí mật.
- [x] Đã chọn chế độ. Đủ cấu hình thử nghiệm thì chạy giả lập và sandbox. Thiếu cấu hình thì chỉ giả lập. Không sử dụng tài khoản hoặc tiền thật.

**Prompt thực hiện**

> Giữ COD và chuyển khoản thủ công. Tách cổng thanh toán sau cờ cấu hình mặc định tắt. Dùng một đơn thử 200.000 đồng, một đơn nhiều xưởng và một đơn đã hủy. Viết kiểm thử với nhà cung cấp giả lập cho thành công, hủy, sai số tiền, xác thực thất bại, thông báo lặp, phản hồi trễ, hoàn một phần và đối soát. Chỉ ghi nhận thanh toán sau xác nhận hợp lệ từ máy chủ. Khi có cấu hình VNPay sandbox, đối chiếu tài liệu nhà cung cấp và chạy lại trên sandbox. Nếu thiếu cấu hình, chỉ chạy giả lập, giữ cổng tắt và ghi “Sandbox chưa chạy” kèm tên trường còn thiếu. Phân biệt kết quả giả lập với giao dịch sandbox. Không thực hiện giao dịch thật.

Đầu vào ngoài repo gồm mã đơn vị thử nghiệm, bí mật được cấp qua môi trường và URL nhận phản hồi. Điểm bắt đầu gồm [dịch vụ bán lẻ](../backend/src/services/retail.service.js) và [phương thức thanh toán](../frontend/src/data/payment-labels.js).

## Mẫu bàn giao

| Mã ca | SHA và môi trường | Dữ liệu và thao tác | Kỳ vọng | Thực tế trước/sau | Bằng chứng | Trạng thái |
|---|---|---|---|---|---|---|
| P1-01 | … | … | … | … | … | Chưa chạy |

Sau khi hợp nhất, chạy `npm run check:syntax`, `npm run test:unit`, rồi `npm test` với `ORM_TEST_DATABASE_URL` trỏ tới PostgreSQL thử riêng theo [quy tắc kiểm thử](../backend/tests/test-env.js). Không đánh dấu đạt cho ca bị chặn hoặc chưa chạy.
