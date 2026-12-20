# ISSUES — Đối chiếu 14 lỗi nghiệp vụ

Nhánh `fix/business-flows-c3f0ff7`, HEAD `c3f0ff76dac37f91f9033e56f2f7be341c9f5049`. Đọc báo cáo `docs/kiem-tra-nghiep-vu-c3f0ff7.md`, lần theo truy vấn, giao diện và kiểm thử tại commit này. Cả 14 mục đều có căn cứ trong mã. Chưa tái hiện bằng trình duyệt hay chạy tích hợp PostgreSQL.

**PASS** — Chạy `node --test` với 5 tệp trong `frontend/tests/` gồm `formatters.test.js`, `safe-rendering.test.js`, `wholesale-ux.test.js`, `backoffice-nav.test.js`, `artisan-map.test.js`. Đạt 21/21 ca hiện có. Các ca bổ sung dưới đây là đề xuất.

Đường dẫn rút gọn dùng `F/` cho `frontend/src/`, `B/` cho `backend/src/`, `T/` cho `backend/tests/integration/`, `U/` cho `frontend/tests/`. Trong bảng, W là `B/repositories/wholesale.repository.js`, A là `B/repositories/admin-analytics.repository.js`, D là `F/pages/admin-dashboard.page.js`, X là `F/pages/wholesale/artisan.js`, E là `T/wholesale-batch-e2e.test.js`.

## Chốt báo giá và vận hành xưởng

| Mục | Bằng chứng và đề xuất | Hồi quy và tương thích |
|---|---|---|
| **17 · Cao** | W:411–416,451–464 kiểm tra `tradingWorkshop` khi chốt nhưng nhánh Admin chỉ khóa yêu cầu, bỏ sót đình chỉ. Kiểm tra toàn bộ xưởng đã chốt trong giao dịch tạo phân công ở cả hai nhánh, khóa hồ sơ theo thứ tự ID trước khi kiểm tra để tránh đình chỉ đồng thời. Trả 409 nếu bất kỳ xưởng nào mất quyền. | E:452–485. Chốt không phân bổ, đình chỉ một trong hai xưởng, phân công phải tạo 0 dòng. Thử hai giao dịch song song. Giữ quyền làm tiếp phân công có trước đình chỉ và lỗi `ALREADY_ASSIGNED`. |
| **06** | W:15–22,411–415 và `F/pages/wholesale/buyer.js:369–398` chỉ cho giao diện biết tên xưởng và trạng thái báo giá. Trả cờ khả dụng tính theo `B/repositories/artisans.repository.js:9`, vô hiệu hóa lựa chọn, giải thích và tải lại khi nhận 409 riêng do mất hiệu lực. | E:402–452 và `T/wholesale-filter-1-7.test.js:178–190`. Đình chỉ trước khi mở và sau khi chọn. Giữ lịch sử, kiểm tra phiên bản và phân bổ, không công khai thông tin tài khoản. |
| **12** | X:71,190–196 chỉ làm mới `assignments`, trong khi W:492–495 còn cập nhật yêu cầu. Làm mới thêm `artisan-bids` qua `F/pages/wholesale.page.js:159–162`. | E:485,610. Kiểm tra cả hai danh sách sau khi bắt đầu và giao hàng. Khi còn xưởng chưa giao, yêu cầu vẫn đang sản xuất. Giữ bộ lọc từng danh sách. |
| **13** | `B/repositories/traceability.repository.js:116–129` chỉ loại lô hủy khi lọc theo phân công. X:275–289 thiếu nhãn. Hiện “Đã hủy” ở lịch sử sản phẩm và giữ điều kiện cấp QR. | E:563 và W:121–135. Hủy rồi tải lại, kiểm tra nhãn, không có QR hay nút sửa, không cộng vào số lượng đã chia lô. |
| **14** | `F/pages/wholesale.page.js:228,290–292,410–430` có thể chỉ tải danh sách. `F/pages/login.page.js:477–482` dùng lại hồ sơ cũ. Khi nghệ nhân bấm tải lại, lấy mới hồ sơ và dựng lại quyền theo X:40–56. | `T/admin-artisan-filter-1-5.test.js:133–158`. Thử chờ → từ chối có lý do → duyệt → đình chỉ trong cùng tab. Giữ xác nhận form chưa lưu, tránh ghi đè phiên mới và giữ form tạo yêu cầu của người mua. |

## Điều phối, thống kê và đánh giá

| Mục | Bằng chứng và đề xuất | Hồi quy và tương thích |
|---|---|---|
| **18** | W:416–423 giữ `BUYER_ACCEPTED` cả khi đã chia hàng. A:107, D:199–221 và `F/components/backoffice-nav.js:31,175` đếm cả hai. Dùng điều kiện chưa có phân công cho KPI và trả số riêng cho badge. | `T/wholesale-filter-1-7.test.js:133–145,165`. Kiểm tra trước/sau chia, kể cả chốt kèm chia. Giữ tổng theo trạng thái và danh sách đã phân công tại `F/pages/wholesale/admin.js:47–53`. |
| **19** | W:140,388–390 giữ dòng đã rút, `F/pages/wholesale/admin.js:54–58` đếm toàn bộ. Tách số đã rút, đếm riêng `SUBMITTED` và ghi rõ nhãn. | E:402. Thử rút báo giá duy nhất, rút một phần rồi gửi lại. Giữ lịch sử và nhánh phân bổ `ACCEPTED`. |
| **20** | A:80–84,181–186 và D:216 cộng trạng thái lưu. Áp dụng ngày Việt Nam như `B/services/wholesale.service.js:59–63` và `B/database/postgresql/wholesale-search.js:11–14,72–80`. Trong kỳ, chỉ tính ba trạng thái trước chốt còn hạn cùng toàn bộ yêu cầu đã chốt hoặc đang sản xuất. | `U/wholesale-ux.test.js:35–38`, `T/wholesale-filter-1-7.test.js:133–145`. Thử hôm qua, hôm nay, qua nửa đêm. Không trừ thẳng tổng EXPIRED vì có thể chứa nháp. Giữ bộ đếm theo trạng thái gốc và hàng chờ cần đóng thủ công. |
| **21** | A:80–85,175–180 lấy nháp trong kỳ, D:285 đặt ở hiện trạng. Thêm số nháp hiện tại không lọc ngày tạo vào `platform`, giữ `wholesale.draftCount` theo kỳ cho khách API cũ. | `T/admin-analytics-and-sse.test.js:383–390,409–423`. Nháp 14 ngày tuổi phải hiện 1 ở cả kỳ 7 và 30 ngày, biến mất khi gửi. So sánh JSON và giao diện. |
| **22** | `B/repositories/reviews.repository.js:45–59` lọc sản phẩm ẩn. `prisma/migrations/20261108000100_fix_review_rating_rollups/migration.sql:20–39` tính mọi lượt cho hồ sơ, A:221–239 và `B/repositories/artisans.repository.js:16` đọc số lưu. Đề xuất thống nhất theo phạm vi công khai, giữ đánh giá trực tiếp của xưởng. | `T/verified-reviews-1-13.test.js:227–234`. Ẩn rồi đăng lại sản phẩm 1 sao cạnh lượt xưởng 5 sao, kiểm tra 3/2 → 5/1 → 3/2 trên mọi đầu ra. Nếu dùng số lưu, thêm migration tính lại dữ liệu cũ và cập nhật khi đổi trạng thái công bố lẫn khi sửa đánh giá. Kiểm tra thứ tự khóa để tránh deadlock, giữ lịch sử riêng của sản phẩm. |
| **23** | `prisma/schema.prisma:252`, A:238–239 và D:123 biến mặc định 5 thành điểm thực. Nếu số lượt bằng 0, hiện “Chưa có đánh giá”. | `T/admin-analytics-and-sse.test.js:138,389`. Thử xưởng có doanh số với 0 lượt và một lượt 5 sao. Giữ kiểu số liệu API và thứ hạng theo giá trị, kiểm tra cách xuất điểm tại `B/services/admin.service.js:119`. |

## Danh mục và hướng dẫn

| Mục | Bằng chứng và đề xuất | Hồi quy và tương thích |
|---|---|---|
| **07** | `F/pages/catalog.page.js:345–355` chỉ lấy 100 xưởng, truy vấn ID chỉ đổi tiêu đề. Theo `pagination.hasNext` như `F/pages/artisan-map.page.js:32–38`, ghép xưởng từ URL theo ID, tránh trùng và giữ kiểm tra yêu cầu còn hiệu lực. | `T/artisan-map-1-12.test.js:51,145–147`. Mở liên kết xưởng thứ 101, đảo thứ tự trả kết quả, đổi bộ lọc giữa chừng. Giữ `storefront=true` và xử lý ID không công khai. |
| **08** | `F/pages/catalog.page.js:171` và `F/pages/product-detail.page.js:103` đã truyền nhãn từ `F/data/display-labels.js:10–11`. `F/data/formatters.js:35–38` chỉ nối “mét”. Nối đúng bốn nhãn mét, sản phẩm, bộ, hộp. | `U/formatters.test.js:34–43` yêu cầu bỏ qua “chiếc”, khác nhãn PIECE hiện hành. Thử đủ bốn mã, giữ giá liên hệ, tổng tiền không đơn vị và nhãn lạ. |
| **09** | `F/components/production-guide.js:9–20` và `F/data/product-production.js:173–179` bỏ qua bước mặc định nếu slug lạ. Với SKU thật, ưu tiên bước tùy chỉnh, sau đó hướng dẫn tĩnh, cuối cùng danh sách mặc định có trong dữ liệu. | `U/safe-rendering.test.js:19–26`, `T/artisan-workshop-1-10.test.js:172,199`. Kiểm tra đủ 5 bước trên `F/pages/product-detail.page.js:105` và QR tại `B/presenters/traceability.presenter.js:54`. Giữ ảnh mẫu cũ, mã hóa HTML, không tự gán quy trình cho mẫu tham khảo hoặc dữ liệu thiếu. |
