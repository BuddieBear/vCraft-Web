# P1 · Tin cộng đồng, thông báo và đặt sỉ

SHA gốc 1e759516d694913042e3b612828b63ee3bf7dee1. Chạy trên http://127.0.0.1:5176 với PostgreSQL vcraft_phase1a, trước và sau khi khởi động lại máy chủ có bản sửa xóa tin. Dùng agent-browser phiên phase1acontent, hai tab đăng nhập riêng, snapshot trợ năng, nội dung DOM và API cục bộ. Kiểm tra cả ba trang admin ở 390 × 844 và 1366 × 768. Kích thước ở từng dòng chỉ vị trí thực hiện thao tác. Không suy rộng thành toàn bộ tổ hợp vai trò và kích thước.

| Mã | Vai trò, trang và dữ liệu | Kỳ vọng | Thực tế và bằng chứng | Kết quả |
|---|---|---|---|---|
| C01 | Admin /tin-tuc 390 tạo P1 stale delete A, bỏ trống ngày đăng | Chỉ admin thấy nháp | Admin thấy “Bản nháp”, tab khách hiện “Chưa có tin cộng đồng”. Với P1 stale green, GET /api/news/p1-stale-green trả 404 | Đạt |
| C02 | Admin sửa, ghim và đăng ngay từ tab khác | Khách thấy bài | UI hiện “Đã ghim”, “Đã đăng”, API công khai trả P1 stale delete A với isPinned true | Đạt |
| C03 | Admin mở xác nhận xóa từ tab nháp rồi Escape | Không xóa | Mở lại được hộp thoại “Giữ lại” và “Xóa bài viết” | Đạt |
| C04 | Tab A xác nhận xóa bản cũ sau khi B đăng | Giữ bài vừa đăng | Trước sửa báo “Đã xóa bài.”, API từ 200 thành 404. Sau sửa, A ở 390 giữ nháp P1 stale green, B ở 1366 đăng. A báo “Bài viết đã thay đổi. Hãy tải lại và kiểm tra nội dung trước khi xóa.” và GET công khai vẫn trả đúng tiêu đề | Đã sửa |
| C05 | API admin DELETE tin 3fa0848b… với expectedVersion 0 sau khi đã sửa | Từ chối bản cũ và thiếu phiên bản | 409 NEWS_CHANGED, bỏ body trả 400 VALIDATION_ERROR, danh sách quản trị còn revision 1 | Đạt |
| C06 | Admin /tin-tuc 1366 xóa thời điểm đăng trong DOM rồi lưu | Gỡ bài khỏi công khai | “Bản nháp”, GET /api/news/p1-stale-green trả 404 | Đạt |
| C07 | Admin xóa bản mới nhất | Xóa đúng bài | “Đã xóa bài.” và “Chưa có tin cộng đồng” | Đạt |
| C08 | Khách, buyer, luom-to gọi GET /api/news/admin/list và /api/wholesale/admin/quotes | Chỉ admin truy cập | Khách 401 UNAUTHENTICATED, buyer và xưởng 403 FORBIDDEN ở cả hai API. Buyer /dat-si 390 hiện “Tạo yêu cầu” | Đạt |
| C09 | Buyer POST /api/wholesale/quotes, DISPATCH, P1 silk order #37e81e3b, 3 sản phẩm | Admin có một yêu cầu mới | 201, UI /dat-si từ 0 thành “Chờ Ban quản lý điều phối 1” | Đạt |
| C10 | Admin 390 mở chọn xưởng, chưa chọn | Chặn gửi rỗng | “Mời xưởng chào giá” bị vô hiệu hóa | Đạt |
| C11 | Admin 390 chọn Lượm Tơ và Thoi Nâu, chuyển 1366 rồi gửi | Mời đúng hai xưởng | “Đã chọn 2 xưởng.”, chờ từ 1 về 0, đã gửi từ 0 lên 1. Cả luom-to và thoi-nau gửi báo giá API được 201 | Đạt |
| C12 | Buyer chốt qua API với bidVersions sai, rồi đúng | Từ chối phiên bản sai | 409 BID_STATE_CHANGED, sau đó 200 và UI admin hiện 1 yêu cầu đã chốt | Đạt |
| C13 | Admin 1366 nhập mỗi xưởng 1 | Không đủ 3 | UI báo “Đang thiếu 1 sản phẩm so với tổng 3.” | Đạt |
| C14 | Admin 390 lưu 2 Lượm Tơ, 1 Thoi Nâu | Giá theo tỷ lệ trên báo giá toàn đơn | 100.000 × 2/3 thành 66.666,67 ₫ và 150.000 × 1/3 thành 50.000 ₫. Khớp tổng xem trước 116.666,67 ₫ và [quy tắc giá](api.md#L95) | Đạt |
| C15 | Admin 1366 lưu tiếp từ tab cũ | Không nhân đôi | “Yêu cầu này đã được phân công cho các xưởng.”, còn đúng 2 dòng với số lượng và tiền như C14 | Đạt |
| C16 | Admin /thong-bao 1366 đánh dấu đọc P1 silk order | 1 về 0 | Huy hiệu “1 chưa đọc” và nút đọc trên thẻ biến mất | Đạt |
| C17 | Admin 390 đọc tất cả sau hai yêu cầu P1 notification 1, 2 | 2 về 0 | Hai nút đọc và huy hiệu “2 chưa đọc” biến mất, nút đầu trang chỉ còn “Mở thông báo” | Đạt |

Bản sửa yêu cầu JSON expectedVersion trên DELETE /news/:id, đối chiếu revision ngay trong deleteMany. [Kiểm thử tích hợp](../backend/tests/integration/admin-dashboard-news-1-11.test.js) kiểm tra xung đột, thiếu phiên bản, bài công khai còn nguyên, xóa hợp lệ, xóa lại và nhật ký. Kết quả chạy trực tiếp ở bảng trên độc lập với bộ tích hợp của bản hợp nhất.

Chưa nghiệm thu đóng điều phối hết hạn, mời trùng, hẹn đăng đến đúng giờ, hết phiên, đọc tất cả đồng thời có sự kiện mới, bấm đôi trên từng biểu mẫu và mọi biến thể ở cả hai kích thước. Thông báo ở đây do đặt sỉ. Đối chiếu bán lẻ thuộc ca riêng.
