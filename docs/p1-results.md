# Phase 1 · Kiểm thử quản trị ngày 20/12/2026

Mốc gốc `1e759516d694913042e3b612828b63ee3bf7dee1` có cùng cây mã với `ff0f75d`. Thử trên ứng dụng cổng 5176, database riêng `vcraft_phase1a`. Dùng agent-browser với các phiên riêng, API nội bộ để tạo dữ liệu và Prisma để đối chiếu. Các kết quả bổ sung dưới đây cập nhật những mục chưa chạy trong từng báo cáo thành phần.

## Kết luận từ nghiên cứu

| Rủi ro trong [nghiên cứu ban đầu](research-phase1-admin.md) | Kết quả |
|---|---|
| Tab cũ xóa phiên bản tin mới | Tái hiện và sửa. [17 ca tin, thông báo và điều phối](p1-content.md) gồm thử lại hai tab. Client xóa tin phải gửi JSON `expectedVersion` theo [API](api.md). |
| Báo cáo trộn hai thời điểm | Tái hiện trên PostgreSQL bằng cách đình chỉ một xưởng sau khi tổng hợp và trước khi đọc tên xưởng. Trước sửa, xưởng biến mất khỏi bảng xếp hạng trong cùng lần đọc. Sau sửa, giao dịch Repeatable Read giữ xưởng trong lần đọc đang chạy và loại xưởng ở lần sau. [Ca tích hợp](../backend/tests/integration/admin-analytics-and-sse.test.js). |
| Tin mới bị đọc nhầm | Đã sửa trang và chuông. [Kiểm thử thứ tự phản hồi](p1-notifications.md) và ca N1 bên dưới. |
| Phiên bản khi đình chỉ | [Biểu mẫu](p1-forms.md) gửi phiên bản và xử lý tab cũ đúng. Giữ API tương thích với client cũ không gửi phiên bản. Những client này chưa có bảo vệ đầy đủ nếu trạng thái đổi rồi trở về như cũ. |

## Các ca bổ sung

| Mã | Thiết lập và hành động | Kết quả quan sát |
|---|---|---|
| R1 | Khởi tạo qua API hai đơn, một COD và một chuyển khoản. Mỗi đơn gồm 2 Sen Hồng × 100.000 và 1 Chàm Sóng × 150.000. Tồn ban đầu mỗi sản phẩm 12. | Mỗi đơn 350.000 đồng. Admin mở hộp thoại hủy rồi quay lại, đơn vẫn giữ hai phần. |
| R2 | Admin hủy phần Sợi Mộc, xác nhận và giao phần Nếp Vân. Thử giao COD trước khi tích thu tiền. | Đơn vẫn SHIPPING và UNPAID khi chưa tích. Sau khi hủy B ở đơn đầu, B về 12 và A còn 10. |
| R3 | Giữ ô COD đã tích, tạo đơn chuyển khoản ở phiên buyer. | Admin thấy nhắc tải lại và ô vẫn được chọn. Menu admin và xưởng cùng báo một đơn mới. |
| R4 | Hoàn tất COD, lặp lại hủy B và giao A có xác nhận chuyển khoản. Xem lịch sử buyer. | Hai đơn đều DELIVERED và PAID, mỗi đơn 200.000 đồng. Tồn A còn 8, B còn 12. Bảng phân bổ lô chỉ còn 2 dòng NX-001, mỗi dòng 2 sản phẩm. Không còn dòng NX-003 của phần đã hủy. Lịch sử hiển thị đúng phần đã hủy và đã giao. |
| D1 | Dashboard 1366 px trước mua, 390 px sau mua, chuyển kỳ 30 sang 7 ngày, xuất CSV và JSON. | Từ 0 lên 2 đơn. Màn hình và cả hai tệp đều có tổng 400.000 đồng, đã thu 400.000 đồng. |
| N1 | Ở trang thông báo 1366 px, giữ phản hồi HTTP sau khi máy chủ hoàn tất đọc tất cả. Gửi yêu cầu điều phối thứ hai qua API để có sự kiện trực tiếp, sau đó thả phản hồi. | Tin mới vẫn chưa đọc. Nút chuông, menu và danh sách cùng báo 1. |
| W1 | Đặt hạn một yêu cầu thử về hôm qua trong CSDL riêng. Bấm đóng yêu cầu quá hạn. | Chờ điều phối từ 4 xuống 3, quá hạn từ 1 xuống 0, đã hủy từ 0 lên 1. |
| A1 | Xưởng Mộc Sắc gửi thay đổi tên qua API, admin mở hồ sơ và duyệt qua UI. | Số chờ đổi định danh từ 1 về 0, PostgreSQL có đúng một hồ sơ tên mới. |
| C1 | Hẹn đăng tin lúc 20 giờ 26 theo giờ Việt Nam bằng biểu mẫu. Kiểm tra URL công khai trước và sau mốc. | Trước giờ trả 404, lúc 20 giờ 26 phút 01 giây trả 200. |
| S1 | Thu hồi các phiên admin trong CSDL thử khi đang mở dashboard rồi bấm tải lại. | UI 401, yêu cầu đăng nhập lại và không còn hiển thị doanh thu. |

## Hồi quy và giới hạn

`npm run check:syntax` đạt 252 tệp JavaScript. `npm run test:unit` đạt 209/209. `npm test` trên PostgreSQL mới đạt 35 ca trong 26 nhóm và ca tổng kiểm tra migration, seed và dữ liệu. Không dùng CSDL demo cho các ghi thử.

Chưa lặp mọi thao tác ghi trên cả hai kích thước, chưa thử mất mạng ở đúng thời điểm đồng bộ chuông, chưa thử mời trùng qua mọi đường dẫn. Ca tranh chấp báo cáo chạy ở tầng repository. Không suy rộng thành cam kết mọi tình huống đã được kiểm tra.
