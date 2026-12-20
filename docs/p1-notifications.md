# P1 · Thông báo đến trong lúc đánh dấu tất cả đã đọc

Mốc đối chiếu `1e759516d694913042e3b612828b63ee3bf7dee1`. Kiểm thử bằng Node v26.5.0 trên mã làm việc, sử dụng DOM, HTTP và luồng sự kiện giả lập.

## ISSUES · đã tái hiện trên mã gốc

Giữ phản hồi PATCH `/notifications/read-all` sau khi máy chủ ghi nhận đã đọc. Phát sự kiện số chưa đọc bằng 0, sau đó phát một thông báo mới. Số đếm lên 1. Khi thả phản hồi cũ có số đếm 0, cả hai cách bấm từ trang và từ chuông đều làm mất dấu chưa đọc của tin mới ở cả hai nơi. Hai ca ban đầu đều thất bại với kết quả `{ count: 0, page: [], bell: [] }`.

## PASS · kiểm thử hồi quy sau sửa

[Trang thông báo](../frontend/src/pages/notifications.page.js#L226-L255) và [chuông](../frontend/src/components/notification-bell.js#L289-L310) theo dõi số lần nhận tin mới. Khi có tin xen giữa hoặc phản hồi còn báo tin chưa đọc, cả hai đồng bộ lại danh sách và số đếm thay vì áp dụng số 0 cũ. Trang tải lại từ trang đầu khi đồng bộ. Chuông chỉ tải danh sách khi đang mở.

[Mười hai ca](../frontend/tests/notification-read-race.test.js#L35-L125) thử cả hai nút với sáu tình huống, gồm tin đến muộn khi bảng đóng và phản hồi đếm cũ về sau. Tin sau thời điểm ghi vẫn chưa đọc ở cả hai nơi và số đếm là 1. Khi không có tin mới, số đếm về 0.

```sh
node --test frontend/tests/notification-read-race.test.js frontend/tests/sse-lifecycle.test.js frontend/tests/partial-updates.test.js frontend/tests/submit-guard.test.js
```

Kết quả 29/29 đạt, gồm 12 ca mới và 17 ca liên quan. Không có ca bỏ qua.

## Kiểm tra trực tiếp

[Ca N1](p1-results.md) dùng trình duyệt và PostgreSQL thật để kiểm tra phản hồi đọc tất cả đến muộn trên trang thông báo. Các trường hợp bảng đóng và yêu cầu đếm trả muộn được kiểm tra bằng mô phỏng. Chưa thử mất mạng trong lúc đồng bộ.
