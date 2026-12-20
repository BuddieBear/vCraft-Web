# Phase 2 · Kết quả bản đồ làng nghề

## Phạm vi

- Tìm xưởng không phân biệt dấu tiếng Việt, kết hợp với bộ lọc đang đón khách.
- Bước chuẩn bị nền OpenFreeMap có giới hạn 10 giây, kể cả khi thư viện MapLibre bị treo. Nền ảnh dự phòng dùng Stadia Maps trên localhost và OpenStreetMap trên tên miền triển khai.
- Nền ảnh hết thời gian chờ sau 12 giây, báo lỗi rõ ràng và có nút thử lại.
- Thử lại không nhân đôi lớp nền hoặc ghim. Sự kiện muộn sau khi rời trang bị bỏ qua.
- Popup nhóm và popup điện thoại chừa chỗ cho nút phóng to, nút đóng và nội dung dài.

## Kiểm thử

- Kiểm thử bản đồ và tìm kiếm: **18/18 đạt**, gồm 13 ca nền bản đồ và 5 ca danh sách.
- Bộ kiểm thử đơn vị frontend và backend đạt **225/225**, gồm các ca hồi quy Phase 2.
- Kiểm tra cú pháp: **253 tệp đạt**.
- Tích hợp ORM PostgreSQL đạt **35/35** trên CSDL kiểm thử riêng `vcraft_orm_test_*`.
- Ma trận trình duyệt dùng `agent-browser` đã chạy 6 ca 390/1366 px với nền bình thường, chặn vector và chặn cả hai nguồn. Các ca đều tìm được xưởng, mở popup nhóm, mở hồ sơ đúng, và ca chặn nền khôi phục được nền vector sau thử lại.
- Kiểm thử trình duyệt riêng một ô ảnh bị chặn hiển thị “Một phần nền bản đồ chưa tải được”, sau đó khôi phục nền thành công.
- Khi tìm sau khi đã di chuyển tới xưởng khác, bản đồ tự đưa ghim kết quả vào vùng nhìn. Khi tháo hoặc gắn lại section, request và lớp bản đồ cũ được hủy.

## Bằng chứng trình duyệt

Chạy tại `http://127.0.0.1:5177/ban-do` với dữ liệu riêng `vcraft_phase2map`. Mỗi ca dùng phiên Chrome mới, giữ API nội bộ hoạt động.

| Mạng | 390 px cảm ứng giả lập | 1366 px | Quan sát |
|---|---|---|---|
| Bình thường | [M1](p2-map/M1.webp) | [D1](p2-map/D1.webp) | OpenFreeMap hiển thị đường, sông và ghi nguồn. |
| Chặn tiles.openfreemap.org | [M2](p2-map/M2.webp) | [D2](p2-map/D2.webp) | Stadia Maps tải được 4 ô ảnh trên di động và 15 ô trên máy tính tại lúc đo. |
| Chặn thêm tiles.stadiamaps.com | [M3](p2-map/M3.webp) | [D3](p2-map/D3.webp) | Hiện cảnh báo và nút thử lại. Ghim, viền công trình và danh sách vẫn hoạt động. |

Mỗi ca bắt đầu với 8 cơ sở, 6 cơ sở có tọa độ và 4 ghim xưởng. Thử nút phóng to, thu nhỏ và [ghim nhóm](p2-map/M3-group.webp). Tìm `nep van` còn một ghim, mở đúng hồ sơ Nếp Vân. Trong cả 4 ca bị chặn, bỏ chặn và bấm thử lại cho [một nền vector, một ghim và không còn ô ảnh](p2-map/M3-retry.webp). Chuỗi khôi phục đầy đủ có [video](p2-map/recovery.mp4).

Kiểm tra bổ sung với `Nếp Vân` cho cùng một kết quả. Xóa tìm kiếm giữ `?don-khach=1`. Tìm `soi moc` khi đang lọc đón khách cho 0/8. Bấm “Hiển thị tất cả cơ sở” trả lại 8/8 và xóa tham số lọc.

| Xưởng thử | Tọa độ | Giờ | Hồ sơ theo dữ liệu thử |
|---|---|---|---|
| Nếp Vân | 20.66309, 106.01553 | 08:00–17:30 | `/ho-so-xuong?xuong=4fde46bf-8f9f-425e-a97a-798fef9e668e` |
| Sợi Mộc | 20.66309, 106.01553 | 09:00–18:00 | `/ho-so-xuong?xuong=b6d6d95a-9dc9-4084-b1a7-841227314d58` |
| Lượm Tơ | 20.66750, 106.02620 | 07:00–16:00 | `/ho-so-xuong?xuong=a6b5666b-ac2a-420d-9f87-3a74d89da74f` |

## Kiểm tra bổ sung từ mốc f379b98

- [Nghiên cứu](research-phase2-map-recheck.md), [thử lỗi thư viện](swarm-phase2-code.md) và [kiểm tra giao diện](swarm-phase2-browser.md) ghi nhận hiện trạng trước sửa.
- Ở 1366 px, chọn ghim Lượm Tơ rồi tìm Nếp Vân. Trước sửa, cạnh trái ghim ở −1519 px trong khi khung bản đồ trải từ 89 đến 888 px. Sau sửa, ghim nằm từ 470 đến 506 px. Cả sáu ca sau sửa đều nhìn thấy ghim và mở đúng hồ sơ.
- Chặn riêng ô Stadia 16/52068/28921.png khi OpenFreeMap đã bị chặn. Sau khi bỏ chặn và thử lại, giao diện có một nền vector và giữ đủ bốn ghim khi không lọc.
- Ở trang chủ, đặt lại bộ lọc giữ nguyên #ban-do-lang-nghe. Gắn lại bản đồ trong cùng vùng hiển thị để kiểm tra dọn dẹp. Bản đồ mới có bốn ghim và một lớp chứa Leaflet. Bản đồ cũ và bản đồ sau khi tháo đều còn 0 lớp chứa.

## Giới hạn

Chưa thử thao tác hai ngón trên điện thoại thật hoặc nền ảnh của tên miền triển khai. Đã chặn [một ô ảnh trên trình duyệt](p2-map/partial.webp). Các ca quá hạn dùng đồng hồ giả lập, xem [chi tiết](p2-fallback.md).
