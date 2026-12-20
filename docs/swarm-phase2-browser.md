# Phase 2 browser gap check

- SHA kiểm tra: `f379b9807df351f3936e8936a2fe5776df6d0965`
- Phương pháp: `agent-browser 0.45.1`, hai phiên cô lập `p2gap-d54bace97bfa-390` và `p2gap-d54bace97bfa-1366`, URL `http://127.0.0.1:5177/ban-do`. Chặn các request nền `tiles.openfreemap.org`, `tiles.stadiamaps.com`, `tile.openstreetmap.org` để kiểm tra đường retry. Viewport lần lượt 390x844 và 1366x768. Không sửa mã.

## Kết quả

- **PASS · 390/1366 và không tràn ngang**: DOM báo `[innerWidth, clientWidth, scrollWidth]` là `[390,390,375]` và `[1366,1366,1366]`. Ảnh chụp ở `%TEMP%/p2gap-p2gap-d54bace97bfa-390.png` và `...-1366.png` cho thấy bản đồ và danh sách hiển thị đúng.
- **PASS · nền bị chặn và retry**: Khi chặn cả ba nguồn tile, cả hai viewport hiện `Chưa tải được nền bản đồ...` cùng nút `Thử tải lại`. Sau bỏ route chặn và bấm retry, nền OpenFreeMap hiển thị lại, DOM có một `.maplibregl-canvas` và 8/8 cơ sở.
- **PASS · tìm kiếm không phân biệt dấu**: `nep van` và `Nếp Vân` đều cho `Đang hiển thị 1/8 cơ sở`, heading `Xưởng Nếp Vân`.
- **PASS · filter đón khách**: bật checkbox làm URL thành `/ban-do?don-khach=1`. Bấm “Xóa tìm kiếm” giữ tham số và cho trạng thái `4/6 cơ sở có ghim đang đón khách. Đang hiển thị 4/8 cơ sở`.
- **PASS · kết hợp filter và search**: với `soi moc` dưới filter, trạng thái là `Đang hiển thị 0/8 cơ sở` và thông báo “Không tìm thấy xưởng đón khách...”. Bấm `Hiển thị tất cả cơ sở` trả URL `/ban-do` và 8/8.
- **PASS · popup nhóm**: bấm nút `Xưởng Nếp Vân, Xưởng Sợi Mộc` mở popup chứa hai heading, hai liên kết hồ sơ và nút đóng. Trước đó DOM link hồ sơ xác nhận path `/ho-so-xuong?xuong=<uuid>` cho từng xưởng.

## ISSUES / BLOCKED

Không phát hiện gap trong các ca trên. Sau khi thử lại nền ở 390 px, ghim nhóm nằm ngoài vùng nhìn. Bấm “Về Nha Xá” đưa ghim vào vùng nhìn. Ở cả hai kích thước, bấm liên kết hồ sơ đầu tiên trong popup mở `/ho-so-xuong?xuong=4fde46bf-8f9f-425e-a97a-798fef9e668e` với tiêu đề cấp 1 “Xưởng Nếp Vân”. Cảnh báo phiên Chrome cũ hơn bản stable xuất hiện nhưng không ảnh hưởng ca kiểm thử.

