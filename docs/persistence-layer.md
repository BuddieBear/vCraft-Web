# Persistence Layer của vCraft

## Thành phần và trách nhiệm

| Thành phần | Cách dùng trong vCraft |
|---|---|
| Mô hình, ánh xạ và quan hệ | [Prisma schema](../prisma/schema.prisma) ánh xạ model `Product` sang bảng `products`, `saleUnit` sang cột `sale_unit` và mô tả quan hệ với danh mục, xưởng và lô. Prisma Client dùng các ánh xạ này để đọc và ghi PostgreSQL. [Prisma Schema v6](https://www.prisma.io/docs/orm/v6/prisma-schema/overview) · [Data Mapper](https://martinfowler.com/eaaCatalog/dataMapper.html) |
| Kết nối và quyền | [Prisma Client dùng chung](../backend/src/database/prisma.js) dùng `DATABASE_URL` với quyền runtime. Lệnh migrate và seed dùng `MIGRATION_DATABASE_URL`. Các quy tắc như quyền sở hữu sản phẩm phải được kiểm tra theo người dùng ứng dụng, vì các request dùng cùng tài khoản PostgreSQL runtime. [Thiết lập PostgreSQL](../README.md#4-khởi-tạo-postgresql-phát-triển) |
| Repository và phép chiếu dữ liệu | [Products](../backend/src/repositories/products.repository.js) đọc danh mục công khai có phân trang và tìm theo slug. [Users](../backend/src/repositories/users.repository.js) tách truy vấn thông tin xác thực có `passwordHash` khỏi truy vấn hồ sơ. [Traceability](../backend/src/repositories/traceability.repository.js) đọc lô đang sản xuất hoặc đã hoàn thành của sản phẩm công khai thuộc xưởng đã duyệt, theo thứ tự công đoạn. [Repository](https://martinfowler.com/eaaCatalog/repository.html) · [Prisma select](https://www.prisma.io/docs/orm/v6/prisma-client/queries/select-fields) |
| Giao dịch và cập nhật có điều kiện | [Product service](../backend/src/services/products.service.js) gọi [hideProductWithAudit](../backend/src/repositories/products.repository.js). Repository mở `$transaction` và truyền cùng transaction client cho repository sản phẩm và nhật ký. Thao tác ẩn chỉ sửa bản ghi còn công khai thuộc tài khoản sở hữu đang hoạt động. Cập nhật và ghi audit commit cùng nhau. Gọi lại sau khi ẩn trả `false` và không tạo thêm audit. [Unit of Work](https://martinfowler.com/eaaCatalog/unitOfWork.html) · [Prisma transactions v6](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions) |
| Tính toàn vẹn và vòng đời schema | [Migration SQL](../prisma/migrations) là lịch sử thay đổi schema. PostgreSQL thực thi khóa ngoại, ràng buộc duy nhất và `CHECK`, ví dụ `FIXED` có giá và `CONTACT` có giá `null`. [Seed](../prisma/seed.js) tạo dữ liệu mẫu Nha Xá và [kiểm thử ORM](../backend/tests/integration/orm.test.js) dựng lại database kiểm thử từ đầu. [Prisma Migrate v6](https://www.prisma.io/docs/orm/v6/prisma-migrate/understanding-prisma-migrate/overview) |
| DTO và JSON | [Presenter](../backend/src/presenters/product.presenter.js) định dạng dữ liệu cho các bên tiêu thụ. Giá `Decimal` thành chuỗi hoặc `null`, ngày giờ thành ISO 8601. CLI và HTTP dùng cùng một định dạng. [Data Transfer Object](https://martinfowler.com/eaaCatalog/dataTransferObject.html) |

## Đọc PostgreSQL thành JSON qua CLI

Chạy từ thư mục gốc, sau khi cấu hình `.env` và chạy `npm run db:generate`.

```powershell
npm run --silent db:json
npm run --silent db:json -- hong-dat
npm run --silent db:json -- hop-nang
```

Lệnh đầu xuất trang đầu của danh mục với tối đa 24 sản phẩm và thông tin phân trang. Hai lệnh sau xuất chi tiết theo slug. Khi slug không tồn tại hoặc không công khai, lệnh ghi lỗi ra stderr và trả mã thoát khác 0.

`npm run db:test` chạy [kiểm thử repository và giao dịch](../backend/tests/integration/persistence.test.js) sau khi dựng và seed database kiểm thử. Các bài kiểm tra xác nhận hồ sơ không chứa hash, timeline sắp đúng thứ tự, giao dịch lỗi hoàn tác cả hai lần ghi và hai yêu cầu ẩn đồng thời chỉ ghi một audit.

## Áp dụng vào luồng ghi tiếp theo

Migration là nguồn chuẩn cho schema PostgreSQL: các CHECK, trigger, partial index và khóa ngoại ghép có thể không được thể hiện đầy đủ trong Prisma schema. Tạo migration mới cho mọi thay đổi, không dùng `prisma db push` để thay thế lịch sử migration. Migration `20261113000000` kiểm tra sự khớp giữa sản phẩm và xưởng trong dòng đơn, đánh giá, và giữa hồ sơ thầu với yêu cầu và xưởng trong phân công. Nếu dữ liệu cũ vi phạm, migration sẽ thất bại; cần sửa dữ liệu trước khi áp dụng.

- **Auth.** Service kiểm tra mật khẩu và quyền. Repository xác thực chỉ cung cấp hash cho nội bộ. Repository hồ sơ cung cấp phép chiếu dành cho người dùng đã xác thực.
- **Checkout.** [checkoutOrder](../backend/src/repositories/retail.repository.js) trừ tồn có điều kiện, lưu giá mua và xóa các mục giỏ trong cùng giao dịch serializable. Khi giao dịch xung đột, lời gọi có thể thất bại và bên gọi cần thông báo hoặc thử lại an toàn.
- **Bidding.** [Repository đặt sỉ](../backend/src/repositories/wholesale.repository.js) khóa yêu cầu khi gửi, chào giá, chốt, phân bổ và cập nhật tiến độ. Người mua có thể chọn nhiều thầu; admin phân bổ đủ số lượng cho tất cả thầu đã chọn. Khi mọi phân công hoàn thành, yêu cầu chuyển sang DELIVERED.
- **Đánh giá.** Service chỉ xác minh đánh giá của người mua đối với đơn đã giao và đúng sản phẩm hoặc xưởng. Với đơn sỉ, đánh giá sản phẩm cần có lô liên kết với phân công đã hoàn thành. Mỗi đối tượng chỉ được đánh giá một lần cho mỗi đơn và loại đối tượng; các partial unique index thực thi quy tắc này. Giá trị `is_verified_purchase` mặc định là false, và service chỉ đặt true sau khi đối chiếu đơn.

Các service được kết nối với route và middleware xác thực trong [API](api.md). API lấy `userId` từ token đã xác thực, kiểm tra đầu vào và phân quyền tại ranh giới HTTP. Migration đánh giá mới yêu cầu sửa dữ liệu cũ không hợp lệ hoặc trùng lặp trước khi áp dụng.

Hạn báo giá nhận chuỗi ngày `YYYY-MM-DD` và được so sánh theo ngày tại Việt Nam. Các trường tiền không chấp nhận `NaN`; dữ liệu tiền cũ có giá trị này cần được sửa trước migration. Ràng buộc `chk_verified_review_order` bảo vệ các đánh giá mới hoặc được cập nhật và ngăn xóa đơn làm mất bằng chứng của đánh giá đã xác minh. Ràng buộc được thêm `NOT VALID` để giữ dữ liệu cũ; sau khi xử lý các đánh giá đã xác minh không còn tham chiếu đơn, chạy `ALTER TABLE reviews VALIDATE CONSTRAINT chk_verified_review_order`.

## Từ HTTP đến cơ sở dữ liệu

```mermaid
flowchart TD
    C[Controller] --> S[Service]
    S --> R[Repository]
    R --> P[Prisma Client]
    R --> A[Database Adapter]
    A --> G[PostgreSQL provider]
    A --> F[Portable provider]
    G --> P
    F --> P
    P --> D[(PostgreSQL)]
```

Controller nhận HTTP và trả DTO. Service quyết định nghiệp vụ. Repository đóng gói điều kiện đọc, ghi và biên giao dịch. Prisma thực hiện ánh xạ theo mô hình Data Mapper. Chẳng hạn, `prisma.product.findMany` trả các đối tượng JavaScript, còn `prisma.user.findUnique` nhận khóa duy nhất. `select` giới hạn trường trả về. Một sản phẩm có thể liên kết tới danh mục bằng `categoryId` dù tên cột là `category_id`.

Trong [checkout](../backend/src/repositories/retail.repository.js), `prisma.$transaction` cấp client `tx`. Trừ tồn, `tx.retailOrder.create` và xóa mặt hàng đã mua dùng chung client đó. Nếu bước sau lỗi, giao dịch rollback cả phần trừ tồn. Đây là tính nguyên tử. Khóa ngoại và CHECK duy trì tính nhất quán, mức cô lập Serializable bảo vệ các giao dịch cạnh tranh, và nhật ký của hệ quản trị bảo đảm tính bền vững của giao dịch đã commit với cấu hình lưu trữ phù hợp.

Khi hai quản trị viên cùng duyệt một hồ sơ, cơ chế optimistic locking đối chiếu `expectedVersion` với `reviewVersion` để từ chối quyết định dựa trên phiên bản cũ. Với thao tác phải tuần tự hóa, [các hàm khóa hàng](../backend/src/database/postgresql/row-locks.js) nhận chính `tx` của bên gọi. Ví dụ, `db.locks.lockQuotation(tx, id)` giữ khóa đến cuối giao dịch. Khi gặp xung đột, đọc lại trạng thái trước khi thử lại toàn bộ thao tác. [Test persistence](../backend/tests/integration/persistence.test.js) kiểm tra tranh chấp khóa, rollback và hai lần ẩn cùng sản phẩm chỉ sinh một audit.

## Chọn dialect

[Adapter](../backend/src/database/adapter.js) lấy cấu hình từ [env](../backend/src/config/env.js) lúc nạp module. `getDatabaseDialect` chuẩn hóa chữ hoa và khoảng trắng. Khi thiếu `DATABASE_DIALECT`, mặc định là `postgresql` (alias `postgres`). Giá trị `portable` có alias `prisma`. Chuỗi trắng hoặc dialect lạ gây lỗi cấu hình. Khởi động tiến trình mới khi đổi cấu hình.

`createDatabaseAdapter` tạo đối tượng bất biến. Repository gọi `db.productSearch`, `db.locks`, `db.analytics`, `db.health` hoặc các nhóm `artisanSearch`, `newsSearch`, `retailOrderSearch`, `wholesaleSearch`. Provider nhận client hiện có. Có thể truyền provider giả đầy đủ vào factory để kiểm thử. [Bộ unit](../backend/tests/unit/database-adapter.test.js) kiểm tra cả việc thiếu phương thức. [Provider portable](../backend/src/database/portable.js) báo `UNSUPPORTED_DATABASE_OPERATION` khi chưa có thao tác tương đương.

| Chức năng | PostgreSQL mặc định | Portable chạy với Prisma PostgreSQL | MySQL 8.0.43 (P4 + Phase 8) |
|---|---|---|---|
| Tìm sản phẩm | SQL chuẩn hóa dấu trước phân trang | Lọc từng nhóm 100 dòng, có thể quét nhiều nhóm | Dùng `portable.productSearch`; đã đạt tìm tiếng Việt không dấu qua HTTP trên MySQL 8.0.43 |
| Analytics | SQL tổng hợp theo ngày và xưởng | Prisma và `Decimal`, tổng hợp trong bộ nhớ theo ngày Việt Nam | Đã nối `portable.analytics` trong adapter (unit test); không phụ thuộc bảng timezone MySQL. Chưa chạy dashboard runtime trên MySQL 8 |
| Health | `SELECT 1` | `SELECT 1` | Dùng `portable.health` (unit test); đã kiểm tra kết nối SQL, chưa chạy HTTP |
| Khóa hàng (`locks`) | 11/11 (`FOR UPDATE`, `FOR SHARE`, `pg_advisory_xact_lock`) | Chưa hỗ trợ | 10/11 InnoDB row locks (`FOR UPDATE`, `FOR SHARE OF`) đã bổ sung & kiểm chứng unit test; `lockRetailOrder` đã chạy khi hủy qua HTTP. `lockBatchCode` giữ `UNSUPPORTED_DATABASE_OPERATION` vì `GET_LOCK` là session-level, không tự nhả theo transaction |
| Tìm theo vai trò, tin tức | SQL theo từng nhóm | Chưa hỗ trợ | `artisanSearch`, `newsSearch`, `retailOrderSearch`, `wholesaleSearch` giữ `UNSUPPORTED_DATABASE_OPERATION` (chưa kiểm thử runtime MySQL 8) |
| Đơn lẻ, đặt sỉ | Đã chạy integration | Thiếu khóa và truy vấn đặc thù cho toàn bộ luồng | Đạt 5/5 luồng bán lẻ runtime trên MySQL 8.0.43 ([P4](p4-results.md)); đặt sỉ/đấu thầu/phân bổ và thanh toán VNPay/chuyển khoản chưa kiểm thử runtime trên MySQL 8 |

### Đối chiếu parity MySQL hiện tại (Phase 8)

| Trạng thái kiểm chứng | Phạm vi chi tiết |
|---|---|
| Đã đạt parity runtime trên MySQL 8.0.43 ([P4](p4-results.md)) | 5 luồng bán lẻ qua HTTP: `catalog` (danh mục công khai & tìm không dấu), `cart` (thêm giỏ & chặn vượt tồn), `checkout` (COD), `cancellation restores stock once` (hủy và hoàn kho một lần), `concurrent checkout on two live connections` (tranh mua chiếc cuối trên 2 kết nối đồng thời) |
| Đã bổ sung & kiểm chứng unit test | 10/11 row locks InnoDB (`lockRetailOrder`, `lockProductBatch`, `lockQuotation`, `lockArtisanAssignment`, `lockAssignment`, `lockActiveUserPassword`, `lockTradingArtisan`, `lockWorkshopForUser`, `lockWorkshopStates`, `lockBidWorkshops`), `portable.analytics`, `portable.productSearch`, `portable.health` |
| Chưa kiểm thử runtime trên MySQL 8 | Đặt sỉ / đấu thầu / phân bổ (`wholesale`), quản trị xưởng & tin tức, tìm kiếm đơn lẻ theo vai trò (`artisanSearch`, `newsSearch`, `retailOrderSearch`, `wholesaleSearch`), dashboard thống kê runtime trên MySQL 8, tạo lô (`lockBatchCode`), thanh toán VNPay / chuyển khoản trên MySQL 8 |

### Đối chiếu truy vấn

- [Tìm sản phẩm](../backend/src/database/postgresql/product-search.js) dùng NFD, chuyển Đ/đ và gom khoảng trắng. Trên MySQL, P4 dùng `foldVietnamese` trong adapter trước khi tính offset. Collation mặc định của bản DDL phân biệt hoa thường và dấu.
- PostgreSQL dùng `SELECT id FROM retail_orders WHERE id = $1::uuid FOR UPDATE`. Với MySQL, dùng tham số bind trong `SELECT id FROM retail_orders WHERE id = ? FOR UPDATE` trong cùng transaction InnoDB. Khi chuyển `FOR SHARE OF a`, kiểm tra lại phạm vi khóa trên JOIN.
- [Analytics](../backend/src/repositories/admin-analytics.repository.js) gọi hai hàm trong [provider](../backend/src/database/postgresql/analytics.js). Biểu thức MySQL minh họa cho doanh thu là `SUM(CASE WHEN status <> 'CANCELLED' THEN total_amount ELSE 0 END)`, nhóm theo `DATE(CONVERT_TZ(created_at, '+00:00', '+07:00'))` với dữ liệu Việt Nam hiện tại. Join fulfillment theo cặp đơn và xưởng. Xếp giá tăng với giá rỗng cuối danh sách bằng `ORDER BY price IS NULL, price ASC, slug ASC`.
- [Health repository](../backend/src/repositories/health.repository.js) dùng probe `SELECT 1` ngay cả trước khi tạo bảng. Đối với các bước dệt, MySQL đọc phần tử đầu bằng `JSON_UNQUOTE(JSON_EXTRACT(production_steps, '$[0]'))`.

## Dựng bản MySQL để đối chiếu

[Script MySQL](../database/mysql/vcraft_mysql.sql) khởi tạo **schema trống** trên MySQL 8.0.43. Chọn instance thử nghiệm riêng, xác nhận `@@port`, `@@datadir` và tên schema. Ví dụ dưới đây dùng MySQL CLI với login path thử nghiệm do người chạy cấu hình sẵn, từ thư mục gốc dự án.

```powershell
mysql --login-path=vcraft_qa -e "SELECT @@port, @@datadir"
mysql --login-path=vcraft_qa -e "CREATE DATABASE vcraft_qa93 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs"
if ($LASTEXITCODE -ne 0) { throw "Không tạo được schema trống" }
mysql --login-path=vcraft_qa --default-character-set=utf8mb4 --database=vcraft_qa93 -e "source database/mysql/vcraft_mysql.sql"
if ($LASTEXITCODE -ne 0) { throw "Import MySQL thất bại" }
mysql --login-path=vcraft_qa --database=vcraft_qa93 -e "SHOW TABLES; SHOW TRIGGERS"
```

Script dùng schema đã chọn và tạo 26 bảng. Chạy lại trên schema đã dựng sẽ dừng ở bảng đầu tiên đã tồn tại. DDL tự commit, vì vậy hãy dùng schema trống khác nếu lần chạy trước dở dang. Tránh tùy chọn `--force`. Đây là bản khởi tạo, việc nâng cấp dữ liệu cũ cần migration riêng. Seed chạy trong một giao dịch, gồm tài khoản minh họa có hash vô hiệu, sản phẩm, lô, đơn lẻ, yêu cầu sỉ và ba trạng thái tin.

| PostgreSQL | MySQL và lý do |
|---|---|
| UUID, gen_random_uuid() | CHAR(36) ASCII phân biệt hoa thường, mặc định UUID(). CHECK yêu cầu UUID chữ thường dạng 8-4-4-4-12 cho các ID gốc, jti và target_record_id. Chuẩn hóa trước khi ghi. Các khóa ngoại tham chiếu ID đã kiểm tra. |
| TIMESTAMPTZ, trigger thời gian | DATETIME(3) và ON UPDATE CURRENT_TIMESTAMP(3). Đặt UTC trên mọi kết nối ghi. MySQL chỉ tự cập nhật khi dữ liệu thực sự thay đổi. |
| JSONB, TEXT[] | JSON, mảng mặc định JSON_ARRAY(), CHECK kiểu phần tử chuỗi và giới hạn 12 công đoạn. |
| ENUM, BOOLEAN, NUMERIC | ENUM nội tuyến, BOOLEAN kèm CHECK 0/1, DECIMAL giữ precision và scale. Bật strict mode cho mỗi kết nối để từ chối dữ liệu sai. |
| Partial unique index trên review | Hai khóa theo sản phẩm và hai khóa theo cột sinh reviewed_artisan_id. NULL cho phép nhiều đánh giá ngoài phạm vi khóa. |
| GIN trigram, partial index thường | B-tree toàn phần hoặc khóa ghép cho lọc. Hiệu năng tìm chuỗi con cần đo lại. |
| SET NULL một phần khóa ghép | Trigger BEFORE DELETE gỡ riêng mã đơn hoặc phân công. CHECK chặn mất bằng chứng mua hàng đã xác minh. |
| ON CONFLICT khi giữ slug | Trigger và ON DUPLICATE KEY UPDATE kiểm tra lại chủ sở hữu. |
| AVG và COUNT khi thay đổi đánh giá | Cộng/trừ rating_sum và total_reviews trên từng xưởng, sản phẩm trong cùng giao dịch. Chỉ làm tròn khi tính trung bình. |

Đối chiếu 22 migration đến `20261220000400_retail_payments` cho 238 cột nghiệp vụ. MySQL bổ sung hai cột `rating_sum` và hai cột sinh tự động `reviewed_artisan_id`, `pending_order_id`. Cột `product_batches.artisan_id` do migration và trigger quản lý dù model Prisma không khai báo trường này. CHECK yêu cầu tổng điểm nằm trong khoảng từ số lượt đến năm lần số lượt, và trung bình phải khớp tổng điểm. Khi chuyển dữ liệu, tạo xưởng và sản phẩm với thống kê mặc định, sau đó nạp từng đánh giá để trigger tính lại. InnoDB bỏ qua trigger của hàng con khi cascade, nên script xử lý riêng việc xóa người mua và sản phẩm. Các khóa ghép có tiền tố là ID vẫn cần cho FK xác minh chủ sở hữu.

## Chuyển backend sang MySQL

[P4](p4-results.md) dùng [client riêng](../prisma/mysql/schema.prisma) và [khóa đơn MySQL](../backend/src/database/mysql.js) cho năm luồng thử nghiệm. Ứng dụng chính vẫn chạy PostgreSQL. Các bước dưới đây dành cho việc chuyển toàn bộ backend trong tương lai.

1. Tạo schema Prisma riêng cho MySQL từ database thử nghiệm. Giữ tên model, quan hệ và ánh xạ cột của API hiện tại. Ví dụ cấu hình cho bản riêng dùng Prisma 6:

   ```prisma
   datasource db {
     provider = "mysql"
     url      = env("MYSQL_DATABASE_URL")
   }

   generator client {
     provider = "prisma-client-js"
     output   = "./generated/mysql"
   }
   ```

2. Dùng URL thử nghiệm trong môi trường tiến trình. Chạy `npx prisma db pull --schema prisma/mysql.prisma` trên bản riêng đã chuẩn bị, rà soát diff, rồi `npx prisma validate --schema prisma/mysql.prisma` và `npx prisma generate --schema prisma/mysql.prisma`. Thay Uuid, Timestamptz và String[] bằng Char(36), DateTime(3) và Json với kiểm tra mảng. Rà soát kiểu JSON null, cột sinh, default và enum. Quản lý migration MySQL riêng.
3. Cập nhật bộ kiểm tra giao thức URL trong cấu hình, chọn đúng client đã generate trong lớp database và rà soát các import Prisma ở repository. Thay `mode: "insensitive"` bằng quy tắc so sánh tương đương. Giữ chuẩn hóa username và email trước khi ghi. Cột định danh dùng collation nhị phân, còn văn bản dùng utf8mb4_0900_as_cs.
4. Triển khai provider MySQL có đủ phương thức, đăng ký dialect trong adapter, kiểm tra lại phân quyền, pagination, khóa và xử lý deadlock. Hiện `DATABASE_DIALECT=mysql` chỉ được phép với `NODE_ENV=test` và các URL trùng khớp trỏ đến CSDL P4 cục bộ. Chế độ portable chỉ đổi cách thực hiện các phương thức đã hỗ trợ.
5. Trước khi chuyển môi trường, chạy lại kiểm thử API, đơn lẻ, đặt sỉ, quyền truy cập, analytics, export và rollback trên MySQL. Đối chiếu với PostgreSQL và kiểm tra phục hồi bản sao lưu. [Test đối chiếu tĩnh](../backend/tests/unit/mysql-schema.test.js) dùng Prisma Client đã generate, cần chạy lại `npm run db:generate` sau khi đổi schema.
