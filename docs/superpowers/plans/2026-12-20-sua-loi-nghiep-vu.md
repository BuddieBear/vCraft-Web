# Kế hoạch sửa 23 lỗi nghiệp vụ vCraft

> Theo dõi từng bước bằng ô đánh dấu. Khi thực hiện trong một phiên, dùng hướng dẫn `executing-plans` và kiểm tra kết quả sau từng phase.

**Mục tiêu** — Khắc phục đủ 23 phát hiện của [báo cáo kiểm tra tại c3f0ff7](../../kiem-tra-nghiep-vu-c3f0ff7.md). Các mã bên dưới giữ nguyên số thứ tự trong báo cáo. Các ô bên dưới ghi lại phạm vi dự kiến. Phần cuối ghi kết quả đã kiểm chứng.

**Kiến trúc** — Express kiểm tra dữ liệu đầu vào, Prisma và PostgreSQL kiểm tra trạng thái ngay trong giao dịch ghi. Giao diện gửi đúng dữ liệu người dùng đã xem và xử lý xung đột trước khi cho thử lại. Các màn hình cùng nghiệp vụ dùng chung cách tính.

**Công nghệ** — Node.js từ 22.11.0, Express 5, Prisma 6, PostgreSQL, JavaScript, Node Test Runner và Playwright.

| Phase | Kết quả bàn giao | Mã lỗi | Cao | Trung bình |
| --- | --- | --- | ---: | ---: |
| 1 | Không gửi nhầm, không ghi đè từ tab cũ | 01, 16, 10, 11 | 4 | 0 |
| 2 | Giỏ, đặt hàng, lịch sử và tiền đã thu khớp nhau | 02, 03, 04, 05, 15 | 4 | 1 |
| 3 | Chốt báo giá và phân công đúng điều kiện xưởng | 17, 06, 14, 12, 13 | 1 | 4 |
| 4 | Số liệu điều phối và đánh giá nhất quán | 18, 19, 20, 21, 22, 23 | 0 | 6 |
| 5 | Danh mục, đơn vị bán và truy xuất đầy đủ | 07, 08, 09 | 0 | 3 |
| 6 | Kiểm thử xuyên vai trò và kiểm tra nâng cấp | Kiểm tra lại 01–23 | — | — |

## Quy ước triển khai

- Một thay đổi độc lập cho mỗi nhóm có thể kiểm thử riêng. Sửa cả nơi ghi và nơi đọc trong cùng đợt. Ghi lại mã lỗi, tệp thay đổi, ca kiểm thử và kết quả trước khi đánh dấu hoàn tất.
- Đường dẫn trong kế hoạch tính từ gốc repo. Các tệp kiểm thử tích hợp nằm trong `backend/tests/integration/`. Mở rộng các bộ đã đăng ký ở `orm.test.js`. Nếu tạo bộ mới, đăng ký để `npm run db:test` thực sự chạy nó.
- Mỗi phase bắt đầu bằng tái hiện và kiểm thử thất bại đúng lý do. Kết thúc bằng `npm run check:syntax`, `npm run test:unit` và kiểm tra giao diện liên quan. Chạy `npm run db:test` trên PostgreSQL riêng với `ORM_TEST_DATABASE_URL` khi thay đổi API, dữ liệu hoặc phép tính. Bộ này tạo lại dữ liệu thử nghiệm.
- Khi thay đổi cấu trúc dữ liệu, thêm migration mới trong `prisma/migrations/`, cập nhật `prisma/schema.prisma`, chạy `npm run db:validate` và `npm run db:generate`. Không sửa migration đã áp dụng. Cập nhật [tài liệu API](../../api.md) cùng các thay đổi hợp đồng.
- Khi yêu cầu cũ bị từ chối, giữ phần người dùng đang nhập, thông báo rõ trường nào đổi và cho xem lại dữ liệu mới. Không tự gửi lại thao tác có thể công bố nội dung, tạo đơn hoặc phân công.

## Năm tình huống dễ bỏ sót

| Tình huống | Kiểm tra bắt buộc |
| --- | --- |
| Hai lần ghi cùng bắt đầu trên một phiên bản | Phase 1 chỉ chấp nhận một lần, không tạo thông báo phụ từ lần thất bại |
| Mất kết nối sau khi đã cập nhật một phần giỏ | Phase 2 thử lại không cộng trùng, không xóa dòng chưa đồng bộ |
| Đơn cũ thiếu tên và đơn vị lúc mua | Phase 2 vẫn đọc được, không gán dữ liệu hiện tại thành thông tin lịch sử đã xác minh |
| Xưởng bị đình chỉ giữa lúc mở trang và xác nhận | Phase 3 chặn giao việc mới, vẫn xử lý được việc đã giao trước đó |
| Dữ liệu nằm đúng ranh giới thời gian hoặc trang | Phase 4 thử nửa đêm giờ Việt Nam, Phase 5 thử 100, 101 và 200 xưởng |

## Phase 1 — Bảo vệ dữ liệu khi mở nhiều tab

**Phạm vi** — `backend/src/routes/`, `backend/src/services/` và `backend/src/repositories/` của wholesale, news, artisans, traceability. Giao diện nằm trong `frontend/src/pages/`.

- [ ] **Tái hiện** trong `workshop-matching.test.js`, `admin-dashboard-news-1-11.test.js`, `artisan-workshop-1-10.test.js` và `wholesale-batch-e2e.test.js`. Đọc hai bản A và B trước khi lưu. Lưu A, gửi B nguyên phiên bản cũ. Kiểm tra HTTP 409, nội dung sau cùng, số người nhận, thông báo và nhật ký thao tác. Chạy thêm hai yêu cầu đồng thời.
- [ ] **01 · Gửi yêu cầu sỉ.** Gửi phiên bản bản nháp đã xem. Đổi danh sách xưởng làm tăng phiên bản. Đối chiếu phiên bản sau khi khóa bản nháp. Khi phạm vi khác hoặc thiếu xác nhận gửi rộng, giữ bản nháp, không gửi thông báo. Thử cả chiều từ một xưởng thành gửi rộng và từ xưởng A sang B. Gửi rộng có chủ ý và gửi theo loại lụa vẫn phải hoạt động.
- [ ] **16 · Tin tức.** Trong `news.page.js` và `news.repository.js`, dùng phiên bản của bài lúc mở biểu mẫu. Có thể dùng `updatedAt` nếu bảo đảm giá trị thay đổi sau mỗi lần ghi, nếu không dùng số phiên bản. Đối chiếu ngay trong điều kiện cập nhật. Gỡ bài ở A, ghim ở B, khách vẫn nhận 404. Thử cả bài hẹn giờ và thao tác lưu hợp lệ sau khi tải lại.
- [ ] **10 · Hồ sơ xưởng.** Dùng `reviewVersion` hiện có làm `expectedVersion` khi sửa hồ sơ trong `my-workshop.page.js`. Bỏ qua tên và địa chỉ khi hai trường này không thay đổi. Trong `artisans.repository.js` kiểm tra phiên bản sau khi khóa hồ sơ. Đổi giờ mở cửa sau khi tải mới phải giữ nguyên tên đang chờ duyệt. Thử cả trường hợp người dùng chủ động rút đề xuất.
- [ ] **11 · Nhật ký lô.** Bổ sung `BatchLog.revision` mặc định 0. Truyền `expectedRevision` từ `wholesale/artisan.js` vào `editOwnedLog`. Chỉ cập nhật và tăng phiên bản nếu còn quyền sửa và phiên bản khớp. Kiểm tra lại mô tả, ảnh minh chứng, ngày và thứ tự bước bằng tài khoản người mua.
- [ ] **Nghiệm thu** bằng hai tab thật cho cả bốn luồng. Yêu cầu thiếu thông tin xác nhận phải được hướng dẫn tải lại. Thử lưu thành công sau khi xử lý xung đột và kiểm tra không lặp thông báo.

## Phase 2 — Giỏ hàng, đơn bán lẻ và đối soát

**Phạm vi** — `backend/src/repositories/retail.repository.js`, `backend/src/routes/retail.routes.js`, `backend/src/repositories/admin-analytics.repository.js`, `frontend/src/pages/cart.page.js`, `frontend/src/pages/cart/orders.js`, `frontend/src/pages/retail-orders.page.js`, `frontend/src/data/guest-cart.js` và `frontend/src/data/payment-labels.js`.

- [ ] **Tái hiện** bằng `retail-checkout-1-9.test.js`, `retail-order-filter-1-6.test.js`, `admin-analytics-and-sse.test.js` và `frontend/tests/guest-cart.test.js`. Tạo đơn hai xưởng có giá trị 740.000 ₫ và 560.000 ₫.
- [ ] **02 · Xác nhận giỏ.** Bổ sung `saleUnit` vào từng dòng `confirmedItems`, đọc đơn vị hiện hành ngay trong giao dịch checkout. Đổi từ mét sang hộp khi số lượng 2 và giá 120.000 ₫ không đổi phải trả `409 CART_CHANGED`, giữ giỏ, không trừ kho. Chỉ tạo đơn 240.000 ₫ khi khách xác nhận lại.
- [ ] **03 · Lịch sử.** Lưu `productNameAtPurchase` và `saleUnitAtPurchase` trên `RetailOrderItem` lúc tạo đơn, dùng cho cả người mua, xưởng và Admin. Để trống được với đơn cũ, chỉ dùng tên hiện tại làm thông tin tham khảo có chú thích nếu không có dữ liệu gốc. Thử đổi tên, đổi đơn vị rồi ẩn sản phẩm.
- [ ] **04 · Giỏ khách.** Khi tồn giảm từ 4 xuống 2 trong lúc khách đang chọn 3, lấy lại tồn mới và cho khách giữ tối đa 2 hoặc chỉnh lại. Chỉ xóa từng dòng đã đồng bộ thành công. Thử tài khoản có sẵn 1, tồn bằng 0, giỏ nhiều dòng, mất phản hồi sau khi máy chủ đã ghi và đăng nhập lại.
- [ ] **05 · Chi tiết đơn.** Ghép dòng sản phẩm với phần giao theo `artisanId`. Hiển thị xưởng, nhãn hủy và số tiền bị loại. Tổng các dòng còn hiệu lực phải bằng tổng đơn. Kiểm tra cả hủy toàn bộ, hoàn kho đúng một lần và quyền đánh giá.
- [ ] **15 · Doanh thu.** Tính số đã thu bằng tổng dòng của từng phần đã trả tiền còn hiệu lực. Không cộng trùng khi một xưởng có nhiều dòng. Tách nhãn “Đã thu một phần” khỏi trạng thái thanh toán đủ, giữ quy tắc xác minh đánh giá. Dùng cùng số liệu cho API, bảng quản trị và xuất CSV/JSON, giữ nguyên cách chọn kỳ báo cáo.
- [x] **Nghiệm thu** trên cả COD và chuyển khoản với hai nhánh kết thúc độc lập.

| Mốc | Tổng đơn | Đã thu | Còn thu |
| --- | ---: | ---: | ---: |
| Mới tạo | 1.300.000 ₫ | 0 ₫ | 1.300.000 ₫ |
| A đã thu, B chờ | 1.300.000 ₫ | 740.000 ₫ | 560.000 ₫ |
| Nhánh 1 · Hủy B | 740.000 ₫ | 740.000 ₫ | 0 ₫ |
| Nhánh 2 · B đã thu | 1.300.000 ₫ | 1.300.000 ₫ | 0 ₫ |

## Phase 3 — Đấu thầu và vận hành xưởng

- [ ] Bổ sung các ca đình chỉ trong `features.test.js`, `wholesale-batch-e2e.test.js` và các ca giao diện trong `frontend/tests/wholesale-ux.test.js`. Thử cả trước và sau khi phân công.
- [ ] **17, 06** — Dùng cùng điều kiện xưởng đang hoạt động trong `wholesale.repository.js` ở bước đọc, chốt và phân công. Trong `wholesale/buyer.js`, khóa lựa chọn không khả dụng và báo rõ nếu xưởng vừa bị đình chỉ. Thử luồng chốt kèm phân bổ và luồng Admin phân công riêng. Kiểm tra không tạo phân công dở dang khi một trong hai xưởng không hợp lệ.
- [ ] **14, 12** — Nút tải lại trong `wholesale.page.js` lấy lại trạng thái xác minh và đình chỉ. Trong `wholesale/artisan.js`, làm mới cả danh sách báo giá lẫn phân công sau khi đổi tiến độ. Giữ nguyên bộ lọc và cảnh báo nếu có dữ liệu chưa lưu.
- [ ] **13** — Hiện nhãn hủy trong danh sách lô theo sản phẩm, giữ lịch sử và loại lô hủy khỏi số lượng còn hiệu lực.
- [ ] Thử từ chờ duyệt đến từ chối, nộp lại và duyệt. Bắt đầu sản xuất, hủy lô, tạo lô thay thế và hoàn tất đơn mà không cần tải lại trình duyệt.

## Phase 4 — Điều phối, thống kê và đánh giá

- [ ] Dựng dữ liệu cho `admin-analytics-and-sse.test.js`, `wholesale-filter-1-7.test.js` và `verified-reviews-1-13.test.js` theo ca 18–23.
- [ ] **18, 19** — Trong `admin-analytics.repository.js` và `backoffice-nav.js`, chỉ tính yêu cầu đã chốt chưa phân công vào số cần làm. Trong `wholesale/admin.js` loại báo giá đã rút khỏi số còn hiệu lực. Thử chốt kèm phân công, chốt riêng, rút rồi gửi lại.
- [ ] **20, 21** — Dùng cùng quy tắc hết hạn với trang điều phối khi tính số đang xử lý. Tách số nháp hiện tại khỏi số tạo trong kỳ. Đổi kỳ 7, 30, 90 và 365 ngày, kiểm tra bản nháp 14 ngày tuổi. Không tự đóng đơn đã chốt khi qua ngày cần hàng.
- [ ] **22, 23** — Trong `reviews.repository.js` và `admin-dashboard.page.js`, thống nhất hoặc ghi rõ phạm vi điểm công khai và điểm lịch sử. Hiển thị “Chưa có đánh giá” khi số lượt là 0. Kiểm tra 1 sao sản phẩm và 5 sao xưởng trước khi ẩn, sau khi ẩn và khi công bố lại.
- [ ] Đối chiếu API, điều phối, thanh điều hướng, bảng quản trị và xuất báo cáo với cùng bộ dữ liệu.

## Phase 5 — Mua sắm công khai và QR

- [ ] Tạo ca phân trang trong `catalog-filter-1-4.test.js`, thử định dạng trong `frontend/tests/formatters.test.js` và trang truy xuất trong `traceability-private-qr.test.js`.
- [ ] **07** — Duyệt đủ trang xưởng trong `catalog.page.js`, xử lý hủy yêu cầu và lỗi tải. Kiểm tra lựa chọn từ bản đồ, liên kết đến xưởng thứ 101 và xóa bộ lọc.
- [x] **08** — Trong `formatters.js` hiển thị đơn vị bán đã truyền. Thử mét, hộp, chiếc, trường hợp liên hệ, tổng tiền không có đơn vị và tiền lẻ.
- [ ] **09** — Trong `production-guide.js` dùng các bước của sản phẩm nếu không có nội dung minh họa. Giữ quy trình tùy chỉnh, mẫu tham khảo và giới hạn truy cập nhật ký riêng.
- [ ] Khách và người mua mở cùng một sản phẩm từ danh mục, chi tiết và trang QR. So sánh giá, đơn vị và thứ tự 5 bước.

## Phase 6 — Nghiệm thu

- [ ] Chạy bộ kiểm tra cú pháp, unit, cơ sở dữ liệu mới và nâng cấp từ cấu trúc ban đầu có dữ liệu mẫu. Kiểm tra đơn cũ, phiên cũ, quyền xem nhật ký và thao tác sau khi tải lại.
- [x] Kiểm tra lại các URL trong báo cáo với bốn vai trò. Phân biệt kiểm tra tải trang với kiểm tra từng thao tác.
- [ ] Rà soát thay đổi so với `c3f0ff7`, ghi rõ trường hợp chưa xác minh, dọn môi trường riêng và ghi kết quả thực tế.

Giữ nguyên hai quy tắc đang chờ quyết định về nơi nhận chuyển khoản và số lượng sản phẩm độc bản. Có thể sửa tài liệu đang mô tả sai phương thức đã hỗ trợ.

## Biên bản nghiệm thu local

Các mục chưa đánh dấu ở trên gồm cả các biến thể kiểm thử thủ công. Cả 23 mã đã có thay đổi trong mã nguồn. Bảng sau phân biệt kết quả đã chạy với phạm vi dự kiến.

| Phase | Thực hiện và bằng chứng |
| --- | --- |
| 1 | HTTP trả 409 cho cả bốn thao tác dùng phiên bản cũ. Hai yêu cầu sửa xưởng nhận báo giá cùng phiên bản trả 204 và 409, phiên bản chỉ tăng một lần. Tin đã gỡ vẫn trả 404. Kiểm tra bằng API, chưa thao tác hai tab cho từng luồng. |
| 2 | Kiểm thử giỏ khách đạt 9/9, gồm giảm tồn và mất phản hồi khi tồn tăng. Đổi đơn vị giữ nguyên giá bị chặn. Đã đọc lại dòng đơn sau khi đổi tên và mô phỏng dữ liệu cũ bằng hai trường trống. Với COD và chuyển khoản, doanh thu tăng 740.000 ₫ sau khi A thu, giữ nguyên khi hủy B hoặc tăng lên 1.300.000 ₫ khi B thu. |
| 3 | Xưởng bị đình chỉ trả available=false, API từ chối chốt và phân công mới. Đã tạo phân công hợp lệ, chuyển sang sản xuất và tạo lô. Chưa thử hết vòng nộp lại hồ sơ và thay lô trong cùng phiên trình duyệt. |
| 4 | Kiểm thử lọc yêu cầu, doanh thu, đánh giá khi ẩn và công bố lại sản phẩm đạt. Đã đối chiếu API trước và sau phân công và xưởng chưa có đánh giá. Chưa đối chiếu thủ công từng ô CSV ở cả bốn kỳ. |
| 5 | Xưởng thứ 101 được chọn đúng qua liên kết, danh sách có 101 xưởng và lựa chọn tất cả. Chi tiết sản phẩm hiện đơn vị hộp, trang chi tiết và QR đều hiện đủ 5 bước. |
| 6 | Kiểm tra cú pháp 250 tệp, 195/195 unit, Prisma validate và git diff --check đạt. PostgreSQL riêng chạy được cả nâng cấp từ dữ liệu mẫu và tạo mới. Bộ ORM đạt 35 ca thuộc 26 nhóm. Sau lần chạy ORM, đã khôi phục hai trường điểm trong dữ liệu Admin xem xét xưởng và kiểm tra lại API. |

Chromium tải 29 URL cho mỗi nhóm khách, người mua, xưởng và Admin, tổng cộng 116 lượt. Không ghi nhận lỗi JavaScript chưa xử lý hay HTTP 5xx. Ca sản phẩm không tồn tại trả 404. Lần đăng nhập Admin gặp giới hạn tần suất, đã chạy lại riêng sau khi khởi động lại API thử nghiệm. Kiểm tra tải trang không bao phủ mọi thao tác hay xác nhận mọi nội dung. Chưa kiểm tra dịch vụ ngoài như bản đồ trực tuyến, email và thanh toán thật. Không chạy trên dữ liệu sản xuất.

Xem [hợp đồng API và hướng dẫn nâng cấp](../../api.md) cùng các báo cáo nghiên cứu [phase 1](../../research-phase1.md), [phase 2](../../research-phase2.md), [phase 3–5](../../research-phase345.md).
