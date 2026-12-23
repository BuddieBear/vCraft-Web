# Phase 2 · Vòng đời ảnh đặt sỉ

**ISSUES** · vCraft-Web tại `e7504f289cc4525a32b6ac3de4114c2808357b7d`. Đối chiếu tĩnh roadmap, báo cáo B và mã nguồn, gồm schema, route, repository, UI và ca kiểm thử hiện có. Các mục dưới đây là thiết kế đề xuất. Số tệp, tham chiếu và xung đột dữ liệu cũ cần đo ở lần kiểm kê triển khai. [Roadmap Phase 2](roadmap-fix-bao-cao-2026-12-23.md#phase-2--vòng-đời-tệp-tải-lên) · [Báo cáo B, M18](<C:/Users/Hp/.t3/userdata/attachments/1ca2a55e-0e7a-4b2c-93c9-92e0c750e858-de7fcc40-1ceb-4ae0-9d50-f508b289ec79-md.md:172>) · [Báo cáo B, #5 và #7](<C:/Users/Hp/.t3/userdata/attachments/1ca2a55e-0e7a-4b2c-93c9-92e0c750e858-de7fcc40-1ceb-4ae0-9d50-f508b289ec79-md.md:218>)

## Phát hiện

| Mục | Đối chiếu tại SHA |
| --- | --- |
| B-M18 · Quyền xem và tệp mồ côi | Hai form đặt sỉ dùng uploader chung với nhánh mặc định trả `/uploads/<tên>.webp`. Static chỉ chặn tên không hợp lệ và ảnh lô đã ghi trong `PrivateLegacyImage`, nên trạng thái nháp hoặc quyền trên yêu cầu sỉ không tham gia quyết định đọc. Upload và lưu form là hai thao tác, còn `saveImages` chỉ dọn những tệp đã ghi trong cùng lượt upload khi lượt đó lỗi. [Upload][upload] · [Ghi tệp][save] · [Static][static] |
| B#5 · Ảnh đính kèm bản nháp | `QuotationRequest.attachmentUrls` là mảng URL. Tạo yêu cầu nhận URL áp dụng validator media chung. Sửa nháp hiện chỉ đổi xưởng và kiểm tra `revision`. URL hợp lệ về cú pháp vẫn thiếu thông tin chủ tệp và ngữ cảnh sử dụng. [Schema][quote-schema] · [Route][quote-routes] · [Sửa nháp][draft] |
| B#7 · Ảnh mẫu của xưởng | `Bid.sampleImages` cũng là mảng URL. UI lấy toàn bộ ảnh mới nếu có, ngược lại dùng mảng cũ và bỏ trường nếu mảng rỗng. Backend đã hỗ trợ mảng rỗng và có `expectedRevision` khi sửa, nhưng chưa có thao tác giữ/gỡ từng ảnh trên form. [Schema][quote-schema] · [Form xưởng][artisan-ui] · [Ghi báo giá][bid] |

## Hợp đồng API và quyền

- Dùng `POST /api/media/wholesale-images` với mục đích `QUOTE_ATTACHMENT` hoặc `BID_SAMPLE` và `quoteId` bắt buộc với ảnh mẫu. Buyer được tải trước khi tạo yêu cầu. Nếu đã có mã nháp, xác minh chủ sở hữu và `DRAFT`. Với Artisan, kiểm tra điều kiện tạo/sửa báo giá trước khi parse multipart, rồi kiểm tra lại khi gắn ảnh. Tái sử dụng Multer, rate limit và nén WebP của luồng hiện tại. Đề xuất tối đa 4 mục trong mỗi danh sách mới, kể cả liên kết ngoài, 5 MiB mỗi tệp và quota ảnh chờ theo tài khoản. Giữ quyền xem/gỡ của danh sách cũ dài hơn bốn mục, giới hạn khi thêm mới. [Giới hạn upload][upload] · [Xử lý ảnh][save] · [Điều kiện chào giá][bid] · [OWASP File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- Trả ID của ảnh và DTO có nguồn `UPLOAD` hoặc `EXTERNAL`. Ghi danh sách có thứ tự gồm ID nội bộ và, với tệp yêu cầu, liên kết ngoài HTTPS/HTTP hợp lệ. Từ chối chuỗi `/uploads/…` và URL tuyệt đối trỏ về đường dẫn upload thuộc các origin của hệ thống trong thao tác ghi mới. Tệp cũ được giữ/gỡ qua ID tham chiếu do server cấp. Với liên kết ngoài, hiển thị nguồn và cho mở theo thao tác người dùng với `noreferrer`. Máy chủ không tải hộ nội dung. [Validator URL][url] · [Form Buyer][buyer-ui]
- `GET /api/media/wholesale-images/:id` và HEAD dùng Bearer, đọc metadata và đối chiếu quyền trên bản ghi hiện tại trước khi mở tệp. Trả `401` khi phiên thiếu/hết hạn và `404` thống nhất khi không có quyền hoặc tệp không tồn tại. Đặt `Cache-Control: private, no-store` trước xác thực, dùng `image/webp` và `nosniff`. Chỉ dùng khóa tệp do server sinh trong thư mục riêng. Thêm cùng chính sách cache cho DTO có thông tin ảnh. [Xác thực hiện tại][auth] · [Chính sách response][static] · [RFC 9111 §5.2.2.5](https://www.rfc-editor.org/rfc/rfc9111.html#section-5.2.2.5)

| Đối tượng | Quyền xem đề xuất |
| --- | --- |
| Ảnh chờ gắn | Chỉ tài khoản tải lên, với phiên còn hiệu lực. Khi lưu phải khớp chủ, loại và ngữ cảnh. |
| Ảnh yêu cầu `DRAFT` | Chỉ Buyer sở hữu, kể cả khi đã chọn nơi nhận. |
| Ảnh yêu cầu `PENDING_DISPATCH` | Buyer sở hữu và Admin điều phối. |
| Ảnh yêu cầu đã gửi hoặc trong lịch sử | Buyer sở hữu, Admin và Artisan có quyền xem chi tiết yêu cầu hiện tại. Dùng cùng điều kiện mở chào giá, hạn chót, xưởng đích, người nhận và nhánh xem lịch sử qua báo giá của chính xưởng. Xưởng bị đình chỉ chỉ có nhánh lịch sử theo hành vi hiện tại. |
| Ảnh mẫu đã gắn báo giá | Buyer sở hữu yêu cầu, Artisan sở hữu báo giá và Admin được xem hồ sơ đã gửi. Xưởng cùng được mời chỉ được xem ảnh mẫu của chính mình. Giữ quyền đọc lịch sử theo bản ghi hiện còn hiển thị. |

Kiểm tra vai trò và trạng thái tài khoản hiện hành. Guest và Buyer khác đều bị từ chối. Admin hiện lọc `DRAFT` khỏi danh sách và chưa lấy ảnh mẫu trong projection. Khi thêm DTO cho Admin, áp dụng cùng điều kiện với route đọc tệp. Luồng ảnh chứng minh công đoạn đi theo quyền công bố của nhật ký lô. [Quyền hiện tại][visibility] · [Truy vấn Admin][admin] · [Ảnh công đoạn][batch]

## Lưu trữ và nhất quán

1. Trên PostgreSQL, thêm metadata ảnh riêng gồm UUID, `ownerUserId`, mục đích, mã yêu cầu dự kiến nếu có, khóa lưu trữ duy nhất, kích thước, MIME và thời điểm tạo/hết hạn. Liên kết có thứ tự với `QuotationRequest` hoặc `Bid` bằng FK, kèm ràng buộc loại và mỗi ảnh mới chỉ thuộc một bản ghi. Lưu liên kết ngoài theo loại riêng hoặc trong danh sách tham chiếu có cấu trúc. Giữ cột URL cũ trong thời gian chuyển đổi. Schema MySQL hiện thiếu các model đặt sỉ. [Schema PostgreSQL][quote-schema] · [Schema MySQL][mysql] · [Adapter][adapter]
2. Dùng thư mục riêng ngoài root static, trên ổ bền vững. Docker VPS hiện chỉ mount `uploads:/app/storage/uploads`, nên thêm volume riêng cho ảnh đặt sỉ, sao lưu cùng PostgreSQL và volume ảnh cũ. Ghi qua tệp tạm rồi đổi tên trong cùng filesystem, báo thành công sau khi metadata ở trạng thái chờ gắn đã lưu. Dùng khóa idempotency theo chủ và mục đích cho retry upload, ràng buộc cùng nội dung. Đối soát tệp tạm, tệp đã ghi thiếu metadata và metadata có tệp thiếu sau crash. [Cấu hình storage][storage] · [Dockerfile][docker] · [Compose VPS][volume] · [Proxy][proxy]
3. Thêm `PATCH /api/wholesale/quotes/:id/attachments` cho Buyer sở hữu `DRAFT`, kèm `expectedVersion`. Dùng transaction và khóa yêu cầu hiện có. Áp dụng cùng `revision` với đổi xưởng/gửi nháp và yêu cầu gửi BQL cũng truyền version. Trong `PATCH` báo giá, trường ảnh vắng mặt giữ nguyên, `[]` gỡ hết, danh sách rõ ràng giữ đúng thứ tự. Lưu các tham chiếu mới, đánh dấu ảnh bị gỡ để dọn sau commit, kiểm tra phiên bản và điều kiện nghiệp vụ trong cùng transaction. Khi xung đột trả `409`. Nếu mất phản hồi sau commit, tải lại hoặc đối chiếu khóa idempotency trước khi gửi lại. [Khóa và gửi nháp][draft] · [Route gửi BQL][quote-routes] · [Sửa báo giá][bid]

## Kiểm kê, chuyển ảnh cũ và dọn an toàn

1. Dry run mặc định. Lập số lượng tham chiếu trên mọi trạng thái, gồm avatar, ảnh bìa/gallery xưởng, chứng nhận, danh mục, sản phẩm, đánh giá, tin cộng đồng, ảnh công đoạn và hai mảng ảnh đặt sỉ. Tính cả ảnh lô có đường dẫn theo batch và `PrivateLegacyImage`. Chuẩn hóa URL tương đối và URL tuyệt đối trên origin do hệ thống quản lý. Tách file đang dùng, dùng chung, thiếu trên đĩa, chờ gắn, ứng viên mồ côi và mục chưa xác định. Đối chiếu tham chiếu ngoài DB nếu có. Nội dung tin hiện render bằng `textContent`. [Schema][inventory] · [Ảnh lô cũ][legacy] · [Tin cộng đồng][news]
2. Chụp bản sao nhất quán DB và các volume. Khi chuyển dữ liệu, khóa các luồng ghi liên quan hoặc dùng cửa sổ bảo trì. Với ảnh đặt sỉ cũ dùng riêng, sao chép và kiểm tra hash, cập nhật tham chiếu riêng rồi chặn URL cũ ngay lúc chuyển quyền tại origin. Mở lại ứng dụng sau khi kiểm tra DB, tệp và chặn đường dẫn cũ. Xóa cache proxy/CDN nếu có. Với tên tệp dùng chung giữa đặt sỉ và luồng có chủ đích công khai, đưa vào danh sách xử lý thủ công. Cách ly đường dẫn cũ để bảo vệ ảnh nhạy cảm và thay bằng ảnh được duyệt ở bản ghi công khai bị ảnh hưởng. Bản sao đã được tải/cached ngoài hệ thống có thể vẫn tồn tại. [Static và cache][static] · [Tiền lệ chặn ảnh lô cũ][legacy] · [RFC 9111 §5.2.2.5](https://www.rfc-editor.org/rfc/rfc9111.html#section-5.2.2.5)
3. Đề xuất giữ ảnh chờ gắn 48 giờ và cách ly ảnh đã gỡ 30 ngày, cấu hình theo môi trường. Chỉ thao tác trên file thường trong root cho phép, xác minh đường dẫn thực, bỏ qua symlink/junction và mục chưa xác định. Với ảnh riêng, khóa metadata để tranh chấp giữa gắn và dọn có một bên thắng. Khi đủ điều kiện, đánh dấu đang dọn rồi chuyển vào thư mục cách ly, lưu manifest và cho phép chạy lại sau gián đoạn. Với ảnh công khai cũ chưa có metadata, kiểm kê trước. Chỉ áp dụng dọn sau khi kiểm tra lại mọi tham chiếu trong cửa sổ dừng ghi, gồm cả khả năng phục hồi theo manifest. [Điểm phục vụ công khai][static] · [Cấu hình volume][volume]

## UI và nghiệm thu

- Buyer xem, thêm và gỡ ảnh riêng ở chi tiết nháp. Artisan xem ảnh đang lưu cạnh ảnh mới, gỡ từng mục và có thể gỡ hết. Hiện nguồn ảnh và nhóm được xem cạnh danh sách, cập nhật sau khi gửi. Gỡ trong form chỉ cập nhật lựa chọn cục bộ đến khi lưu thành công. Giữ bản ảnh đã lưu và lựa chọn đang sửa khi lỗi, cho thử lại bằng ID ảnh chờ còn hiệu lực. Với `409`, tải bản mới và cho người dùng đối chiếu trước khi ghi đè. [Form Buyer][buyer-ui] · [Chi tiết nháp][buyer-detail] · [Form xưởng][artisan-ui] · [Uploader thử lại][retry]
- Ảnh riêng dùng `requestBlob(..., { auth: true, signal })` và object URL. Hủy request và thu hồi object URL khi đổi trang, đổi tài khoản hoặc loại ảnh khỏi UI. Dùng nút xem/tải ảnh có xác thực, với lỗi và nút thử lại tại từng ảnh. CSP đã cho phép `blob:` trong `img-src`. [HTTP client][http] · [Vòng đời trang][view] · [CSP][csp]
- Trước khi triển khai, kiểm tra ma trận vai trò ở bảng trên với GET/HEAD, luồng gửi nháp trực tiếp và qua BQL, xưởng có/không được mời, đổi phiên và ảnh cũ. Chạy ca bỏ form, upload/lưu lỗi, retry sau mất phản hồi, sửa hai phiên, gỡ hết ảnh, dọn song song với lưu, tên trùng nhiều tham chiếu, symlink/junction, restart và phục hồi từ bản sao. Xác nhận ảnh storefront và ảnh nhật ký công đoạn vẫn mở đúng quyền. [E2E đặt sỉ][e2e] · [E2E QR và ảnh lô][qr-test] · [Test uploader][retry-test]

[upload]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/routes/media.routes.js#L14-L40
[save]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/services/media.service.js#L11-L41
[static]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/app.js#L35-L52
[quote-schema]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/prisma/schema.prisma#L524-L588
[quote-routes]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/routes/wholesale.routes.js#L29-L48
[draft]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/repositories/wholesale.repository.js#L268-L334
[bid]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/repositories/wholesale.repository.js#L388-L412
[visibility]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/repositories/wholesale.repository.js#L105-L136
[admin]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/repositories/wholesale.repository.js#L153-L179
[batch]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/repositories/traceability.repository.js#L72-L96
[url]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/data/media-url.js#L1-L20
[auth]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/middlewares/authenticate.js#L6-L17
[buyer-ui]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/pages/wholesale/buyer.js#L183-L243
[buyer-detail]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/pages/wholesale/buyer.js#L322-L370
[artisan-ui]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/pages/wholesale/artisan.js#L121-L176
[mysql]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/prisma/mysql/schema.prisma
[adapter]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/database/adapter.js#L13-L40
[storage]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/config/media-storage.js#L1-L16
[docker]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/Dockerfile#L19-L24
[volume]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/compose.vps.yaml#L59-L79
[proxy]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/deploy/vps/proxy.conf#L1-L12
[inventory]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/prisma/schema.prisma#L174-L672
[legacy]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/prisma/migrations/20261219000000_protect_workshop_evidence/migration.sql#L1-L8
[news]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/pages/news.page.js#L120-L130
[retry]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/api/media.js#L19-L74
[http]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/api/http.js#L82-L104
[view]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/src/pages/wholesale.page.js#L393-L432
[csp]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/src/config/browser-policy.js#L1-L14
[e2e]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/tests/integration/wholesale-batch-e2e.test.js#L244-L415
[qr-test]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/backend/tests/integration/traceability-private-qr.test.js#L17
[retry-test]: https://github.com/BuddieBear/vCraft-Web/blob/e7504f289cc4525a32b6ac3de4114c2808357b7d/frontend/tests/media-upload.test.js
