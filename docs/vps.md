# vCraft trên một VPS Linux

Một máy Ubuntu có Docker Engine, Compose plugin từ 2.24.4, Git, OpenSSL và curl. Có thể bắt đầu với 2 vCPU, RAM 2–4 GB và SSD 25 GB cho demo nhỏ. Đây là đề xuất ban đầu, chưa đo tải trên VPS. Chọn 4 GB nếu build trên máy chủ. Dùng một instance web để giữ nhất quán giới hạn tần suất và thông báo SSE.

[Compose VPS](../compose.vps.yaml) chạy Nginx, Express và PostgreSQL 18. Hai tác vụ ngắn chạy Prisma migrate rồi cấp quyền cho tài khoản web. PostgreSQL khởi tạo hai role khi volume trống. Dữ liệu và ảnh ở hai volume riêng. Không dùng docker-compose.yml dành cho phát triển. Không công khai cổng PostgreSQL, Express, Redis hay pgAdmin.

## 1. Thử riêng trên máy chủ

Cài [Docker Engine và Compose cho Ubuntu](https://docs.docker.com/engine/install/ubuntu/). Dùng tài khoản triển khai được phép chạy Docker. Giới hạn SSH theo IP quản trị trên firewall của VPS. Chỉ mở TCP 80 và 443 ra Internet khi có tên miền và sẵn sàng công khai.

Trong thư mục repo chứa các tệp này, thay tên miền bằng tên DNS thật hoặc bỏ đối số nếu chỉ thử local. Chạy từ thư mục gốc dự án trong Bash.

```bash
sh deploy/vps/init-env.sh demo.example.org
dc() { docker compose --env-file .env.vps -f compose.vps.yaml "$@"; }
dc config -q
dc build web
dc up -d --wait --wait-timeout 180
dc ps -a
curl -fsS http://127.0.0.1:18088/api/health
```

Chỉ chạy init-env một lần. Giữ bản sao .env.vps ở nơi an toàn. Đừng đổi mật khẩu trong file mà chưa đổi role PostgreSQL tương ứng. Không chia sẻ kết quả `docker compose config` khi thiếu `-q`. Dùng `dc logs --tail 50 migrate grants web nginx` khi gặp lỗi. migrate và grants phải kết thúc với mã 0. Khi tạo lại volume, không dùng lại mật khẩu từ môi trường phát triển.

Để xem trước trên máy cá nhân, mở `ssh -L 18088:127.0.0.1:18088 user@VPS_IP` rồi truy cập http://127.0.0.1:18088. Dùng cổng khác phía máy cá nhân nếu đã chạy bản local.

## 2. HTTPS trên tên miền thật

Trỏ bản ghi A của tên miền trong .env.vps tới IPv4 của VPS. Chỉ thêm AAAA khi đã cấu hình IPv6 tương ứng. Dùng DNS trực tiếp đến Nginx. Cấu hình này giả định chỉ có một proxy. Cổng 80 và 443 phải trống. Tạo thư mục xác minh và lấy chứng chỉ qua [Certbot webroot](https://eff-certbot.readthedocs.io/en/stable/using.html). Trong bước xác minh, Nginx chỉ phục vụ tệp thử thách ACME, các trang khác trả 404.

```bash
sudo apt-get update
sudo apt-get install -y certbot
sudo mkdir -p /var/www/acme
DOMAIN=$(sed -n 's/^DOMAIN=//p' .env.vps)
test -n "$DOMAIN" || exit 1
dc -f compose.acme.yaml up -d --no-deps nginx
sudo certbot certonly --webroot -w /var/www/acme --cert-name "$DOMAIN" -d "$DOMAIN"
```

Chỉ tiếp tục sau khi Certbot cấp chứng chỉ thành công. Trước khi mở web, chuẩn bị dữ liệu và tài khoản theo mục 3 nếu cần.

```bash
prod() { dc -f compose.https.yaml "$@"; }
prod config -q
prod up -d --wait --wait-timeout 180
prod exec -T nginx nginx -t
curl -fsS "https://$DOMAIN/api/health"
sudo certbot renew --dry-run
```

Thiết lập tự gia hạn và nạp chứng chỉ mới trên máy chủ dùng systemd. Lệnh dưới đây giả định tên project mặc định vcraft-vps.

```bash
sudo systemctl enable --now certbot.timer
sudo tee /etc/letsencrypt/renewal-hooks/deploy/vcraft-nginx.sh >/dev/null <<'EOF'
#!/bin/sh
set -eu
docker exec vcraft-vps-nginx-1 nginx -t
docker exec vcraft-vps-nginx-1 nginx -s reload
EOF
sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/vcraft-nginx.sh
```

## 3. Dữ liệu demo

Database mới chỉ có cấu trúc. Chỉ seed trên database demo riêng. Tạo biến mật khẩu bằng trình nhập ẩn. Dùng cấu hình HTTPS để QR lấy đúng tên miền, thay `prod` bằng `dc` nếu chỉ thử local. Khai báo hàm prod như trên trước khi dùng.

```bash
read -rs -p 'Mật khẩu demo 12–72 byte: ' SEED_DEMO_PASSWORD
export SEED_DEMO_PASSWORD
prod run --rm --no-deps -e NODE_ENV=development -e SEED_DEMO_PASSWORD migrate npm run db:seed
unset SEED_DEMO_PASSWORD
```

Các tài khoản mẫu dùng chung mật khẩu ban đầu. Đổi riêng mật khẩu quản trị trước khi chia sẻ tài khoản demo. Email khôi phục và VNPay chưa bật. Xác minh đăng nhập ba vai trò, upload, quét QR và thông báo trực tiếp theo [hướng dẫn kiểm tra](deploy.md).

## 4. Sao lưu và cập nhật

Trong phiên Bash mới, khai báo lại hai hàm dc và prod ở trên. Trước khi cập nhật, dừng ghi trong thời gian ngắn và lưu cả database lẫn ảnh. Lưu thêm bản sao ngoài VPS. Không dùng `down -v`.

```bash
set -eu
umask 077
backup="$HOME/vcraft-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$backup"
prod stop web
trap 'prod start web' EXIT
prod exec -T db pg_dump -U postgres -Fc vcraft > "$backup/database.dump"
prod run --rm --no-deps -T web tar -C /app/storage/uploads -czf - . > "$backup/uploads.tar.gz"
prod exec -T db pg_restore -l < "$backup/database.dump" >/dev/null
tar -tzf "$backup/uploads.tar.gz" >/dev/null
prod start web
trap - EXIT
```

Sau khi lấy bản mã đã chọn, chạy `prod build web` rồi `prod up -d --wait --wait-timeout 180`. Kiểm tra health, ảnh cũ và đăng nhập. Nếu cần quay lại, dùng phiên bản tương thích với schema hiện tại. Khi migration không tương thích, khôi phục bản sao vào database và volume mới, kiểm tra trước khi chuyển lưu lượng. Không trỏ ứng dụng công khai vào dữ liệu kiểm thử.

## 5. Chạy image từ GHCR sau Cloudflare Tunnel

Cách này độc lập với mục 1–4: không build trên VPS, không Nginx hay Certbot. [compose.release.yaml](../compose.release.yaml) (project `vcraft-release`, volume riêng) chạy PostgreSQL 18 và app. App chỉ mở ở `127.0.0.1:5000`, PostgreSQL không mở cổng. Cần Docker Engine, Compose plugin từ 2.24.4, Git, OpenSSL, curl và `cloudflared` cài trực tiếp trên VPS.

Mỗi lần push lên `main`, CI đẩy image linux/amd64 lên GHCR và tạo artifact `release` chứa `image.txt` (tên image kèm digest). Chỉ tải `release` từ lần chạy **CI thành công, event `push`, nhánh `main`** trên trang Actions, vì nhánh của bất kỳ ai có quyền ghi cũng có thể tạo artifact cùng tên. GitHub giữ artifact có thời hạn nên hãy lưu lại `image.txt` của các bản đã chạy. Nếu package GHCR còn private, đăng nhập bằng personal access token (classic) chỉ có quyền `read:packages`: `docker login ghcr.io -u <tên-github>`.

Email đặt lại mật khẩu đang tắt trong `compose.release.yaml`; thêm biến của nó vào `.env.release` không có tác dụng. Bản release không dùng chuyển khoản ngân hàng nên bước đặt hàng ẩn phương thức này. VNPay sandbox mặc định tắt, xem [Bật VNPay sandbox](#bật-vnpay-sandbox).

### Tệp cần có và lần chạy đầu

Chỉ có image và compose là **chưa đủ**: compose còn mount [init.sql](../deploy/vps/init.sql), [configure-roles.sql](../database/postgresql/configure-roles.sql) và [grant-runtime.sql](../database/postgresql/grant-runtime.sql). Hãy clone repo và checkout đúng commit đã tạo ra image (commit của lần chạy CI có artifact đó).

Đặt `image.txt` tại `~/image.txt`. Mỗi khối lệnh dưới đây tự chạy được trong phiên Bash mới, với repo ở `~/vCraft-Web`; dán cả khối, gồm hai dấu ngoặc. Thay `DAN_SHA_COMMIT` bằng SHA của commit trước khi dán.

```bash
(
    set -eu
    commit=DAN_SHA_COMMIT
    image="$(cat ~/image.txt)"
    [[ $image =~ ^ghcr\.io/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$ ]] || { echo "image.txt không hợp lệ" >&2; exit 1; }
    [ -d ~/vCraft-Web/.git ] || git clone https://github.com/BuddieBear/vCraft-Web.git ~/vCraft-Web
    cd ~/vCraft-Web
    grep -q '^IMAGE=.' .env.release 2>/dev/null || git checkout "$commit"
    cp -n .env.release.example .env.release || test -f .env.release
    chmod 600 .env.release
    for key in PG_ADMIN_PASSWORD MIGRATOR_PASSWORD APP_PASSWORD JWT_SECRET; do
        sed -i "s|^$key=$|$key=$(openssl rand -hex 36)|" .env.release
    done
    sed -i "s|^IMAGE=$|IMAGE=$image|" .env.release
    dc() { docker compose --env-file .env.release -f compose.release.yaml "$@"; }
    dc config -q
    dc pull
    dc up -d --wait --wait-timeout 180
    dc ps -a
    curl -fsS http://127.0.0.1:5000/api/health
)
```

Khối này chỉ điền các giá trị còn trống trong `.env.release`; khi `IMAGE` đã có, chạy lại cũng không đổi commit. Đổi phiên bản bằng khối cập nhật bên dưới. `migrate` và `grants` phải kết thúc với mã 0.

Giữ bản sao `.env.release` ở nơi an toàn. Mật khẩu PostgreSQL chỉ được tạo khi volume còn trống: **đổi mật khẩu trong tệp env về sau không đổi role PostgreSQL**, phải `ALTER ROLE` tương ứng.

Khi lỗi, xem log:

```bash
(cd ~/vCraft-Web && docker compose --env-file .env.release -f compose.release.yaml logs --tail 50 db migrate grants web)
```

### Seed dữ liệu demo (tùy chọn, chỉ database demo)

Seed từ chối chạy ở production nên lệnh một lần này đặt `NODE_ENV=development`. Seed **không tạo lô hàng**, vì vậy chưa mua được sản phẩm cho đến khi một xưởng hoàn thành lô.

```bash
(
    set -eu
    cd ~/vCraft-Web
    ls .env.release >/dev/null
    dc() { docker compose --env-file .env.release -f compose.release.yaml "$@"; }
    dc config -q
    read -rs -p 'Mật khẩu demo 12–72 byte: ' SEED_DEMO_PASSWORD
    echo
    export SEED_DEMO_PASSWORD
    dc run --rm --no-deps -e NODE_ENV=development -e SEED_DEMO_PASSWORD migrate npm run db:seed
)
```

Các tài khoản mẫu dùng chung mật khẩu này. Đổi mật khẩu tài khoản quản trị (`admin`) trước khi chia sẻ.

### Trỏ tunnel

Trong cấu hình Cloudflare Tunnel, thêm public hostname `www.vcraftgroup4.dpdns.org` (trùng host trong `SITE_URL`) với service `http://127.0.0.1:5000`. `cloudflared` phải là proxy duy nhất trước app (`TRUST_PROXY=1`). Không bật Managed Transform **Remove visitor IP headers** (mọi khách sẽ bị tính chung một IP); tắt Rocket Loader và Email Address Obfuscation như [hướng dẫn triển khai](deploy.md#3-phương-án-a--chạy-trên-máy-cá-nhân--cloudflare-tunnel-cloudflared).

Nếu máy chủ dùng Nginx có sẵn thay cho `cloudflared`: chuyển tiếp HTTPS tới `http://127.0.0.1:5000`, giữ nguyên đường dẫn và query string, đặt `proxy_set_header X-Forwarded-For $remote_addr`, `client_max_body_size 21m`, `proxy_buffering off` và `proxy_read_timeout 3600s`. Vẫn chỉ có một proxy trước app.

### Bật VNPay sandbox

`compose.release.yaml` và image trên VPS phải từ phiên bản có mục này (xem khối cập nhật bên dưới). Trong `.env.release`, đặt `PAYMENT_PROVIDER=vnpay` và điền `VNP_TMN_CODE`, `VNP_HASH_SECRET`; tệp tạo từ trước chưa có ba dòng này thì chép thêm từ [.env.release.example](../.env.release.example). Giá trị có ký tự `$` phải đặt trong nháy đơn. Giữ kín `VNP_HASH_SECRET`: không commit, không gửi qua chat, không chia sẻ kết quả `docker compose config`.

Áp dụng và kiểm tra:

```bash
(
    set -eu
    cd ~/vCraft-Web
    ls .env.release >/dev/null
    dc() { docker compose --env-file .env.release -f compose.release.yaml "$@"; }
    dc config -q
    dc up -d --wait --wait-timeout 180
    curl -fsS http://127.0.0.1:5000/api/payments/capabilities
)
```

Kết quả đúng: `vnpay` là `{"enabled":true,"mode":"sandbox"}` và `bankTransfer.enabled` là `false`.

Khai báo IPN URL `<SITE_URL>/api/payments/vnpay/ipn` trong cổng merchant thử nghiệm của VNPay (thay `<SITE_URL>` bằng giá trị trong `.env.release`). Thiếu bước này, đơn đã trả tiền vẫn **không chuyển sang đã thanh toán**. Trang người mua quay về (`<SITE_URL>/thanh-toan`) được app tự gửi cho VNPay.

### Sao lưu trước khi cập nhật

```bash
(
    set -eu
    umask 077
    cd ~/vCraft-Web
    ls .env.release >/dev/null
    dc() { docker compose --env-file .env.release -f compose.release.yaml "$@"; }
    dc config -q
    backup="$HOME/vcraft-backups/$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$backup"
    grep '^IMAGE=' .env.release > "$backup/image.env"
    git rev-parse HEAD > "$backup/commit.txt"
    dc stop web
    trap 'dc start web' EXIT
    dc exec -T db pg_dump -U postgres -Fc vcraft > "$backup/database.dump"
    dc run --rm --no-deps -T web tar -C /app/storage/uploads -czf - . > "$backup/uploads.tar.gz"
    dc exec -T db pg_restore -l < "$backup/database.dump" >/dev/null
    tar -tzf "$backup/uploads.tar.gz" >/dev/null
    echo "Đã sao lưu vào $backup"
)
```

### Cập nhật theo image.txt mới

Sau khi sao lưu, ghi đè `~/image.txt` bằng tệp mới và thay `DAN_SHA_COMMIT` bằng commit tương ứng. Tệp thiếu, sai dạng hoặc image không tải được thì khối dừng trước khi đổi mã hay `.env.release`.

```bash
(
    set -eu
    commit=DAN_SHA_COMMIT
    cd ~/vCraft-Web
    ls .env.release >/dev/null
    dc() { docker compose --env-file .env.release -f compose.release.yaml "$@"; }
    dc config -q
    image="$(cat ~/image.txt)"
    [[ $image =~ ^ghcr\.io/[a-z0-9._/-]+@sha256:[0-9a-f]{64}$ ]] || { echo "image.txt không hợp lệ" >&2; exit 1; }
    docker pull "$image"
    git fetch origin
    git checkout "$commit"
    sed -i "s|^IMAGE=.*|IMAGE=$image|" .env.release
    dc up -d --wait --wait-timeout 180
    dc ps -a
    curl -fsS http://127.0.0.1:5000/api/health
)
```

### Quay lại digest cũ

Chạy lại đúng khối lệnh cập nhật với commit và `image.txt` cũ. Nếu không còn `image.txt` cũ, lấy từ bản sao lưu: `sed 's/^IMAGE=//' ~/vcraft-backups/<thời-điểm>/image.env > ~/image.txt`; commit nằm trong `commit.txt` cùng thư mục. Việc này **chỉ đổi mã ứng dụng, không gỡ migration**: image cũ chỉ chạy đúng nếu schema mới còn tương thích. Nếu không tương thích, khôi phục bản sao lưu vào database và volume mới rồi kiểm tra trước khi mở lại tunnel.

**Không bao giờ chạy `dc down -v`**: lệnh này xóa cả database lẫn ảnh upload.
