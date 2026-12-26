# Kế hoạch sửa lỗi vCraft theo hai báo cáo ngày 23/12/2026

Phạm vi là kế hoạch triển khai, chưa sửa ứng dụng hoặc chạy lại các kịch bản trình duyệt. Đã đối chiếu hai báo cáo với mã nguồn trong working tree trên nền `c48737e`, gồm các cập nhật local về bản đồ, hồ sơ xưởng, giỏ hàng và tài khoản. Các số dòng trong báo cáo gốc có thể lệch so với cây hiện tại.

Gọi `A` là `bao-cao-loi-2026-12-23.md` và `B` là `bao-cao-loi-2026-12-23-2.md`. Ví dụ, `B-H04` là `BUG-H04` của báo cáo B, còn `B#5` là thiếu sót số 5 trong phần B của báo cáo đó. B có 6 mục cao, 18 mục trung bình, 16 mục thấp và 18 thiếu sót. A có 24 mục lỗi, nhiều mục trùng với B. Bảng cuối dùng cả hai mã để tránh chốt nhầm lỗi.

## Phase 0 · Chốt baseline và môi trường test

- **Frontend.** Lập ma trận Guest, BUYER, ARTISAN, ADMIN. Dùng 360, 390, 768, 1360 và 1440 px, kiểm tra tab bàn phím, Back/Forward, mạng chậm và thao tác bằng hai phiên đồng thời. Ghi vai trò, route, bước thao tác và kết quả mong đợi cho từng ca.
- **Backend.** Ghi trạng thái HTTP, số lần gọi và hiệu ứng sau mỗi thao tác. Tách lỗi đã tái hiện, hành vi đúng và mục cần duyệt nghiệp vụ. [Kết quả Phase 0](phase0-baseline-2026-12-23.md) đính chính B-M06. Form chốt báo giá từng khóa trước xác nhận dù chưa gửi POST. Kiểm tra cả thời điểm mở hộp, chọn Xem lại, đang gửi và sau khi hai phiên cùng chốt.
- **Database.** Dùng PostgreSQL thử riêng. Tạo fixture xưởng công khai thử nghiệm, xưởng nội bộ, yêu cầu sỉ trước/sau chốt, hai phần giao hàng, đơn hủy toàn phần và từng phần, lô độc lập và lô đã được gán. Dùng DB rỗng khi chạy [ORM test](../backend/tests/integration/orm.test.js). Chạy MySQL theo phạm vi được hỗ trợ hiện tại trong [parity suite](../backend/tests/parity/retail.test.js).
- **Nghiệm thu.** Có revision và trạng thái working tree, danh sách fixture, kết quả trước sửa, phạm vi từng PR. Request GET hoặc SSE bị hủy do đổi trang được ghi riêng khỏi thao tác ghi lặp hoặc thao tác ghi lỗi.

## Phase 1 · Các điểm chặn luồng và liên kết sai

[Kết quả kiểm thử và hướng dẫn chạy lại Phase 1](phase1-results-2026-12-23.md)

**Ưu tiên trước demo.** B-H01–H03, B-L02–L03, phần chính của B-M17 và B#14. Xử lý quyền lưu trữ tệp ở Phase 2.

| Lớp | Công việc |
|---|---|
| Frontend | Sửa thông báo trường điện thoại hồ sơ và giao diện nhập liên kết khôi phục. Chỉ hiện CTA hồ sơ/sản phẩm công khai khi đích có thể mở. Với dữ liệu nội bộ, dẫn tới màn hình nội bộ phù hợp hoặc danh mục tham khảo. |
| Backend | Đồng nhất môi trường giữa [env.js](../backend/src/config/env.js) và [password-reset-mail.js](../backend/src/services/password-reset-mail.js). Kiểm tra gửi qua transport local, log lỗi gửi và giữ phản hồi công khai không tiết lộ tài khoản. Sửa đích của nút từ trang QR và đảm bảo redirect kết thúc trong [site.routes.js](../backend/src/routes/site.routes.js) và [traceability presenter](../backend/src/presenters/traceability.presenter.js). |
| Database và dữ liệu | Dùng dữ liệu thử đã đánh dấu trong DB riêng phục vụ chấm demo. Kiểm tra bộ lọc của [artisans repository](../backend/src/repositories/artisans.repository.js), [products repository](../backend/src/repositories/products.repository.js) và [seed](../prisma/seed.js). Trên danh mục công khai, giữ ẩn 5 xưởng tự tạo theo yêu cầu đã chốt. Tin demo đăng ở môi trường thử và có nhãn. Dùng fixture đã xác minh hoặc hồ sơ tham khảo hiện có khi trình bày. |

**Nghiệm thu.** Khôi phục mật khẩu hoạt động trong cấu hình development mặc định. Thiếu cấu hình ở production cho tín hiệu vận hành rõ. Link từ workspace hoặc dashboard mở được hoặc CTA được thay đúng ngữ cảnh. Kiểm tra chuỗi điều hướng của sản phẩm đang bán, sản phẩm nội bộ và slug không tồn tại. Phân biệt tình trạng 302 quay về chính trang QR với vòng lặp HTTP tự động chưa được chứng minh. Một lần nộp lại hồ sơ chỉ tạo một chuyển trạng thái và một thông báo. Giữ phạm vi bảo mật QR hiện tại. [Ca kiểm thử tài khoản](../backend/tests/integration/account-lifecycle-1-8.test.js) · [Ca SEO](../backend/tests/integration/seo.test.js)

## Phase 2 · Vòng đời tệp tải lên

[Kết quả kiểm thử](phase2-upload-results.md) · [Quy trình kiểm kê và phục hồi](phase2-media-operations.md)

**Ưu tiên sớm cho quyền riêng tư.** B-M18, phần tệp của B#5 và B#7. Đây là thiết kế phòng vệ và dọn dữ liệu, không cần tái hiện sự cố truy cập trái phép để chốt kế hoạch.

- **Frontend.** Đính kèm nháp, gỡ riêng từng ảnh mẫu, tải lại khi lỗi và bảo toàn ảnh đang dùng nếu lưu thất bại. Hiển thị nguồn tệp và quyền xem theo trạng thái nghiệp vụ.
- **Backend.** Tách xử lý tệp nháp riêng khỏi thư mục ảnh công khai. Các thao tác đọc tệp nháp dựa vào định danh tệp và quyền trên bản ghi nghiệp vụ. Khi thay ảnh, cập nhật tham chiếu trước khi dọn. Kiểm kê ảnh mồ côi, chạy thử và áp dụng thời gian giữ lại để có thể phục hồi.
- **Database.** Đối chiếu quan hệ hiện có và metadata cần bổ sung trước khi quyết định migration. Xác định chủ tệp, bản ghi tham chiếu và phạm vi hiển thị. Rà dữ liệu cũ trước khi chuyển nhóm lưu trữ. Kiểm tra nhiều bản ghi cùng dùng ảnh và sao lưu cả DB lẫn thư mục tải lên.
- **Nghiệm thu.** Hủy form, thay ảnh, gỡ tệp, lưu thất bại và retry không làm mất tệp còn tham chiếu. Test truy cập theo quyền bằng fixture riêng. Có báo cáo dry run, bản sao và kế hoạch phục hồi trước khi dọn. [Luồng media](../backend/src/services/media.service.js) · [Cấu hình phục vụ tệp](../backend/src/app.js)

## Phase 3 · Đặt sỉ, đấu thầu và điều phối

[Quy tắc xử lý và kết quả kiểm thử Phase 3](phase3-wholesale-results.md)

**Ưu tiên trước demo cho Admin xem chi tiết và Buyer hủy.** A-H01–H02, A-M01/M03/M04, B-H04–H05, B-M04/M06/M07, B#5/#7/#8.

1. **Admin xem chi tiết.** Mở được yêu cầu ở mọi trạng thái thuộc phạm vi Admin, gồm thông số, hạn chót, nơi nhận, báo giá, phân bổ và tiến độ. Bổ sung truy vấn chi tiết hoặc mở rộng presenter riêng khi danh sách hiện thiếu dữ liệu. Không dùng route chi tiết dành cho Buyer làm nguồn Admin.
2. **Buyer sửa và hủy.** Dùng `QuotationRequest.revision` hiện có và giao dịch khóa yêu cầu. Chỉnh sửa đầy đủ ở DRAFT. Cho hủy ở DRAFT, PENDING_DISPATCH, SENT_TO_ARTISANS và ARTISANS_BIDDING trước khi chốt. Làm rõ cách giữ lịch sử báo giá cũ, thông báo xưởng đã được mời và hiệu ứng khi bấm lặp. Frontend cập nhật bộ lọc và chi tiết từ trạng thái trả về.
3. **Đặt sỉ từ mẫu.** Thêm enum `weaveType` có căn cứ vào dữ liệu mẫu. Tách loại dệt khỏi tên hoa văn hoặc loại mặt hàng. Form cho xác nhận lại trước khi gửi. Hoàn thiện dự thảo và gỡ từng ảnh khi Phase 2 đã có cơ chế lưu tệp phù hợp.
4. **Xưởng bị đình chỉ.** Chốt quy tắc riêng trước khi giao, sau chốt nhưng chưa phân công và khi đang sản xuất. Admin có thao tác hợp lệ kèm lý do. Với phần đã chốt, dùng luồng xác nhận lại khi thay đổi giá, số lượng hoặc quan hệ với xưởng. Giữ lịch sử và trạng thái lô liên quan.
5. **Kiểm thử.** Buyer hủy cùng lúc với xưởng gửi giá hoặc Buyer chốt từ tab khác. Chỉ một chuyển trạng thái hợp lệ được ghi. Mở xác nhận rồi bấm Hủy không gửi mutation. Bấm xác nhận có pending đúng lúc. Thông báo lưu nằm cạnh form hoặc trong dialog. Lô giao đủ mới cập nhật hoàn tất theo quy tắc.

**Nguồn mã.** [Route đặt sỉ](../backend/src/routes/wholesale.routes.js) · [Repository đặt sỉ](../backend/src/repositories/wholesale.repository.js) · [Admin](../frontend/src/pages/wholesale/admin.js) · [Buyer](../frontend/src/pages/wholesale/buyer.js) · [Artisan](../frontend/src/pages/wholesale/artisan.js) · [Test E2E](../backend/tests/integration/wholesale-batch-e2e.test.js)

## Phase 4 · Bán lẻ, tồn kho, lịch sử và truy xuất lô

[Kết quả kiểm thử Phase 4](phase4-retail-results.md)

**Ưu tiên trước demo cho số tiền và nhật ký.** A-M05/M08/M09, B-M01/M08/M09/M13/M14/M16, B#6/#13/#16. UI chọn số lượng phối hợp Phase 6.

- **Frontend.** Hiển thị tổng ban đầu, giá trị hủy, số tiền còn hiệu lực và trạng thái hoàn tiền rõ ràng theo từng phần xưởng. Dùng đơn vị tại thời điểm mua cho số lượng lô. Thẻ Admin và Buyer cùng áp dụng quy tắc link lô đối với dòng hủy. Sửa CTA theo dõi từ nhật ký, dọn phần tử rỗng và chỉ hiển thị mã mẫu khi có lô demo công khai hợp lệ. Phát triển trang lịch sử riêng với lọc và tìm mã đơn sau khi hợp đồng dữ liệu ổn định.
- **Backend.** Giữ `totalAmount` theo vai trò của nó trong thanh toán. Tính thêm tổng lịch sử từ subtotal bất biến nếu đủ dữ liệu, rà các ca đơn cũ, hủy từng phần và hoàn tiền. Cho chỉnh/hủy lô độc lập theo trạng thái và số lượng đã phân bổ. Lô đã hoàn thành hoặc đã có mã QR công khai cần luồng đính chính có lưu vết. Chốt yêu cầu bằng chứng ảnh trước khi thêm ràng buộc. Chặn dữ liệu độc bản có tồn kho vượt 1 ở ghi sản phẩm và giữ nhất quán khi hoàn kho.
- **Database.** Tận dụng `RetailOrderItem.subtotal`, `saleUnitAtPurchase`, `RetailFulfillment` và `RetailItemLot` hiện có. Kiểm kê sản phẩm độc bản tồn >1 và dữ liệu lịch sử thiếu snapshot trước khi bổ sung constraint hoặc migration. Thiết kế cập nhật tồn/lô dạng giao dịch, không hoàn kho lần hai khi retry. Thêm index lịch sử theo kết quả truy vấn thực tế.
- **Nghiệm thu.** So sánh tổng gốc, tổng phải trả, tổng thanh toán và hoàn tiền trên đơn chưa hủy, hủy một xưởng và hủy hết. Hai người tranh mua hàng tồn 1 chỉ có một checkout thành công. Lô đã gán không thể sửa số lượng thành thấp hơn phần đã dùng. Giữ quy tắc chỉ tự phân bổ lô COMPLETED. Nhật ký mở đúng lịch sử, focus đúng chỗ trên di động và desktop.

**Nguồn mã.** [Retail repository](../backend/src/repositories/retail.repository.js) · [Schema](../prisma/schema.prisma) · [Traceability repository](../backend/src/repositories/traceability.repository.js) · [Giỏ và lịch sử](../frontend/src/pages/cart/orders.js) · [Đơn của xưởng/Admin](../frontend/src/pages/retail/order-card.js) · [Test checkout](../backend/tests/integration/retail-checkout-1-9.test.js)

## Phase 5 · Đánh giá, duyệt xưởng và quản trị

[Kết quả kiểm thử Phase 5](phase5-results.md)

- **Đánh giá.** Sửa hiển thị validation trong giỏ ngay ở lượt đầu. Bổ sung điểm sao/danh sách cho Artisan bằng dữ liệu hiện có. Với đơn nhiều xưởng, chốt điều kiện phần xưởng đã giao và đã thanh toán trước khi thay eligibility. Dùng cùng điều kiện ở API và UI. Đánh giá sửa/xóa, phản hồi và kiểm duyệt có thể triển khai lượt sau, với quyền theo tác giả/xưởng/Admin, kiểm tra trùng và cập nhật lại tổng điểm. Giữ lịch sử review cũ khi thêm metadata. [Repository](../backend/src/repositories/reviews.repository.js) · [Test review](../backend/tests/integration/verified-reviews-1-13.test.js)
- **Quản lý xưởng.** So sánh trước/sau khi duyệt đổi định danh. Thông báo từ chối đổi định danh giữ trạng thái hoạt động hiện tại. Thêm xác nhận trước khi mở lại. Dọn request ghi lặp bằng guard UI và kiểm tra phiên bản trong API. Kiểm thử gửi lại hồ sơ, từ chối thay đổi, đình chỉ và mở lại với hai phiên. Thêm công cụ chọn tọa độ, có nhãn tọa độ khu vực nếu chọn trung tâm làng. [Trang Admin](../frontend/src/pages/admin.page.js) · [Repository nghệ nhân](../backend/src/repositories/artisans.repository.js)
- **Tin tức và vận hành.** Hiện rõ Lưu nháp và Đăng bài. Dùng `publishedAt` tùy chọn hiện có, khóa trạng thái hợp lệ và bảo toàn ngày đăng khi sửa nội dung. Với B#17, triển khai theo thứ tự AuditLog đọc có phân trang, khóa Buyer, ẩn từng sản phẩm, quản lý danh mục. Chốt quy tắc danh mục đang có sản phẩm và đơn đang xử lý trước khi thay schema. [Route Admin](../backend/src/routes/admin.routes.js) · [Trang tin](../frontend/src/pages/news.page.js) · [Prisma schema](../prisma/schema.prisma)
- **Nghiệm thu.** Gửi nhận xét rỗng/cuối chuỗi khoảng trắng hiện lỗi nhìn thấy được. Chỉ phần đã đủ điều kiện có CTA đánh giá. Xưởng đang hoạt động vẫn hoạt động khi hồ sơ đổi định danh bị từ chối. Tin nháp không hiện công khai. Tác vụ quản trị có audit và phân trang đúng biên.

## Phase 6 · Danh mục, bản đồ, giao diện và thông báo

[Kết quả kiểm thử Phase 6](phase6-results.md)

- **Trang công khai.** Căn ảnh logo thẻ xưởng cùng khung và giữ đúng tỷ lệ, placeholder cho sản phẩm thiếu ảnh, không sinh `src=""`, kiểm tra chất lượng ảnh tại kích thước render. Hiện lượng tồn và chọn số lượng cho FIXED. Tiếp tục bán CONTACT theo quy trình liên hệ với copy theo vai trò. Sửa ba đơn vị khăn và URL nguồn khi đối chiếu được trang cơ sở. Giữ thông tin mặt hàng tham khảo tách khỏi giao dịch trong hệ thống. [Trang chi tiết](../frontend/src/pages/product-detail.page.js) · [Dữ liệu tham khảo](../backend/src/data/workshop-references.js)
- **Bản đồ và số đếm.** Tách chú thích KPI theo phạm vi xưởng đã duyệt, xưởng hiện công khai và cơ sở tham khảo. Trạng thái đón khách chưa xác minh có nhãn riêng. Kiểm tra popup chứa xưởng số 3 và ghim địa danh tại 360×800 và 1440 px. Tọa độ, giờ, ảnh và mặt hàng của 13 cơ sở lấy theo [báo cáo nguồn](research-workshop-profiles.md). Thêm bước xác nhận chủ thể trước khi nối hồ sơ tham khảo với xưởng có tài khoản để hiện đánh giá hoặc nhận yêu cầu sỉ. [Bản đồ](../frontend/src/pages/artisan-map.page.js) · [Analytics](../backend/src/repositories/admin-analytics.repository.js)
- **Trang chủ và điều hướng.** Một H1 chính ổn định, slide không hoạt động vẫn giữ `inert` theo thiết kế. Preload đúng ảnh slide LCP và kiểm tra flash nền, reduced motion và ưu tiên ảnh. Điều hướng, nhãn Đăng nhập, CTA chuông theo role, CTA lỗi 403 và trang trống dùng đúng đích. Căn khung thông báo, chi tiết sỉ, nhật ký và xử lý focus kết hợp keyboard. [Trang chủ](../frontend/src/pages/home.page.js) · [Preload](../backend/src/routes/site.routes.js) · [Chuông](../frontend/src/components/notification-bell.js)
- **Form, dialog và request.** Đặt nút Xem trang sản phẩm, Ẩn sản phẩm và checkbox thẳng hàng. Sửa toast che ô ghi chú, nhãn Liên hệ lặp, trạng thái mở lịch sử, fieldset/chip, focus ô tìm, căn select và nhãn xuống dòng. Dùng nhãn tiếng Việt với input file/date, đồng thời giữ semantics native và khả năng dùng bàn phím. Sửa xử lý referrer và vòng đời listener khi retry. Hợp nhất phân trang thông báo với helper đang dùng. Chốt email Buyer trên thẻ seller theo nhu cầu xử lý đơn và phạm vi dữ liệu được phép hiển thị. Mã QR dùng base URL triển khai được cấu hình rõ. [API thông báo](../backend/src/routes/notifications.routes.js) · [Chi tiết sản phẩm](../frontend/src/pages/product-detail.page.js)
- **Database và nghiệm thu.** Lượt UI thường không cần migration. Bổ sung index thông báo nếu dữ liệu đo cho thấy cần. So API và UI trên cùng fixture, kiểm thử 0/1/nhiều trang, vai trò khác nhau, 204 thành công, hủy request chủ động và ghi nhận lỗi ghi thực. Kiểm tra không tràn ngang, CTA nhìn thấy, không còn nút rỗng hoặc focus vào vùng ẩn.

## Phase 7 · Chuyển khoản và VNPay sandbox

[Kết quả kiểm thử Phase 7](phase7-results.md)

- **Chuyển khoản.** Chốt tài khoản thu theo đơn hoặc theo phần xưởng. Dùng cấu hình đã xác nhận để hiển thị ngân hàng, chủ tài khoản, nội dung chuyển, giá trị và QR. Thiết kế cách đối chiếu đủ/thiếu/thừa tiền và hủy từng phần. Kiểm tra đơn cũ có hướng dẫn đã lưu vẫn đọc được nếu thông tin ngân hàng đổi.
- **VNPay sandbox.** Tích hợp theo tài liệu chính thức và thư viện chuẩn, dùng bảng attempt/refund hiện có nếu đáp ứng được hợp đồng. Frontend có trang trạng thái, số tiền và hạn giữ kho. Backend và DB chuyển trạng thái tồn kho/thanh toán một lần, có ghi nhận đối soát và ca hoàn tiền. Dữ liệu thử tách khỏi giao dịch thật.
- **Phụ thuộc.** Người dùng yêu cầu báo ngay khi cần khóa hay cấu hình tích hợp. Trước lượt chạy sandbox, cần bộ thông tin merchant, URL callback phù hợp và môi trường thử. Thông báo tên biến cần cấu hình qua kênh bí mật. Việc chốt tài khoản nhận tiền và luồng nhiều xưởng là đầu vào cho chuyển khoản thật. [Kết quả P5](p5-results.md) · [Test thanh toán](../backend/tests/integration/retail-payments-p5.test.js)
- **Nghiệm thu.** Kiểm tra mock trước với thanh toán thành công, lỗi, hết hạn, phản hồi lặp và hoàn tiền từng phần. Chỉ ghi sandbox đạt khi đã chạy với cấu hình thật của sandbox. Xếp chuyển khoản trước sandbox nếu cần ưu tiên demo.

## Phase 8 · Vận hành và mở rộng có điều kiện

[Kết quả kiểm thử Phase 8](phase8-results.md)

- **Phiên đăng nhập.** B#3 đề xuất nút đăng xuất mọi thiết bị, trái yêu cầu hiện tại. Giữ một nút Đăng xuất. B#4 và danh sách phiên là mở rộng riêng sau khi chốt UX đăng nhập đa tab, hết hạn và thu hồi. Dùng [mô hình phiên hiện có](../prisma/schema.prisma) làm căn cứ, không đổi công nghệ xác thực chỉ để sửa nhãn UI.
- **MySQL.** Giữ PostgreSQL làm mặc định. Đo phần còn thiếu trong [adapter](../backend/src/database/adapter.js). Mỗi nhóm mới cần kiểm tra kiểu dữ liệu, sắp xếp, múi giờ, giao dịch và migration tương ứng. Báo riêng năm luồng đã đạt parity và các luồng chưa kiểm thử. Không quy mọi sửa frontend thành thay đổi schema hai hệ.
- **SEO.** Chọn URL chuẩn cho hồ sơ xưởng đã xác minh, bổ sung sitemap và chuyển hướng nhất quán sau khi chính sách hiển thị ở Phase 1 ổn định. Dữ liệu thử nội bộ không đưa vào sitemap. [Sitemap](../backend/src/services/sitemap.service.js)
- **Nghiệm thu chung.** Chạy unit, integration PostgreSQL, parity MySQL theo scope, smoke từng role trên trình duyệt và diễn tập migration từ bản sao có dữ liệu. Mỗi migration có kiểm tra đầu vào, đối chiếu số dòng và phương án khôi phục. Kiểm tra preview môi trường triển khai cho QR, email, ảnh, upload và thanh toán khi có cấu hình tương ứng.

## Bảng truy vết đầy đủ

| Mục | Phase và ghi chú |
|---|---|
| A-H01, B-H04 | 3 · Admin xem chi tiết |
| A-H02, B-H05 | 3 · Buyer hủy trước khi chốt |
| A-H03, B-H06 | 6 · Khoảng cách CTA ở sản phẩm của xưởng |
| A-M01, B-M04 | 3 · Prefill loại lụa |
| A-M02, B-M05 | 6 · Chú thích phạm vi KPI và trạng thái đón khách |
| A-M03, B-M06 | 0/3 · Tái hiện trên Chrome, đã sửa ở aa9ac33 và bổ sung kiểm tra trong lúc xác nhận |
| A-M04, B-M07 | 3/5 · Feedback ở form báo giá và hồ sơ |
| A-M05, B-M08 | 4 · Đơn vị lượng hàng chưa gán lô |
| A-M06, B-M11 | 6 · Checkbox |
| A-M07, B-M12, B-L13 | 6 · Hero, H1 và preload |
| A-M08, B-M13 | 0/4 · Lịch sử nhận focus và hiển thị ở 360 × 800 trên Chrome |
| A-M09, B-M14 | 4 · Mã mẫu và phần tử rỗng |
| A-M10, B-M15 | 6 · Popup và ghim |
| A-M11, B-M16 | 4/6 · Số lượng, ảnh và tồn kho |
| A-L01–L08 | 6 · Logo, khung thẻ, CTA, điều hướng, 403, nhãn đơn, file/date, CSS. Phần link nhật ký phối hợp 4 |
| A-L09, B-M17 | 0/1/3/5/6 · Kiểm tra request, sửa tại nơi phát mutation hoặc refresh lặp |
| A-L10 | 5 · Công cụ chọn tọa độ |
| B-H01–H03 | 1 · Khôi phục, storefront và CTA từ QR |
| B-M01 | 4 · Tổng đơn hủy |
| B-M02 | 0/5 · Đã thấy lỗi đúng vị trí ở 360 × 800 với chuỗi rỗng và ba khoảng trắng |
| B-M03, B-M10 | 6 · Copy CONTACT, đơn vị và nguồn mẫu |
| B-M09 | 4 · Link lô ở hàng đã hủy |
| B-M18 | 2 · Vòng đời và quyền tệp |
| B-L01 | 6 · Toast giỏ hàng |
| B-L02–L03 | 1 · Copy điện thoại, ô khôi phục |
| B-L04–L06 | 5 · Nháp tin, đổi định danh, mở lại xưởng |
| B-L07–L12 | 4/6 · CONTACT, CTA theo vai trò, nhật ký, tên đơn và layout |
| B-L14–L16 | 5/6 · Phân trang, listener, locale, tọa độ, CSS, giới hạn dữ liệu seller và QR base |
| B#1–#2 | 7 · Thanh toán |
| B#3–#4 | 8 · Giữ UX đăng xuất hiện tại, đánh giá phiên đa tab riêng |
| B#5–#8 | 2/3/4 · Nháp, tệp, lô độc lập, điều phối |
| B#9–#11 | 5 · Đánh giá |
| B#12, B#15 | 6 · Xác minh và bản đồ cơ sở tham khảo |
| B#13, B#16 | 4 · Lịch sử riêng và tồn kho độc bản |
| B#14 | 1 · Dữ liệu hiển thị và demo |
| B#17 | 5 · Quản trị mở rộng |
| B#18 | 8 · MySQL và SEO |

**Hành vi chủ đích giữ theo báo cáo.** QR lô công khai chỉ chứa timeline được công bố theo test, đường dẫn cũ `/trace/:code` vẫn 404, dải dệt ở trang đăng nhập giữ nguyên, lô chưa COMPLETED không tự gán bán lẻ và khối tin trang chủ có thể ẩn khi chưa có bài công khai. [Test QR](../backend/tests/integration/traceability-private-qr.test.js) · [Trang chủ](../frontend/src/pages/home.page.js)

**Thứ tự triển khai.** Phase 0 trước. Phase 1, phòng vệ tệp ở Phase 2, xem/hủy sỉ ở Phase 3 và tổng tiền/nhật ký ở Phase 4 là nhóm cần giải quyết sớm. Phần chỉnh nháp cần phần lưu tệp của Phase 2. Phase 5 và 6 bắt đầu sau khi contract nghiệp vụ liên quan ổn định. Phase 7 dùng kết quả từ Phase 4. Phase 8 mở rộng theo kết quả nghiệm thu và cấu hình có thật. Giữ từng PR độc lập theo luồng và ghi các case được kiểm chứng trong mô tả.
