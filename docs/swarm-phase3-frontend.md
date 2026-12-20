# P3 · Trình duyệt danh mục bán

**PASS cho khảo sát mã và kiểm tra cú pháp** trên mã ứng dụng `5069be682a754699453f61a8830be05507f50096`. Script đo là phần bổ sung ngoài commit đó. Chưa tự chạy ma trận tải trong nhánh công việc này. Không suy ra đạt chỉ tiêu từ kiểm tra cú pháp. Kiểm tra sơ bộ trên cổng 5000 thấy HTML và API trả HTTP 200, không dùng dữ liệu đó làm mẫu đo.

## Cách chạy lại

Dùng [đầu vào P3](phase-inputs.md#L44-L54), CSDL thử riêng cho `p3r01`, 10 xưởng và máy rảnh. Đặt `PLAYWRIGHT_PATH` tới thư mục gói Node playwright hoặc playwright-core và `CHROME_PATH` tới Chromium nếu không dùng bản đi kèm. Tại gốc dự án, khi dịch vụ thử đã sẵn sàng ở 127.0.0.1 cổng 5193, chạy `node scripts/perf/browser.js 100 result-100.json`. Thay cả cỡ và tên tệp sau mỗi lần đổi dữ liệu sang 500 và 1000. Không chạy đồng thời với tải API. Ghi phiên bản hệ điều hành, CPU, RAM, Node, trình duyệt và cấu hình mạng cùng kết quả.

Trước mỗi cỡ, đối chiếu toàn bộ ID và thứ tự các trang API với tập đã sinh, đủ 10 xưởng, không thiếu hoặc lặp. [Service sản phẩm](../backend/src/services/products.service.js#L12-L17) dùng hasNext. Với 12 mục mỗi trang, số trang và số thẻ cuối lần lượt là 9/4, 42/8, 84/4. Truy vấn Lụa Vân cần khớp 25, 125, 250 sản phẩm. Script chỉ so trang đầu và trang hai trên giao diện, không tự chứng minh toàn bộ kích thước tập.

## Phép đo

- [Điểm vào](../frontend/src/main.js#L274-L279) là `/danh-muc?mua=1`. Mỗi cỡ chạy 5 context Chromium mới, 1365 × 900, chặn service worker, mạng cục bộ không giới hạn. Mỗi context đo lần đầu lạnh rồi vào lại cùng URL để đo nóng. Cache máy chủ và CSDL không bị xóa. Lưu JSON sau mỗi lượt, dừng khi có lỗi. Báo trung vị riêng cho từng nhóm 5 cùng các giá trị thô.
- [Bộ quan sát](../scripts/perf/browser.js#L18-L39) chạy từ đầu tài liệu. LCP tính theo ms của ứng viên cuối, kèm URL hoặc thẻ. CLS lấy cửa sổ lớn nhất, tách khi cách nhau ít nhất 1 giây hoặc dài tới 5 giây, bỏ dịch chuyển sát thao tác. [Chốt mẫu](../scripts/perf/browser.js#L79-L104) sau khi có 10 xưởng, thẻ, ảnh trong màn hình và phông chữ sẵn sàng thêm 300 ms. Đây là ảnh chụp thời điểm trước tương tác, có thể bỏ sót dịch chuyển và ảnh tải muộn.
- `imageBytes` cộng transferSize của tài nguyên img đã hoàn tất, gồm chi phí tiêu đề theo Resource Timing, giữ 0 khi dùng cache. `encodedImageBytes` ghi riêng thân ảnh mã hóa. Không tính nền CSS hay ảnh chưa tải dưới màn hình. So sánh thêm sau cuộn nếu cần đánh giá cả trang. URL ảnh được dùng lại nên không ngoại suy sang kho có ảnh riêng cho mỗi sản phẩm.
- [Điều khiển danh mục](../frontend/src/pages/catalog.page.js#L255-L313) giữ thẻ cũ khi chờ hoặc gặp lỗi, có thể tự lùi trang rỗng. Vì thế so tham số, trạng thái HTTP, thứ tự 12 liên kết, nút và số trang với phản hồi sau khi hết aria-busy. Tìm Lụa Vân, bật còn hàng, xóa lọc, sang trang 2 và kiểm tra 24 liên kết phân biệt. Tất cả hàng thử đều còn nên bộ lọc chỉ xác minh đường gọi và điều kiện dương. [Mở chi tiết](../frontend/src/pages/product-detail.page.js#L188-L212), thêm sản phẩm và kiểm tra huy hiệu cùng ID trong [giỏ khách](../frontend/src/pages/cart.page.js#L532-L547). Thời gian thao tác gồm cả chờ tìm kiếm và chi phí tự động hóa.
- `pass` trong JSON chỉ kiểm tra luồng. Báo riêng 5xx, lỗi JS, lỗi phân trang, LCP trung vị và CLS theo [mục tiêu đề xuất](research-phase3-performance.md) ở mức 500. Giữ riêng mức 1000.

## Rủi ro và hướng xử lý

[Ảnh thẻ](../frontend/src/pages/catalog.page.js#L153-L167) đều lazy, có kích thước 414 × 414. Nếu ảnh đầu là LCP và bắt đầu tải muộn, thử eager cho đúng ảnh này. Nếu byte ảnh cao, thử thumbnail phù hợp chiều rộng hiển thị. Nếu CLS trùng thời điểm [lọc xưởng và danh mục](../frontend/src/pages/catalog.page.js#L345-L381) được nạp, giữ sẵn chiều cao vùng đó. So lại cùng ma trận trước khi giữ thay đổi.
