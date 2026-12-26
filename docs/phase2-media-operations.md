# Phase 2 · Kiểm kê, sao lưu và cách ly tệp tải lên

Công cụ chạy ngoại tuyến từ thư mục gốc của repository bằng Node.js từ 22.11.0. Nó đọc danh sách tham chiếu Prisma từ JSON và tệp trong `UPLOAD_DIR`. Có thể đặt đường dẫn bằng `--upload-dir` hoặc biến môi trường `UPLOAD_DIR`. Mặc định các lệnh chỉ đọc và in báo cáo JSON ra stdout. Lệnh thay đổi tệp cần đồng thời có `--apply` và `--maintenance`.

## Chuẩn bị bản chụp tham chiếu và bản sao DB

Sau khi dừng ghi và sao lưu, chạy `node scripts/export-media-references.js <đường-dẫn-mới.json>` với `DATABASE_URL` trỏ đến PostgreSQL cần kiểm kê. Công cụ đọc trong một giao dịch Repeatable Read và chỉ tạo tệp mới. Đặt tệp ở thư mục riêng ngoài web root và ngoài volume ảnh vì chứa đường dẫn nội bộ cùng nội dung tin chưa xuất bản.

1. Chặn yêu cầu ghi và dừng ứng dụng, worker, tác vụ nền cùng các tiến trình khác có thể cập nhật DB hoặc thư mục tải lên. Giữ trạng thái bảo trì từ lúc chụp dữ liệu đến khi kiểm tra xong. Cờ `--maintenance` là xác nhận của người vận hành.
2. Tạo bản sao DB theo quy trình của môi trường, kiểm tra có thể phục hồi trên một DB riêng và lưu bản sao ngoài các thư mục uploads, backup media và cách ly. Công cụ chỉ ghi kích thước và SHA-256 của bản sao DB vào manifest media.
3. Xuất đủ bản ghi của các model dưới đây từ cùng trạng thái DB với bản sao, kể cả nháp, tin chưa xuất bản, bản ghi riêng tư và dữ liệu cũ. `version` là `1`, `capturedAt` là thời điểm chụp theo ISO 8601, `records` chứa một mảng cho mỗi model. Dùng `[]` với bảng rỗng và `null` với trường URL nullable. Mỗi hàng cần khóa `id`, riêng `privateLegacyImage` dùng `filename`.

| Model Prisma | Trường lấy cùng khóa hàng |
| --- | --- |
| `user` | `avatarUrl` |
| `artisanProfile` | `coverImageUrl`, `galleryImages` |
| `artisanCertificate` | `certificateImageUrl` |
| `category` | `thumbnailUrl` |
| `product` | `mediaUrls` |
| `productBatch` | `qrCodeUrl` |
| `batchLog` | `evidenceImageUrls` |
| `privateLegacyImage` | `filename` |
| `quotationRequest` | `attachmentUrls` |
| `bid` | `sampleImages` |
| `review` | `mediaUrls` |
| `notification` | `linkUrl` |
| `communityNews` | `thumbnailUrl`, `content` |

Ví dụ tạo JSON trong công cụ xuất của người vận hành. `tx` là Prisma client của giao dịch đọc nhất quán hoặc của bản phục hồi riêng cùng thời điểm với bản sao DB. Chạy bước xuất riêng với các lệnh kiểm kê tệp.

```js
import { writeFile } from "node:fs/promises";
import { referenceFields } from "./scripts/media/references.js";

const records = {};
for (const [model, fields] of Object.entries(referenceFields)) {
    const key = model === "privateLegacyImage" ? "filename" : "id";
    const select = Object.fromEntries([key, ...Object.keys(fields)].map(field => [field, true]));
    records[model] = await tx[model].findMany({ select, orderBy: { [key]: "asc" } });
}
await writeFile(snapshotPath, JSON.stringify({ version: 1, capturedAt, records }), { flag: "wx", mode: 0o600 });
```

Lưu toàn bộ JSON, manifest, bản sao và báo cáo ở nơi chỉ người vận hành có quyền đọc. Nội dung tin, định danh bản ghi và tệp `.owner` có thể chứa dữ liệu riêng tư. Dùng các thư mục vật lý với ACL phù hợp, đặc biệt khi vận hành trên Windows.

## Kiểm kê và sao lưu

Ví dụ dùng đường dẫn tương đối. Thay các đường dẫn bằng vị trí đã chọn của môi trường. Thư mục cha của đích sao lưu và cách ly phải tồn tại. Tên thư mục đích của mỗi lần áp dụng phải mới.

```sh
node scripts/media/index.js inventory --upload-dir storage/uploads --references ops/references.json --retention-days 30
node scripts/media/index.js backup --upload-dir storage/uploads --references ops/references.json --db-backup ops/database.dump --backup-dir ops/media-backup
node scripts/media/index.js backup --upload-dir storage/uploads --references ops/references.json --db-backup ops/database.dump --backup-dir ops/media-backup --apply --maintenance
```

- `files` liệt kê tệp, kích thước, mtime và tham chiếu theo model, khóa hàng và trường. `referenced` là tệp có ít nhất một tham chiếu. `shared` là tệp có tham chiếu từ nhiều hàng, kể cả tệp đồng thời nằm trong `missing`. Lặp URL trong cùng một hàng không làm tăng số hàng chia sẻ.
- `missing` là đường dẫn được tham chiếu nhưng thiếu tệp thường tương ứng. `unresolved` chỉ hàng và trường chứa URL media nội bộ chưa ánh xạ được. `skipped` liệt kê symlink, junction và mục đặc biệt hoặc có tên không an toàn.
- `candidates` gồm ảnh chưa được tham chiếu, đúng dạng UUID `.webp` ở gốc upload, trong `private-batches/<batch-uuid>/` hoặc cặp ảnh đặt sỉ hợp lệ bên dưới, có mtime cũ hơn mốc giữ lại và có một hard link. Mặc định mốc là thời điểm chụp trừ 30 ngày. Ảnh quá mới mang trạng thái `retained`. Tệp ngoài cấu trúc đã biết mang trạng thái `unknown` nếu không có tham chiếu.
- URL ảnh công khai `/uploads/<uuid>.webp`, URL bằng chứng lô dạng legacy và `/api/media/wholesale/legacy/<uuid>.webp` cùng ánh xạ về tệp ở gốc upload. Mỗi hàng `privateLegacyImage` cũng bảo vệ tệp được ghi tên. Công cụ tính cả URL nhúng trong nội dung tin và giữ tệp nếu URL tuyệt đối có đường dẫn trùng tuyến media nội bộ.
- Với `/api/media/wholesale/<uuid>.webp`, công cụ chỉ đưa cả cặp `private-wholesale/<uuid>.webp` và `<uuid>.webp.owner` vào danh sách cách ly khi cả hai đều quá hạn giữ, không có tham chiếu, mỗi tệp có một hard link và tệp chủ chứa UUID hợp lệ. Cặp thiếu ảnh hoặc thiếu chủ được giữ lại trong `incompleteWholesalePairs`. Nếu bị gián đoạn giữa hai lần di chuyển, phục hồi theo manifest trước khi mở lại ứng dụng.
- Sao lưu chép tệp thường, gồm cả tệp chưa phân loại và tệp chủ sở hữu, vào `files/`. Công cụ bỏ qua symlink, junction và mục đặc biệt. Sau khi kiểm tra từng bản chép bằng SHA-256, công cụ ghi `references.json` và `manifest.json`. Sao lưu dở dang có thể để lại thư mục đích. Hãy dùng thư mục đích mới để chạy lại nếu chưa có manifest hợp lệ.

## Cách ly

```sh
node scripts/media/index.js quarantine --upload-dir storage/uploads --references ops/references.json --retention-days 30
node scripts/media/index.js quarantine --upload-dir storage/uploads --references ops/references.json --retention-days 30 --db-backup ops/database.dump --backup-dir ops/media-backup --quarantine-dir ops/media-quarantine --apply --maintenance
```

Kiểm tra `candidates`, `shared`, `missing`, `unresolved` và `skipped` trước khi áp dụng. Xử lý tham chiếu còn thiếu hoặc chưa ánh xạ được trước khi cách ly. Nếu môi trường đã ghi dữ liệu từ lúc xuất, tạo lại cả bản chụp và bản sao trong phiên bảo trì hiện tại. JSON tự nó không chứng minh được người xuất đã lấy đủ hàng.

Đích cách ly nằm ngoài thư mục uploads và backup, trên cùng hệ thống tệp với các ảnh cần chuyển. Công cụ so khớp bản chụp tham chiếu, bản sao DB và toàn bộ tệp thường đang có với bản sao media trước khi chuyển ảnh. Nó ghi danh sách dự kiến vào manifest cách ly rồi đổi tên từng tệp vào `files/`, giữ đường dẫn tương đối. Tệp cách ly được giữ nguyên cho đến khi người vận hành quyết định chính sách lưu giữ. Công cụ không có lệnh xóa vĩnh viễn.

## Khôi phục

Trên Linux, chạy công cụ bằng tài khoản ứng dụng, ví dụ UID 1000 của `node` trong Docker. Trước khi sao lưu, kiểm tra tài khoản này sở hữu thư mục ảnh, đọc được ảnh và tệp `.owner`, đồng thời có quyền ghi ở thư mục cha để đặt khóa bảo trì. Manifest ghi UID của thư mục gốc. Khôi phục từ chối ghi khi UID hiện hành khác UID trong manifest hoặc khác chủ thư mục đích. Sau phục hồi, kiểm tra đọc ảnh bằng tài khoản ứng dụng trước khi mở lại dịch vụ.

```sh
node scripts/media/index.js restore --upload-dir storage/uploads --backup-dir ops/media-backup --quarantine-dir ops/media-quarantine
node scripts/media/index.js restore --upload-dir storage/uploads --backup-dir ops/media-backup --quarantine-dir ops/media-quarantine --apply --maintenance
```

Dùng `--quarantine-dir` để khôi phục các đường dẫn trong kế hoạch cách ly từ bản sao đã kiểm tra. Bỏ cờ này để khôi phục mọi tệp còn thiếu trong bản sao. Dry run báo các đường dẫn cần phục hồi và tệp trùng tên khác nội dung. Khi áp dụng, nếu có xung đột thì công cụ dừng trước khi ghi. Tệp trùng tên cùng nội dung được bỏ qua để có thể chạy lại khi khôi phục bị gián đoạn. Hệ thống tệp đích cần hỗ trợ hard link để đưa bản chép đã kiểm tra vào vị trí cuối mà không ghi đè.

Nếu cách ly dừng sau khi đã chuyển một phần, giữ nguyên cả hai thư mục và dùng manifest cách ly để phục hồi từ backup. Nếu tiến trình bị buộc dừng, kiểm tra kỹ không còn lệnh bảo trì đang chạy trước khi gỡ thư mục khóa rỗng `.<tên-thư-mục-upload>.media-ops.lock` ở thư mục cha. Kiểm kê lại tệp sau khôi phục và thử mở ảnh công khai, ảnh riêng theo quyền và ảnh gắn nhiều bản ghi trước khi mở lại ứng dụng. Nếu cần phục hồi DB, phục hồi đúng bản sao đi cùng manifest theo quy trình DB của môi trường.

Chạy `node --test backend/tests/unit/media-inventory.test.js` để kiểm tra các lệnh bằng dữ liệu giả trong thư mục tạm.
