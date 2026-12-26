# Phase 2 · Kết quả kiểm tra ảnh đặt sỉ

Phạm vi gồm B-M18 và phần tệp của B#5, B#7. [Nghiên cứu](research-phase2-upload-lifecycle.md) đối chiếu mã tại `e7504f2`. Bản sau rà soát là `f259396`. Sửa các trường nội dung khác của bản nháp thuộc Phase 3.

## Quyền xem và cách lưu

- Ảnh tải qua `POST /api/media/images?scope=wholesale` được nén thành WebP và lưu tại `private-wholesale` cùng tệp `.owner` chứa UUID tài khoản. API trả đường dẫn theo UUID ảnh. Thư mục này nằm trong volume hiện có và bị loại khỏi tuyến phục vụ ảnh công khai. Chỉ dùng ứng dụng để phục vụ volume.
- Tệp chờ gắn thuộc tài khoản tải lên. Ảnh yêu cầu đã lưu thuộc người mua và chỉ mở cho Ban quản lý sau khi rời DRAFT. Nghệ nhân xem theo điều kiện nhận yêu cầu hoặc lịch sử báo giá. Ảnh báo giá thuộc xưởng chào giá và người mua của yêu cầu khi báo giá chưa rút. Liên kết ngoài vẫn công khai.
- PostgreSQL dùng các mảng URL có thứ tự, quyền trên yêu cầu và báo giá, trường phiên bản và bảng chặn URL cũ hiện có. [Migration](../prisma/migrations/20261223000000_private_wholesale_images/migration.sql) thay tham chiếu và giữ nguyên tệp. Ảnh đồng thời dùng công khai có thể vẫn truy cập công khai. Phải rà trước các xung đột này và các URL ngoài, nhất là với dữ liệu từng được phân phối qua cache.
- Sửa ảnh nháp kiểm tra phiên bản trong giao dịch. Nếu phản hồi bị mất, khi thử lại giao diện chỉ chấp nhận bản nháp mới hơn đúng một phiên bản có đúng danh sách ảnh theo thứ tự. Báo giá cũ trên bốn ảnh có thể giữ hoặc gỡ dần. Khi thêm ảnh, tổng tối đa là bốn.

## Tái kiểm thử

Lượt tuần tự cuối trên PostgreSQL 18.6 đạt 57 ca trong 28 nhóm, gồm 8 ca của bộ HTTP Phase 2. Bộ ORM hoàn thành trong 320 giây. Migration đã được chạy trên cả DB rỗng và dữ liệu có URL tuyệt đối dùng chung. Kiểm tra riêng trên dữ liệu QA xác nhận quyền đọc ảnh mẫu cũ của nghệ nhân bị thu hồi khi người mua ngừng hoạt động và trở lại sau khi kích hoạt.

1. Thiết lập công cụ theo [Phase 0](phase0-baseline-2026-12-23.md) với `PHASE0_POSTGRES_URL`, `NODE_PATH`, `CHROME_PATH`. Chạy `npm run test:phase2`. [Kịch bản Chrome](../scripts/phase2/browser.js) dùng DB và thư mục riêng, người mua ở 390 px, nghệ nhân ở 1360 px. Ba nhóm đều đạt, gồm lỗi 500 trước ghi, mất phản hồi sau ghi và gỡ một trong hai ảnh báo giá. Sau khi thử lại, số lượt upload và phiên bản bản ghi đúng như dự kiến.
2. Với cấu hình PostgreSQL hợp lệ, chạy `npm run check:syntax` và `npm run test:unit`. Đạt 294 tệp và 275/275 unit test. Ca sai UID được mô phỏng trên Windows. Chưa kiểm tra trực tiếp quyền Linux Docker.
3. Đặt `ORM_TEST_DATABASE_URL` tới DB PostgreSQL rỗng riêng theo quy ước `vcraft_orm_test_*` rồi chạy `npm test`. Bộ ORM tạo dữ liệu để [kiểm thử HTTP](../backend/tests/integration/wholesale-media-p2.test.js) bao gồm cả ảnh cũ. Chạy riêng tệp HTTP sẽ bỏ qua ca cần dữ liệu cũ. Chạy tuần tự với Chrome để tránh tranh tài nguyên. Một lượt song song đã gặp timeout ở phần quản trị.

## Kiểm kê thử và phục hồi

Chỉ dùng dữ liệu QA. Không áp dụng lên DB hoặc ảnh đang phục vụ người dùng. [Hướng dẫn vận hành](phase2-media-operations.md) mô tả xuất tham chiếu, lưu bản sao và phục hồi.

| Lần kiểm tra | Kết quả |
|---|---|
| DB thử sau các ca HTTP dùng thư mục riêng | Có 14 tệp trên đĩa, 10 đường dẫn thiếu gồm 8 từ yêu cầu và 2 từ báo giá. Thư mục ảnh tạm của ca HTTP đã được gỡ sau khi test. Không thực hiện cách ly bộ này. |
| Phục hồi PostgreSQL 18.6 và volume sang đích khác | Dùng pg_dump và pg_restore. Tất cả hàng trong bản xuất tham chiếu cùng 14 tệp hiện có đều khớp bản gốc. |
| Bộ thử độc lập dùng ảnh tổng hợp cho các đường dẫn còn thiếu và một cặp ảnh mồ côi quá hạn | 34 tệp gồm 31 còn tham chiếu, 1 còn trong hạn giữ, 2 đủ điều kiện cách ly. Sáu đường dẫn có nhiều bản ghi tham chiếu, không có tham chiếu thiếu. Chỉ cách ly cặp ảnh và tệp chủ đã quá hạn. Sau phục hồi, 34/34 tệp khớp từng byte. |

Thời gian giữ mặc định là 30 ngày theo mtime tính đến lúc chụp tham chiếu. Thao tác sửa hoặc gỡ ảnh không xóa tệp ngay. Chỉ chạy cách ly khi đã dừng mọi tiến trình ghi, có bản sao DB và thư mục ảnh khớp nhau. Chưa chạy trên MySQL.
