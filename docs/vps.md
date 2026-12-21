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
