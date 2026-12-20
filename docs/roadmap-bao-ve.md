# Roadmap kiểm thử và hoàn thiện vCraft

Mốc đối chiếu là `main` tại `ff0f75d`, sau PR #52. Kế hoạch dựa trên [yêu cầu chức năng và kỹ thuật](requirements/gdoc_requirements.txt), [kết quả đối chiếu trước đây](recheck-requirements-2026-12-20.md) và 9 tiêu chí trong `criteria.csv`. Các ô dưới đây là việc dự kiến. Chỉ đánh dấu hoàn thành khi có bằng chứng cho đúng phiên bản được chấm.

## Thứ tự triển khai

[Đầu vào và prompt cho từng phase](phase-inputs.md) gồm cách chia việc song song, dữ liệu mẫu và điều kiện nghiệm thu.

| Giai đoạn | Ưu tiên | Công việc | Công ước tính cho một người | Kết quả cần bàn giao |
|---|---|---|---:|---|
| 1 | P0 | Kiểm thử quản trị qua giao diện | 1–2 ngày | Ma trận biểu mẫu, lỗi và kết quả kiểm thử lại |
| 2 | P0 | Bản đồ khi có mạng và mất mạng ngoài | 0,5–1 ngày | Video ngắn và kết quả từng tình huống |
| 3 | P0 | Đo và tối ưu danh mục lớn | 1–2 ngày | Dữ liệu tái tạo được, bảng đo trước và sau |
| 4 | P1 | Thử 5 luồng cốt lõi trên MySQL | 2–4 ngày | Ma trận tương thích và kiểm thử hai hệ CSDL |
| 5 | P2 | VNPay sandbox nếu đủ cấu hình | 3–5 ngày cho sandbox | Kết quả giả lập và trạng thái sandbox |

P0 ưu tiên chức năng, tính dễ dùng, giao diện và hiệu năng, tương ứng 75% trọng số. Đây là trọng số của các tiêu chí liên quan, không phải số điểm được bảo đảm. P1 xử lý yêu cầu độc lập CSDL. Đề yêu cầu checkout nhưng không chỉ định cổng thanh toán thật. P2 là phần mở rộng. Ước tính chưa tính thời gian nhà cung cấp xét duyệt hoặc sửa lỗi lớn mới phát hiện.

## 1. Kiểm thử quản trị

Tạo dữ liệu riêng với hai xưởng đã duyệt, một hồ sơ chờ duyệt, một người mua và một quản trị viên. Dùng các phiên trình duyệt tách biệt. Lập danh sách tất cả biểu mẫu và hộp thoại từ các trang dưới đây, mỗi thao tác một dòng. Với từng dòng, ghi vai trò, dữ liệu, kết quả mong đợi, kết quả thực tế, mã bản dựng và bằng chứng.

| Trang | Ca cần thao tác | Đối chiếu sau khi lưu |
|---|---|---|
| `/quan-ly-xuong` | Cấp tài khoản, duyệt, từ chối, thay đổi định danh, đình chỉ và mở lại | Quyền xưởng, danh mục công khai, số hồ sơ chờ |
| `/dat-si` | Điều phối đến nhiều xưởng, đóng điều phối, chốt và phân công, thao tác ở hai phiên | Đúng xưởng, tổng lượng và tiền, không tạo phân công trùng |
| `/don-ban-le` | Xác nhận, giao, thu COD hoặc chuyển khoản, hủy một phần đơn nhiều xưởng | Tồn kho, lô, trạng thái từng phần, lịch sử người mua, số đơn chờ |
| `/quan-tri` | Đổi kỳ, kỳ rỗng, xuất CSV và JSON | Doanh thu và số đơn khớp dữ liệu gốc theo cùng kỳ |
| `/tin-tuc`, `/thong-bao` | Soạn, sửa, đăng, gỡ tin, đánh dấu đã đọc | Khách không thấy nháp, số chưa đọc đúng sau sự kiện bán lẻ |

- [ ] Thử dữ liệu hợp lệ, thiếu hoặc sai, bấm hai lần, hủy giữa chừng và phiên hết hạn ở các thao tác tương ứng. Kiểm tra quyền truy cập bằng tài khoản khác vai trò.
- [ ] Chạy ở 390 và 1366 px. Thử nhận đơn khi đang tích xác nhận thu tiền. Giữ lựa chọn đang nhập và hiển thị lời nhắc tải lại nếu chưa thể đồng bộ.
- [ ] **Đạt khi** mọi biểu mẫu có kết quả, không còn lỗi chặn thao tác, sai tiền, sai kho hay sai quyền. Mỗi lỗi đã sửa có ca hồi quy và kết quả chạy lại.

## 2. Bản đồ làng nghề

[Kết quả, ảnh và video kiểm thử](p2-results.md). Điểm bắt đầu là [bản đồ xưởng](../frontend/src/pages/artisan-map.page.js) và [cơ chế đổi nền](../frontend/src/pages/map/basemap.js). Kiểm tra từng tình huống với bộ nhớ đệm trống, giữ API của vCraft hoạt động.

- [x] **Mạng bình thường.** Xác nhận lớp bản đồ thực sự hiển thị. Đối chiếu ghim, nhóm ghim, giờ mở cửa, tọa độ, phóng to, thu nhỏ và liên kết hồ sơ với dữ liệu xưởng được phép công khai.
- [x] **Nền chi tiết lỗi.** Chặn OpenFreeMap hoặc tắt WebGL. Kiểm tra lớp nền ảnh thay thế, ghim và popup.
- [x] **Mất toàn bộ dịch vụ bản đồ ngoài.** Nếu nền trống, hiển thị giải thích, danh sách xưởng có tìm kiếm và đường dẫn hồ sơ. Không để giao diện chờ vô hạn. Thử khôi phục kết nối và bấm thử lại.
- [x] **Đạt khi** cả ba tình huống dùng được trên hai kích thước màn hình, có thể tìm và mở đúng xưởng, khôi phục không nhân đôi ghim. Phân biệt rõ nền trực tuyến đã tải với trường hợp chỉ có danh sách.

## 3. Danh mục lớn và hiệu năng

[Xem bảng đo trước và sau cùng lệnh tái tạo](p3-results.md).

- [x] Tạo script sinh và dọn bộ dữ liệu riêng theo mã lần chạy. Dùng 100, 500 và 1.000 sản phẩm, nhiều xưởng, loại lụa và mức giá. Dùng ảnh thật được phép sử dụng với nhiều dung lượng. Ghi rõ đâu là dữ liệu mô phỏng. Không thay đổi bộ lọc email xưởng demo. Xác nhận số sản phẩm thực sự tìm thấy qua [API danh mục](../backend/src/database/postgresql/product-search.js) trước khi đo.
- [x] Ghi cấu hình máy, phiên bản, mạng và bộ nhớ đệm. Đo danh mục, tìm kiếm, lọc, phân trang, chi tiết, tải ảnh và mở giỏ. Chạy 5 lượt trình duyệt mỗi cấu hình. Đo API trên môi trường riêng với 1 và 10 người dùng đồng thời, tối thiểu 100 mẫu mỗi kịch bản sau khởi động.
- [x] Ghi trung vị LCP, CLS, tổng byte ảnh, p95 API, tỷ lệ lỗi và số truy vấn. Phân tích nút thắt trước khi sửa. Ưu tiên kích thước ảnh, tải trì hoãn ảnh ngoài màn hình, phân trang, truy vấn lặp và chỉ mục. Chạy lại cùng cấu hình.
- [x] **Mục tiêu đề xuất** ở 500 sản phẩm là LCP trung vị ≤ 2,5 giây, CLS ≤ 0,1, p95 API danh mục ≤ 500 ms với 10 người dùng và không có lỗi 5xx. Kiểm tra phân trang không thiếu hoặc lặp sản phẩm. Báo cáo riêng mức 1.000 sản phẩm. Các ngưỡng này do nhóm đề xuất, đề bài không quy định con số.

## 4. ORM và khả năng chuyển hệ quản trị

[Đã đối chiếu đủ năm luồng qua HTTP trên cả hai hệ](p4-results.md).

Giữ PostgreSQL làm chuẩn. MySQL là lựa chọn thử nghiệm vì repo có [DDL MySQL](../database/mysql). [Adapter hiện tại](../backend/src/database/adapter.js) còn thao tác chưa hỗ trợ trong chế độ portable. Chuyển biến môi trường đơn lẻ chưa đủ để chạy trên MySQL.

- [x] Lập danh sách phụ thuộc PostgreSQL trong cấu hình kết nối, Prisma provider, migration, SQL tìm kiếm, khóa hàng, tổng hợp doanh thu và thao tác trả về nhiều bản ghi.
- [x] Dựng MySQL riêng với schema, client, dữ liệu khởi tạo và bộ kiểm thử độc lập. Bắt đầu bằng đọc danh mục, tạo giỏ và một giao dịch trừ kho. Nếu có khác biệt, triển khai tại adapter hoặc repository. Giữ nguyên ràng buộc quyền và giao dịch.
- [x] Thử hủy hoàn kho và hai phiên cùng mua sản phẩm tồn 1. Xác minh chỉ một phiên tạo đơn thành công và thao tác thất bại không trừ kho.
- [x] **Đạt trong phạm vi thử nghiệm** khi 5 luồng trong [P4](phase-inputs.md) cho kết quả tương đương qua ứng dụng trên cả hai hệ. Ghi riêng kết quả SQL. Không suy rộng thành hỗ trợ toàn bộ MySQL.

## 5. VNPay sandbox có điều kiện

[Đã kiểm thử nhà cung cấp giả lập](p5-results.md). Sandbox chưa chạy.

Ở cấu hình mặc định, [dịch vụ bán lẻ](../backend/src/services/retail.service.js) chỉ cho phép COD và chuyển khoản xác nhận thủ công. Giữ hai phương thức này hoạt động xuyên suốt. Thử một nhà cung cấp trước, dự kiến VNPay nếu có tài khoản sandbox.

- [x] Chốt quy tắc thu tiền đơn nhiều xưởng, hủy từng phần, hoàn tiền, thời hạn giữ kho và thời điểm ghi nhận doanh thu. Kiểm thử lại chuyển khoản thủ công ngay trong giai đoạn 1.
- [x] Lưu từng lần thanh toán với mã tham chiếu duy nhất, số tiền do máy chủ tính và trạng thái riêng. Tạo phiên giả lập ở backend. Giữ giao diện công khai ở COD và chuyển khoản.
- [x] Kiểm tra chữ ký thông báo máy chủ giả lập, mã đơn, số tiền, tiền tệ và trạng thái. Cập nhật giao dịch một lần kể cả khi nhận thông báo lặp. API đọc kết quả bỏ qua trạng thái do trình duyệt truyền lên.
- [x] Thử thành công, hủy, quá hạn, sai số tiền, chữ ký không hợp lệ, phản hồi trễ, thông báo lặp, mô phỏng mất xác nhận, hoàn một phần và đối soát cuối ngày.
- [ ] Khi có cấu hình thử nghiệm, kết nối VNPay sandbox, bật lựa chọn thanh toán theo cấu hình và kiểm tra chuyển hướng, IPN, trang quay lại chỉ đọc và hoàn tiền.
- [ ] **Đạt sandbox khi** không thu hoặc hoàn trùng, không ghi doanh thu cho giao dịch lỗi, trạng thái đơn và kho nhất quán. Nếu thiếu cấu hình, chỉ chạy giả lập, giữ cổng tắt và ghi rõ sandbox chưa chạy. Giao dịch thật nằm ngoài phạm vi.

## Quy trình nghiệm thu

Mỗi giai đoạn có một PR hoặc nhóm PR nhỏ. Đính kèm kết quả trước và sau, dữ liệu tái hiện đã ẩn thông tin cá nhân và giới hạn còn lại. Chạy `npm run check:syntax`, `npm run test:unit` và `npm test` trên CSDL kiểm thử tách biệt. Chạy lại luồng bị ảnh hưởng trên trình duyệt. Chỉ gộp khi CI đạt, không phát sinh sai quyền, tiền hoặc tồn kho. Trước bảo vệ, ưu tiên trình diễn trực tiếp ba giai đoạn đầu và chuẩn bị bảng kết quả cho hai giai đoạn sau.
