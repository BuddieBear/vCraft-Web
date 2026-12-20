# Phase 2 · Kiểm tra lại bản đồ — ISSUES

SHA `f379b9807df351f3936e8936a2fe5776df6d0965`. Đối chiếu `docs/phase-inputs.md:30–42`, `docs/roadmap-bao-ve.md:35–41`, `docs/requirements/gdoc_requirements.txt:26–28` và `docs/p2-results.md:5–25`. Chạy `node --test frontend/tests/artisan-map.test.js frontend/tests/map-basemap.test.js` đạt **11/11**. Thử thêm trong bộ nhớ bằng Node, DOM giả và đồng hồ giả. Chưa chạy lại ma trận trình duyệt 390/1366 px.

Dưới đây, đường dẫn ứng dụng tính từ `frontend/src/pages/`, đường dẫn Leaflet 1.9.4 từ `node_modules/leaflet/src/`.

## Đã tái hiện bằng mô phỏng

1. **Chờ Leaflet không có hạn, nút thử lại bị ẩn.** Cho CSS không phát `load` hay `error`, sau 60 giây `loadLeaflet()` vẫn pending. Script cũng dùng cùng hàm chờ. Mốc 10 giây chỉ áp dụng sau khi Leaflet sẵn sàng (`map/basemap.js:7–41,59–83`, `artisan-map.page.js:323–331,353–361`). Thử riêng CSS và JS treo, yêu cầu hiện nút thử lại, danh sách vẫn dùng được, khi tài nguyên cũ về muộn chỉ tạo một bản đồ.
2. **Thông báo chỉ phản ánh đợt tải mới.** Dùng bộ giả lập `frontend/tests/map-basemap.test.js:7–52`, phát ba đợt lần lượt có ô lỗi và ô tốt, chỉ ô tốt, chỉ ô lỗi. Mỗi đợt kết thúc bằng `load`. Kết quả lần lượt là thiếu một phần, bình thường, mất nền. `map/basemap.js:112–134` đặt lại cả hai cờ khi `loading`. Leaflet giữ cả ô lỗi trong bộ nhớ và chỉ xếp hàng ô chưa có (`layer/tile/GridLayer.js:686–691,839–879`). **Ca hồi quy** kéo nhẹ ở cùng mức zoom để giữ ô lỗi trong khung khi ô mới thành công, rồi đảo vai trò tốt/lỗi. Cả hai phải báo thiếu một phần. Việc ô cũ còn trong khung cần kiểm tra trên giao diện.

## Đã đối chiếu và phần cần xác minh

- **Retry** — Mô phỏng thấy hai lớp nền trong lúc chờ vector và còn một sau `load` (`map/basemap.js:194–224`). Chưa thấy nhân đôi kéo dài. Kiểm tra số lớp sau nhiều chu kỳ lỗi, thử lại và mất WebGL.
- **Tìm kiếm và trang nhúng** — Test tên tiếng Việt và bộ lọc đạt (`frontend/tests/artisan-map.test.js:5–18`). Trang chủ dùng `embedded: true` (`home.page.js:264–289`). Thử lọc, xóa và đặt lại ở cả hai trang. Chỉ trang riêng được đổi `don-khach`, trang chủ phải giữ URL và hash (`artisan-map.page.js:190,295–321,405–412`).
- **Popup và focus** — “Xem ghim” đặt focus vào ghim, Escape trong popup trả focus về ghim (`artisan-map.page.js:79–88,251–268`). Leaflet đóng popup khi gỡ ghim và nút × chỉ gọi đóng (`layer/Popup.js:215–218,390–398`). Giả thuyết mất focus khi nhấn Enter trên ×. Thử Tab, Escape, × và lọc khi mở nhóm Nếp Vân/Sợi Mộc, kiểm tra `activeElement` và nội dung còn lại.
- **Giải phóng tài nguyên** — Test tự phát `unload` (`frontend/tests/map-basemap.test.js:134–156`). Leaflet phát sự kiện này trong `map.remove()` (`map/Map.js:741–783`), ứng dụng chỉ gọi khi khởi tạo lỗi. Hàm mount không trả hàm dọn dẹp, tải GeoJSON không nhận tín hiệu hủy (`artisan-map.page.js:117–131,350–374,400–415`). Thử tháo và gắn lại section khi còn chờ Leaflet, API hoặc GeoJSON, kiểm tra yêu cầu bị hủy và callback cũ không tạo lớp. Chưa có bằng chứng rò bộ nhớ khi điều hướng toàn trang.