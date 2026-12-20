# Kiểm thử vCraft theo yêu cầu ngày 20-12-2026

Bản local trên nhánh `fix/business-flows-c3f0ff7` gồm các thay đổi chưa commit trên nền `c3f0ff7`. Đã đọc [đề bài INT3306](https://docs.google.com/document/d/1ZyQRVO8nucKwTETw7wQdkcRH7O9DMNBo/edit) và [yêu cầu chi tiết](https://docs.google.com/document/d/11mBORj5gFm7ACh2wy3l49IwxZ0DPNfD4/edit) qua bản xuất DOCX. Kiểm thử trên hai cơ sở dữ liệu PostgreSQL tạm, một cho bộ ORM và một cho ca bổ sung. Dùng hai tài khoản xưởng mẫu với email thử nghiệm để hiện trên danh mục. Mã ứng dụng được giữ nguyên sau kiểm thử.

## Kết quả sau khi sửa R1 và R2

Đã mở nhật ký và ảnh gắn vào công đoạn của các lô đang sản xuất và đã hoàn thành. Đường dẫn cũ vẫn hoạt động. Thông tin người mua và đơn hàng vẫn nằm trong phần yêu cầu đăng nhập. Trang sản phẩm và trang QR có danh sách lô, hiển thị công đoạn của lô gần nhất đã ghi nhật ký.

Đã thử trên Chromium ở 390 và 1366 px với khách chưa đăng nhập. Tra cứu mã viết thường, mở QR cũ và mới, xem ghi chú và ảnh thật trong nhật ký đều thành công. Khi mua 3 đơn vị từ hai lô có 2 đơn vị mỗi lô, hệ thống phân bổ 2 và 1. Hủy rồi mua lại và giao COD giữ đúng phân bổ. Người mua mở được cả hai lô từ chi tiết đơn.

Xem [điều kiện nâng cấp và giới hạn dữ liệu cũ](api.md#cập-nhật-truy-xuất-lô-công-khai). Các phát hiện dưới đây lưu lại kết quả trước khi sửa.

## Phát hiện đã tái hiện

### R1 · Cao · Người mua lẻ đã nhận hàng vẫn không xem được nhật ký lô

Đề §4.1 và yêu cầu chi tiết §2.1, §3.1. Tạo sản phẩm có hai bước, tạo lô rời 10 đơn vị, ghi đủ hai mốc kèm ảnh riêng, hoàn thành lô. Đặt mua một đơn vị, xác nhận, giao và thu tiền COD. Dùng chính tài khoản mua để tra mã lô thử `LO-e27eaa`.

- Xưởng nhận HTTP 200 cho QR và nhật ký. Người mua nhận 404 cho cả `/api/traceability/private/:code/qr`, `/api/traceability/private/:code/timeline` và `/api/traceability/purchased/:code`. Khách chưa đăng nhập nhận 401. Ca đối chứng với lô sỉ được phân công trả 200 cho người mua.
- Dòng bán lẻ không ghi lô xuất hàng. Điều kiện truy xuất của Buyer dựa vào phân công đơn sỉ trong [traceability.repository.js](../backend/src/repositories/traceability.repository.js#L34). Điều này khiến hệ thống không xác định được lô thực tế giao cho khách lẻ, kể cả khi khách có mã lô.
- Nên ghi nhận lô và số lượng xuất trên từng dòng bán lẻ, kể cả trường hợp một dòng lấy từ hai lô. Kiểm thử người mua xem đúng lô sau giao hàng và không xem được nhật ký riêng của đơn khác.

### R2 · Cao · QR sản phẩm không cung cấp nhật ký thực tế đã ghi

Đề §3 và §4.1, yêu cầu chi tiết §2.1 và §3.1. Với sản phẩm của R1, mở `/san-pham/lua-e27eaa` rồi theo liên kết tới `/trace/product/lua-e27eaa`. Trang có câu chuyện sản phẩm, danh sách bước và QR PNG rộng 320 px. Cả hai trang đều thiếu ghi chú riêng đã ghi cho lô. Dữ liệu quy trình lấy từ [production-guide.js](../frontend/src/components/production-guide.js#L9) và [trang truy xuất](../backend/src/presenters/traceability.presenter.js#L44).

R1 và R2 cùng liên quan đến truy xuất. R2 ảnh hưởng cả người đang xem trước khi mua. Nên tách rõ quy trình mẫu và nhật ký thực tế được xưởng duyệt công bố. Đề không quy định mọi ảnh hay dữ liệu của đơn sỉ phải công khai. Giữ quyền bảo vệ đường dẫn riêng, chỉ cung cấp nội dung được công bố hoặc được cấp quyền.

## Hai hành vi cần chốt quy tắc

- **Minh chứng và thời điểm bắt buộc có nhật ký**. Đề §3, §4.1 và tài liệu chi tiết §2.2 yêu cầu hỗ trợ nhật ký có ảnh. Sản phẩm bán được khi chưa có lô. Một lô sỉ đủ hai bước nhưng không có ảnh vẫn hoàn thành và giao được. [Kiểm tra hoàn thành](../backend/src/repositories/traceability.repository.js#L176) xét số bước và thứ tự ngày. Tài liệu chưa nói rõ cần ít nhất một ảnh cho mỗi lô hay chỉ yêu cầu khả năng đính kèm.
- **Độc bản**. Tạo sản phẩm `PIECE`, `isUniquePiece=true`, tồn 3, giá 120.000 ₫. Mua 2 thành công HTTP 201, tổng 240.000 ₫, còn 1. Nhãn dễ gây hiểu nhầm nếu chỉ tồn tại một hiện vật. Chưa có quy định rõ về tồn tối đa cho nhãn này.

## Phạm vi đã kiểm tra

| Hạng mục | Kết quả |
| --- | --- |
| Đặt sỉ và khóa bản ghi, đề §4.2, chi tiết §3.2 | Gửi yêu cầu 5.000 sản phẩm, sửa giá 500.000 thành 550.000 ₫ và đổi thời gian 10 thành 12 ngày. Chốt phiên bản cũ trả 409 BID_STATE_CHANGED. Chốt đồng thời phiên bản mới trả 200 và 409, chỉ tạo một phân công. Chuyển giao khi chưa có lô bị chặn 409. Sau khi hoàn tất lô, đơn tới DELIVERED. |
| Bán lẻ và đánh giá | Thực hiện mua và giao COD. Kiểm thử tích hợp bao gồm giỏ, thanh toán, lọc đơn, quyền đánh giá và điểm công khai. Xem ngoại lệ R1 và R2. |
| Xưởng và Admin | Bộ tích hợp bao gồm hồ sơ, bộ lọc xưởng, tài khoản, chào giá, điều phối, bảng thống kê và tin tức. Chưa thao tác lại từng biểu mẫu trên trình duyệt. |
| Bản đồ và giao diện | Chromium ở 390 và 1366 px, kiểm tra chi tiết sản phẩm, QR, bản đồ, danh mục đang bán, đặt sỉ và tin tức. Không thấy tràn ngang. Có 5 ghim, mở một ghim nhóm thấy thông tin hai xưởng, giờ, trạng thái và liên kết. Chặn mạng ngoài nên chưa xác minh nền bản đồ trực tuyến. |
| Hình ảnh | Tải 1, 3 và 4 PNG thành công. Ảnh mẫu 2.200 × 1.100 chuyển thành WebP 1.600 × 800. Ảnh không thuộc lô bị từ chối khi ghi nhật ký. Chưa đo tải hàng trăm sản phẩm. |
| Kỹ thuật | 195/195 unit và 35 ca trong 26 nhóm tích hợp đạt. Kiểm thử có bao gồm phân tầng, phiên đăng nhập, phân quyền, kiểm tra đầu vào và SEO. Chưa thử một hệ quản trị CSDL thứ hai, quét bằng camera vật lý hoặc mọi thiết bị. |

Các số liệu trên là kết quả lần chạy này. Các ca bổ sung dùng dữ liệu và mã tạm đã dọn sau khi kiểm tra, không được tính vào số kiểm thử tự động có sẵn. Không kết luận hệ thống đã hết lỗi.
