# Phase 3 · Đặt sỉ, báo giá và điều phối

Phạm vi theo [lộ trình](roadmap-fix-bao-cao-2026-12-23.md#L39) và [nghiên cứu tại 0b5590a](research-phase3-wholesale.md). PostgreSQL là hệ được nghiệm thu. MySQL chỉ cập nhật cấu trúc khởi tạo, chưa hỗ trợ giao dịch đặt sỉ.

## Quyền và lịch sử

| Tình huống | Thao tác | Kết quả |
| --- | --- | --- |
| Nháp | Chủ sở hữu sửa thông tin, ảnh hoặc xưởng theo từng nhóm | Mỗi lần lưu tăng phiên bản. Hai nút gửi bị chặn khi còn nhóm chưa lưu. Hủy nháp giữ riêng cả nội dung và ảnh. |
| Chờ điều phối | Người mua hủy hoặc Ban quản lý đóng kèm lý do | Bên còn lại nhận thông báo. Chức năng đóng yêu cầu đã quá hạn vẫn dùng được. |
| Đã mời hoặc đang nhận giá | Người mua hủy trước khi chốt | Giá đang gửi chuyển sang bị từ chối. Giá đã rút giữ nguyên. Mỗi xưởng liên quan nhận một thông báo. |
| Đã chốt, chưa phân công, có xưởng không còn đủ điều kiện | Ban quản lý đề nghị đóng, người mua quyết định | Trong khi chờ, chặn phân công. Đồng ý giữ lịch sử giá đã chốt và đóng yêu cầu. Từ chối giữ nguyên đơn. Chỉ phân công khi xưởng đủ điều kiện. |
| Đã phân công, xưởng không khả dụng và còn việc | Ban quản lý ghi nhận theo dõi | Thông báo cho người mua và xưởng liên quan. Giữ giá, số lượng, xưởng và các lô. Xưởng bị đình chỉ nhận đơn mới vẫn có thể hoàn thành việc cũ nếu hồ sơ đã duyệt và tài khoản còn hoạt động. |

Không tự động chuyển xưởng hay sửa giá. Nếu tài khoản xưởng bị vô hiệu hóa hẳn, việc xử lý tiếp cần Ban quản lý xác minh với các bên. Lịch sử mời rộng dựa trên thông báo đã gửi, nên dữ liệu cũ thiếu thông báo có thể thiếu tên xưởng chưa từng chào giá.

## API và triển khai

Áp dụng [migration PostgreSQL](../prisma/migrations/20261223010000_wholesale_interventions/migration.sql) và tạo lại Prisma client trước khi chạy bản mới. Bốn thao tác ghi bên dưới đều nhận `expectedVersion` bằng `revision` đang xem. Khi gặp HTTP 409 cần tải lại và đối chiếu. Giao dịch khóa yêu cầu, cập nhật phiên bản, lưu nhật ký và thông báo trước khi phát sự kiện.

| Phương thức dưới `/api/wholesale` | Dữ liệu bổ sung |
| --- | --- |
| `PATCH /quotes/:id` | `title`, `specifications`, `deadline`, `targetQuantity`, `maxBudget`, `preferredWeaveType`. Hai trường cuối nhận null để xóa. |
| `POST /quotes/:id/cancel` | Không cần lý do |
| `POST /admin/quotes/:id/intervention` | `action` là CLOSE, PROPOSE hoặc FOLLOW_UP và `reason` dài 1–500 ký tự sau khi bỏ khoảng trắng hai đầu |
| `POST /quotes/:id/closure-response` | `approve` kiểu boolean |
| `GET /admin/quotes?status=ALL` | Trả chi tiết theo trang, gồm người mua, xưởng, giá, ghi chú, phân công và tiến độ lô. Loại trừ nháp, nháp đã hủy và ảnh mẫu riêng của báo giá. |

## Kiểm tra lại

- Chạy `npm run check:syntax` và `npm run test:unit` với cấu hình PostgreSQL cục bộ.
- Đặt `ORM_TEST_DATABASE_URL` trỏ đến cơ sở dữ liệu trống riêng theo [hướng dẫn](../README.md#kiểm-thử-orm) rồi chạy `npm test`. [Nhóm Phase 3](../backend/tests/integration/wholesale-phase3.test.js) dùng HTTP, kiểm tra lại dữ liệu, lịch sử và thông báo.
- Đặt `PHASE0_POSTGRES_URL` trỏ tới cơ sở quản trị `/postgres` trên loopback, cấu hình `CHROME_PATH` và bảo đảm Node tìm được `playwright-core`. Chạy `npm run test:phase0` cho xác nhận chốt giá và `npm run test:phase3` cho mẫu satin, sửa nháp, điều phối, xem chi tiết và hủy. Mỗi lượt tạo rồi dọn cơ sở dữ liệu riêng.

## Kết quả tại 1be45cc

- Cú pháp đạt 301 tệp. Unit đạt 294/294, không bỏ qua.
- PostgreSQL đạt 29 nhóm, 66 ca con trong 229 giây. Riêng Phase 3 đạt 9/9, gồm hủy trùng, hủy đồng thời với gửi giá hoặc chốt giá, lời mời rộng, đóng yêu cầu và theo dõi xưởng bị đình chỉ.
- Chrome Phase 3 đạt với Buyer 390 px và Admin 1360 px. Xác minh mẫu ST38.07, sửa nháp, chặn gửi khi chưa lưu, xem lại trước khi gửi, điều phối, mở chi tiết, quay lại từ hộp hủy và chỉ gửi một POST khi xác nhận.
- Hồi quy Chrome Phase 0 chạy trong quá trình triển khai. Hai phiên chốt giá cùng lúc nhận một 200 và một 409. Chưa mô phỏng chính xác thời điểm đình chỉ chen giữa đọc và ghi lời mời. Đã bổ sung khóa chia sẻ trên xưởng và tài khoản trước khi gửi.
- Prisma đã sinh mã client mới. Windows chặn thay DLL đang được dùng, mã SHA-256 của DLL hiện có trùng tệp đích. Chỉ dùng cơ sở dữ liệu kiểm thử tạm.
