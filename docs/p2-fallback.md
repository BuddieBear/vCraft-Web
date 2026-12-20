# P2 · Kiểm thử đổi nền bản đồ

Tại SHA `65bc602c9a30123f75285e3e2d52e6be1556b89e` trên Windows, Node.js 26.5.0, **2/6 ca đạt trước khi sửa**. Chạy lại với bản sửa trong cây làm việc, **6/6 ca PASS**. Chạy từ thư mục `vCraft-Web` bằng `node --test frontend/tests/map-basemap.test.js`.

[Bộ kiểm thử](../frontend/tests/map-basemap.test.js) chạy hàm `addBasemap` với DOM, Leaflet và MapLibre giả lập. Đồng hồ giả lập tiến 60 giây để kiểm tra trạng thái chờ. Đây là mốc quan sát của kiểm thử.

| Ca | Thao tác | Kỳ vọng | Kết quả trước khi sửa |
|---|---|---|---|
| F1 | Tắt WebGL, lớp ảnh chỉ phát `loading` | Hiện hướng dẫn dùng danh sách và nút thử lại | ISSUES · Vẫn báo đang tải |
| F2 | Như F1, thêm `tileerror` nhưng thiếu `load` | Như F1 | ISSUES · Vẫn báo đang tải |
| F3 | Một ảnh thành công, thử lại giữa đợt, `redraw` không phát `loading`, đợt mới chỉ có lỗi rồi `load` | Báo mất nền | ISSUES · Báo thiếu một phần vì còn giữ kết quả cũ |
| F4 | Vector lỗi, mọi ảnh lỗi, bấm thử lại hai lần, vector thành công rồi mất WebGL | Chỉ một lần thử vector mới, mỗi lần chuyển xong chỉ còn một lớp nền, cuối cùng dùng nền ảnh | PASS |
| F5 | Rời trang khi vector chưa xong, phát `load` muộn và bấm thử lại | Không thêm lớp mới | PASS |
| F6 | Rời trang khi đang tải ảnh, phát `tileerror` và `load` muộn | Giữ nguyên thông báo sau khi rời trang | ISSUES · Thông báo vẫn thay đổi |

Sau rà soát, bổ sung F7 cho thư viện MapLibre treo quá 10 giây, F8 cho đợt ảnh lỗi một phần, F9 cho ảnh về muộn sau watchdog, F10 cho CSS/JS Leaflet treo, F11 cho bridge MapLibre treo và F12 cho ô còn trong khung qua nhiều đợt. F13 kiểm tra một ô còn chờ ở ngoài vùng nhìn, sau đó kéo ô này vào lại. Cả **14/14** ca nền đạt. Xem [kết quả trình duyệt và ảnh thực](p2-results.md).
