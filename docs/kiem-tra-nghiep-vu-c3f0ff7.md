# Báo cáo kiểm tra nghiệp vụ toàn hệ thống

- **Commit kiểm tra** `c3f0ff76dac37f91f9033e56f2f7be341c9f5049` trên nhánh `main`
- **Ngày kiểm tra** 20/12/2026
- **Phạm vi** Guest, BUYER, ARTISAN và ADMIN trên các trang công khai, mua lẻ, đặt sỉ, xưởng, quản trị, tin tức, bản đồ, nhật ký lô và truy xuất QR
- **Kết quả** 23 lỗi và sai lệch đã tái hiện, gồm 9 mức cao và 14 mức trung bình. Hai điểm cần quyết định nghiệp vụ được ghi riêng.

## Ưu tiên xử lý

1. Ngăn gửi dữ liệu sai phạm vi và tái xuất bản ngoài ý muốn (01, 16). Kiểm tra phiên bản trên máy chủ ngay khi gửi yêu cầu hoặc lưu tin.
2. Bảo toàn thông tin mua hàng, giỏ và tiền đã thu (02–05, 15). Thử lại trên đơn nhiều xưởng ở cả ba thời điểm trước giao, sau khi thu một phần và sau khi hủy phần còn lại.
3. Ngăn ghi đè hồ sơ và nhật ký. Chặn phân công mới sau đình chỉ (10, 11, 17). Thử với hai phiên cùng mở một bản ghi và lần lượt lưu thay đổi.
4. Đồng bộ trạng thái, bộ lọc và báo cáo. Dùng cột mong đợi của từng lỗi làm tiêu chí kiểm thử hồi quy.

**Cao** áp dụng khi lỗi ảnh hưởng tới giao dịch, phạm vi công bố, dữ liệu đã lưu hoặc quyết định phân công. **Trung bình** áp dụng khi thông tin, lựa chọn hoặc thống kê gây hiểu sai và người dùng vẫn có thể tiếp tục hoặc kiểm tra lại bằng cách khác. Mức độ là đề xuất ưu tiên xử lý dựa trên tác động quan sát được.

## Tóm tắt theo vai trò

| Vai trò chính | Mức cao | Trung bình | Tổng | Mã lỗi |
| --- | ---: | ---: | ---: | --- |
| Khách và người mua | 4 | 5 | 9 | 01–09 |
| Nghệ nhân | 2 | 3 | 5 | 10–14 |
| Quản trị viên | 3 | 6 | 9 | 15–23 |
| **Tổng** | **9** | **14** | **23** | |

Mỗi lỗi được tính một lần theo vai trò chính. Những sai lệch giữa hai màn hình được tính theo tác động vận hành. Các đề xuất về cách đếm chỉ số và cách trình bày có thể điều chỉnh theo quyết định của Ban quản lý.

## 1. Khách và người mua

| STT | Mức | Trang hoặc luồng | Lỗi tái hiện | Mong đợi | Mã nguồn liên quan |
| --- | --- | --- | --- | --- | --- |
| 01 | **Cao** | `/dat-si/yeu-cau/:id` | Tab cũ đang thấy một xưởng được chọn, loại lụa để trống. Tab thứ hai bỏ chọn tất cả và lưu. Tab cũ vẫn có nút **Gửi xưởng đã chọn**. Bấm nút này gửi yêu cầu rộng tới cả hai xưởng, dù người mua chưa xác nhận phạm vi mới. | Gắn phiên bản hoặc danh sách xưởng đã xác nhận vào thao tác gửi. Nếu dữ liệu đã đổi, yêu cầu tải lại và xác nhận lại. | [buyer.js:326-357](../frontend/src/pages/wholesale/buyer.js#L326-L357), [wholesale.repository.js:252-305](../backend/src/repositories/wholesale.repository.js#L252-L305), [Chọn nơi nhận](../backend/src/repositories/wholesale.repository.js#L183) |
| 02 | **Cao** | Giỏ hàng và checkout | Giỏ đã xác nhận 2 mét giá 120.000 ₫. Xưởng đổi cùng SKU sang đơn vị BOX nhưng giữ giá. Checkout cũ vẫn tạo đơn 240.000 ₫ vì chỉ đối chiếu ID, số lượng và giá. | Xem đơn vị bán là một phần của dữ liệu giỏ đã xác nhận và từ chối checkout khi đơn vị đã đổi. | [cart.page.js:175-176](../frontend/src/pages/cart.page.js#L175-L176), [retail.repository.js:59-74](../backend/src/repositories/retail.repository.js#L59-L74) |
| 03 | **Cao** | Lịch sử đơn `/?don-hang=:id` | Lịch sử tra tên hiện tại từ sản phẩm. Sau khi xưởng đổi tên SKU, đơn cũ hiển thị tên mới. Lịch sử không còn phản ánh tên tại thời điểm mua. | Lưu tên, đơn vị bán và thông tin cần thiết của dòng đơn tại thời điểm tạo đơn. | [retail.repository.js:119-137](../backend/src/repositories/retail.repository.js#L119-L137), [cart/orders.js:45-51](../frontend/src/pages/cart/orders.js#L45-L51), [schema.prisma:452-466](../prisma/schema.prisma#L452-L466) |
| 04 | **Cao** | Giỏ khách → đăng nhập | Khách chọn 3 đơn vị cùng sản phẩm khi tồn là 4. Trước khi đăng nhập, tồn giảm còn 2. Sau đăng nhập, giỏ tài khoản vẫn rỗng và giỏ khách bị xóa. Thông báo chỉ nói một số sản phẩm đã điều chỉnh. | Giữ phần số lượng còn hợp lệ trong giỏ tài khoản hoặc giữ giỏ khách để khách sửa tiếp. Không xóa toàn bộ giỏ khi một dòng bị thiếu tồn. | [cart.page.js:101-139](../frontend/src/pages/cart.page.js#L101-L139), [guest-cart.js:3-25](../frontend/src/data/guest-cart.js#L3-L25) |
| 05 | **Trung bình** | Chi tiết đơn nhiều xưởng | Sau khi hủy phần B, tổng đơn giảm còn 740.000 ₫ nhưng chi tiết vẫn liệt kê 740.000 ₫ và 560.000 ₫. Trạng thái hủy nằm ở phần tiến độ theo xưởng, còn dòng sản phẩm không ghi xưởng hoặc nhãn hủy. | Đánh dấu dòng thuộc phần hàng đã hủy và loại dòng đó khỏi tổng chi tiết hoặc hiển thị rõ số tiền đã hủy. | [cart/orders.js:45-51](../frontend/src/pages/cart/orders.js#L45-L51), [retail.repository.js:261-268](../backend/src/repositories/retail.repository.js#L261-L268) |
| 06 | **Trung bình** | `/dat-si/yeu-cau/:id` | Buyer vẫn chọn được báo giá của xưởng vừa bị đình chỉ. Khi chốt, API trả 409 chung. Màn hình không loại xưởng khỏi lựa chọn và không giải thích lý do. | Kiểm tra lại hiệu lực báo giá trước khi chốt, loại xưởng đình chỉ hoặc hiển thị rõ báo giá không còn khả dụng. | [buyer.js:369-398](../frontend/src/pages/wholesale/buyer.js#L369-L398), [wholesale.repository.js:18-22](../backend/src/repositories/wholesale.repository.js#L18-L22), [Kiểm tra khi chốt](../backend/src/repositories/wholesale.repository.js#L411) |
| 07 | **Trung bình** | `/danh-muc`, `/ban-do` | Có 101 xưởng công khai. Danh mục chỉ tải 100 xưởng. Xưởng thứ 101 vẫn hiện trên bản đồ và mở được 6 sản phẩm qua liên kết trực tiếp, nhưng ô chọn xưởng trong danh mục trống. | Dùng phân trang hoặc tìm kiếm xưởng, đồng thời bảo đảm liên kết trực tiếp luôn chọn đúng xưởng. | [catalog.page.js:350-354](../frontend/src/pages/catalog.page.js#L350-L354), [artisan-map.page.js:32-40](../frontend/src/pages/artisan-map.page.js#L32-L40) |
| 08 | **Trung bình** | `/danh-muc`, `/san-pham/:slug` | Sản phẩm bán theo BOX hiển thị 120.000 ₫ nhưng không có “/ hộp”. Giỏ hàng mới hiển thị đơn vị đúng. | Dùng nhãn đơn vị cho từng đơn vị bán. | [formatters.js:28-40](../frontend/src/data/formatters.js#L28-L40), [catalog.page.js:167-171](../frontend/src/pages/catalog.page.js#L167-L171), [product-detail.page.js:95-105](../frontend/src/pages/product-detail.page.js#L95-L105) |
| 09 | **Trung bình** | Chi tiết sản phẩm và QR sản phẩm | SKU mới có 5 công đoạn mặc định nhưng không có slug quy trình tĩnh. Chi tiết và QR đều hiện “Chưa có hướng dẫn riêng cho mẫu sản phẩm này”, dù dữ liệu sản phẩm có công đoạn. | Hiển thị các công đoạn đã cấu hình cho SKU mới trên chi tiết và trang đích QR. | [production-guide.js:9-20](../frontend/src/components/production-guide.js#L9-L20), [product-production.js:173-179](../frontend/src/data/product-production.js#L173-L179), [Yêu cầu 3.1](requirements/gdoc_requirements.txt#L59-L62) |

## 2. Nghệ nhân

| STT | Mức | Trang hoặc luồng | Lỗi tái hiện | Mong đợi | Mã nguồn liên quan |
| --- | --- | --- | --- | --- | --- |
| 10 | **Cao** | `/xuong-cua-toi` | Tab A gửi đổi tên xưởng và tạo `pendingIdentity`. Tab B sửa giờ mở cửa từ dữ liệu cũ, gửi kèm tên cũ. `pendingIdentity` bị xóa, làm mất yêu cầu đổi tên đang chờ Admin duyệt. | Dùng phiên bản hồ sơ và chỉ cập nhật các trường thực sự thay đổi từ bản mới nhất. | [my-workshop.page.js:208-219](../frontend/src/pages/my-workshop.page.js#L208-L219), [artisans.repository.js:65-87](../backend/src/repositories/artisans.repository.js#L65-L87) |
| 11 | **Cao** | Nhật ký lô | Hai tab sửa cùng một công đoạn. Tab A sửa mô tả, tab B chỉ đổi tiêu đề rồi gửi kèm mô tả cũ. Thay đổi của A bị ghi đè và người mua đọc lại mô tả cũ. | Thêm phiên bản bản ghi nhật ký hoặc điều kiện cập nhật theo phiên bản. | [traceability.repository.js:188-197](../backend/src/repositories/traceability.repository.js#L188-L197), [artisan.js:301-366](../frontend/src/pages/wholesale/artisan.js#L301-L366) |
| 12 | **Trung bình** | `/dau-thau` | Xưởng bấm **Bắt đầu sản xuất**. Phần phân công chuyển **Đang sản xuất**, nhưng cùng yêu cầu trong **Báo giá của tôi** vẫn hiển thị **Người mua đã chốt báo giá**. | Sau khi đổi trạng thái phân công, làm mới cả danh sách báo giá liên quan. | [artisan.js:185-196](../frontend/src/pages/wholesale/artisan.js#L185-L196) |
| 13 | **Trung bình** | `/xuong-cua-toi` | Sau khi hủy lô, danh sách vẫn ghi “Lô QA-CANCEL · 10 sản phẩm · 0/5 công đoạn” và không có nhãn đã hủy. | Hiển thị trạng thái lô đã hủy, tránh làm xưởng tưởng đây là lô đang chờ ghi nhật ký. | [artisan.js:277-289](../frontend/src/pages/wholesale/artisan.js#L277-L289), [traceability.repository.js:117-131](../backend/src/repositories/traceability.repository.js#L117-L131) |
| 14 | **Trung bình** | `/dau-thau` sau khi xét duyệt xưởng | Mở trang khi hồ sơ đang chờ. Admin từ chối, xưởng bấm **Tải lại** và vẫn thấy “Hồ sơ chờ xác minh”. Tải lại trình duyệt mới thấy lý do từ chối. Sau khi nộp lại và được duyệt, nút **Tải lại** vẫn báo bị từ chối, còn tải lại trình duyệt hiện 2 yêu cầu đang mở. | Nút tải lại cần lấy trạng thái xác minh mới nhất và dựng lại phần chào giá khi quyền của xưởng thay đổi. | [Hồ sơ trong phiên](../frontend/src/pages/wholesale.page.js#L228), [Xử lý tải lại](../frontend/src/pages/wholesale.page.js#L410), [Điều kiện đấu thầu](../frontend/src/pages/wholesale/artisan.js#L40) |

## 3. Quản trị viên

| STT | Mức | Trang hoặc luồng | Lỗi tái hiện | Mong đợi | Mã nguồn liên quan |
| --- | --- | --- | --- | --- | --- |
| 15 | **Cao** | `/quan-tri`, xuất CSV | Đơn có hai xưởng. Xưởng A đã giao và thu 740.000 ₫, xưởng B còn chờ 560.000 ₫. Chỉ số “Đã thu tiền” và CSV đều ghi 0 ₫ do dựa vào trạng thái của cả đơn. Đơn vẫn là “Chưa thu tiền”. | Tính tiền đã thu theo từng phần hàng của xưởng, tổng hợp đúng phần đã giao và đã thu. | [admin-analytics.repository.js:75-76](../backend/src/repositories/admin-analytics.repository.js#L75-L76), [retail.repository.js:263-266](../backend/src/repositories/retail.repository.js#L263-L266), [admin-dashboard.page.js:211-214](../frontend/src/pages/admin-dashboard.page.js#L211-L214) |
| 16 | **Cao** | Quản lý tin cộng đồng | Admin mở tin ở hai tab. Tab A gỡ xuất bản và sửa nội dung. Guest nhận 404. Tab B vẫn giữ dữ liệu cũ, ghim tin và lưu. Bài cũ được xuất bản lại công khai. | Cập nhật tin theo phiên bản hoặc yêu cầu tải lại khi tin đã đổi trạng thái, không được dùng dữ liệu cũ để xuất bản lại. | [news.page.js:307-321](../frontend/src/pages/news.page.js#L307-L321), [news.page.js:481-510](../frontend/src/pages/news.page.js#L481-L510), [news.repository.js:55](../backend/src/repositories/news.repository.js#L55) |
| 17 | **Cao** | `/dat-si`, phân công sau đình chỉ | Buyer chốt báo giá, Admin đình chỉ xưởng, sau đó Admin vẫn tạo được phân công cho báo giá đã chốt của xưởng đó. API tạo phân công ở trạng thái ASSIGNED. | Kiểm tra `isSuspended` tại thời điểm phân công và chặn phân công mới cho xưởng đình chỉ. | [wholesale.repository.js:451-464](../backend/src/repositories/wholesale.repository.js#L451-L464) |
| 18 | **Trung bình** | Dashboard và badge điều phối | Yêu cầu đã chốt kèm phân công vẫn làm **Chờ phân công** và badge điều phối tăng 1. | Chỉ đếm yêu cầu BUYER_ACCEPTED còn thiếu phân công. | [admin-analytics.repository.js:107](../backend/src/repositories/admin-analytics.repository.js#L107), [Bộ đếm điều phối](../frontend/src/components/backoffice-nav.js#L31), [admin-dashboard.page.js:221-223](../frontend/src/pages/admin-dashboard.page.js#L221-L223), [wholesale/admin.js:47-68](../frontend/src/pages/wholesale/admin.js#L47-L68) |
| 19 | **Trung bình** | `/dat-si` | Báo giá duy nhất đã rút vẫn làm thẻ yêu cầu hiện “1 báo giá”. Dữ liệu thực tế không còn báo giá khả dụng. | Đếm báo giá còn hiệu lực hoặc tách số đã rút. | [wholesale/admin.js:54-58](../frontend/src/pages/wholesale/admin.js#L54-L58), [wholesale.repository.js:381-384](../backend/src/repositories/wholesale.repository.js#L381-L384) |
| 20 | **Trung bình** | `/quan-tri` | Có 1 yêu cầu ARTISANS_BIDDING đã quá hạn. Dashboard vẫn cộng vào 7 yêu cầu đang xử lý, trong khi bộ lọc EXPIRED đã xác nhận có 1 yêu cầu hết hạn. | Loại yêu cầu quá hạn khỏi KPI đang xử lý hoặc chuyển trạng thái hết hạn nhất quán trước khi tính KPI. | [admin-analytics.repository.js:177-186](../backend/src/repositories/admin-analytics.repository.js#L177-L186), [admin-dashboard.page.js:216-218](../frontend/src/pages/admin-dashboard.page.js#L216-L218) |
| 21 | **Trung bình** | `/quan-tri`, chọn kỳ 7 hoặc 30 ngày | Một bản nháp tạo cách hiện tại 14 ngày. Chỉ số “Bản nháp đặt sỉ chưa gửi” là 0 ở kỳ 7 ngày và 1 ở kỳ 30 ngày, dù nhãn khu vực là hiện trạng hiện tại. | Tách số liệu hiện tại khỏi chỉ số theo kỳ hoặc đổi nhãn để nói rõ đây là số bản ghi tạo trong kỳ. | [admin-analytics.repository.js:80-85](../backend/src/repositories/admin-analytics.repository.js#L80-L85), [admin-dashboard.page.js:285-304](../frontend/src/pages/admin-dashboard.page.js#L285-L304) |
| 22 | **Trung bình** | Hồ sơ xưởng công khai và dashboard | Sau khi ẩn sản phẩm có một đánh giá 1 sao, hồ sơ công khai của xưởng còn 5 sao trên 1 đánh giá. Dashboard Admin vẫn hiển thị 3 sao trên 2 đánh giá, bao gồm đánh giá của sản phẩm đã ẩn. | Chọn một quy tắc thống nhất về đánh giá của sản phẩm đã ẩn và áp dụng cho hồ sơ công khai, Admin và số liệu tổng hợp. | [reviews.repository.js:45-58](../backend/src/repositories/reviews.repository.js#L45-L58), [admin-analytics.repository.js:221-238](../backend/src/repositories/admin-analytics.repository.js#L221-L238), [migration rating rollup](../prisma/migrations/20261108000100_fix_review_rating_rollups/migration.sql#L27-L39) |
| 23 | **Trung bình** | `/quan-tri` → Xếp hạng xưởng nổi bật | Đưa một xưởng chưa có đánh giá vào bảng bằng một phân công có giá trị. Xưởng Sợi Mộc hiện **5.00 ★ (0)** dù chưa có ai chấm điểm. Điểm mặc định được trình bày như kết quả thực. | Hiện “Chưa có đánh giá” khi số lượt bằng 0. | [Giá trị mặc định](../prisma/schema.prisma#L252), [Dữ liệu trả về](../backend/src/repositories/admin-analytics.repository.js#L238), [Bảng xếp hạng](../frontend/src/pages/admin-dashboard.page.js#L123) |

## 4. Hai điểm cần chốt ngoài 23 lỗi

**A. Hướng dẫn chuyển khoản.** Người mua chọn chuyển khoản, tạo được đơn `BANK_TRANSFER` ở trạng thái `UNPAID` và được nhắc ghi mã đơn. Tại bước đặt và khi mở lịch sử không có tài khoản nhận hoặc hướng dẫn lấy thông tin từng xưởng. Xưởng có ô xác nhận tiền khi giao. [Tài liệu API](api.md#L92) lại ghi chỉ nhận COD, trái với [các phương thức đang bật](../frontend/src/data/payment-labels.js#L3) và [giao diện đặt hàng](../frontend/src/pages/cart.page.js#L192-L193). Cần xác định khách chuyển cho từng xưởng hay một đầu mối, hướng dẫn được cung cấp lúc nào và cách đối soát phần bị hủy. Nếu nhận hướng dẫn trực tiếp khi giao, nên ghi rõ điều này trong lịch sử đơn và cập nhật tài liệu.

**B. Giới hạn sản phẩm độc bản.** Tạo sản phẩm có `isUniquePiece=true`, đơn vị `PIECE`, tồn 8 và giá 120.000 ₫. Người mua đặt thành công 2 chiếc với tổng 240.000 ₫. [Biểu mẫu xưởng](../frontend/src/pages/my-workshop.page.js#L327) gọi đây là sản phẩm độc bản. [Kiểm thử hiện có](../backend/tests/integration/artisan-workshop-1-10.test.js#L60-L64) dùng cờ này với 5 mét, chưa xác lập giới hạn cho hàng bán theo chiếc. Cần phân biệt mẫu thiết kế độc bản với vật phẩm chỉ có một chiếc trước khi giới hạn tồn và số lượng mua.

## 5. Kiểm thử đã thực hiện

- `npm run check:syntax` đạt 248 tệp JavaScript.
- `npm run test:unit` đạt 190/190.
- `npm run db:test` đạt 26 nhóm kiểm thử tích hợp, 35 test thành phần.
- Playwright headless đã mở 29 URL cho Guest, BUYER, ARTISAN và ADMIN, tổng cộng 116 lượt. 112 lượt trả 200 không có lỗi JavaScript chưa bắt. 4 lượt 404 là URL sản phẩm cố ý không tồn tại.
- Dùng PostgreSQL 18.7 riêng, Node.js 26.5.0 và Chromium với múi giờ Việt Nam. Các thao tác thay đổi dữ liệu chỉ dùng tài khoản và dữ liệu thử nghiệm. Các trường hợp nhiều tab có cả thao tác giao diện và mô phỏng dữ liệu cũ qua API.
- Đã tạo thêm 99 xưởng kiểm thử để thử phân trang trên 101 xưởng sau khi điều chỉnh tên miền email của hai tài khoản mẫu cho đủ điều kiện hiển thị trên cửa hàng.

### Phạm vi trang

Mỗi URL bên dưới được mở ở cả bốn vai trò, kể cả những vai trò chỉ được thấy yêu cầu đăng nhập hoặc thông báo giới hạn quyền. Các tham số động dùng bản ghi QA. Danh sách đối chiếu với [định tuyến giao diện](../frontend/src/site-paths.js#L1-L26) và [định tuyến máy chủ](../backend/src/routes/site.routes.js#L85).

| Nhóm | Số URL | Đường dẫn kiểm tra |
| --- | ---: | --- |
| Trang chung và tài khoản | 4 | `/`, `/gioi-thieu`, `/dang-nhap`, `/thong-bao` |
| Xưởng và bản đồ | 4 | `/ho-so-xuong`, `/ho-so-xuong?xuong=:id`, `/ho-so-xuong/co-so/:slug`, `/ban-do` |
| Mua sắm | 6 | `/danh-muc`, `/danh-muc?mua=1`, `/san-pham/:slug`, `/mau-lua/:slug`, `/?don-hang=:id`, `/san-pham/khong-ton-tai` |
| Đặt sỉ và đấu thầu | 4 | `/dat-si`, `/dat-si/yeu-cau/:id`, `/dau-thau`, `/dau-thau/:id` |
| Xử lý đơn, hồ sơ và quản trị | 4 | `/xuong-cua-toi`, `/don-ban-le`, `/quan-ly-xuong`, `/quan-tri` |
| Tin tức | 2 | `/tin-tuc`, `/tin-tuc/:slug` |
| Nhật ký và truy xuất | 5 | `/nhat-ky-lo`, `/nhat-ky-lo/don-si/:id`, `/trace/private/:code`, `/trace/product/:slug`, `/trace/product/reference/:slug` |

### Cách tái hiện và đối chiếu các tình huống phức tạp

- **01** được thử bằng cách mở chi tiết trên trình duyệt, gọi `PATCH /api/wholesale/quotes/:id/workshops` với `artisanIds: []` ở phiên thứ hai rồi bấm gửi trên trang cũ. Không chọn loại lụa. Không xuất hiện hộp xác nhận gửi rộng. Hai tài khoản xưởng đều tìm thấy mã yêu cầu trong danh sách đang mở.
- **02, 03, 10, 11, 16** dùng các yêu cầu API liên tiếp mô phỏng dữ liệu biểu mẫu, đối chiếu mã giao diện và đọc lại kết quả. Với 03, tên “QA Lụa doc-ban” trong lịch sử thành “QA Sản phẩm thay thế”. Với 11, mô tả người mua đọc được trở về “QA lot”. Với 16, kiểm tra truy cập công khai trước và sau lần lưu thứ hai.
- **15** dùng đơn COD mới trong kỳ và kiểm tra `GET /api/admin/analytics` cùng `GET /api/admin/analytics/export?format=csv` khi mới thu tiền xưởng A. `paidRevenue` và dòng “Doanh thu đã thu (VND)” đều bằng 0. Sau khi hủy phần B, dùng chính đơn này để kiểm tra lỗi 05 trên trình duyệt.
- **17** chỉ tái hiện ở luồng API tách hai bước. Gửi `POST /api/wholesale/quotes/:id/accept` chỉ có `bidIds`, kiểm tra chưa có phân công, đình chỉ xưởng rồi gửi `POST /api/wholesale/quotes/:id/assignments` cho cả 10 sản phẩm. Giao diện người mua hiện [gửi cả phân bổ khi chốt](../frontend/src/pages/wholesale/buyer.js#L397). [Quy tắc đình chỉ](api.md#L90) cho phép tiếp tục đơn đã được phân công. Ở đây phân công mới được tạo sau đình chỉ.
- **22** dùng một đơn đã giao và thanh toán. Người mua chấm sản phẩm 1 sao và xưởng 5 sao. Trước khi ẩn, hai cách tính đều cho 3/5 từ 2 lượt. Sau khi ẩn, API đánh giá công khai lọc sản phẩm đã ẩn, còn API thông tin xưởng và bảng quản trị giữ cả hai lượt. Nếu cần hai tập dữ liệu khác nhau, nên ghi rõ phạm vi trên từng màn hình.

## 6. Giới hạn

- Đây là kiểm tra nghiệp vụ trên môi trường dữ liệu QA riêng. Không gửi email thật, không kết nối cổng thanh toán thật và không kiểm tra lớp bản đồ bên ngoài.
- Kiểm tra tải trang không thay thế cho kiểm thử mọi tổ hợp thao tác. Các lỗi nêu trên là những lỗi đã tái hiện được theo commit nêu đầu báo cáo.
- Chưa sửa mã ứng dụng trong đợt này. Giữ riêng [báo cáo lịch sử](bao-cao-loi-nghiep-vu.md) của commit `8d6efe4`. Không cộng 26 mục lịch sử vào lần kiểm tra này.
