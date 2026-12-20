# P2 · Bản đồ làng nghề

**ISSUES** tại `65bc602c9a30123f75285e3e2d52e6be1556b89e`. Đọc mã và chạy `node --test frontend/tests/artisan-map.test.js` (2/2 đạt). Chưa chạy trình duyệt, máy chủ hay kiểm thử tích hợp.

[Yêu cầu §2.1](requirements/gdoc_requirements.txt#L26-L28) và [§3.3](requirements/gdoc_requirements.txt#L66-L69) quy định vị trí, ghim, zoom, popup, giờ và liên kết gian trưng bày. [Đầu vào P2](phase-inputs.md#L30-L42) và [roadmap §2](roadmap-bao-ve.md#L35-L42) bổ sung tìm tên, đổi nền, phục hồi và hai kích thước màn hình.

## Kết luận từ mã

- **Thiếu tìm theo tên.** Danh sách chỉ có bộ lọc đón khách. Tên dùng để loại cơ sở tham khảo trùng tên xưởng đăng ký và sắp xếp ([giao diện](../frontend/src/pages/artisan-map.page.js#L154-L161), [xử lý](../frontend/src/pages/artisan-map.page.js#L195-L215)).
- **Ghim nhóm chỉ dành cho tọa độ trùng khớp.** Khóa là `point.join(",")`, mỗi khóa có một ghim và popup chứa mọi xưởng cùng điểm. Hai điểm gần nhau vẫn tách biệt dù số hiển thị làm tròn giống nhau. Khi lọc, trang xóa nhóm ghim cũ rồi dựng lại ([mã ghim](../frontend/src/pages/artisan-map.page.js#L195-L255)). Đề không yêu cầu gom theo khoảng cách.
- **Ảnh lỗi vẫn có thể kết thúc đợt tải.** Trong [Leaflet 1.9.4](../package-lock.json#L1799-L1801), dưới `node_modules/leaflet/src/layer/tile/`, `TileLayer.js:194–213` chuyển cả thành công và lỗi tới callback. `GridLayer.js:839–880,911–919` phát `tileerror` khi lỗi, đánh dấu ô còn trong lưới đã xử lý, chỉ phát `tileload` khi thành công và phát `load` khi hết ô chờ. [Ứng dụng](../frontend/src/pages/map/basemap.js#L82-L104) đặt lại hai cờ khi `loading`. Khi `load`, không lỗi → nền tiêu chuẩn, có lỗi và có ảnh thành công → thiếu một phần, có lỗi và không ảnh thành công → báo mất nền và hiện “Thử tải lại”. Cờ mô tả đợt tải, không đo toàn bộ vùng nhìn thấy.
- **Thử lại luôn ưu tiên vector.** [Mã đổi nền](../frontend/src/pages/map/basemap.js#L136-L190) khóa nút trong lúc thử vector, thành công thì gỡ ảnh, thất bại thì thêm hoặc vẽ lại lớp ảnh. Nút mở lại trước khi biết kết quả ảnh. Luồng này không tạo ghim. [Tải lại Leaflet và danh sách](../frontend/src/pages/artisan-map.page.js#L301-L387) dùng hai nút riêng.

## Giả thuyết cần tái hiện

- Giữ một yêu cầu ảnh treo để kiểm tra thông báo chờ kéo dài. Lớp ảnh không có hạn chờ riêng. [Mốc 10 giây](../frontend/src/pages/map/basemap.js#L59-L70) chỉ áp dụng cho fetch style nếu tín hiệu timeout được dùng, [14 giây](../frontend/src/pages/map/basemap.js#L107-L134) chỉ áp dụng sau khi tạo bản đồ vector. Chặn trả lỗi ngay là ca khác.
- Chặn một số ảnh, kéo bản đồ rồi thử lại trước khi tải xong. Kiểm tra thông báo có khớp phần nền còn thấy không. `GridLayer.js:228–240,702–706` cho thấy vẽ lại khi đang tải có thể không phát `loading` mới. Chưa chứng minh sai thông báo, nền trắng hay lặp ghim trên màn hình.
- Ở 390 px, bật cảm ứng và xác nhận `pointer: coarse`. [Trang](../frontend/src/pages/artisan-map.page.js#L128-L129) [tắt kéo một ngón](../frontend/src/pages/artisan-map.page.js#L308-L310), còn Leaflet xử lý hai ngón theo `Browser.touch` (`node_modules/leaflet/src/map/handler/Map.TouchZoom.js:16–21,83–100`). Thử cuộn trang, dịch và zoom hai ngón, nút ±, cuộn popup nhóm và [nút đóng](../frontend/src/styles/main.css#L1549-L1551). Chỉ thu hẹp cửa sổ chưa kiểm tra được cảm ứng.

## Ma trận nghiệm thu

Dùng ba xưởng công khai có tên khác nhau, ghi tọa độ, giờ và URL từ [dữ liệu hồ sơ](../frontend/src/pages/artisan-map.page.js#L342-L372). Đặt A gần B, C tách biệt. Thử thêm A trùng B để kiểm tra nhóm. Có thể đối chiếu [Sơn Thúy](../backend/src/data/workshop-references.js#L109-L117) và [HTX Hồng Tiến](../backend/src/data/workshop-references.js#L155-L163) cùng điểm, nhưng cả hai thiếu giờ. [Vũ Việt](../backend/src/data/workshop-references.js#L52-L61) có giờ.

Mỗi ca mở `/ban-do` với cache trống, giữ API và tài nguyên nội bộ hoạt động. Chặn vector tại `tiles.openfreemap.org`. [Nguồn ảnh](../frontend/src/pages/map/basemap.js#L82-L90) là `tiles.stadiamaps.com` trên localhost, 127.0.0.1 và [::1], còn lại là `tile.openstreetmap.org`.

| Mạng | 390 px cảm ứng | 1366 px | Điều kiện đạt |
|---|---|---|---|
| Bình thường | M1 chưa chạy | D1 chưa chạy | Xác nhận nền thực sự hiện, ghi rõ loại nền. |
| Chặn vector | M2 chưa chạy | D2 chưa chạy | Thấy nền ảnh và popup. Bỏ chặn, thử lại, kiểm tra nền chi tiết. |
| Chặn cả hai | M3 chưa chạy | D3 chưa chạy | Hết trạng thái chờ, có giải thích, tìm và mở hồ sơ được. Khôi phục mạng, thử lại, nền hiện và số ghim không tăng. |

Mỗi ca thử zoom, ghim đơn và nhóm, giờ, tọa độ, tìm tên và mở đúng hồ sơ. Lưu ảnh nền và video ngắn kèm mã ca. Nếu thiếu mạng ngoài, ghi chưa xác minh nền trực tuyến. Ghim và đường viền công trình nội bộ chưa đủ chứng minh nền đã tải. [Unit](../frontend/tests/artisan-map.test.js#L5-L46) kiểm tra tọa độ và phân trang. [Tích hợp](../backend/tests/integration/artisan-map-1-12.test.js#L63-L154) kiểm tra HTTP, CSP, dữ liệu và quyền công khai. Cả hai chưa kiểm tra hiển thị nền.
