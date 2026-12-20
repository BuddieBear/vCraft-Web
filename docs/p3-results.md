# Phase 3 · Hiệu năng danh mục bán

Ở 500 sản phẩm, cả bốn mục tiêu nhóm đề xuất đều đạt. LCP trung vị khi mở lần đầu là **1,204 giây**, CLS **0,0086**, p95 API trang đầu với 10 người đồng thời **76,13 ms**, không có phản hồi 5xx. Đây là phép đo cục bộ với sản phẩm mô phỏng.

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
| 100 | 58,91 → 63,48 | 64,68 → 51,89 | 41,30 → 29,00 | 57,26 → 64,60 | 37,76 → 38,65 | 29,38 → 38,48 |
| 500 | 56,58 → 76,13 | 110,08 → 1274,43 | 81,87 → 70,60 | 42,08 → 57,31 | 56,78 → 44,00 | 29,16 → 357,16 |
| 1.000 | 69,57 → 57,10 | 138,86 → 70,82 | 142,32 → 153,38 | 54,02 → 40,45 | 140,51 → 60,88 | 177,34 → 32,71 |

### Kiểm tra độ ổn định ở 500 sản phẩm

Ba lượt trên cùng commit sạch `8960c20` với 10 người đồng thời. Lượt 1 là số liệu đã ghi trong bảng chính. [Dữ liệu cả ba lượt](p3-results/500-repeats.json) gồm từng mẫu tìm kiếm và thống kê các API.

| p95 (ms) | Lượt 1 | Lượt 2 | Lượt 3 |
|---|---:|---:|---:|
| Trang đầu | 76,13 | 55,09 | 411,68 |
| Tìm Lụa Vân | 1.274,43 | 58,19 | 73,93 |
| Chi tiết | 357,16 | 22,64 | 35,86 |

Tìm kiếm lượt 1 có 13 yêu cầu liên tiếp vượt 600 ms. Hai lần đo bổ sung không lặp lại đợt chậm đó, nhưng trang đầu lượt 3 cũng chậm hơn rõ rệt. Chưa xác định nguyên nhân. Không thể kết luận tốc độ tìm kiếm ổn định ở 500 sản phẩm. Ngưỡng p95 500 ms trong roadmap áp dụng cho trang đầu, đạt ở cả ba lượt. Hai lượt bổ sung có 2.400 mẫu, không có lỗi HTTP, được báo riêng ngoài 7.200 mẫu chính.

Kiểm tra lại trước P4 tại commit `4bca7e0` với 500 sản phẩm, 10 xưởng và 42 trang. [1.200 mẫu API](p3-results/500-recheck.json) sau khởi động không có lỗi. Với 10 người đồng thời, p95 trang đầu là 86,928 ms, tìm kiếm 224,134 ms, không khớp 94,668 ms, lọc 108,659 ms, trang cuối 81,784 ms và chi tiết 135,609 ms. Lần này không lặp lại đỉnh tìm kiếm 1.274,43 ms. Nguyên nhân dao động vẫn chưa xác định. Lần kiểm tra này chỉ đo API.

### P95 API với một người

| Sản phẩm | Trang đầu | Tìm Lụa Vân | Không khớp | Còn hàng, giá tăng | Trang cuối | Chi tiết |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 20,15 → 22,24 | 34,11 → 23,73 | 23,71 → 19,55 | 23,56 → 25,56 | 23,42 → 20,72 | 23,45 → 23,07 |
| 500 | 21,90 → 34,34 | 50,26 → 23,29 | 45,53 → 30,26 | 21,45 → 23,38 | 20,97 → 24,50 | 24,21 → 19,53 |
| 1.000 | 24,18 → 24,50 | 73,56 → 32,91 | 64,57 → 42,30 | 21,21 → 20,26 | 39,46 → 26,77 | 40,18 → 22,61 |

### Thời gian thao tác trung vị trên Chrome

| Sản phẩm | Tìm có dấu | Lọc | Trang tiếp | Mở chi tiết | Thêm và mở giỏ khách |
|---:|---:|---:|---:|---:|---:|
| 100 | 359 → 363 | 137 → 145 | 135 → 153 | 1.127 → 1.182 | 184 → 258 |
| 500 | 362 → 382 | 128 → 162 | 151 → 227 | 1.312 → 1.397 | 184 → 182 |
| 1.000 | 356 → 365 | 123 → 146 | 113 → 130 | 1.004 → 1.403 | 179 → 190 |

Các lượt bao gồm thời gian chờ nhập liệu, tự động hóa và dựng giao diện. Ở 500 sản phẩm, p95 tìm kiếm có đợt tăng mạnh. Thời gian thao tác tìm trên Chrome tăng 20 ms. LCP khi có cache tăng ở cả ba mức. Năm lượt mỗi mức chưa đủ để quy mọi biến động cho mã mới. Cần theo dõi thêm LCP và tốc độ mở chi tiết trên máy khác.

## Bằng chứng và quyết định

- **Bố cục.** Dữ liệu nguồn của LayoutShift cho thấy chân trang ở y = 570 px, rồi bị đẩy ra khỏi màn hình khi mô-đun danh mục tải xong, đóng góp 0,1415 vào CLS. [CSS](../frontend/src/styles/main.css) giữ chỗ khi phần danh mục còn trống. Phần dịch chuyển còn lại đến từ bộ lọc. Kiểm tra phụ trên màn hình rộng 390 px cho CLS xấp xỉ 0,536 → 0,024 trong một lượt mỗi bản.
- **Tìm kiếm.** Với 1.000 sản phẩm, EXPLAIN ANALYZE cho từ khóa không khớp phải lọc 1.000 dòng. [Truy vấn](../backend/src/database/postgresql/product-search.js) chuẩn hóa từ khóa một lần và tìm ID theo tên xưởng, tên danh mục bằng hai truy vấn con. Tiếp tục kiểm tra tên sản phẩm, chất liệu, quyền hiển thị và bộ lọc trước phân trang. Thời gian thực thi SQL của một lần kiểm tra riêng giảm từ 19,48 còn 16,30 ms. Không thay đổi lược đồ hay bộ lọc email demo.
- **SQL và lỗi.** Số truy vấn dữ liệu mỗi yêu cầu xấp xỉ 3 cho danh mục, lọc, phân trang và chi tiết, 4 cho tìm có kết quả, 1 khi không khớp. Đếm sự kiện Prisma theo đợt rồi chia số mẫu, loại lệnh điều khiển giao dịch. Tổng cộng 7.200 yêu cầu đo, 0 lỗi HTTP, 0 phản hồi 429, 0 lỗi 5xx. Duyệt đủ các trang, thứ tự slug tăng, không trùng ID, đủ 10 xưởng. Cả 30 lượt Chrome mở đúng sản phẩm và xác nhận đúng ID trong giỏ khách.
- **Dữ liệu.** Mỗi cỡ dùng 10 xưởng giả lập, 4 danh mục, 10 ảnh WebP đóng gói sẵn được dùng lại, giá và tồn kho thay đổi. Tất cả sản phẩm đều còn hàng. Kiểm tra trường hợp hết hàng riêng trong [test tích hợp](../backend/tests/integration/catalog-filter-1-4.test.js). Byte ảnh gồm transferSize của ảnh đã tải tại điểm đo trước thao tác, không đại diện cho 1.000 ảnh khác nhau.

## Cách tái tạo

Máy Windows 10.0.26300, Intel i3-1005G1, 4 luồng, khoảng 11,8 GiB RAM, Node 26.5.0, PostgreSQL 18.7, Chrome 159.0.8154.60 và playwright-core 1.66.1. Dùng loopback 127.0.0.1 cổng 5193, không giới hạn băng thông, cửa sổ 1365 × 900, cấu hình pool mặc định. Mỗi lượt mở phiên mới rồi truy cập lại cùng URL trong phiên. Thu LCP và CLS sau khi có ảnh trong khung và phông chữ, chờ thêm 300 ms. Dùng trung vị năm lượt.

Mỗi kịch bản API có 20 yêu cầu khởi động rồi 100 mẫu ở từng mức đồng thời. P95 là mẫu thứ 95 sau khi sắp tăng. [Công cụ](../scripts/perf/measure.js) khởi chạy ứng dụng trên loopback, chỉ đặt lại bộ đếm giới hạn của tiến trình thử giữa các kịch bản. Chạy riêng đợt API trước, rồi mới chạy trình duyệt. Mã ứng dụng trước tối ưu ở `5069be6`, bộ công cụ ở `24ca746`. Sau rà soát, đã đo lại đủ 3.600 mẫu API sau trên bản sạch `8960c20` thay cho số đo lúc SQL chưa commit. Các lượt trình duyệt sau dùng `e2f99e2`. Git xác nhận hai commit này có mã ứng dụng và công cụ giống nhau, chỉ khác tài liệu. Để đo lại bản trước với công cụ đã lưu, dùng `24ca746`.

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

## Hồi quy

Chạy `npm run check:syntax` (256 tệp), `npm run test:unit` (226/226) và `npm test` (35/35 ca tích hợp, gồm catalog-filter-1-4) từ thư mục gốc dự án. Dùng DATABASE_URL hợp lệ cho unit test. Với tích hợp, đặt ORM_TEST_DATABASE_URL tới một PostgreSQL rỗng riêng tên `vcraft_orm_test_*`, khác cả DATABASE_URL và MIGRATION_DATABASE_URL. [Bộ chạy ORM](../backend/tests/integration/orm.test.js) tự migrate, seed và thiết lập môi trường.
