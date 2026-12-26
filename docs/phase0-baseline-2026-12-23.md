# Phase 0 · Mốc kiểm thử ngày 23/12/2026

[PR #66](https://github.com/BuddieBear/vCraft-Web/pull/66) dùng nhánh `feat/nha-xa-storefront-and-qa`. Mốc trước kiểm thử là `7545c3a`, cây làm việc sạch, đã tích hợp main `d53fae1`. Phần đầu PR gồm giao diện, tài khoản, xưởng, tìm kiếm và thanh toán đã làm từ trước. Lượt kiểm tra lại Phase 0 sửa thêm thứ tự xác nhận báo giá. Các thay đổi nghiệp vụ [Phase 1–8](roadmap-fix-bao-cao-2026-12-23.md) để riêng.

## Kiểm tra lại từ bc36b29

**Đính chính B-M06.** Lượt đầu chỉ kiểm tra POST và phân công. Khi đo ngay lúc hộp xác nhận đang mở, Chrome ghi nhận nút hiện “Đang lưu…”, `disabled=true`, `aria-busy=true` và vùng nội dung có thuộc tính `inert`. Đây là lỗi giao diện đã tái hiện. Commit `aa9ac33` chuyển kiểm tra phân bổ và xác nhận lên trước thao tác lưu. Xem [nghiên cứu](research-phase0-recheck.md) và [kịch bản Chrome](../scripts/phase0/browser.js).

- Khi đang xác nhận, nút gốc giữ nhãn “Chốt báo giá”. “Xem lại” cho phép sửa, không phát lệnh ghi. Hai phiên độc lập giữ POST tại trình duyệt đến khi cả hai cùng sẵn sàng. Sau khi cho qua, một phiên vào nhật ký và một phiên thấy lỗi xung đột. Database có đúng một phân công, đúng giá, xưởng, số lượng và báo giá đã chọn.
- B-M13 xác nhận trạng thái tải, tiêu đề lịch sử trong khung nhìn và focus sau đúng một GET. B-M02 kiểm tra thông báo, vị trí giữa trường và bộ đếm, liên kết trợ năng, focus và số lần ghi. Hai ca này đạt ở 360 × 800. Ma trận 20 tổ hợp tải mới từng trang ở từng kích thước, kiểm tra vai trò, số GET danh sách, tràn ngang và Tab/Shift+Tab giữa liên kết bỏ qua nội dung và logo.
- Parity tại `bc36b29` đạt 5/5 mỗi hệ. SHA256 của DDL MySQL là `7DCEBABAFA70832CC2B3C0DFB2F014922C178E891F08865144BC0F23720D0FC2`. Các đơn UI được tạo ở trạng thái cuối để kiểm tra hiển thị. Dùng parity và ORM để xác minh nghiệp vụ trừ tồn và hoàn kho.

### Kết quả sau rà soát

- Chrome 159.0.8154.109 tại ca403f7 đạt 20/20 lượt tải và 2/2 kiểm tra fixture. Mỗi chiều rộng ghi nhận một GET danh sách cho Guest, Admin và Buyer, hai GET cho Artisan gồm danh sách mời và báo giá của tôi. Điều hướng Back của Guest tải thêm một lần. Ghi nhận 15 SSE bị hủy khi điều hướng, không có lỗi truyền tải ngoài dự kiến. DB tạm đã được xóa.
- API chi tiết sản phẩm QA nội bộ trả 200 khi bỏ bộ lọc và 404 với storefront=true. Bộ lọc phục vụ hiển thị danh mục. Khi hai phiên chốt đồng thời có đúng một thông báo BID_ACCEPTED gửi đến nghệ nhân thắng.
- Unit đạt 251/251. Kiểm tra cú pháp đạt 277 tệp. Lần chạy lại ORM đầu tiên vượt 480 giây dù các bộ con đã xong. Lượt tiếp theo đạt 49 ca trong 27 bộ con, khoảng 406 giây trên DB rỗng với timeout gốc.

### Chạy lại bằng một lệnh

Sau khi cài dependency và generate Prisma, cài `playwright-core@1.66.1` ở thư mục công cụ. Đặt `NODE_PATH` tới node_modules đó và `CHROME_PATH` tới Chrome. Đặt `PHASE0_POSTGRES_URL` tới database bảo trì `/postgres` trên 127.0.0.1 hoặc localhost bằng giao thức postgresql, không có tham số, với quyền tạo database. Chạy `npm run test:phase0`. [Trình chạy](../scripts/phase0/run.js) sinh tên DB và mật khẩu thử ngẫu nhiên, migrate, seed, chạy hai test fixture rồi chạy Chrome. Khối finally xóa DB do lượt này tạo khi thành công hoặc khi lệnh con báo lỗi. Nếu tắt cưỡng bức, đối chiếu tên DB in ở đầu log trước khi dọn.

## Kết quả lượt đầu tại bc36b29

- Node 26.5.0, kiểm tra cú pháp 273 tệp ban đầu và kiểm tra riêng các script mới. Unit đạt 251/251.
- PostgreSQL chạy `npm test` lần đầu dừng ở Guest 1.2. Test lấy sản phẩm từ xưởng đầu tiên dù xưởng có thể chưa có mẫu. Đã sửa test lấy mẫu có slug trên toàn danh sách, giữ điều kiện phải có mẫu và kiểm tra trang HTML. Chạy lại trên DB rỗng khác đạt toàn bộ ORM trong 259 giây, gồm 14 ca thanh toán.
- [Đối chiếu bán lẻ](p4-results.md) đạt 5/5 trên PostgreSQL và 5/5 trên MySQL 8.0.43 với DDL riêng. Bao gồm danh mục, giỏ, đặt hàng, hủy hoàn kho và tranh mua trên hai kết nối. Không suy rộng sang nghiệp vụ khác.
- Chrome headless, Playwright Core 1.66.1. Hai lượt dùng DB riêng, API thật trên loopback, thêm 200 ms mỗi request API của trang, chặn tài nguyên ngoài. Đăng nhập qua API bằng tài khoản seed. Mỗi hàng dưới đây thử lần lượt 360, 390, 768, 1360, 1440 px, cao 840 px. Cả 20 tổ hợp không tràn ngang và Tab đưa focus tới liên kết hoặc nút. Đây là kiểm tra nhanh, chưa duyệt toàn bộ thứ tự Tab hay mọi biểu mẫu.

| Vai trò | Đường dẫn và thao tác | Kết quả mỗi lượt |
|---|---|---|
| Guest | /danh-muc?mua=1 → /gioi-thieu → Back → Forward | Hiện QA Silk 0, không thấy QA Silk 1. GET products 2 lần 200 gồm lần quay lại |
| ADMIN | /dat-si, tìm yêu cầu đang nhận giá | Có QA ARTISANS_BIDDING, GET admin/quotes 2 lần 200 |
| ARTISAN | /dau-thau, tìm yêu cầu được mời | Có yêu cầu QA, GET open-quotes 3 lần 200 |
| BUYER | /nhat-ky-lo, mở Theo dõi đơn bán lẻ ở 360 × 800 | B-M13 đạt, focus vào tiêu đề lịch sử, GET retail/orders 1 lần 200 |

### Ca cần xác minh lại trong hai báo cáo

- B-M02 ở 360 × 800. Mở QA-DONE, gửi đánh giá trống rồi chỉ có khoảng trắng. Lỗi hiện giữa textarea và bộ đếm, trong vùng nhìn thấy. Không POST, bảng review rỗng.
- B-M06. Chọn báo giá rồi chọn Xem lại, không gửi lệnh chốt. Hai phiên Buyer độc lập cùng xác nhận trên một yêu cầu. Đúng hai POST accept, một 200 và một 409, một phân công cho yêu cầu, trạng thái BUYER_ACCEPTED. Hai GET luồng thông báo bị hủy khi điều hướng được ghi riêng.
- Lượt đầu bỏ sót trạng thái nút trong B-M06, xem đính chính phía trên. Chi tiết quản trị, quyền hủy yêu cầu và cách trình bày giá trị đơn hủy còn thuộc Phase 3–4.

## Chạy từng bước với DATABASE_DIALECT=postgresql

1. Dùng PostgreSQL local và các DB tách biệt. Sau `npm ci` và `npm run db:generate`, chạy `npm run check:syntax` và `npm run test:unit`. Đặt ORM_TEST_DATABASE_URL trỏ DB **rỗng** tên vcraft_orm_test_phase0_<suffix> với schema public, khác DATABASE_URL và MIGRATION_DATABASE_URL. Chạy `npm test`. Chạy parity theo hướng dẫn P4 trên hai DB riêng.
2. Tạo DB giao diện rỗng mới tên dạng `vcraft_orm_test_phase0_ui01`. Đặt DATABASE_URL và MIGRATION_DATABASE_URL cùng trỏ DB này bằng postgresql:// trên 127.0.0.1, không tham số. Dùng NODE_ENV=test, JWT_SECRET ngẫu nhiên và SEED_DEMO_PASSWORD riêng 12–72 byte. Chạy lần lượt `npm run db:migrate`, `npm run db:seed`, `node scripts/phase0/fixtures.js`. Script fixture kiểm tra tên DB, máy chủ và cổng của hai URL trước khi kết nối. Để nạp fixture và kiểm tra dữ liệu vừa ghi trên DB đã migrate và seed, dùng `node --test scripts/phase0/fixtures.test.js` thay cho lệnh nạp fixture.
3. [Fixture](../scripts/phase0/fixtures.js) thêm một xưởng QA công khai trong DB thử, dùng một xưởng seed nội bộ, tạo hai sản phẩm, hai yêu cầu trước và sau chốt, hai lô COMPLETED có ngày bắt đầu và kết thúc lấy từ cùng ngày PostgreSQL. QA-FREE độc lập. QA-LINKED gán 1 trong 2 đơn vị của một dòng hàng thuộc QA-DONE. Ba đơn có hai phần giao mỗi đơn, giá gốc 400.000 đồng. QA-FULL hủy hết còn 0, QA-PART hủy một phần còn 200.000, QA-DONE đã giao và trả đủ.
4. Cài `playwright-core@1.66.1` ở thư mục công cụ bên ngoài repo, đặt NODE_PATH tới node_modules đó và CHROME_PATH tới Chrome. Chạy `node scripts/phase0/browser.js`. [Script](../scripts/phase0/browser.js) tự mở và đóng máy chủ local, in HTTP theo phiên, phương thức, đường dẫn và trạng thái. Một lượt thành công sẽ chốt yêu cầu. Dùng DB giao diện mới cho lượt tiếp theo. Không nạp fixture vào môi trường demo dùng chung.
