# Phase 4 · Năm luồng bán lẻ trên PostgreSQL và MySQL

**Đạt 5/5 qua HTTP trên mỗi hệ.** PostgreSQL 18.7 vẫn là mặc định. Bản thử MySQL 8.0.43 chỉ dùng trong môi trường test cục bộ. Mã ứng dụng và kiểm thử ở `0612e96`, Node 26.5.0, Prisma 6.19.3.

## Kết quả ứng dụng

[Bộ kiểm thử](../backend/tests/parity/retail.test.js) chạy Express trên cổng ngẫu nhiên ở loopback. Mỗi ca tạo hai buyer với JWT và AuthSession riêng, một xưởng được duyệt, một sản phẩm bán theo chiếc giá 11,99 và một lô hoàn thành có đúng một chiếc. Mỗi ca dọn dữ liệu theo ID. Các yêu cầu đi qua middleware xác thực và phân quyền. Phiên được tạo sẵn nên chưa kiểm thử đăng nhập bằng mật khẩu trên MySQL.

| Luồng | PostgreSQL, 21 migration | MySQL, DDL gốc | Kiểm tra sau yêu cầu |
|---|---|---|---|
| Đọc danh mục công khai | Đạt | Đạt | HTTP 200, giá, đơn vị và tồn đúng. Tìm “khan lua” khớp “Khăn lụa”. Ẩn miền mẫu viết hoa cả khi có và không có từ khóa. |
| Thêm giỏ | Đạt | Đạt | Thêm 1 trả 200, tăng lên 2 trả 409 INSUFFICIENT_STOCK. Giỏ thứ hai trống, tồn vẫn là 1. |
| Checkout COD | Đạt | Đạt | 201, một đơn PENDING chưa thanh toán. Đúng dòng hàng, giá, tên, đơn vị, phần giao, lô và thông báo. Giỏ trống, tồn 0. |
| Hủy và hoàn kho | Đạt | Đạt | 200, đơn và phần giao CANCELLED, tổng 0, giải phóng lô, tồn 1. Hủy lại trả 409 CONFLICT, không tăng tồn hoặc gửi thêm thông báo. |
| Tranh mua chiếc cuối | Đạt | Đạt | Đúng một 201 và một 409 CART_CHANGED, một đơn, một phân bổ lô, tồn 0. Giỏ bên thua giữ sản phẩm hết hàng. |

Ca tranh mua đợi hai giao dịch Serializable mở trên hai ID kết nối khác nhau trước khi cho chạy nghiệp vụ. Đọc lại dữ liệu sau giao dịch bằng Prisma. Ngoài lượt đủ năm ca, chạy lại riêng ca tranh mua 10 lần trên PostgreSQL và 10 lần trên MySQL DDL, đạt 20/20. Hồi quy PostgreSQL đạt 35 ca tích hợp, bộ unit đạt 228/228 và kiểm tra cú pháp đạt 258 tệp JS.

## Kiểm tra SQL và khác biệt giữa hai schema MySQL

- Nhập [SQL gốc](../database/mysql/vcraft_mysql.sql) bằng mysql CLI vào database trống trên máy chủ thử riêng, dừng ở lỗi đầu tiên. Nhập thành công, kiểm tra qua information_schema có 24 bảng, 44 khóa ngoại và 12 trigger. Sau khi chạy ứng dụng vẫn còn đúng 3 tài khoản mẫu, 2 sản phẩm, 1 lô và 1 đơn mẫu. Cả năm dòng ở bảng trên đều chạy qua ứng dụng.
- Trên một instance riêng khác, chạy `prisma db push` với [schema thử 17 model](../prisma/mysql/schema.prisma) vào database trống. Cả năm ca HTTP cũng đạt. Bản này thiếu một số CHECK, khóa ngoại ghép và trigger của SQL gốc. Không dùng db push lên database đã nhập DDL.
- Tìm kiếm MySQL dùng bộ lọc tiếng Việt của provider portable. Khi không có từ khóa, nhánh storefront đọc ID và email của nghệ nhân đang hoạt động để loại xưởng mẫu trước phân trang. Chi phí tăng theo số nghệ nhân. Chưa đo hiệu năng MySQL. Các thao tác adapter chưa hỗ trợ báo `UNSUPPORTED_DATABASE_OPERATION`. Báo giá, thống kê, quản trị và triển khai MySQL trong môi trường thật nằm ngoài P4.

## Tái tạo từ thư mục gốc

Dùng hai tiến trình PowerShell riêng, Node ≥22.11, tối thiểu hai kết nối mỗi pool. Chạy `npm ci` và `npm run db:generate` với cấu hình PostgreSQL trước. Cấp URL qua biến môi trường cục bộ. Tên database thử kết thúc bằng chữ thường ASCII, số hoặc gạch dưới. Dùng máy chủ thử riêng và kiểm tra đúng database trống trước khi migrate hay nhập SQL.

**PostgreSQL** · Đặt `P4_PG_URL` trỏ tới database mới `vcraft_orm_test_p4_a01` trên loopback, schema public.

```powershell
$env:NODE_ENV = 'test'
$env:DATABASE_DIALECT = 'postgresql'
$env:DATABASE_URL = $env:P4_PG_URL
$env:MIGRATION_DATABASE_URL = $env:DATABASE_URL
npm run db:migrate
if ($LASTEXITCODE) { throw 'Migration thất bại' }
npm run test:parity
```

**MySQL** · Tạo database trống `vcraft_mysql_test_p4_ddl01` với utf8mb4 và utf8mb4_0900_as_cs. Cấu hình login path `vcraft_qa` của mysql CLI cho instance thử trên loopback và đặt `MYSQL_TEST_DATABASE_URL` tới đúng database này. Không dùng migration PostgreSQL cho MySQL.

```powershell
$env:NODE_ENV = 'test'
$env:DATABASE_DIALECT = 'mysql'
$env:DATABASE_URL = $env:MYSQL_TEST_DATABASE_URL
$env:MIGRATION_DATABASE_URL = $env:DATABASE_URL
mysql --login-path=vcraft_qa --database=vcraft_mysql_test_p4_ddl01 -e "SELECT @@port, @@datadir, DATABASE()"
if ($LASTEXITCODE) { throw 'Kiểm tra máy chủ thất bại' }
mysql --login-path=vcraft_qa --database=vcraft_mysql_test_p4_ddl01 --default-character-set=utf8mb4 -e "source database/mysql/vcraft_mysql.sql"
if ($LASTEXITCODE) { throw 'Nhập SQL thất bại' }
npx prisma validate --schema prisma/mysql/schema.prisma
if ($LASTEXITCODE) { throw 'Schema không hợp lệ' }
npx prisma generate --schema prisma/mysql/schema.prisma
if ($LASTEXITCODE) { throw 'Không tạo được client MySQL' }
npm run test:parity
```

Các lượt sau chỉ cần chạy lại `npm run test:parity` với môi trường tương ứng. Lặp ca tranh mua bằng `node --test --test-name-pattern="P4 concurrent" backend/tests/parity/retail.test.js`. Không nhập lại DDL vào database đã có bảng.

[Nghiên cứu ban đầu](research-phase4-mysql.md) và các ghi chú về [schema](swarm-phase4-schema.md), [adapter](swarm-phase4-adapter.md), [kiểm thử](swarm-phase4-tests.md) ghi nhận hiện trạng và đề xuất trước khi tích hợp. Kết quả thực thi và cấu hình cuối cùng nằm ở tài liệu này.
