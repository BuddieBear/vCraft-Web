# Phase 1 — Ngăn ghi đè từ tab cũ

**ISSUES · 01, 10, 11, 16** trên nhánh `fix/business-flows-c3f0ff7`, HEAD `c3f0ff76dac37f91f9033e56f2f7be341c9f5049`. Đọc tĩnh UI, API, Prisma và test tích hợp, đối chiếu [báo cáo QA](kiem-tra-nghiep-vu-c3f0ff7.md#L32-L57). Chưa chạy test hay tái hiện trực tiếp. Không có mục bị chặn.

## 01 — Gửi sai phạm vi

[UI:324–358](../frontend/src/pages/wholesale/buyer.js#L324-L358) xác nhận gửi rộng dựa trên danh sách đã tải. POST /send chỉ truyền ID qua [route:36–38](../backend/src/routes/wholesale.routes.js#L36-L38), [controller:36–43](../backend/src/controllers/wholesale.controller.js#L36-L43) và [service:119–127](../backend/src/services/wholesale.service.js#L119-L127). [PATCH:252–260](../backend/src/repositories/wholesale.repository.js#L252-L260) thay người nhận và xóa targetArtisanId. [POST:293–315](../backend/src/repositories/wholesale.repository.js#L293-L315) khóa rồi đọc lại. Khi danh sách rỗng và không có loại lụa, [truy vấn:183–200](../backend/src/repositories/wholesale.repository.js#L183-L200) chọn mọi xưởng đủ điều kiện.

**Đề xuất** gửi expectedVersion lấy từ bản nháp khi mở trang, kiểm tra sau lockQuote trên cả PATCH và POST, tăng phiên bản khi lưu danh sách. Hoặc so tập ID đã xác nhận, kể cả targetArtisanId, cùng chế độ gửi và loại lụa. Không cố định trước các xưởng khớp tự động vì [API:63–64](api.md#L63-L64) chốt lúc gửi.

**Test** [E2E:256–266](../backend/tests/integration/wholesale-batch-e2e.test.js#L256-L266) PATCH chỉ có artisanIds, trả 204 rồi POST không body. Nếu dùng phiên bản, cần tải lại sau 204. Cập nhật cả [lời gọi service trực tiếp:75–81](../backend/tests/integration/commerce.test.js#L75-L81). Thử A→rỗng và A→B, tab cũ nhận 409, vẫn DRAFT, không phát thông báo. Xác nhận lại thì gửi được. Giữ [ca không khớp:62](../backend/tests/integration/workshop-matching.test.js#L62).

## 10 — Mất yêu cầu đổi tên xưởng

[Form:207–219](../frontend/src/pages/my-workshop.page.js#L207-L219) gửi cả tên, địa chỉ dù chỉ sửa giờ. [PATCH /artisans/me:33](../backend/src/routes/artisans.routes.js#L33) dùng schema strict, [service:20–21](../backend/src/services/artisans.service.js#L20-L21) chuyển dữ liệu trực tiếp. [Repository:52–87](../backend/src/repositories/artisans.repository.js#L52-L87) khóa và đọc lại, nhưng các trường gửi lên ghi đè pendingIdentity sau khi hợp nhất. Nếu trùng hồ sơ công khai, pendingIdentity thành DbNull. PATCH chỉ có openingHours vẫn giữ tên chờ duyệt.

**Đề xuất** dùng [reviewVersion hiện có:247](../prisma/schema.prisma#L247) làm expectedVersion, tách khỏi dữ liệu Prisma, so sau khóa trước khi tăng. UI chỉ gửi trường đổi so với giá trị ban đầu gồm cả phần chờ duyệt. Không chấp nhận PATCH chỉ có phiên bản.

**Test** [hồ sơ:218–232](../backend/tests/integration/artisan-workshop-1-10.test.js#L218-L232) cho phép chủ động gửi lại định danh công khai để hủy yêu cầu. Giữ hành vi đó với phiên bản mới. Sau A đổi tên, B gửi form cũ phải nhận 409, tên chờ và phiên bản không đổi. Tải lại rồi chỉ sửa giờ phải thành công. [Test hiện có:405–406](../backend/tests/integration/features.test.js#L405-L406) kiểm tra phiên bản phía Admin.

## 11 — Ghi đè công đoạn

[UI:295–302](../frontend/src/pages/wholesale/artisan.js#L295-L302) gửi [toàn bộ nội dung và ảnh:345–367](../frontend/src/pages/wholesale/artisan.js#L345-L367). [PUT /traceability/batches/:id/logs/:logId:59–71](../backend/src/routes/traceability.routes.js#L59-L71) dùng logContent strict, [service:71–74](../backend/src/services/traceability.service.js#L71-L74) chuyển ngày. [Repository:188–197](../backend/src/repositories/traceability.repository.js#L188-L197) khóa lô nhưng cập nhật theo ID. [BatchLog:373–388](../prisma/schema.prisma#L373-L388) có createdAt và loggedAt, thiếu updatedAt và phiên bản.

**Đề xuất** thêm migration version số nguyên mặc định 0 từng công đoạn. [Danh sách của xưởng:116–129](../backend/src/repositories/traceability.repository.js#L116-L129) và [privateLog:26–31](../backend/src/repositories/traceability.repository.js#L26-L31) đã chuyển tiếp trường bản ghi. Mở rộng riêng schema PUT, kiểm tra sau quyền sở hữu trước xử lý ảnh, tăng phiên bản cùng lần ghi.

**Test** [PUT cũ:543–556](../backend/tests/integration/wholesale-batch-e2e.test.js#L543-L556) thiếu phiên bản. Hai PUT cùng phiên bản chỉ một thành công, bên thua nhận 409, mô tả và ảnh bên thắng còn nguyên. Giữ [kiểm tra ảnh và quyền:569–571](../backend/tests/integration/features.test.js#L569-L571), POST tạo mới và sửa công đoạn khác độc lập.

## 16 — Tái xuất bản tin đã gỡ

[Form:307–323](../frontend/src/pages/news.page.js#L307-L323) giữ bài cũ, [lưu:481–510](../frontend/src/pages/news.page.js#L481-L510) gửi cả content và publishedAt khi ghim. [PUT /news/:id:20–26](../backend/src/routes/news.routes.js#L20-L26) dùng chung schema strict với POST. [Service:16–19](../backend/src/services/news.service.js#L16-L19) coi kết quả rỗng là 404. [Repository:53–59](../backend/src/repositories/news.repository.js#L53-L59) lọc duy nhất ID rồi ghi audit. [Guest:30–34](../backend/src/repositories/news.repository.js#L30-L34) đọc lại được khi publishedAt đã đến hạn.

**Đề xuất** dùng phiên bản số nguyên tăng nguyên tử, trả trong [danh sách Admin:37–44](../backend/src/repositories/news.repository.js#L37-L44). Chỉ thêm expectedVersion cho PUT, lấy từ bài đang sửa. Lọc ID và phiên bản trong updateMany. Nếu không cập nhật được, phân biệt bài đã xóa (404) và xung đột (409), không ghi NEWS_UPDATED.

**Test** [PUT hiện tại:173–187](../backend/tests/integration/admin-dashboard-news-1-11.test.js#L173-L187) thiếu phiên bản. A gỡ và sửa nội dung, B ghim bản cũ phải nhận 409. Guest vẫn 404, nội dung mới và số audit giữ nguyên. Kiểm tra lại [trùng slug:801–804](../backend/tests/integration/features.test.js#L801-L804).

## Tương thích

Không thể phân biệt thao tác cũ và ý định mới khi request giống hệt nhau. Đề xuất bắt buộc điều kiện phiên bản cho các thao tác trên, cập nhật đồng bộ UI, [tài liệu API:32–64](api.md#L32-L64) và test. Có thể dùng If-Match để giữ cấu trúc body cũ, nhưng client vẫn phải gửi thêm header. Nếu tạm cho phép thiếu phiên bản thì client cũ vẫn có thể ghi đè. Khi xung đột, giữ nội dung người dùng đang sửa để đối chiếu, yêu cầu tải lại và xác nhận, không tự gửi lại.


## PASS

Không có luồng nào PASS hoàn toàn. Luồng 10 giữ được pendingIdentity trong một số PATCH chỉ đổi trường không định danh, nhưng vẫn có stale write ở các trường khác.

## BLOCKED

Không có. Báo cáo dựa trên mã nguồn và test cục bộ tại commit nêu trên.
