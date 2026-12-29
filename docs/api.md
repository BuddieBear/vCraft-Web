# API vCraft

API đặt dưới `/api`, trả JSON dạng `{ data: ... }` hoặc `{ error: { code, message } }`. Giá và các số `Decimal` được trả dưới dạng chuỗi; thời gian dùng ISO 8601. Danh sách hỗ trợ `page` và `limit` (1–100) khi có ghi bên dưới.

## Xác thực

Đặt `JWT_SECRET` thành chuỗi ngẫu nhiên ít nhất 32 byte trong `.env` trước khi đăng nhập. Ví dụ, tự tạo một giá trị bằng `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. Không dùng giá trị mẫu hoặc chia sẻ secret. API ký token HS256, kiểm tra issuer, audience và thời hạn một giờ; mỗi request được xác thực còn kiểm tra tài khoản hiện đang hoạt động và lấy vai trò từ database.

Các endpoint riêng yêu cầu `Authorization: Bearer <accessToken>`. Mỗi token được ghi nhận trong `auth_sessions`. Logout, đổi mật khẩu, reset mật khẩu và logout-all đều thu hồi phiên tương ứng. Tính năng đặt lại mật khẩu gửi email qua Resend với ba biến `PUBLIC_APP_URL` (origin HTTPS khi triển khai production), `PASSWORD_RESET_FROM` (địa chỉ từ tên miền đã xác minh) và `RESEND_API_KEY`. Email chứa liên kết về vCraft có hiệu lực 15 phút. Trong môi trường `NODE_ENV=development` khi cả ba biến gửi email chưa được thiết lập, API ghi liên kết khôi phục cục bộ (`/dang-nhap#reset=<token>`) ra console máy chủ và chỉ trả `{ accepted: true }` (không trả `resetToken` trong phản hồi HTTP). Bộ kiểm thử tự động dùng `NODE_ENV=test` (khi cả ba biến gửi email đều trống) để nhận `resetToken` trực tiếp trong database kiểm thử. Khi triển khai `NODE_ENV=production`, không đặt `NODE_ENV`, hoặc thiếu/sai cấu hình gửi email, API từ chối an toàn với `503 RESET_MAIL_UNAVAILABLE`. Giới hạn đăng nhập/đăng ký dùng bộ nhớ từng tiến trình và cần bộ lưu trữ dùng chung khi chạy nhiều instance. Khi đặt sau reverse proxy để tính đúng IP cho rate limit, cấu hình `TRUST_PROXY` (`false` mặc định, `loopback` cho reverse proxy/Cloudflare Tunnel cùng máy, `1..10` cho số hop proxy; từ chối `true`).

`CORS_ALLOWED_ORIGINS` là danh sách origin frontend ngăn cách bằng dấu phẩy. Môi trường phát triển mặc định cho phép `http://127.0.0.1:5189` và `http://localhost:5189`; production mặc định không cho phép origin nào. CORS chỉ điều khiển trình duyệt đọc phản hồi, còn API vẫn xác thực và phân quyền từng request.

| Phương thức | Đường dẫn | Quyền / dữ liệu |
| --- | --- | --- |
| GET | `/health` | Công khai; kiểm tra trạng thái API và kết nối PostgreSQL (`Cache-Control: no-store`), trả `200 { status: "ok", database: "ok" }` hoặc `503 SERVICE_UNAVAILABLE`. |
| POST | `/auth/register` | Công khai; tạo BUYER từ `email`, `password` (12–72 byte UTF-8), `fullName` và tùy chọn `username` (3–32 ký tự không dấu gồm chữ, số, `.`, `_`, `-`, bắt đầu bằng chữ cái hoặc chữ số, lưu dạng chữ thường). |
| POST | `/auth/login` | Công khai; `identifier` (email hoặc tên đăng nhập; vẫn tương thích `email` hoặc `username`), `password`; trả `accessToken`, `tokenType`, `expiresIn`. |
| POST | `/auth/logout` | Đăng nhập; thu hồi phiên hiện tại. |
| POST | `/auth/logout-all` | Đăng nhập; thu hồi mọi phiên của tài khoản. |
| GET, PATCH | `/auth/me` | Đăng nhập; xem hoặc cập nhật `fullName`, `username` (3–32 ký tự hợp lệ; gửi `null` hoặc chuỗi rỗng để bỏ tên đăng nhập), `phone` (số điện thoại 8–15 chữ số hợp lệ hoặc để trống để xóa), `avatarUrl` (URL HTTP/HTTPS hoặc ảnh `/uploads/...`, hoặc để trống để xóa). |
| POST | `/auth/password/change` | Đăng nhập; đổi mật khẩu bằng mật khẩu hiện tại và thu hồi phiên. |
| POST | `/auth/password/reset/request` | Công khai; `identifier` (email hoặc tên đăng nhập; vẫn tương thích `email` hoặc `username`); yêu cầu đặt lại mật khẩu mà không tiết lộ trạng thái tài khoản. |
| POST | `/auth/password/reset/confirm` | Công khai; dùng token một lần để đặt mật khẩu mới. |
| GET | `/products` | Công khai; `page`, `limit`, `category`, `artisanId`, `q` tìm theo tên sản phẩm, xưởng, danh mục hoặc chất liệu (có hoặc không dấu tiếng Việt), `sort=asc` hoặc `desc` theo giá. |
| GET | `/products/:slug`, `/products/by-slug/:slug` | Công khai; gồm giá, tồn kho và điểm đánh giá. |
| GET | `/categories` | Công khai; danh mục sản phẩm. |
| GET, POST | `/products/mine`, `/products` | ARTISAN; xem sản phẩm của mình, tạo sản phẩm của xưởng đã duyệt. Khi tạo hoặc sửa có thể gửi `productionSteps`, từ 1 đến 12 tên công đoạn theo thứ tự. |
| PUT, DELETE | `/products/:id` | ARTISAN sở hữu. Khi dùng PUT, gửi `expectedStockQuantity` và `expectedRevision` lấy từ sản phẩm lúc mở form. Tồn kho hoặc dữ liệu đã đổi trả `409`. Slug cũ vẫn mở được trang QR sản phẩm. |
| GET | `/artisans` | Công khai; `page`, `limit`, `visitorsOnly=true` hoặc `false`. |
| GET | `/artisans/reference`, `/artisans/reference/:slug` | Danh sách và chi tiết cơ sở tham khảo. Mỗi workshop trong danh sách có trường boolean `isOpenForVisitors`, cho biết cơ sở có mở cửa đón khách hay không. `location` có địa chỉ, giờ, liên hệ và tọa độ theo thông tin công bố. `areaPoint` đánh dấu vị trí khu vực cần xác nhận trước khi đến. |
| GET | `/artisans/:id` | Công khai. |
| GET, PATCH | `/artisans/me` | ARTISAN; PATCH gửi `expectedVersion` bằng `reviewVersion` từ GET. Hồ sơ đã đổi trả `409 WORKSHOP_CHANGED`. Xưởng đã duyệt gửi thay đổi tên, địa chỉ và tọa độ vào `pendingIdentity`. Dữ liệu công khai đổi sau khi Admin duyệt. |
| POST | `/artisans/me/resubmit` | ARTISAN; đưa hồ sơ đã bị từ chối về hàng chờ duyệt. |
| POST, DELETE | `/artisans/me/certificates`, `/artisans/me/certificates/:id` | ARTISAN; thêm hoặc xóa chứng nhận. |
| POST | `/media/images` | BUYER, ARTISAN hoặc ADMIN; multipart `images`, tối đa 4 ảnh JPEG/PNG/WebP, mỗi ảnh tối đa 5 MB. BUYER có thể tải ảnh đính kèm công khai cho yêu cầu/báo giá hoặc chào giá khi không gửi `batchId`. Tham số riêng `?batchId=...` chỉ dành cho ARTISAN và chỉ hợp lệ với lô đang sản xuất của xưởng đó. |
| GET | `/media/batches/:id/:filename`, `/media/batches/:id/legacy/:filename` | Công khai ảnh đã gắn vào công đoạn của lô đang sản xuất hoặc đã hoàn thành. Ảnh chưa gắn, đã gỡ hoặc thuộc lô đã hủy trả 404. |
| GET | `/traceability/purchased/:code` | BUYER có đơn sỉ hoặc dòng đơn lẻ liên kết với lô. API này kiểm tra lịch sử mua hàng, xem nhật ký lô của đơn kể cả khi sản phẩm đã ẩn. |
| GET | `/traceability/batches/:code/timeline`, `/traceability/batches/:code/qr` | Công khai nhật ký và QR PNG theo mã lô, không phân biệt hoa thường. Đường dẫn cũ `/traceability/private/:code/timeline` và `/traceability/private/:code/qr` vẫn dùng được. Lô đã hủy hoặc không tồn tại trả 404. |
| GET | `/traceability/product-guide/:slug/lots` | Các lô đang sản xuất và đã hoàn thành của sản phẩm, mới nhất trước. |
| GET | `/traceability/product-guide/:slug/qr` | QR sản phẩm mở `/trace/product/:slug`, có nhật ký thực tế của lô mới nhất có công đoạn, liên kết tới từng lô và quy trình mẫu. |
| GET, POST | `/traceability/mine`, `/traceability/batches` | ARTISAN; danh sách lô của mình (`productId`, `assignmentId`, `page`, `limit`) hoặc tạo lô cho sản phẩm của mình. Lô lưu thứ tự công đoạn tại lúc tạo. |
| POST, PUT | `/traceability/batches/:id/logs`, `/traceability/batches/:id/logs/:logId` | ARTISAN sở hữu; gửi `stepOrder` khi thêm công đoạn theo thứ tự lô. PUT gửi `expectedRevision` bằng `revision` của công đoạn. Nếu có thay đổi, API trả `409 LOG_CHANGED`. Có thể sửa tên, ghi chú, ảnh và `loggedOn` của lô đang sản xuất. Ngày theo `YYYY-MM-DD`, không vượt hôm nay và phải theo thứ tự công đoạn tại Việt Nam. Lô nhận URL ảnh đã tải cho chính lô đó. |
| POST | `/traceability/batches/:id/complete` | ARTISAN sở hữu; hoàn thành sau khi ghi đủ công đoạn theo quy trình của lô. |
| POST | `/traceability/batches/:id/cancel` | ARTISAN sở hữu; hủy lô của đơn sỉ khi phân công còn `IN_PRODUCTION`. Số lượng của lô hủy được sử dụng để tạo lô thay thế. |
| GET | `/news`, `/news/:slug` | Công khai; danh sách hỗ trợ `page`, `limit`, `category`. |
| GET, POST | `/news/admin/list`, `/news` | ADMIN; danh sách quản trị và đăng tin. Khi gửi `publishedAt: null` sẽ tạo bản nháp chưa xuất bản; bỏ qua `publishedAt` sẽ xuất bản ngay; dùng thời điểm ISO trong tương lai để lên lịch xuất bản. |
| PUT, DELETE | `/news/:id` | ADMIN thay nội dung hoặc xóa tin. Cả hai phương thức yêu cầu trường JSON `expectedVersion` bằng `revision` đã đọc. DELETE gửi `{"expectedVersion":0}` cho bản đầu tiên. Thiếu phiên bản trả `400`, tin đã đổi trả `409 NEWS_CHANGED`, tin không còn trả `404`. |
| GET | `/notifications` | Đăng nhập; `page`, `limit`. |
| GET | `/notifications/unread-count` | Đăng nhập; trả `{ unreadCount }`. |
| PATCH | `/notifications/read-all` | Đăng nhập; trong một giao dịch đánh dấu tất cả thông báo chưa đọc của tài khoản là đã đọc và trả `{ updatedCount, unreadCount }`, trong đó `unreadCount` là số chưa đọc còn lại sau cập nhật. |
| GET | `/notifications/stream` | Đăng nhập; kênh SSE (`text/event-stream`) đẩy sự kiện thời gian thực (`connected`, `notification`, `unread-count`, `revoked`). Phản hồi `Cache-Control: private, no-store`. |
| PATCH | `/notifications/:id/read` | Đăng nhập; trong một giao dịch đánh dấu thông báo là đã đọc nếu thông báo thuộc tài khoản và còn chưa đọc. Trả `{ updated, unreadCount }`; `updated: false` nếu không tìm thấy hoặc đã đọc, và `unreadCount` là số chưa đọc còn lại sau cập nhật. |
| GET | `/retail/cart` | BUYER; `product.isAvailable` cho biết sản phẩm còn được phép bán. Đối chiếu số lượng với `stockQuantity`. |
| PUT | `/retail/cart/:id` | BUYER; `quantity` nguyên, 0 xóa mục. Có thể giảm số lượng mục đã lưu khi tồn kho giảm. `id` là mã sản phẩm. `409 INSUFFICIENT_STOCK` khi số lượng vượt tồn kho hoặc sản phẩm không còn được bán. |
| POST | `/retail/checkout` | BUYER; gửi `recipientName`, `recipientPhone`, `shippingAddress` (tối thiểu 8 ký tự sau khi cắt khoảng trắng), `confirmedItems: [{ productId, saleUnit, unitPrice, quantity }]` và tùy chọn `shippingNote`, `paymentMethod`. Đơn giá là chuỗi thập phân lấy từ giỏ. `409 CART_CHANGED` yêu cầu tải lại giỏ và xác nhận lại giá, số lượng và đơn vị bán. Thiếu `saleUnit` cũng gây xung đột. |
| GET | `/retail/orders`, `/retail/orders/:id` | BUYER; chỉ đơn của mình, có tiến độ từng xưởng trong `fulfillments`. Danh sách hỗ trợ `page`, `limit`. |
| GET | `/retail/sales`, `/retail/admin/orders` | Hỗ trợ `page`, `limit`, `status`. ARTISAN nhận mặt hàng và trạng thái của xưởng mình. ADMIN nhận toàn bộ mặt hàng, thông tin giao nhận và trạng thái theo từng xưởng. |
| PATCH | `/retail/orders/:id/workshops/:artisanId/status` | ARTISAN cập nhật phần đơn của mình, ADMIN cập nhật từng xưởng. Chuyển `CONFIRMED → SHIPPING → DELIVERED` hoặc `CANCELLED` khi phần hàng chưa giao và chưa thu tiền. Xác nhận `paymentCollected: true` khi đã nhận tiền. |
| PATCH | `/retail/orders/:id/status` | ARTISAN phụ trách toàn bộ đơn hoặc ADMIN cập nhật trạng thái; BUYER có thể hủy đơn chưa thanh toán đang chờ. Khi giao hàng, gửi `{ status: "DELIVERED", paymentCollected: true }` sau khi đã thu tiền. |
| GET | `/wholesale/quotes`, `/wholesale/quotes/:id` | BUYER; chỉ yêu cầu của mình; danh sách hỗ trợ `page`, `limit`. |
| GET | `/wholesale/journals` | BUYER xem danh sách đơn của mình đã chốt, đang sản xuất hoặc đã giao. Phân trang bằng `page`, `limit`. Mỗi lô có số công đoạn, cập nhật gần nhất và quy trình của xưởng. |
| GET | `/wholesale/quotes/:id/journal` | BUYER sở hữu đơn đã chốt, đang sản xuất hoặc đã giao. Trả về các xưởng được giao và danh sách lô. |
| POST | `/wholesale/quotes` | BUYER; `title`, `specifications`, `targetQuantity`, `deadline` dạng `YYYY-MM-DD`, tùy chọn `artisanIds` để chọn nhiều xưởng hoặc `targetArtisanId` để chọn một xưởng, cùng `maxBudget`, `preferredWeaveType`, `attachmentUrls`, `bidDeadline`, và `submitMode` (`DRAFT` mặc định để lưu bản nháp, `SEND` để gửi thẳng tới xưởng đã chọn hoặc mở chào giá; nếu không chọn xưởng và có `preferredWeaveType`, chỉ gửi tới xưởng đủ điều kiện có sản phẩm đã công bố cùng loại lụa theo danh mục, không đảm bảo công suất; nếu không có xưởng phù hợp trả `409 NO_MATCHING_WORKSHOPS`; `DISPATCH` chuyển ngay sang `PENDING_DISPATCH` nhờ Ban quản lý điều phối — không kết hợp với `artisanIds`/`targetArtisanId`). |
| PATCH | `/wholesale/quotes/:id` | BUYER sửa bản nháp. `deadline` là ngày cần hàng. `bidDeadline` (tùy chọn, `YYYY-MM-DD`) là hạn nhận báo giá: từ hôm nay trở đi và không sau ngày cần hàng, sai trả `400 VALIDATION_ERROR` ở trường `bidDeadline`. Bỏ qua trường để giữ giá trị đã lưu, gửi `null` để bỏ. Không có hạn riêng thì nhận báo giá đến hết ngày cần hàng. |
| POST | `/wholesale/quotes/:id/send` | BUYER sở hữu bản nháp gửi `expectedVersion` bằng `revision` của bản nháp. Phiên bản cũ trả `409 DRAFT_CHANGED`. Hệ thống gửi tới xưởng đã chọn, hoặc nếu chưa chọn xưởng mà có `preferredWeaveType` thì gửi cho các xưởng đủ điều kiện có sản phẩm đã công bố cùng loại lụa (snapshot danh sách ở thời điểm gửi); nếu không có xưởng phù hợp trả `409 NO_MATCHING_WORKSHOPS` và giữ bản nháp; bản nháp không loại lụa cũ vẫn gửi rộng như trước. |
| PATCH | `/wholesale/quotes/:id/workshops` | BUYER sở hữu bản nháp. Gửi `expectedVersion` bằng `revision` hiện tại cùng danh sách xưởng. Phiên bản cũ trả `409 DRAFT_CHANGED`. Đọc lại bản nháp sau khi lưu để lấy phiên bản tiếp theo. Dùng `artisanIds: []` để bỏ chọn xưởng và chuyển sang luồng nhờ điều phối. |
| POST | `/wholesale/quotes/:id/request-dispatch` | BUYER sở hữu bản nháp chuyển sang `PENDING_DISPATCH` để Ban quản lý nhận điều phối. |
| POST | `/wholesale/quotes/:id/dispatch` | ADMIN điều phối yêu cầu `PENDING_DISPATCH` tới danh sách `artisanIds` đủ điều kiện. |
| POST | `/wholesale/quotes/:id/close-dispatch` | ADMIN đóng yêu cầu `PENDING_DISPATCH` đã quá hạn. |
| GET | `/wholesale/open-quotes`, `/wholesale/assignments` | ARTISAN đã duyệt; hỗ trợ `page`, `limit`. Dùng `view=mine` ở `open-quotes` để xem yêu cầu đã chào giá, kể cả khi thầu đã đóng. |
| GET | `/wholesale/open-quotes/:id` | ARTISAN đã duyệt và thuộc phạm vi yêu cầu đang mở hoặc đã gửi báo giá cho yêu cầu đó. Chỉ trả báo giá của xưởng đang đăng nhập. |
| POST, PATCH | `/wholesale/quotes/:id/bids` | ARTISAN chào giá cho toàn bộ số lượng với `proposedPrice`, `proposedCompletionDays`, `maxQuantity` (số nguyên từ 1 đến `targetQuantity`), `earliestStartDate` (`YYYY-MM-DD`, từ hôm nay trở đi) và tùy chọn `note`, `sampleImages`. Khi sửa báo giá đã gửi, kèm `expectedRevision`. Báo giá đóng sau hạn nhận báo giá (`409`). Báo giá cũ có thể mang `maxQuantity`, `earliestStartDate` bằng `null` (chưa khai) và không bị chặn vì thiếu. |
| POST | `/wholesale/quotes/:id/bids/withdraw` | ARTISAN gửi `expectedRevision` để rút báo giá trước hạn nhận báo giá; không cần số lượng hay ngày bắt đầu. |
| POST | `/wholesale/quotes/:id/accept` | BUYER gửi `bidIds`, `bidVersions` ánh xạ ID báo giá đến `revision` đã xem. Chấp nhận được đến hết ngày cần hàng, kể cả sau hạn nhận báo giá. Gửi `allocations: [{ bidId, quantity }]` để tự chia và giao ngay. Bỏ `allocations` để nhờ Ban quản lý đề xuất: yêu cầu chuyển `BUYER_ACCEPTED`, chưa có phân công; vẫn kiểm tra ngân sách với một báo giá và phải tồn tại cách chia nằm trong số lượng đã khai và ngân sách. `acknowledgeLateDelivery: true` xác nhận giao trễ khi tự chia. |
| POST | `/wholesale/quotes/:id/allocation-response` | BUYER trả lời đề xuất chia: `{ expectedVersion, approve, reason?, acknowledgeLateDelivery? }`; `reason` (tối đa 500 ký tự) bắt buộc khi `approve: false`. Đồng ý: kiểm tra lại xưởng, phiên bản và giá báo giá, số lượng, ngân sách, tổng tiền trong một giao dịch rồi mới tạo phân công. Từ chối: xóa đề xuất để Ban quản lý đề xuất lại. Phiên bản cũ hoặc đã trả lời trả `409 QUOTE_CHANGED`. |
| GET | `/wholesale/admin/quotes` | ADMIN; xem yêu cầu đã gửi, báo giá và phân công. Lọc `status`, mặc định `BUYER_ACCEPTED`; hỗ trợ `page`, `limit`. |
| POST | `/wholesale/quotes/:id/assignments` | ADMIN đề xuất chia: `allocations: [{ bidId, quantity }]`. Không tạo phân công; trả `201` với `data: { items: [{ bidId, bidRevision, workshopName, quantity, price, expectedDeliveryDate }], total }` (cũng là `allocationProposal` trong chi tiết yêu cầu) và báo cho người mua. Đang có đề xuất chờ trả lời trả `409 QUOTE_CHANGED`. Xưởng không thấy đề xuất hay giá của xưởng khác. |
| PATCH | `/wholesale/assignments/:id` | ARTISAN phụ trách; `status`: `IN_PRODUCTION`, `READY_FOR_DELIVERY`, `COMPLETED` theo thứ tự. Để sẵn sàng giao, các lô phải hoàn thành và tổng số lượng phải bằng số lượng được phân công. |
| POST | `/reviews` | BUYER; `targetType`, `artisanId`, `rating`, `comment`, một trong `retailOrderId` hoặc `quotationRequestId`; `productId` bắt buộc cho PRODUCT. |
| GET | `/reviews/products/:slug`, `/reviews/artisans/:id` | Công khai; đánh giá sản phẩm hoặc xưởng được công bố. Trả `summary` (điểm trung bình, số đánh giá) và `pagination` cùng `data`. |
| GET | `/admin/analytics` | ADMIN; thống kê tổng quan Ban quản lý (`days`: `7`, `30`, `90`, hoặc `365`, mặc định `30`): xưởng theo trạng thái, đơn & doanh thu bán lẻ theo trạng thái/ngày, luồng đặt sỉ, top xưởng và chỉ số cần xử lý. Các chỉ số `retail`, `wholesale` và `topWorkshops` được giới hạn trong khoảng `periodStart`..`periodEnd`. Các snapshot `workshops`, `platform` và `actionRequired` phản ánh trạng thái hiện tại (live), không bị giới hạn bởi khoảng thời gian báo cáo. |
| GET | `/admin/analytics/export` | ADMIN; tải báo cáo tổng hợp (`format`: `csv` hoặc `json`, `days`: `7`/`30`/`90`/`365`), trả `Content-Disposition: attachment`. |
| GET, POST | `/admin/artisans` | ADMIN; lọc `status` theo `PENDING`, `APPROVED`, `SUSPENDED`, `REJECTED` hoặc `IDENTITY_REVIEW`, hoặc cấp tài khoản nghệ nhân (có thể kèm `username` tùy chọn 3–32 ký tự) với hồ sơ `PENDING`. |
| GET | `/admin/artisans/pending` | ADMIN; danh sách hồ sơ chờ duyệt. |
| GET | `/admin/artisans/:id` | ADMIN; thông tin hồ sơ, ảnh xưởng và chứng nhận, gồm cả hồ sơ chờ duyệt. |
| PATCH | `/admin/artisans/:id/verification` | ADMIN gửi `expectedVersion` lấy từ `reviewVersion` của bản hồ sơ đã xem. `status: "REJECTED"` cần kèm `reason`. |
| PATCH | `/admin/artisans/:id/suspension` | ADMIN; `isSuspended: true` để đình chỉ, `false` để mở lại xưởng đã duyệt. |

Không gửi `userId` trong body: API lấy danh tính và vai trò từ token đã kiểm tra. Các URL ảnh trong các body nêu trên phải là HTTP hoặc HTTPS. Xung đột trạng thái, bản ghi trùng hoặc tồn kho trả `409`; xác thực và phân quyền trả `401` và `403`. Giao dịch serializable có thể thất bại khi cạnh tranh: người dùng nên tải lại giỏ trước khi thử checkout lần nữa.

Lưu ảnh trên ổ đĩa bền vững tại `UPLOAD_DIR`. QR lô trỏ tới `/trace/batch/:code`. Mã đã in dùng `/trace/private/:code` vẫn mở công khai. Cả hai hiển thị tên xưởng, sản phẩm, công đoạn, thời gian, mô tả và ảnh, kể cả các lô đã có trước khi nâng cấp. Không nhập dữ liệu cá nhân vào ghi chú hoặc ảnh. Khi quét bằng điện thoại, cấu hình `QR_BASE_URL` trỏ tới địa chỉ mà điện thoại truy cập được, ví dụ `https://vcraft.example/trace`. Nếu đổi tên miền, tạo lại QR hoặc giữ chuyển hướng từ tên miền cũ.

Sau migration `quote_recipients`, chạy lại `grant-runtime.sql` theo README để tài khoản ứng dụng có quyền trên bảng mới. Chỉ người mua tạo yêu cầu mới có quyền xem bản nháp. Khi Ban quản lý gửi yêu cầu tới một nhóm, quyền xem và chào giá thuộc các xưởng được mời và đủ điều kiện. Khi xưởng bị đình chỉ, sản phẩm và hồ sơ xưởng tạm ẩn khỏi danh mục công khai, đồng thời API chặn sản phẩm mới, lô độc lập mới, checkout và chào giá mới. Nghệ nhân vẫn có thể đăng nhập, xem sản phẩm xưởng khác, xem lịch sử báo giá và xử lý đơn đã được phân công. Người mua vẫn xem được nhật ký các lô đã đặt bằng tài khoản của mình. Nội dung tin tức và đánh giá là dữ liệu người dùng; frontend cần hiển thị dưới dạng văn bản hoặc làm sạch HTML trước khi render.

Checkout hỗ trợ `COD` và `BANK_TRANSFER`, tạo đơn `UNPAID`. Phương thức thanh toán khác trả `422 PAYMENT_METHOD_UNAVAILABLE`. Mỗi xưởng xác nhận giao và đã nhận tiền cho phần hàng của mình. Khi hủy một phần chưa giao và chưa thu tiền, hệ thống hoàn tồn kho của phần đó và tính lại tổng tiền, trạng thái giao và thu tiền dựa trên các phần còn hiệu lực. Đánh giá xác minh chỉ dành cho các phần đã giao của đơn đã thanh toán. Với sản phẩm đặt sỉ, lô tương ứng phải hoàn thành.

Ngày giao dự kiến = ngày muộn hơn giữa ngày chốt (giờ Việt Nam) và `earliestStartDate`, cộng `proposedCompletionDays`; được lưu ở `expectedDeliveryDate` của phân công (`null` với phân công cũ). Nếu có phần giao sau ngày cần hàng mà thiếu `acknowledgeLateDelivery: true`, `accept` (có `allocations`) và `allocation-response` trả `409 LATE_DELIVERY_CONFIRMATION_REQUIRED` kèm `error.details: { neededBy, parts: [{ bidId, workshopName, expectedDeliveryDate, daysLate }] }`. Chia vượt `maxQuantity` trả `409 CAPACITY_EXCEEDED`. Trong chi tiết yêu cầu của người mua, `recipients`, `bids` và `targetArtisan` có `matchReason` giải thích xưởng có hay chưa có sản phẩm cùng loại lụa đang đăng bán; người mua vẫn được tự chọn xưởng khác loại. `GET /artisans` trả thêm `weaveTypes` (loại lụa của sản phẩm đã công bố).

Giá phân công mới được tính bằng giá chào cho toàn bộ đơn nhân tỷ lệ số lượng của xưởng, làm tròn đến 0,01 ₫. Khi có ngân sách tối đa, tổng giá phân công phải nằm trong ngân sách. Sau migration `resolve_business_findings`, chạy lại `grant-runtime.sql` nếu tài khoản vận hành cần cấp quyền bảng. Thư mục `private-batches` trong `UPLOAD_DIR` được phục vụ qua API xác thực.

## Nâng cấp ứng dụng từ c3f0ff7

Áp dụng hai migration `20261220000100_guard_stale_writes` và `20261220000200_retail_line_history` trước khi chạy API mới. Tạo lại Prisma Client và cập nhật frontend cùng phiên bản. Tải lại các tab cũ. Thiếu trường phiên bản bắt buộc trả HTTP 400. Khi gặp HTTP 409, đọc lại bản ghi và để người dùng kiểm tra trước khi gửi lại.

- Dòng đơn mới lưu tên và đơn vị tại thời điểm mua. Đơn cũ có thể thiếu hai giá trị này. Giao diện ghi rõ khi dùng thông tin sản phẩm hiện tại.
- Trong chi tiết yêu cầu, `available` cho biết xưởng còn đủ điều kiện nhận việc mới hay không. Chốt hoặc phân công khi xưởng mất điều kiện trả `409 ARTISAN_UNAVAILABLE`.
- `retail.paidRevenue` cộng phần đã thu theo xưởng. `platform.draftCount` đếm toàn bộ nháp hiện có, còn `wholesale.draftCount` giới hạn theo kỳ. Số chờ phân công chỉ tính yêu cầu đã chốt chưa giao việc. Điểm công khai bằng `null` khi chưa có lượt đánh giá hiển thị.

## Nâng cấp quy tắc đặt sỉ

Áp dụng migration `20261229000000_wholesale_allocation_rules` (chỉ thêm cột, không đổi dữ liệu cũ) trước khi chạy API mới, tạo lại Prisma Client và cập nhật frontend cùng phiên bản. Client gửi báo giá phải bổ sung `maxQuantity` và `earliestStartDate`. Yêu cầu `BUYER_ACCEPTED` chưa phân công đi theo luồng đề xuất và xác nhận mới.

## Cập nhật truy xuất lô công khai

Áp dụng migration `20261220000300_retail_item_lots` bằng `npm run db:migrate`, chạy `npm run db:generate` và cấp lại quyền cho tài khoản ứng dụng bằng `database/postgresql/grant-runtime.sql` nếu dùng vai trò tách biệt. Khởi động lại máy chủ với frontend và backend cùng phiên bản.

Dòng đơn bán lẻ trả `lots` chứa số lượng và `batch.batchCode`. Khi đặt hàng, hệ thống phân bổ từ các lô bán lẻ đã hoàn thành theo thứ tự hoàn thành, không dùng lô dành cho đơn sỉ. Hủy hàng sẽ giải phóng phân bổ tương ứng. Tồn kho chưa ghi lô vẫn có thể bán. Không tự suy đoán lô cho đơn cũ. Chỉ chủ xưởng hợp lệ mới được ghi nhật ký và tải ảnh cho lô.
