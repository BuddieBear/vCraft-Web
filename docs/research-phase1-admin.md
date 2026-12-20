# P1 · Quản trị vCraft

**ISSUES** · SHA `1e759516d694913042e3b612828b63ee3bf7dee1`. Đối chiếu [đầu vào P1](phase-inputs.md#L14-L26), [roadmap](roadmap-bao-ve.md#L19-L33) và [yêu cầu 2.3](requirements/gdoc_requirements.txt#L52-L57) về cấp tài khoản, điều phối và tin cộng đồng. Bán lẻ, báo cáo và thông báo theo tiêu chí bổ sung của roadmap. Đọc đường đi từ biểu mẫu tới route, service, repository và kiểm thử tích hợp. Các số dòng dưới đây thuộc SHA này.

## Ma trận thao tác

Đường dẫn UI tương đối với `frontend/src/pages/`. Đường dẫn máy chủ tương đối với `backend/src/`. Kết quả trong bảng là đối chiếu mã nguồn, chưa nghiệm thu giao diện.

| Trang và vai trò | Thao tác và kết quả cần kiểm tra | UI | Máy chủ |
|---|---|---|---|
| /quan-ly-xuong · admin | Cấp tài khoản mới, kiểm tra hồ sơ trong danh sách | admin.page.js 557–558 | routes/admin.routes.js 10,47 · services/admin.service.js 12–19 · repositories/users.repository.js 13–33 |
| admin | Duyệt hồ sơ mới đúng phiên bản | admin.page.js 117–158 | routes/admin.routes.js 49–53 · services/admin.service.js 39–44 · repositories/users.repository.js 76–112 |
| admin | Từ chối có lý do, thử để trống | admin.page.js 151–158 | routes/admin.routes.js 50–53 |
| admin | Duyệt hoặc từ chối định danh đang chờ, đối chiếu hồ sơ công khai | admin.page.js 117–158,274 | repositories/users.repository.js 76–112 |
| admin | Đình chỉ, kiểm tra hiển thị công khai | admin.page.js 258–263 | routes/admin.routes.js 54–55 · repositories/users.repository.js 113–132 |
| admin | Mở lại, thử gửi lại từ tab cũ | admin.page.js 258–263 | services/admin.service.js 46–49 · repositories/users.repository.js 113–132 |
| /dat-si · admin | Mời hai xưởng, thử bỏ hết lựa chọn hoặc gửi trùng | wholesale/admin.js 106–148 | routes/wholesale.routes.js 39 · services/wholesale.service.js 134–138 · repositories/wholesale.repository.js 343–367 |
| admin | Đóng điều phối đã hết hạn | wholesale/admin.js 32–37 | routes/wholesale.routes.js 40 · services/wholesale.service.js 140–142 · repositories/wholesale.repository.js 368–383 |
| buyer | Chốt báo giá, thử phiên bản cũ | wholesale/buyer.js 372–401 | routes/wholesale.routes.js 44 · services/wholesale.service.js 158–164 · repositories/wholesale.repository.js 423–438 |
| admin | Phân công đủ tổng lượng và đúng giá, thử hai phiên cùng lưu | wholesale/admin.js 60–101 | routes/wholesale.routes.js 45 · services/wholesale.service.js 166–179 · repositories/wholesale.repository.js 462–492 |
| /don-ban-le · admin hoặc xưởng | Xác nhận phần hàng thuộc xưởng | retail-orders.page.js 336–391 | routes/retail.routes.js 19–25 · services/retail.service.js 18–23 · repositories/retail.repository.js 267–295 |
| admin hoặc xưởng | Chuyển sang đang giao theo thứ tự | retail-orders.page.js 302–325,369–372 | repositories/retail.repository.js 267–275 |
| admin hoặc xưởng | Xác nhận đã thu COD khi giao | retail-orders.page.js 302–325,369–372 | repositories/retail.repository.js 271–275,296–308 |
| admin hoặc xưởng | Xác nhận chuyển khoản thủ công khi giao | retail-orders.page.js 302–325,369–372 | repositories/retail.repository.js 271–275,296–308 |
| admin hoặc xưởng | Hủy phần B, thử quay lại trước khi xác nhận, kiểm tra tồn và liên kết lô | retail-orders.page.js 330–358 | repositories/retail.repository.js 243–254,278–308 |
| /quan-tri · admin | Đổi kỳ, kỳ rỗng, xem số đơn và tiền đã thu | admin-dashboard.page.js 334–353 | routes/admin.routes.js 10–15 · services/admin.service.js 60–67 · repositories/admin-analytics.repository.js 24–39,127–180 |
| admin | Xuất CSV, đối chiếu kỳ và các dòng tiền | admin-dashboard.page.js 360–387 | routes/admin.routes.js 16–24 · services/admin.service.js 69–103 |
| admin | Xuất JSON và đối chiếu cùng kỳ | admin-dashboard.page.js 360–387 | services/admin.service.js 69–79 |
| /tin-tuc · admin | Soạn nháp, khách không tìm thấy bài | news.page.js 482–510 | routes/news.routes.js 25,28–32 · repositories/news.repository.js 17–36,47–53 |
| admin | Sửa hoặc ghim, thử phiên bản cũ | news.page.js 323,482–510 | routes/news.routes.js 26 · services/news.service.js 16–20 · repositories/news.repository.js 54–66 |
| admin | Đăng hoặc hẹn giờ, kiểm tra khách theo thời điểm | news.page.js 482–510 | repositories/news.repository.js 17–36 |
| admin | Gỡ về nháp và kiểm tra lại URL công khai | news.page.js 482–510 | repositories/news.repository.js 31–36,54–66 |
| admin | Xóa bài, thử hai phiên | news.page.js 353 | routes/news.routes.js 27 · services/news.service.js 21–22 · repositories/news.repository.js 67–73 |
| /thong-bao · người nhận | Đọc một tin và đọc lại | notifications.page.js 115–149 | routes/notifications.routes.js 16 · services/notifications.service.js 12–16 · repositories/notifications.repository.js 24–32 |
| người nhận | Đọc tất cả khi có tin đến, so số chưa đọc và từng thẻ | notifications.page.js 226–231,254–277 | routes/notifications.routes.js 12–14 · services/notifications.service.js 18–22 · repositories/notifications.repository.js 34–41 |

## ISSUES · giả thuyết cần tái hiện

1. **Xóa bài mới sửa từ tab cũ.** PUT kiểm tra revision, DELETE tại các dòng nêu trên chỉ nhận ID (`backend/src/repositories/news.repository.js:54-73`, ca xóa tại `backend/tests/integration/admin-dashboard-news-1-11.test.js:185-195`). Giữ tab A ở bản 0, tab B sửa và đăng bản 1 rồi A xác nhận xóa. Dự đoán bản 1 bị xóa. Nếu áp dụng cùng chính sách với PUT, cần gửi phiên bản khi xóa, trả 409 khi lệch và giữ nguyên bài cùng nhật ký. Bổ sung vào [ca sửa cũ](../backend/tests/integration/admin-dashboard-news-1-11.test.js#L181-L183), sau đó tải lại và xóa đúng phiên bản.
2. **Báo cáo có thể trộn hai thời điểm.** [Truy vấn song song](../backend/src/repositories/admin-analytics.repository.js#L64-L96) lấy nhóm trạng thái, chuỗi ngày và tiền theo xưởng qua các lệnh độc lập. Nếu hủy B giữa các lệnh, tổng và chi tiết có thể lệch trong cùng phản hồi. Dùng điểm đồng bộ ở kiểm thử để hủy giữa hai lần đọc. Mỗi phản hồi phải nhất quán ở mức 350.000 hoặc 200.000. Nếu tái hiện, dùng cùng transaction với mức cô lập RepeatableRead cho mọi truy vấn liên quan. CSV và JSON là các lần lấy số liệu riêng, cần giữ dữ liệu ổn định khi so hai tệp.
3. **Thông báo đến trong lúc đánh dấu tất cả.** Giữ phản hồi đọc tất cả sau khi giao dịch hoàn tất (`backend/src/repositories/notifications.repository.js:34-41`). Tạo đơn để SSE chèn thẻ mới rồi thả phản hồi. `frontend/src/pages/notifications.page.js:226-231,243-251,264-274` đánh dấu mọi thẻ hiện có, kể cả thẻ vừa đến. So trạng thái thẻ và số đếm với API sau khi tải lại.
4. **Đình chỉ có thể thiếu phiên bản.** `frontend/src/pages/admin.page.js:258` chỉ gửi phiên bản dạng số. `backend/src/routes/admin.routes.js:54-55` cho bỏ trường này và `backend/src/repositories/users.repository.js:113-122` khi đó bỏ điều kiện phiên bản. Thử gửi thao tác ngược từ tab cũ không có trường này để phân biệt với ca 409 có phiên bản.

## BLOCKED · các ca cần môi trường chạy

- **Chuẩn bị hai luồng sỉ riêng.** `frontend/src/pages/wholesale/buyer.js:376-399` luôn gửi `allocations`, nên `backend/src/repositories/wholesale.repository.js:438-445` tạo phân công ngay. Admin chỉ thấy kết quả (`frontend/src/pages/wholesale/admin.js:47-54`). Muốn thử biểu mẫu dòng 60–101, tạo yêu cầu riêng và chốt qua API thiếu `allocations` theo `backend/tests/integration/spec-audit-fixes.test.js:165-215`. Cho hai phiên lưu đồng thời, kỳ vọng một lần tạo và một phản hồi 409.
- **Phân biệt thứ tự bán lẻ.** `backend/tests/integration/features.test.js:875-897` giao trước rồi mới hủy phần còn lại. `backend/tests/integration/retail-checkout-1-9.test.js:94-99` kiểm tra xóa liên kết lô khi hủy cả đơn. Cần kiểm tra liên kết lô A còn nguyên và B được giải phóng khi hủy riêng B trước khi giao A.

- Mỗi phương thức COD và BANK_TRANSFER dùng một đơn mới. Ghi tồn từng lô và số liệu đầu kỳ. Đặt 2 A × 100.000 và 1 B × 150.000. Thử hủy B hai lần, chỉ hoàn 1 B, giữ nguyên phần A, tổng 200.000. Giao A sau xác nhận thu, tiền đã thu tăng 200.000, lịch sử buyer khớp hai phần. Kiểm tra chênh lệch số chờ theo từng vai trò. [SQL](../backend/src/database/postgresql/analytics.js#L15-L30) loại phần hủy và cộng riêng phần PAID. [Ca mốc ngày](../backend/tests/integration/admin-analytics-and-sse.test.js#L83-L142) dựng sẵn đơn, chưa chứng minh cả luồng qua UI.
- Trong khi tích thu tiền, gửi đơn mới từ phiên buyer. Kiểm tra vẫn giữ dấu tích và có lời nhắc tải lại theo [trình xử lý sự kiện](../frontend/src/pages/retail-orders.page.js#L449-L463). Thử thêm sự kiện khi đang mở hộp thoại hủy.
- **BLOCKED · nghiệm thu UI** chưa có URL ứng dụng thử và bộ phiên riêng. Cần ghi kết quả thực tế từng dòng ở 390 và 1366 px với admin, buyer, hai xưởng, một hồ sơ chờ duyệt và khách. Với các thao tác ghi, thử thiếu hoặc sai dữ liệu, bấm đôi, hủy, sai vai trò, hết phiên và tab cũ.

## Bằng chứng tĩnh tại SHA `1e759516d694913042e3b612828b63ee3bf7dee1`

### PASS · đã có kiểm thử tích hợp đối chiếu API

PASS chỉ ghi nhận mã và ca kiểm thử tương ứng. Lượt này không khởi động máy chủ hay chạy lại kiểm thử.

- **Quản lý xưởng.** `backend/tests/integration/admin-artisan-filter-1-5.test.js:118-142,158-205` cấp tài khoản, duyệt hoặc từ chối có lý do, lọc trạng thái, đình chỉ và kiểm tra phiên bản. `backend/tests/integration/edge-cases-section-1-5.test.js:159-220` kỳ vọng tab cũ nhận `409` khi `expectedVersion` lệch. `backend/tests/integration/artisan-workshop-1-10.test.js:89-112,137-157,238-256` kiểm tra trạng thái công khai, từ chối và mở lại hồ sơ.
- **Điều phối sỉ.** `backend/tests/integration/wholesale-batch-e2e.test.js:272-315` kiểm tra điều phối và điều phối trùng trả `409`. Các dòng 337–476 kiểm tra chốt báo giá với revision cũ trả `409`, phân bổ 60/40 đúng lượng và giá. `backend/tests/integration/edge-cases-section-1-5.test.js:340-409,541-574` kiểm tra hết hạn, đóng điều phối và phân công trùng.
- **Đơn bán lẻ.** `backend/tests/integration/retail-checkout-1-9.test.js:129-160,179-226` kiểm tra BANK_TRANSFER, yêu cầu xác nhận tiền trước DELIVERED, COD, hủy hoàn tồn kho và tranh chấp đặt hàng. `backend/tests/integration/features.test.js:843-895` kiểm tra đơn nhiều xưởng, hủy một phần, trạng thái từng phần, tồn kho, tổng tiền và quyền vai trò. Mã máy chủ khóa đơn trong transaction và chỉ hoàn phần xưởng bị hủy (`backend/src/repositories/retail.repository.js:278-308`).
- **Báo cáo và xuất tệp.** `backend/tests/integration/admin-dashboard-news-1-11.test.js:50-106` kiểm tra kỳ 7/90 ngày, CSV có BOM và chống công thức, JSON 90 ngày (CSV 7 ngày, chưa đối chiếu cùng kỳ), tiêu đề tải xuống và quyền. `backend/tests/integration/admin-analytics-and-sse.test.js:83-142` kiểm tra mốc ngày Việt Nam, số tiền thập phân và hủy theo xưởng.
- **Tin cộng đồng.** `backend/tests/integration/admin-dashboard-news-1-11.test.js:108-195` kiểm tra nháp không xuất hiện công khai, tìm kiếm, phân trang, lọc trạng thái, cập nhật, xóa và nhật ký. Route cập nhật dùng service kiểm revision (`backend/src/routes/news.routes.js:25-32`, `backend/src/services/news.service.js:16-22`).
- **Thông báo.** Transaction đánh dấu một hoặc tất cả thông báo và tính lại unread count (`backend/src/repositories/notifications.repository.js:24-41`). UI đồng bộ từng thẻ và cả danh sách (`frontend/src/pages/notifications.page.js:226-278`). `backend/tests/integration/spec-audit-fixes.test.js:329-360` kiểm tra đọc một, đọc tất cả và số chưa đọc.
