# P4 · Đối chiếu năm luồng bán lẻ

Rà mã tại `4bca7e03207a4747324a637ae02135c81371c387` theo [đầu vào P4](phase-inputs.md#p4--mysql). Tài liệu này mô tả phương pháp và kỳ vọng. Kết quả thực thi phải lấy từ từng lượt chạy có ghi hệ CSDL và phiên bản.

## Cơ sở

- [commerce](../backend/tests/integration/commerce.test.js) gọi service trực tiếp, kiểm tra tranh mua và rollback. [retail 1.9](../backend/tests/integration/retail-checkout-1-9.test.js) dùng HTTP, xác nhận giá và đơn vị, kiểm tra hủy, giỏ bên thua và mã 409. Khởi chạy hai promise vẫn có thể dẫn tới hai giao dịch nối tiếp.
- [EC1C](../backend/tests/integration/edge-cases-section-1-5.test.js#L265) kiểm tra cập nhật theo số tồn cũ sau checkout. P4 chỉ đối chiếu tồn thực, không thêm luồng sửa hàng. [Auth](../backend/tests/integration/auth-username.test.js) có đăng nhập qua identifier. P4 tạo riêng hai JWT và bản ghi AuthSession để đi qua [authenticate](../backend/src/middlewares/authenticate.js), không đo đăng nhập.
- [orm.test.js](../backend/tests/integration/orm.test.js) điều phối cả bộ và seed PostgreSQL. [test-env.js](../backend/tests/test-env.js) chỉ nhận PostgreSQL. Giữ nguyên cả hai.

## Cách chạy

Chạy `node --test backend/tests/parity/retail.test.js` trong hai tiến trình riêng với Node ≥22.11, phụ thuộc theo lockfile, schema đã tạo và client Prisma đúng hệ. Dùng PostgreSQL có migration chuẩn và MySQL 8 InnoDB có schema cùng client thử riêng. Mỗi pool cần ít nhất hai kết nối. Tại SHA gốc, MySQL còn cần hỗ trợ URL, chọn client, lọc email storefront, khóa đơn và ghi thông báo trong cùng giao dịch tại cả checkout và hủy.

Đặt `NODE_ENV=test`, `DATABASE_URL` và `MIGRATION_DATABASE_URL` giống nhau, chỉ dùng máy cục bộ. PostgreSQL dùng `DATABASE_DIALECT=postgresql`, tên `vcraft_orm_test_p4_<suffix>`, schema public. MySQL dùng `DATABASE_DIALECT=mysql`, tên `vcraft_mysql_test_p4_<suffix>`, `MYSQL_TEST_DATABASE_URL` trùng URL trên. Dùng hậu tố chữ thường ASCII, số hoặc gạch dưới. Không dùng seed demo. Mỗi ca tạo xưởng đã duyệt, hai buyer, một món PIECE giá 11.99 tồn 1, giỏ rỗng và ID mới. Dọn theo ID sau mỗi ca.

| Luồng qua HTTP | Kiểm tra sau phản hồi |
|---|---|
| Danh mục | GET storefront lọc theo xưởng trả 200, đúng một món, giá, đơn vị và tồn |
| Giỏ | PUT 1 thành công, PUT 2 trả 409 INSUFFICIENT_STOCK, GET còn 1, giỏ người kia rỗng, tồn 1 |
| Checkout | POST COD trả 201, một đơn PENDING UNPAID, một dòng giá 11.99, một phần giao và một thông báo cho xưởng, giỏ trống, tồn 0 |
| Hủy hoàn kho | PATCH CANCELLED trả 200, đơn và phần giao đã hủy, tổng 0, tồn 1. Hủy lại trả 409, tồn không tăng thêm, tổng cộng hai thông báo cho xưởng và một cho buyer |
| Tranh món cuối | Hai giỏ cùng có 1. Hai POST trả đúng một 201 và một 409 CART_CHANGED. Chỉ bên thắng có đơn, giỏ trống. Bên thua giữ món OUT_OF_STOCK. Tồn 0, chỉ một thông báo |

Ca tranh mua chặn tạm thời ở đầu callback giao dịch Serializable sau khi lấy ID kết nối thật của từng hệ. Chỉ giải phóng khi hai kết nối cùng sẵn sàng. Hết thời gian hoặc trùng ID là lỗi kiểm thử. Không giả lập truy vấn ghi hay phản hồi HTTP. So theo vai trò thắng và thua, bỏ qua UUID và thời gian. Ghi riêng bằng chứng chỉ chạy SQL, không dùng để kết luận đạt qua ứng dụng.
