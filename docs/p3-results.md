# Phase 3 · Hiệu năng danh mục bán

Ở 500 sản phẩm, cả bốn mục tiêu nhóm đề xuất đều đạt. LCP trung vị khi mở lần đầu là **1,204 giây**, CLS **0,0086**, p95 API trang đầu với 10 người đồng thời **47,86 ms**, không có phản hồi 5xx. Đây là phép đo cục bộ với sản phẩm mô phỏng.

[Dữ liệu trước](p3-results/before.json) và [dữ liệu sau](p3-results/after.json) chứa năm lượt trình duyệt, p50, p95, số mẫu và số câu SQL theo từng ca. [Nghiên cứu](research-phase3-performance.md) mô tả đường gọi. Hai báo cáo [API](swarm-phase3-api.md) và [trình duyệt](swarm-phase3-frontend.md) là ghi chú khảo sát trước triển khai. Các lệnh dưới đây dùng công cụ chính thức của đợt đo.

## Kết quả trước và sau

Thời gian tính bằng ms. Mỗi ô thể hiện trước → sau. LCP đo đến lúc phần tử nội dung lớn nhất hiển thị, CLS đo độ dịch chuyển bố cục. Giá trị thấp hơn là tốt hơn.

| Sản phẩm | LCP lần đầu | LCP có cache | CLS lần đầu | Trang API | Ảnh lần đầu / có cache |
|---:|---:|---:|---:|---:|---:|
| 100 | 1.348 → 1.024 | 372 → 392 | 0,1501 → 0,0086 | 9 | 183.588 / 0 byte |
| 500 | 1.056 → 1.204 | 340 → 876 | 0,1501 → 0,0086 | 42 | 183.588 / 0 byte |
| 1.000 | 988 → 1.148 | 312 → 396 | 0,1501 → 0,0086 | 84 | 183.588 / 0 byte |

### P95 API với 10 người đồng thời

| Sản phẩm | Trang đầu | Tìm Lụa Vân | Không khớp | Còn hàng, giá tăng | Trang cuối | Chi tiết |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 58,91 → 62,25 | 64,68 → 83,56 | 41,30 → 30,70 | 57,26 → 49,64 | 37,76 → 33,00 | 29,38 → 49,60 |
| 500 | 56,58 → 47,86 | 110,08 → 57,72 | 81,87 → 67,43 | 42,08 → 51,81 | 56,78 → 36,29 | 29,16 → 27,55 |
| 1.000 | 69,57 → 52,83 | 138,86 → 64,81 | 142,32 → 87,54 | 54,02 → 68,51 | 140,51 → 42,68 | 177,34 → 43,01 |

### P95 API với một người

| Sản phẩm | Trang đầu | Tìm Lụa Vân | Không khớp | Còn hàng, giá tăng | Trang cuối | Chi tiết |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 20,15 → 21,60 | 34,11 → 30,35 | 23,71 → 20,68 | 23,56 → 20,36 | 23,42 → 20,46 | 23,45 → 19,92 |
| 500 | 21,90 → 21,93 | 50,26 → 23,44 | 45,53 → 33,06 | 21,45 → 20,67 | 20,97 → 23,14 | 24,21 → 18,67 |
| 1.000 | 24,18 → 21,99 | 73,56 → 45,85 | 64,57 → 44,63 | 21,21 → 25,38 | 39,46 → 21,92 | 40,18 → 26,03 |

### Thời gian thao tác trung vị trên Chrome

| Sản phẩm | Tìm có dấu | Lọc | Trang tiếp | Mở chi tiết | Thêm và mở giỏ khách |
|---:|---:|---:|---:|---:|---:|
| 100 | 359 → 363 | 137 → 145 | 135 → 153 | 1.127 → 1.182 | 184 → 258 |
| 500 | 362 → 382 | 128 → 162 | 151 → 227 | 1.312 → 1.397 | 184 → 182 |
| 1.000 | 356 → 365 | 123 → 146 | 113 → 130 | 1.004 → 1.403 | 179 → 190 |

Các lượt bao gồm thời gian chờ nhập liệu, tự động hóa và dựng giao diện. Ở 500 sản phẩm, p95 API tìm kiếm giảm khoảng 48% nhưng thao tác tìm trên Chrome tăng 20 ms. LCP khi có cache tăng ở cả ba mức. Năm lượt mỗi mức chưa đủ để quy mọi biến động cho mã mới. Cần theo dõi thêm LCP và tốc độ mở chi tiết trên máy khác.

## Bằng chứng và quyết định

- **Bố cục.** Dữ liệu nguồn của LayoutShift cho thấy chân trang ở y = 570 px, rồi bị đẩy ra khỏi màn hình khi mô-đun danh mục tải xong, đóng góp 0,1415 vào CLS. [CSS](../frontend/src/styles/main.css) giữ chỗ khi phần danh mục còn trống. Phần dịch chuyển còn lại đến từ bộ lọc. Kiểm tra phụ trên màn hình rộng 390 px cho CLS xấp xỉ 0,536 → 0,024 trong một lượt mỗi bản.
- **Tìm kiếm.** Với 1.000 sản phẩm, EXPLAIN ANALYZE cho từ khóa không khớp phải lọc 1.000 dòng. [Truy vấn](../backend/src/database/postgresql/product-search.js) chuẩn hóa từ khóa một lần và tìm ID theo tên xưởng, tên danh mục bằng hai truy vấn con. Tiếp tục kiểm tra tên sản phẩm, chất liệu, quyền hiển thị và bộ lọc trước phân trang. Thời gian thực thi SQL của một lần kiểm tra riêng giảm từ 19,48 còn 16,30 ms. Không thay đổi lược đồ hay bộ lọc email demo.
- **SQL và lỗi.** Số truy vấn dữ liệu mỗi yêu cầu xấp xỉ 3 cho danh mục, lọc, phân trang và chi tiết, 4 cho tìm có kết quả, 1 khi không khớp. Đếm sự kiện Prisma theo đợt rồi chia số mẫu, loại lệnh điều khiển giao dịch. Tổng cộng 7.200 yêu cầu đo, 0 lỗi HTTP, 0 phản hồi 429, 0 lỗi 5xx. Duyệt đủ các trang, thứ tự slug tăng, không trùng ID, đủ 10 xưởng. Cả 30 lượt Chrome mở đúng sản phẩm và xác nhận đúng ID trong giỏ khách.
- **Dữ liệu.** Mỗi cỡ dùng 10 xưởng giả lập, 4 danh mục, 10 ảnh WebP đóng gói sẵn được dùng lại, giá và tồn kho thay đổi. Tất cả sản phẩm đều còn hàng. Kiểm tra trường hợp hết hàng riêng trong [test tích hợp](../backend/tests/integration/catalog-filter-1-4.test.js). Byte ảnh gồm transferSize của ảnh đã tải tại điểm đo trước thao tác, không đại diện cho 1.000 ảnh khác nhau.

## Cách tái tạo

Máy Windows 10.0.26300, Intel i3-1005G1, 4 luồng, khoảng 11,8 GiB RAM, Node 26.5.0, PostgreSQL 18.7, Chrome 159.0.8154.60 và playwright-core 1.66.1. Dùng loopback 127.0.0.1 cổng 5193, không giới hạn băng thông, cửa sổ 1365 × 900, cấu hình pool mặc định. Mỗi lượt mở phiên mới rồi truy cập lại cùng URL trong phiên. Thu LCP và CLS sau khi có ảnh trong khung và phông chữ, chờ thêm 300 ms. Dùng trung vị năm lượt.

Mỗi kịch bản API có 20 yêu cầu khởi động rồi 100 mẫu ở từng mức đồng thời. P95 là mẫu thứ 95 sau khi sắp tăng. [Công cụ](../scripts/perf/measure.js) khởi chạy ứng dụng trên loopback, chỉ đặt lại bộ đếm giới hạn của tiến trình thử giữa các kịch bản. Chạy riêng đợt API trước, rồi mới chạy trình duyệt. Mã ứng dụng trước tối ưu ở `5069be6`, bộ công cụ ở `24ca746`. Đợt API sau chạy khi HEAD là `73d763b` và có thay đổi SQL chưa commit, đã lưu trong `e2f99e2`. Trình duyệt sau dùng `e2f99e2`. Để đo lại bản trước với công cụ đã lưu, dùng `24ca746`.

Tạo một PostgreSQL rỗng trên máy local tên `vcraft_perf_p3r01`, đặt DATABASE_URL tới đúng CSDL này và JWT_SECRET ngẫu nhiên dài tối thiểu 32 byte. Dùng thư mục ảnh tách riêng. Cài Chrome, chỉ định CHROME_PATH tới tệp thực thi tương ứng. Chạy PowerShell từ gốc vCraft-Web.

```powershell
$env:MIGRATION_DATABASE_URL = $env:DATABASE_URL
$env:UPLOAD_DIR = Join-Path $PWD 'tmp/p3-uploads'
npm ci
npm run db:generate
npm run db:migrate
npm install --prefix tmp/p3-tools --no-save playwright-core@1.66.1
$env:PLAYWRIGHT_PATH = Join-Path $PWD 'tmp/p3-tools/node_modules/playwright-core'
foreach ($mode in 'api','browser') {
  foreach ($n in 100,500,1000) {
    node scripts/perf/dataset.js seed p3r01 $n
    if ($LASTEXITCODE) { throw 'Không tạo được bộ dữ liệu' }
    try {
      node scripts/perf/measure.js p3r01 $n tmp/p3-results $mode
      if ($LASTEXITCODE) { throw 'Đo thất bại' }
    } finally {
      node scripts/perf/dataset.js clean p3r01
      if ($LASTEXITCODE) { throw 'Dọn dữ liệu thất bại' }
    }
  }
}
```

Dùng thư mục đầu ra riêng cho từng phiên bản. Nếu bị gián đoạn, chạy `node scripts/perf/dataset.js clean p3r01`. [Script dữ liệu](../scripts/perf/dataset.js) giới hạn theo mã lần chạy và CSDL local. Sau đợt đo, đã kiểm tra 0 tài khoản, xưởng, danh mục, sản phẩm và bí danh sản phẩm trong CSDL thử.
