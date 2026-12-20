# vCraft docs

- [Roadmap kiểm thử và hoàn thiện trước khi bảo vệ](roadmap-bao-ve.md)
- [Phase 1 · Kết quả kiểm thử quản trị và sửa lỗi](p1-results.md)

- Các luồng tương tác giữa người dùng, web, backend và cơ sở dữ liệu. [Biểu đồ tuần tự](uml/sequence-diagrams.html) · [Nguồn Mermaid](uml/sequence-diagrams.md)
- Đặc tả nghiệp vụ của vCraft. [Yêu cầu dự án](requirements/gdoc_requirements.txt)
- Báo cáo ERD và các quy tắc nghiệp vụ. [Thiết kế cơ sở dữ liệu](erd/erd-draft.md)
- Thành phần tầng lưu trữ, ví dụ giao dịch và cách đọc PostgreSQL thành JSON. [Persistence Layer](persistence-layer.md)
- Các endpoint, định dạng request và xác thực. [API](api.md)
- Hướng dẫn triển khai Docker, PaaS và Cloudflare Tunnel cho bản demo. [Triển khai](deploy.md)
- Bản xem tương tác và dữ liệu nguồn của sơ đồ. [Trang trực quan](erd/visualizers/schema_visualizer.html) · [Nguồn ERD](erd/source/erd-source.json)
- DDL và dữ liệu mẫu cho PostgreSQL. [Script khởi tạo](../database/postgresql/relational-schema.sql)

Đây là bản nháp. Không chạy migration production trước khi chốt domain, trạng thái và quyền của nhóm.
