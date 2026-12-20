# P4 · Rà soát schema bán lẻ MySQL 8

**ISSUES** · SHA đối chứng `4bca7e03207a4747324a637ae02135c81371c387`. Phạm vi theo `docs/phase-inputs.md:58–71`. Kết quả dưới đây chỉ đánh giá cấu trúc. Không dùng dữ liệu thật, không kết nối máy chủ và không chấm kết quả chạy ứng dụng trong lần rà soát này.

## Phương pháp và kết quả

- **PASS** · Dùng Node đọc `prisma/schema.prisma` (P) và `database/mysql/vcraft_mysql.sql` (M), ghép theo `@@map`, `@map` hoặc tên gốc. Tìm đủ 24 bảng, 222 cột vô hướng và mảng. So sánh khai báo NULL, thứ tự giá trị enum, độ dài VARCHAR, SMALLINT và độ chính xác DECIMAL không thấy lệch. Đọc riêng khóa, CHECK, trigger và các migration SQL. Số dòng M và P bên dưới tính theo SHA đối chứng.
- **ISSUES** · M:4 ghi 17 migration, thư mục `prisma/migrations` có 21. M:152,258,405,317–318,340–348 đã có thay đổi của `20261220000100_guard_stale_writes/migration.sql:1–3`, `20261220000200_retail_line_history/migration.sql:2–4` và `20261220000300_retail_item_lots/migration.sql:2–8`. Migration `20261219000000_protect_workshop_evidence/migration.sql:3–8` bổ sung dữ liệu ảnh cũ, không cần cho schema trống.
- **BLOCKED** · Chưa xác nhận thực thi toàn bộ M trên MySQL 8.0.43. Chưa thấy lỗi cú pháp chắc chắn qua đọc tĩnh. Cần phân biệt việc nhập M bằng mysql client (M:1–8,517–588 có DELIMITER, trigger, procedure) với tạo schema thử bằng Prisma. M:590–626 tự chèn mẫu, chỉ có một buyer, tồn 8 và tài khoản không đăng nhập được. Không dùng mẫu đó để kiểm tra tranh mua.
- **PASS** · Schema thử `prisma/mysql/schema.prisma` (T) gồm 17 model. Đã chạy `prisma format --schema prisma/mysql/schema.prisma` và `prisma validate --schema prisma/mysql/schema.prisma` thành công với URL giả. T:1–10 dùng riêng `MYSQL_TEST_DATABASE_URL` và `node_modules/.prisma/vcraft-mysql`. Chỉ dùng `prisma db push --schema prisma/mysql/schema.prisma` trên database thử mới, tách khỏi M và PostgreSQL. Không dùng migration PostgreSQL với T.

## Đối chiếu năm luồng

| Luồng | Cấu trúc M so với P | Giới hạn của T và điều cần kiểm tra khi chạy |
|---|---|---|
| Danh mục | **PASS** M:102–148, P:301–338 có giá DECIMAL(12,2) nullable, kiểu giá, đơn vị, tồn và trạng thái hiển thị. | **ISSUES** T:234–271 thiếu CHECK ghép kiểu giá với giá, kiểm tra mảng và giới hạn 12 bước. So sánh sản phẩm FIXED và CONTACT. |
| Thêm giỏ | **PASS** M:276–289, P:398–412 và T:324–338 đều duy nhất theo buyer và sản phẩm, cùng FK xóa dây chuyền. | **ISSUES** T thiếu CHECK số lượng dương ở M:286. Kiểm tra thêm lặp và hai giỏ độc lập. |
| Checkout | **PASS** M:291–348,482–491 và P:414–486 giữ tên, đơn vị lúc mua, tiền, phần giao theo xưởng và phân bổ lô. | **ISSUES** T:340–412 thiếu CHECK tiền, số lượng và FK ghép sản phẩm với xưởng (M:337). Kiểm tra tổng, tồn, dòng hàng, lô và giỏ sau giao dịch. |
| Hủy hoàn kho | **PASS** M:340–348,482–491 và T:366–390 giữ khóa ghép dòng hàng/lô và đơn/xưởng. Xóa dòng hàng sẽ xóa phân bổ lô. | **BLOCKED** Không suy ra việc hoàn đúng một lần từ DDL. Kiểm tra tồn trước, sau hủy và sau yêu cầu hủy lặp. |
| Hai buyer tranh tồn 1 | **PASS** M:135 và `20261108000000_init_postgresql/migration.sql:217` cùng cấm tồn âm. | **ISSUES** T:248 chỉ đặt mặc định 0. CHECK cũng không bảo đảm chỉ một đơn thắng. Cần hai phiên đồng thời, một thành công, một bị từ chối, tồn 0 và đúng một phân bổ cho món cuối nếu có lô. |

## Khác biệt cần tính khi đọc kết quả

- P:12–14,175,203–209 dùng PostgreSQL, UUID và TIMESTAMPTZ. M:5–12,452–465 dùng CHAR(36) ASCII, UUID() và DATETIME(3), chỉ đặt UTC cho phiên nhập. T:128–167 dùng UUID sinh tại Prisma, CHAR(36) và DATETIME(3). T không áp đặt mẫu UUID, collation nhị phân hay tự động cập nhật thời gian cho SQL ghi ngoài Prisma như M:11–21. Cần thống nhất UTC và so sánh đến mili giây.
- P:245,311,317,358,381,586 dùng String[], M:46,115,124,245,265,361 dùng JSON kèm CHECK mảng chuỗi. T dùng Json mặc định `[]`. Chỉ mục tên thường M:69,144 thay cho GIN trong P:267–270,333–336. So sánh tên có dấu, hoa thường và thứ tự cần kiểm chứng riêng.
- M:244,253–254,518–528 tự điền xưởng của lô và ràng buộc với sản phẩm, tương ứng `20261118000000_enforce_batch_and_review_ownership/migration.sql:8–26`. T:282–304 giữ trường ID phân công tùy chọn như P:349–371, bỏ quan hệ phân công ngoài phạm vi và không tạo cột xưởng do trigger quản lý. FK của M:346–347 và migration phân bổ lô chỉ xác nhận hai ID tồn tại, không kiểm tra lô thuộc đúng sản phẩm hoặc tổng lượng phân bổ.
- T không tạo cột cộng điểm, cột sinh, khóa duy nhất có điều kiện cho đánh giá, trigger giữ slug, tách liên kết hay tính điểm (M:57,126,365–385,506–588). T:414–437 giữ ID báo giá tùy chọn để đọc đánh giá, không tạo quan hệ báo giá. Năm luồng này không đủ để xác nhận các chức năng đó.
