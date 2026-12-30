# Hướng dẫn triển khai vCraft

Để triển khai một máy chủ với Nginx, Docker Compose, PostgreSQL 18 và HTTPS, xem [quy trình VPS](vps.md).

Để chạy image dựng sẵn từ GHCR sau Cloudflare Tunnel (không Nginx), xem [mục 5 của quy trình VPS](vps.md#5-chạy-image-từ-ghcr-sau-cloudflare-tunnel). Với app trong Docker, dùng `TRUST_PROXY=1` chứ không dùng `loopback`.

vCraft chạy dưới dạng một tiến trình Node.js 22 + Express phục vụ đồng thời giao diện tĩnh (`frontend/`) và REST API (`/api`) trên cùng một origin, kết nối PostgreSQL 18 và lưu tệp ảnh tải lên trên hệ thống tệp cục bộ hoặc volume gắn ngoài.

## 1. Biến môi trường cần thiết & lưu ý bảo mật

Sao chép [`.env.example`](../.env.example) sang `.env` (hoặc cấu hình biến môi trường trên nền tảng chạy) với các khóa chính sau:

| Biến | Giá trị khuyến nghị / ghi chú |
| --- | --- |
| `NODE_ENV` | Đặt `production` khi chạy máy chủ phục vụ người dùng. |
| `HOST` | `127.0.0.1` khi chạy cục bộ hoặc sau Cloudflare Tunnel cùng máy; `0.0.0.0` trong Docker/PaaS. |
| `PORT` | Mặc định `5000` (số nguyên `1–65535`). |
| `TRUST_PROXY` | `false` khi chạy cục bộ trực tiếp; `loopback` cho reverse proxy hoặc `cloudflared` cùng máy; `1` (`1–10`) cho PaaS đứng sau proxy (Render, Railway, Fly.io). **Không dùng `true`** (API từ chối để tránh giả mạo IP làm vượt rate limit). |
| `DATABASE_URL` | Chuỗi kết nối PostgreSQL 18 cho tiến trình web (role runtime `vcraft_app` nếu tách quyền). |
| `MIGRATION_DATABASE_URL` | Chuỗi kết nối PostgreSQL 18 cho bước migrate/seed (role `vcraft_migrator` nếu tách quyền; trên PaaS chỉ có 1 user DB thì trỏ cùng giá trị với `DATABASE_URL` vì [Prisma schema](../prisma/schema.prisma) dùng `directUrl`). |
| `JWT_SECRET` | Chuỗi ngẫu nhiên ít nhất 32 byte UTF-8, không dùng giá trị mẫu và không chứa `CHANGE_ME`. Tạo bằng `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. |
| `QR_BASE_URL` | URL gốc `http://` hoặc `https://` không kèm user, query hay `#`, ví dụ `https://vcraft.example/trace`. Đặt đúng domain truy cập thật trước khi tạo mã QR cho điện thoại quét. |
| `UPLOAD_DIR` | Thư mục lưu ảnh tải lên (mặc định `storage/uploads`, trong Docker đặt `/app/storage/uploads`). Giữ cả ảnh công khai, `private-batches/` và `private-wholesale/` cùng tệp `.owner` trên ổ bền vững. Chuyển tiếp qua ứng dụng để kiểm tra quyền, không cấu hình máy chủ web phục vụ trực tiếp volume này. |
| `PUBLIC_APP_URL`, `PASSWORD_RESET_FROM`, `RESEND_API_KEY` | Khai báo đủ cả 3 để gửi email qua Resend. Ở `NODE_ENV=production`, `PUBLIC_APP_URL` phải dùng `https://` và chỉ gồm origin, còn `PASSWORD_RESET_FROM` phải thuộc tên miền đã xác minh. Thiếu cấu hình thì API trả `503 RESET_MAIL_UNAVAILABLE`. |

Trước khi áp dụng `20261223000000_private_wholesale_images`, dừng ghi, [kiểm kê và sao lưu DB cùng ảnh](phase2-media-operations.md). Xử lý trước các tệp dùng chung với trang công khai nếu cần giữ bí mật. Migration giữ nguyên tệp, đổi tham chiếu nội bộ và chặn URL cũ cho ảnh chỉ dùng trong đặt sỉ. Ảnh chia sẻ với hồ sơ, danh mục, đánh giá hoặc tin công khai giữ nguyên URL công khai. Xóa cache của proxy nếu có. Các bản sao đã tải trước đó có thể còn trên thiết bị người xem. Khi phục hồi bản cũ, dùng cùng phiên bản ứng dụng, DB và thư mục ảnh của bản sao.

Khi chạy `npm start` ở môi trường development với cả `PASSWORD_RESET_FROM` và `RESEND_API_KEY` để trống, gửi yêu cầu khôi phục bằng tài khoản thử rồi mở liên kết in trong terminal của máy chủ. Liên kết dùng địa chỉ `127.0.0.1` với cổng `PORT` của ứng dụng và hết hạn sau 15 phút.

Lưu ý thêm:
- **Cùng origin (`CORS_ALLOWED_ORIGINS`):** Để trống khi giao diện và API phục vụ từ cùng một máy chủ Express (trong `production`, để trống mặc định không cho phép cross-origin).
- **Redis (`REDIS_URL`):** Backend hiện tại không yêu cầu Redis (giới hạn tần suất đăng nhập/đăng ký dùng bộ nhớ từng tiến trình); có thể để trống khi triển khai một instance.
- **Bảo mật:** Giữ `SITE_CSP_REPORT_ONLY=false` ở production; không đưa `.env` vào Git hoặc Docker image.

## 2. Chuẩn bị PostgreSQL 18, migration & seed dữ liệu demo

1. Tạo database PostgreSQL 18 trống (ví dụ `vcraft_nhaxa`). Nếu tách hai role `vcraft_migrator` và `vcraft_app` theo [README gốc](../README.md#4-khởi-tạo-postgresql-phát-triển), chạy trước [configure-roles.sql](../database/postgresql/configure-roles.sql).
2. Sinh Prisma Client (nếu chưa chạy ở bước build) và áp dụng migration:
   ```bash
   npm run db:generate
   npm run db:migrate
   ```
3. Nếu tách role `vcraft_migrator` / `vcraft_app`, cấp quyền đọc/ghi bảng cho role ứng dụng bằng [grant-runtime.sql](../database/postgresql/grant-runtime.sql) (chạy lại sau mỗi migration có thêm bảng mới):
   ```bash
   psql "$MIGRATION_DATABASE_URL" -v target_db=vcraft_nhaxa -v app_role=vcraft_app -f database/postgresql/grant-runtime.sql
   ```
4. **Seed dữ liệu demo Nha Xá (tùy chọn cho môi trường demo):**
   - [prisma/seed.js](../prisma/seed.js) chủ động **chặn chạy khi `NODE_ENV=production`** để tránh ghi nhầm dữ liệu mẫu lên database thật.
   - Trên một **database demo riêng**, đặt `SEED_DEMO_PASSWORD` (12–72 byte UTF-8) và `QR_BASE_URL` theo domain demo, chạy seed một lần với `NODE_ENV=development` trước khi khởi động server ở `NODE_ENV=production`:
     ```bash
     NODE_ENV=development npm run db:seed
     ```
     Trên Windows PowerShell:
     ```powershell
     $env:NODE_ENV="development"; npm run db:seed; Remove-Item Env:NODE_ENV
     ```
   - Sau khi seed xong, xóa `SEED_DEMO_PASSWORD` khỏi môi trường chạy production nếu không cần thiết.

## 3. Phương án A — Chạy trên máy cá nhân + Cloudflare Tunnel (`cloudflared`)

Phù hợp nhất cho các buổi kiểm tra và demo của nhóm: tận dụng sẵn PostgreSQL 18 trên máy cá nhân và giữ ảnh upload bền vững trên ổ đĩa local mà không bị mất dữ liệu khi container ngủ hoặc khởi động lại.

1. Cấu hình `.env` trên máy:
   ```dotenv
   NODE_ENV=production
   HOST=127.0.0.1
   PORT=5000
   TRUST_PROXY=loopback
   CORS_ALLOWED_ORIGINS=
   QR_BASE_URL=https://<domain-tunnel>/trace
   UPLOAD_DIR=storage/uploads
   ```
2. Khởi động máy chủ:
   ```bash
   npm start
   ```
3. Mở tunnel bằng `cloudflared` (chọn một trong hai cách):
   - **Quick Tunnel** (dùng thử nhanh, không cần tên miền riêng):
     ```bash
     cloudflared tunnel --url http://127.0.0.1:5000
     ```
     Quick Tunnel tạo một URL `https://*.trycloudflare.com` **mới sau mỗi lần khởi động lại**. Khi lấy được URL mới, cần cập nhật lại `QR_BASE_URL` trong `.env` và khởi động lại `npm start` trước khi tạo mới hoặc tải lại mã QR.
   - **Named Tunnel** (khuyên dùng nếu demo nhiều buổi):
     Gắn cố định một subdomain/domain riêng về `http://127.0.0.1:5000` qua cấu hình tunnel của Cloudflare để giữ nguyên `QR_BASE_URL`.
4. **Lưu ý cấu hình Cloudflare khi dùng domain riêng:** Trong Cloudflare Dashboard, hãy **tắt Rocket Loader** (*Speed → Optimization*) và **tắt Email Address Obfuscation** (*Scrape Shield*). Hai tính năng này tự chèn script của Cloudflare vào trang HTML nên sẽ xung đột với chính sách CSP (`script-src 'self'`) của vCraft.

## 4. Phương án B — Deploy chuẩn chung bằng Docker / PaaS (Render, Railway, Fly.io, VPS)

Dự án đi kèm [Dockerfile](../Dockerfile) dùng `node:22-bookworm-slim` (glibc cho `sharp` và Prisma 6), cài `ca-certificates` và `openssl`, chạy `npm ci` (giữ `prisma` CLI để chạy migration trong container), sinh sẵn Prisma Client, đặt mặc định `HOST=0.0.0.0`, `PORT=5000`, `UPLOAD_DIR=/app/storage/uploads`, chạy bằng user `node` và cấu hình `HEALTHCHECK` tới `GET /api/health`.

- **Thiết lập trên Render / Railway / Fly.io:**
  - Chọn build từ `Dockerfile` ở thư mục gốc.
  - Đặt `NODE_ENV=production`, `HOST=0.0.0.0`, `TRUST_PROXY=1`, `QR_BASE_URL=https://<domain-deploy>/trace`, `UPLOAD_DIR=/app/storage/uploads`, cùng `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `JWT_SECRET`.
  - Trỏ health check của nền tảng vào `GET /api/health` (xem chi tiết tại [tài liệu API](api.md)).
  - **Bắt buộc gắn Persistent Volume / Disk vào `/app/storage/uploads` (`UPLOAD_DIR`)**: nếu dùng ổ đĩa tạm của container, toàn bộ ảnh do nghệ nhân upload sẽ bị xóa mỗi khi container restart, sleep hoặc redeploy. *(Với Docker named volume như ví dụ bên dưới, quyền `node:node` được giữ tự động; nếu dùng bind mount thư mục máy chủ hoặc volume PaaS như Fly.io/Railway gắn dưới quyền `root:root`, đảm bảo UID `1000` có quyền ghi vào thư mục này.)*

- **Ví dụ build và chạy Docker tối giản (VPS sau reverse proxy hoặc kiểm thử local):**
  ```bash
  docker build -t vcraft-web .

  # Chạy migration trước khi mở traffic (hoặc khi có schema mới)
  docker run --rm --env-file .env vcraft-web npm run db:migrate

  # Khởi chạy server gắn cổng vào loopback 127.0.0.1 cho Nginx/Caddy/cloudflared trên cùng VPS
  docker run -d --name vcraft-app \
    -p 127.0.0.1:5000:5000 \
    --env-file .env \
    -e NODE_ENV=production \
    -e HOST=0.0.0.0 \
    -e UPLOAD_DIR=/app/storage/uploads \
    -e TRUST_PROXY=1 \
    -v vcraft_uploads:/app/storage/uploads \
    --restart unless-stopped \
    vcraft-web
  ```
  *(Lưu ý: `docker run --env-file` không tự bỏ dấu ngoặc kép quanh giá trị như Node/Docker Compose — hãy giữ giá trị không ngoặc kép như trong [`.env.example`](../.env.example). Chỉ bật `TRUST_PROXY=1` khi cổng `5000` không mở trực tiếp ra Internet mà chỉ nhận lưu lượng từ reverse proxy/PaaS; khi chạy thử trực tiếp không qua proxy thì đặt `-e TRUST_PROXY=false`. Bên trong container, `DATABASE_URL` không được trỏ tới `localhost`/`127.0.0.1` nếu PostgreSQL nằm ngoài container.)*

## 5. Kiểm tra cấu hình trước triển khai & diễn tập migration

### Kiểm tra biến môi trường (`npm run ops:check-env`)

Trước khi mở traffic hoặc sau mỗi lần đổi `.env`, chạy lệnh sau để rà soát nhanh cấu hình:

```bash
npm run ops:check-env
```

Script `scripts/check-deploy-env.js` kiểm tra và **không bao giờ in giá trị bí mật** ra màn hình (chỉ in tên biến, trạng thái `OK` / `WARN` / `ERROR` và lý do ngắn gọn):
- **Cốt lõi:** `NODE_ENV`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `JWT_SECRET` (tối thiểu 32 byte, không phải giá trị mẫu/yếu).
- **Bảo mật & proxy:** `TRUST_PROXY` (từ chối `true`), `CORS_ALLOWED_ORIGINS`, `SITE_CSP_REPORT_ONLY`.
- **QR & URL công khai:** `PUBLIC_APP_URL`, `QR_BASE_URL` (bắt buộc HTTPS và cảnh báo nếu trỏ `localhost`/`127.0.0.1` ở production).
- **Email đặt lại mật khẩu:** cặp `RESEND_API_KEY` + `PASSWORD_RESET_FROM` (cảnh báo nếu thiếu một trong hai).
- **Ảnh & upload:** kiểm tra tính hợp lệ của `UPLOAD_DIR`.
- **Thanh toán:** đồng bộ đủ 6 biến `BANK_TRANSFER_*` kèm mã BIN 6 chữ số nếu bật chuyển khoản; đủ 5 biến `VNP_TMN_CODE`, `VNP_HASH_SECRET`, `VNP_URL`, `VNP_RETURN_URL`, `VNP_IPN_URL` khi đặt `PAYMENT_PROVIDER=vnpay`.

Lệnh trả mã thoát `1` nếu có bất kỳ mục `ERROR` nào (và `0` khi chỉ có `OK`/`WARN`).

### Diễn tập migration & phương án khôi phục (`npm run ops:rehearse-migration`)

Trước khi chạy migration trên môi trường thật, diễn tập trước trên bản sao PostgreSQL cục bộ có tên bắt đầu bằng `vcraft_orm_test_` hoặc `vcraft_rehearsal_` (script chủ động từ chối host từ xa hoặc tên DB khác để tránh chạm DB thật):

```bash
REHEARSAL_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/vcraft_rehearsal_copy?schema=public npm run ops:rehearse-migration
```

Trên Windows PowerShell:

```powershell
$env:REHEARSAL_DATABASE_URL = "postgresql://postgres@127.0.0.1:5432/vcraft_rehearsal_copy?schema=public"
npm run ops:rehearse-migration
```

Script thực hiện 4 bước: (1) xác thực URL cục bộ an toàn, (2) đếm số dòng các bảng lõi trước migration, (3) chạy `prisma migrate status` và `prisma migrate deploy`, (4) đối chiếu số dòng sau migration để bảo đảm không mất dòng dữ liệu nào. Trên môi trường thật, luôn chụp bản sao `pg_dump -Fc` trước khi migrate và dừng ghi + khôi phục bằng `pg_restore --clean --if-exists --no-owner` nếu có lỗi.

## 6. Smoke test sau khi deploy

1. **Health check:** Gọi `GET https://<domain>/api/health` phải trả HTTP `200` với `{ "data": { "status": "ok", "database": "ok" } }`.
2. **Đăng nhập 3 vai trò:** Thử đăng nhập lần lượt bằng tài khoản `BUYER`, `ARTISAN` và `ADMIN` (hoặc tài khoản demo đã seed) để kiểm tra phiên đăng nhập (Bearer token) và màn hình theo vai trò.
3. **Quét QR bằng điện thoại thật (ngoài LAN):**
   - Kiểm tra đường dẫn lô cũ `/trace/:code` trả về 404. QR hướng dẫn sản phẩm vẫn mở `/trace/product/:slug` và không liệt kê lô.
   - Quét **1 QR lô sỉ riêng** (mở `/trace/private/:code`), xác nhận chuyển hướng đăng nhập rồi quay lại đúng nhật ký lô khi dùng tài khoản có quyền.
4. **Kiểm tra bản đồ:** Mở mục bản đồ làng nghề, xác nhận marker xưởng và nền bản đồ tải bình thường, không có lỗi CSP trong DevTools Console.
5. **Thử upload 1 ảnh:** Đăng nhập `ARTISAN` hoặc `ADMIN`, tải lên 1 ảnh (JPEG/PNG/WebP ≤ 5 MB) và kiểm tra ảnh hiển thị bình thường; với Docker/PaaS, khởi động lại container để xác nhận ảnh vẫn tồn tại trên volume bền vững.

## 7. Triển khai Staging lặp lại (Staging Deploy Harness — Issue #47)

Workflow [`.github/workflows/deploy-staging.yml`](../.github/workflows/deploy-staging.yml) cung cấp quy trình triển khai staging tách biệt hoàn toàn khỏi dev/production qua GitHub Environment `staging` (không commit secret vào repository).

### Secrets & Variables cần khai báo trong GitHub Environment `staging`

| Tên | Loại | Bắt buộc | Mô tả |
| --- | --- | --- | --- |
| `STAGING_BASE_URL` | Variable | Có | Origin `https://...` của staging (không kèm query/hash), dùng cho `ops:check-env` và `ops:smoke-staging`. |
| `UPLOAD_DIR` | Variable | Không | Đường dẫn volume ảnh bền vững (mặc định `/app/storage/uploads`). |
| `STAGING_DATABASE_URL` | Secret | Có | Chuỗi kết nối PostgreSQL 18 runtime của staging (tách riêng khỏi DB dev/prod). |
| `STAGING_MIGRATION_DATABASE_URL` | Secret | Có | Chuỗi kết nối PostgreSQL 18 dùng chạy `npx prisma migrate deploy` trên staging. |
| `STAGING_JWT_SECRET` | Secret | Có | Secret JWT tối thiểu 32 byte UTF-8, riêng cho staging. |
| `STAGING_DEPLOY_WEBHOOK_URL` | Secret | Không | Webhook trigger redeploy trên PaaS/VPS; workflow gửi JSON `{ ref, sha, image }` bằng `POST` nếu được đặt. |
| `SMOKE_LOGIN_IDENTIFIER` | Secret | Không | Email/tên đăng nhập tài khoản demo để smoke test luồng `login → me → logout` (dùng kèm `SMOKE_LOGIN_PASSWORD`). |
| `SMOKE_LOGIN_PASSWORD` | Secret | Không | Mật khẩu tương ứng với `SMOKE_LOGIN_IDENTIFIER` (không bao giờ được in ra log). |

Nếu thiếu bất kỳ biến/secret bắt buộc nào (`STAGING_BASE_URL`, `STAGING_DATABASE_URL`, `STAGING_MIGRATION_DATABASE_URL`, `STAGING_JWT_SECRET`), workflow sẽ **dừng và báo lỗi rõ tên biến cần đặt** thay vì báo thành công giả.

### Chạy triển khai lặp lại từ một commit SHA / branch / tag

1. Vào GitHub → **Actions** → **Deploy Staging** → **Run workflow**.
2. Nhập input `ref` (mặc định `main`, hoặc truyền tag / commit SHA 40 ký tự để deploy lại đúng phiên bản).
3. Workflow thực hiện tuần tự: checkout đúng `ref` và chốt `DEPLOY_SHA` → kiểm tra schema/syntax → kiểm tra cấu hình bằng `npm run ops:check-env` → build Docker image `vcraft-web:staging-${DEPLOY_SHA}` từ `Dockerfile` → chạy `npx prisma migrate deploy` trên `STAGING_MIGRATION_DATABASE_URL` → gọi `STAGING_DEPLOY_WEBHOOK_URL` (nếu có) → chạy cổng kiểm tra bắt buộc `npm run ops:smoke-staging` → ghi tóm tắt `DEPLOY_SHA`, `STAGING_BASE_URL` và kết quả smoke vào Job Summary.

### Chạy smoke test thủ công (`npm run ops:smoke-staging`)

Script [`scripts/staging-smoke.js`](../scripts/staging-smoke.js) kiểm tra: `GET /api/health` (`data.status === "ok"` và `data.database === "ok"`), `GET /dang-nhap` & `GET /danh-muc` (HTTP `200`, `text/html`), và nếu đặt đủ cặp `SMOKE_LOGIN_IDENTIFIER` + `SMOKE_LOGIN_PASSWORD` sẽ kiểm tra thêm `POST /api/auth/login` → `GET /api/auth/me` → `POST /api/auth/logout` (dọn phiên sạch, không in mật khẩu hoặc token).

```bash
STAGING_BASE_URL=https://staging.example.com npm run ops:smoke-staging
```

Trên Windows PowerShell:

```powershell
$env:STAGING_BASE_URL = "https://staging.example.com"
npm run ops:smoke-staging
```

### Quy trình Rollback về phiên bản ứng dụng trước

1. **Deploy lại image / SHA trước đó:** Chạy lại workflow **Deploy Staging** qua `workflow_dispatch` với `ref` là commit SHA ổn định trước đó (hoặc trên VPS/PaaS trỏ lại image tag `vcraft-web:staging-<previous-sha>`).
2. **Nguyên tắc tương thích migration (*expand-and-contract*):** Mọi migration đưa lên staging nên theo hướng mở rộng trước (thêm cột/bảng nullable hoặc tương thích ngược) và chỉ xóa cột/bảng cũ ở bản phát hành sau khi mã ứng dụng mới đã chạy ổn định. Nhờ vậy, rollback mã ứng dụng về SHA trước vẫn chạy an toàn trên schema mới.
3. **Không tự động rollback DB hoặc xóa dữ liệu:** Quy trình rollback **KHÔNG** tự động chạy `migrate reset`, xóa bảng hay ghi đè dữ liệu staging. Nếu buộc phải khôi phục dữ liệu sau một migration lỗi, dừng ghi và thực hiện thủ công từ bản sao `pg_dump -Fc` đã chụp trước khi migrate.
4. **Chạy lại smoke gate:** Sau khi rollback xong, chạy `npm run ops:smoke-staging` (hoặc để workflow tự chạy) để xác nhận `/api/health`, trang đăng nhập/danh mục và luồng auth đều xanh.

### Kiểm tra tính bền vững của `UPLOAD_DIR` sau redeploy / rollback

- `UPLOAD_DIR` (mặc định `/app/storage/uploads` trong Docker) phải luôn gắn vào **named volume hoặc persistent disk cố định** nằm ngoài vòng đời container (xem mục 4).
- Trước và sau mỗi đợt redeploy hoặc rollback trên staging, kiểm tra một tệp ảnh đã tải lên trước đó (công khai hoặc riêng tư qua đúng quyền) vẫn tải được bình thường và không bị mất khi container cũ bị thay thế.
