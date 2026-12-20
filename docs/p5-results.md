# Phase 5 · Kiểm thử thanh toán bán lẻ

**Giả lập đạt. Sandbox chưa chạy.** Chưa có cấu hình cho `VNP_TMN_CODE`, `VNP_HASH_SECRET`, `VNP_URL`, `VNP_RETURN_URL` và `VNP_IPN_URL`. Đây là tên đề xuất cho bước kết nối sau này. Chỉ đặt các biến này sẽ không bật cổng. Không gọi nhà cung cấp, mở đường hầm mạng, gửi dữ liệu khách hàng hay chuyển tiền thật.

## Phạm vi và quy tắc

- Mốc P4 `4ab5d96` đã chạy lại 5/5 ca HTTP trên PostgreSQL 18.7 và 5/5 trên MySQL 8.0.43. Chạy thêm ba lượt tranh mua trên mỗi hệ đều đạt. Sau khi thêm hai bảng P5, MySQL nhập thành công [DDL mới](../database/mysql/vcraft_mysql.sql) trên database trống, có 26 bảng và 46 khóa ngoại. Chạy lại năm ca P4 trên cả hai hệ sau thay đổi schema vẫn đạt. Các ca thanh toán P5 chạy trên PostgreSQL.
- Mã P5 tại `b4f3d7f`, bổ sung xử lý lỗi khi hết hạn tại `799e093`, Node 26.5.0, Prisma 6.19.3. Trang mua hàng giữ COD và chuyển khoản thủ công. [Cờ giả lập](../backend/src/config/payment.js) chỉ hoạt động khi test PostgreSQL cục bộ, ba URL trùng nhau, tên database thử hợp lệ, `PAYMENT_PROVIDER=mock` và khóa thử dài ít nhất 32 byte. Bộ test tự tạo khóa và phiên riêng.
- [Checkout](../backend/src/repositories/retail.repository.js) tính tiền trên máy chủ, giữ kho, gắn lô hàng và mở phiên trong một giao dịch. Đơn nhiều xưởng thu chung một lần. Mỗi xưởng phải có tổng nguyên đồng dương để có thể hoàn riêng. Thời gian giữ kho chọn cho thử nghiệm là 15 phút. Khi chạy server giả lập, quét ngay lúc khởi động rồi mỗi 30 giây. Thông báo đến sau hạn không được ghi thu kể cả trước lần quét tiếp theo.
- Trước khi thu, hủy một xưởng trả kho phần đó, vô hiệu tham chiếu cũ và tạo tham chiếu mới cho phần còn lại với cùng hạn. Khi nhận thông báo hủy, thất bại hoặc hết hạn, phần chưa thu bị hủy và hoàn kho đúng một lần. Sau thu, chỉ chấp nhận hoàn toàn bộ phần của xưởng chưa gửi hàng. Trong giả lập, thông báo hoàn thành công đồng thời xác nhận hủy phần hàng đó. Không hỗ trợ hoàn tùy ý một số tiền nhỏ hơn, hoàn hàng đã giao hoặc tự chuyển tiền.
- [IPN giả](../backend/src/routes/payments.routes.js) nhận POST JSON ở `/api/payments/mock/ipn` và chữ ký `x-mock-signature`. [Bộ giả lập](../backend/src/services/mock-payment.js) ký các trường theo thứ tự cố định bằng HMAC-SHA512. Tiền gửi dạng chuỗi nguyên đồng. Giao thức thử này khác định dạng PAY 2.1.0. Xem [nghiên cứu tài liệu chính thức](research-phase5-payments.md) trước khi viết adapter sandbox.
- [Xử lý thanh toán](../backend/src/repositories/payment.repository.js) khóa cùng hàng đơn với thao tác hủy, kiểm tra tham chiếu, mã đơn, số tiền, VND và trạng thái. Phản hồi trùng khớp trả 200, không ghi thêm. Giao dịch mâu thuẫn trả 409. GET `/api/payments/:reference` chỉ trả dữ liệu cho người mua sở hữu đơn, bỏ qua kết quả trên URL. GET `/api/payments/order/:id` tìm phiên đang chờ sau khi hủy một xưởng.
- Doanh thu đơn trực tuyến chỉ được cộng khi đã ghi thu và trừ phần hoàn theo xưởng. [Đối soát](../backend/src/services/payment.service.js) đọc sổ thu và hoàn trong ngày giờ Việt Nam rồi so hai chiều với bảng giao dịch thành công độc lập. Kết quả chỉ liệt kê sai lệch. Khoản báo thành công muộn sau hủy cần kiểm tra thủ công nếu xuất hiện trên sao kê. Chưa kết nối QueryDR, tự động hoàn tiền hoặc lập lịch lấy sao kê.

## Ma trận nghiệm thu

Mỗi ca dùng dữ liệu tạo mới và dọn theo ID. [Test HTTP và PostgreSQL](../backend/tests/integration/retail-payments-p5.test.js) kiểm tra lại đơn, phần xưởng, tồn và phân bổ lô. [Test giao thức](../backend/tests/unit/mock-payment.test.js) kiểm tra xác thực và đối soát.

| Ca | Kết quả thực tế | Trạng thái |
|---|---|---|
| Tắt giả lập | VNPAY và MOMO trả 422. [COD và chuyển khoản](../backend/tests/integration/retail-checkout-1-9.test.js) vẫn yêu cầu xác nhận khi giao. | Đạt |
| Đơn 200.000 đồng | Mua 2 chiếc, tồn 5 còn 3. URL báo thành công vẫn chưa thu. IPN hợp lệ ghi thu đúng một lần. Người mua khác không xem được. | Đạt |
| Sai chữ ký, đơn, tiền, tiền tệ, tham chiếu | HTTP 400, 401, 404 hoặc 409 theo loại lỗi. Đơn vẫn chờ và kho vẫn là 3. | Đạt |
| Hai phần lẻ đồng cộng thành tổng nguyên | Trước sửa trả 201. Sau sửa trả 422, giỏ còn nguyên, tồn từng xưởng vẫn 5. | Đạt |
| Trùng và mất xác nhận | Gửi song song, bỏ nội dung phản hồi rồi gửi lại. Một lần ghi thu. Mã giao dịch đã dùng cho đơn khác bị từ chối. | Đạt |
| Hủy, lỗi, quá hạn và IPN trễ | Kho về 5, lô được giải phóng một lần, không mở lại đơn dù tác vụ hết hạn chạy đồng thời. | Đạt |
| Hoàn kho lỗi ở đơn đầu | Trước sửa, nếu tồn đang ở 2.147.483.647 thì tác vụ dừng và đơn tiếp theo vẫn giữ kho. Sau sửa ở `799e093`, đơn tiếp theo hết hạn bình thường. Đơn lỗi được thử lại sau khi chỉnh tồn. | Đạt |
| Đơn 120.000 + 80.000 đồng | Hủy phần 120.000 trước thu làm đổi tham chiếu. Chỉ ghi thu 80.000 cho xưởng còn lại. | Đạt |
| Hoàn sau thu | Từ chối hoàn 80.001 cho phần 80.000. Hoàn đúng còn 120.000, kho hai xưởng là 4 và 5. Hoàn nốt phần còn lại đưa tổng về 0. | Đạt |
| Báo cáo và đối soát | Trước sửa báo cáo cộng 200.000 ngay khi chờ. Sau sửa doanh thu tăng lần lượt 0, 200.000, 120.000, 0 so với ban đầu. Đối soát phát hiện thiếu, trùng và lệch từng dòng. | Đạt |
| VNPay Sandbox | Thiếu năm mục cấu hình. Không kiểm chứng chuyển hướng, IPN bên ngoài, truy vấn hay hoàn tiền của VNPay. | Chưa chạy |

## Tái tạo

Kết quả cục bộ gồm 267 tệp JS hợp lệ, 237/237 kiểm thử đơn vị và 49/49 kiểm thử tích hợp, trong đó có 14 ca P5. Trên Windows, ba tiến trình Node giữ DLL khiến lệnh generate mặc định báo EPERM khi thay tệp. Đã tạo lại client ở thư mục tạm và xác nhận metadata 26 model cùng mã băm DLL trùng với client dùng để chạy test. Các máy chủ đang chạy trước đó vẫn cần khởi động lại khi triển khai migration.

Dùng PostgreSQL local, `DATABASE_URL` và `MIGRATION_DATABASE_URL` hợp lệ. Đặt `ORM_TEST_DATABASE_URL` tới database rỗng riêng có tên `vcraft_orm_test_*`, khác hai URL trên. Thực hiện trong thư mục gốc sau `npm ci`.

```powershell
npm run db:generate
npm run db:validate
npm run check:syntax
npm run test:unit
npm test
```

[Trình chạy ORM](../backend/tests/integration/orm.test.js) tự migrate, seed, chọn database và gọi các ca P5 trong tiến trình riêng. Có thể chạy lại riêng khi database thử đã migrate bằng cách đặt `NODE_ENV=test`, `DATABASE_DIALECT=postgresql`, `DATABASE_URL` và `MIGRATION_DATABASE_URL` cùng trỏ về `ORM_TEST_DATABASE_URL` trong phiên PowerShell thử, rồi chạy `node --test backend/tests/integration/retail-payments-p5.test.js`. Không bật cờ thử cho máy chủ chính.
