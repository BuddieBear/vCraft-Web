# Phase 2 · Rà soát mã bản đồ

**ISSUES** tại `f379b9807df351f3936e8936a2fe5776df6d0965`. Phát hiện hai trường hợp phục hồi tải thư viện chưa đầy đủ và một thông báo sai khi ảnh về muộn. Danh sách xưởng vẫn có thể hoạt động độc lập khi API trả dữ liệu.

## Phương pháp

Đối chiếu thay đổi từ `65bc602`, đọc mã và chạy `node --test frontend/tests/map-basemap.test.js frontend/tests/artisan-map.test.js` trong `vCraft-Web` bằng Node.js 26.5.0. Chạy thêm ba phép thử qua stdin, dùng hàm thật cùng đồng hồ giả và bộ mô phỏng tại [map-basemap.test.js dòng 7–52](../frontend/tests/map-basemap.test.js#L7-L52). Các phép thử bổ sung chỉ ghi nhận trạng thái, không tính vào 11 test tự động. Không sửa mã hoặc test trong kho.

## ISSUES · Các bước tái hiện

1. **Trung bình · Thử lại không tạo yêu cầu mới khi cầu nối MapLibre treo.** Dùng mô-đun mới, bật WebGL giả, bỏ `L.maplibreGL` và đếm số lần `document.head.append` cho script cầu nối. Giữ lần đầu không phát sự kiện, cho phép lần sau trả về. Tiến 10 giây, chờ xử lý, bấm thử lại rồi tiến thêm 10 giây. Quan sát **1 lần thêm script và 1 lần vẽ lại ảnh**. [basemap.js dòng 44–56](../frontend/src/pages/map/basemap.js#L44-L56) lưu promise đang chờ. [Dòng 63–84](../frontend/src/pages/map/basemap.js#L63-L84) chỉ kết thúc lần chờ bên ngoài. Nút thử lại tiếp tục chờ script cũ đến khi script tự hoàn tất hoặc báo lỗi. [Test dòng 71–80](../frontend/tests/map-basemap.test.js#L71-L80) chỉ kiểm tra lần chuyển sang ảnh đầu tiên. Nên kiểm tra thêm lần tải mới sau timeout và sự kiện muộn từ lần cũ.

2. **Trung bình · Leaflet treo khiến nút thử lại bản đồ bị ẩn.** Cho truy vấn CSS trả về null và giữ thẻ link mới không phát `load` hay `error`. Sau 60 giây giả lập, `loadLeaflet()` vẫn chờ, gọi lại trả cùng promise, chỉ thêm một thẻ. [basemap.js dòng 7–41](../frontend/src/pages/map/basemap.js#L7-L41) không đặt hạn cho CSS hoặc JS. [artisan-map.page.js dòng 323–330, 353–360](../frontend/src/pages/artisan-map.page.js#L323-L360) ẩn nút trước khi chờ và chỉ mở khi có ngoại lệ. Đây là khoảng trống có từ trước Phase 2. Nên giới hạn thời gian chờ và cho phép thử lại.

3. **Thấp · Có một phần ảnh nhưng vẫn báo mất toàn bộ nền.** Dùng `mount(t)`, tiến 12 giây, phát `tileload` cho một ô, giữ ô khác chờ nên không phát `load`, tiến thêm 48 giây. Vẫn thấy “Chưa tải được nền bản đồ” thay vì “Một phần nền bản đồ chưa tải được”. [basemap.js dòng 112–134](../frontend/src/pages/map/basemap.js#L112-L134) chỉ cập nhật cờ khi ảnh về, không cập nhật thông báo sau hạn cho đến khi cả đợt kết thúc. [Test dòng 82–94](../frontend/tests/map-basemap.test.js#L82-L94) phát cả `load` nên chưa bắt được trường hợp này.

## PASS và giới hạn

- **PASS** 11/11 test, gồm 3 ca tìm kiếm, tọa độ, phân trang và 8 ca nền bản đồ. Đọc [luồng lọc và dựng ghim](../frontend/src/pages/artisan-map.page.js#L214-L236) cho thấy danh sách và ghim dùng chung kết quả tìm kiếm.
- CSS [dòng 1082–1087](../frontend/src/styles/main.css#L1082-L1087) giới hạn chiều rộng popup theo khung bản đồ, kết hợp [khoảng đệm tự dịch](../frontend/src/pages/artisan-map.page.js#L90-L91). Không phát hiện lỗi cụ thể qua đọc CSS. Phần rà soát này chưa đo bố cục trên trình duyệt hoặc thiết bị thật. Ba tình huống trên dùng sự kiện giả lập.
