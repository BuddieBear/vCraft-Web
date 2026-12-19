# Kiến trúc vCraft

vCraft là ứng dụng JavaScript mô-đun gồm [giao diện](frontend/README.md) HTML/CSS thuần, máy chủ Express, Prisma và PostgreSQL. Mã giao diện không truy cập cơ sở dữ liệu; mã nghiệp vụ phía máy chủ không thao tác DOM. Các ranh giới này được kiểm tra tự động bằng `backend/tests/unit/architecture-boundaries.test.js`. Xem thêm [hướng dẫn chạy cục bộ](README.md).

## Cấu trúc thư mục

```text
vCraft/
├── ARCHITECTURE.md
├── backend/
│   ├── scripts/
│   │   └── export-catalog.js             # Xuất danh mục qua presenter dùng chung
│   ├── src/
│   │   ├── server.js                      # Điểm khởi động HTTP server
│   │   ├── app.js                         # Cấu hình ứng dụng Express
│   │   ├── config/                        # Cấu hình, bảo mật, đường dẫn và lưu media
│   │   ├── routes/                        # Tuyến HTTP, lược đồ Zod và ghép middleware
│   │   ├── middlewares/                   # Xác thực, phân quyền, kiểm tra và xử lý lỗi
│   │   ├── controllers/                  # Điều phối request/response HTTP
│   │   ├── services/                     # Quy tắc nghiệp vụ và điều phối giao dịch
│   │   ├── presenters/                   # Chuẩn hóa DTO/HTML trả ra ngoài
│   │   ├── repositories/                 # Truy vấn và ghi dữ liệu qua Prisma
│   │   ├── realtime/                     # Luồng sự kiện SSE
│   │   ├── database/                     # Prisma Client và truy vấn PostgreSQL đặc thù
│   │   └── data/                         # Dữ liệu tham chiếu phía máy chủ
│   └── tests/
│       ├── unit/                         # Kiểm tra lớp, ranh giới và tiện ích
│       └── integration/                  # Kiểm tra PostgreSQL và luồng nghiệp vụ
├── frontend/
│   ├── index.html                        # Khung ứng dụng chính
│   ├── login.html                        # Trang đăng nhập độc lập
│   ├── 404.html                          # Trang không tìm thấy tĩnh
│   ├── public/                           # Tài nguyên tĩnh công khai
│   ├── tests/                            # Kiểm tra thành phần và tiện ích giao diện
│   └── src/
│       ├── main.js                       # Điểm khởi động và tải trang lười
│       ├── api/                          # HTTP/SSE client và client danh mục
│       ├── data/                         # Logic thuần: dữ liệu, định dạng, nhãn, kiểm tra
│       ├── components/                   # Thành phần giao diện dùng chung
│       ├── pages/                        # Điều phối màn hình và bộ kết xuất con
│       │   ├── cart/                     # Thành phần giỏ hàng
│       │   ├── map/                      # Tải và dựng bản đồ
│       │   ├── retail/                   # Thành phần đơn bán lẻ
│       │   └── wholesale/                # Màn hình và bộ kết xuất đặt sỉ
│       └── styles/                       # CSS dùng chung
├── prisma/
│   ├── schema.prisma                     # Mô hình Prisma cho PostgreSQL
│   ├── migrations/                       # Lịch sử migration
│   └── seed.js                           # Dữ liệu mẫu phát triển
├── scripts/
│   ├── check-syntax.js                   # Kiểm tra cú pháp JavaScript đa nền tảng
│   └── run-unit-tests.js                 # Chạy unit test tuần tự, ổn định trên CI
├── database/                             # DDL và tài liệu CSDL ban đầu
├── docs/                                 # Tài liệu kỹ thuật và yêu cầu
├── .github/workflows/ci.yml              # Cổng kiểm tra tự động trên CI
├── package.json
└── README.md
```

## Luồng xử lý và ranh giới tầng

### Backend: năm tầng

```text
Route / Lược đồ Zod / Middleware
    → Controller
    → Service
    → Presenter / Repository
    → Prisma / PostgreSQL
```

- **Route, lược đồ và middleware** gắn URL, kiểm tra dữ liệu, xác thực và phân quyền. Các tuyến được khai báo trong `backend/src/routes/`; lược đồ dùng chung nằm ở `backend/src/routes/schemas.js`.
- **Controller** nhận request đã được kiểm tra, gọi service và định dạng response HTTP. Controller không gọi Prisma hoặc SQL trực tiếp.
- **Service** chứa quy tắc nghiệp vụ, kiểm tra quyền theo tài nguyên và điều phối giao dịch. State machine báo giá nằm trong `backend/src/services/wholesale.service.js`.
- **Presenter** chuẩn hóa DTO và HTML trước khi trả ra HTTP hoặc script xuất JSON. **Repository** tập trung truy vấn, ghi dữ liệu và các giao dịch.
- **Prisma/PostgreSQL** là lớp lưu trữ cuối. Các truy vấn tìm kiếm và khóa hàng riêng PostgreSQL nằm trong `backend/src/database/postgresql/`. Xem [thiết kế Persistence Layer](docs/persistence-layer.md) và [tài liệu API](docs/api.md).
- Kênh đẩy thời gian thực tách khỏi response thông thường: `backend/src/realtime/notification-stream.js` phát sự kiện qua SSE; service và repository chỉ phát thông báo qua giao diện đã định nghĩa.

### Frontend: bốn tầng

```text
pages/ (điều phối và bộ kết xuất con)
    → components/ (UI dùng chung)
    → api/ (HTTP/SSE client)
    → data/ (logic thuần, định dạng, nhãn và kiểm tra)
```

- `frontend/src/main.js` nhận diện URL và tải page module bằng `import()` động; các page không được đưa logic truy vấn Prisma vào giao diện.
- `pages/` điều phối màn hình; các thư mục `cart/`, `map/`, `retail/` và `wholesale/` chia nhỏ bộ kết xuất theo miền.
- `components/` quản lý tương tác và UI dùng chung như thông báo, hộp thoại, guard gửi form và cập nhật DOM cục bộ.
- `api/` tập trung HTTP, xác thực phiên, tải media và SSE. `data/` chỉ chứa hàm thuần hoặc dữ liệu miền, không phụ thuộc DOM hay network.
- `backend/tests/unit/architecture-boundaries.test.js` khóa tự động các ranh giới import giữa route/controller, service, repository, presenter và các lớp frontend; cùng test này cũng chặn tệp JavaScript rỗng và liên kết tài liệu hỏng.

## Mẫu thiết kế áp dụng trong vCraft

| Mẫu thiết kế | Cách áp dụng và tệp chứng minh |
| --- | --- |
| Kiến trúc phân lớp và Repository | `backend/src/routes/`, `backend/src/controllers/`, `backend/src/services/`, `backend/src/repositories/` tách rõ tiếp nhận, nghiệp vụ và lưu trữ. |
| Presenter / bộ ánh xạ DTO | `backend/src/presenters/` chuẩn hóa tiền tệ và ngày giờ dùng chung cho HTTP API và `backend/scripts/export-catalog.js`. |
| State machine vòng đời báo giá | `backend/src/services/wholesale.service.js` và `backend/src/repositories/wholesale.repository.js` điều phối các trạng thái báo giá. |
| Kiểm soát đồng thời lạc quan và khóa hàng | `reviewVersion`/`expectedVersion` trong lớp quản trị kết hợp `backend/src/database/postgresql/row-locks.js`. |
| Pub/Sub và Observer cho thời gian thực | `backend/src/realtime/notification-stream.js` phát SSE; `frontend/src/api/http.js` quản lý phiên; `frontend/src/components/notification-bell.js` quan sát sự kiện và cập nhật UI. |
| Dependency Injection để kiểm thử | `createHealthRouter(checkDatabase)` trong `backend/src/routes/health.routes.js` nhận probe cơ sở dữ liệu; các factory frontend nhận callback và dependency từ bên ngoài. |
| Module và chia mã theo nhu cầu | `import()` động trong `frontend/src/main.js`; bản đồ được tải lười trong `frontend/src/pages/home.page.js`. |
| Guard và tiện ích điều phối | `frontend/src/components/async-control.js` dùng AbortController, debounce và IME; `submit-guard.js` khóa gửi trùng; `partial-updates.js` cập nhật DOM cục bộ. |

## Phân hệ nghiệp vụ

Tên phân hệ được dùng thống nhất qua route, service, repository và page tương ứng.

| Phân hệ | Phạm vi |
| --- | --- |
| `auth`, `users` | Đăng ký, đăng nhập, phiên, hồ sơ và vai trò; dữ liệu dùng `backend/src/repositories/users.repository.js`. |
| `artisans` | Hồ sơ, chứng nhận, duyệt xưởng và vị trí nghệ nhân trên bản đồ. |
| `products` | Danh mục, sản phẩm, giá và nội dung trưng bày. |
| `traceability` | Lô sản phẩm, nhật ký công đoạn và mã QR theo quyền của người mua và xưởng. |
| `retail` | Giỏ hàng, tồn kho, thanh toán và đơn bán lẻ B2C. |
| `wholesale` | Yêu cầu báo giá, đấu thầu, phân bổ và sản xuất B2B. |
| `reviews` | Đánh giá đã xác minh cho sản phẩm và nghệ nhân. |
| `notifications` | Thông báo, đánh dấu đã đọc và luồng SSE. |
| `news` | Bài viết và tin cộng đồng làng nghề. |
| `admin` | Duyệt/đình chỉ nghệ nhân, phân tích và xuất báo cáo. |
| `health` | Probe sức khỏe PostgreSQL và response không cache qua `backend/src/routes/health.routes.js`. |
| `media` | Tải ảnh lên WebP và kiểm quyền truy cập ảnh lô riêng tư qua `backend/src/services/media.service.js` và `backend/src/config/media-storage.js`. |

## Cổng kiểm tra chất lượng và CI

Các cổng bắt buộc trước khi tích hợp thay đổi:

1. `npm run check:syntax` kiểm tra cú pháp toàn bộ JavaScript bằng Node.
2. `npm run test:unit` chạy unit test backend/frontend tuần tự để tránh nhiễu tài nguyên và kiểm tra ranh giới kiến trúc.
3. `npm run db:test` chạy 24 nhóm integration trên PostgreSQL 18 cô lập.
4. `.github/workflows/ci.yml` chạy `db:validate`, `db:generate`, hai cổng syntax/unit ở trên rồi mới chạy integration test.

Mọi thay đổi schema phải được đánh giá riêng; tài liệu này không thay đổi `prisma/schema.prisma`.
