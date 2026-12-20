# Phase 2 · Kết quả bản đồ làng nghề

## Phạm vi

- Tìm xưởng không phân biệt dấu tiếng Việt, kết hợp với bộ lọc đang đón khách.
- Nền vector OpenFreeMap có nền ảnh Stadia Maps dự phòng.
- Nền ảnh hết thời gian chờ sau 12 giây, báo lỗi rõ ràng và có nút thử lại.
- Thử lại không nhân đôi lớp nền hoặc ghim. Sự kiện muộn sau khi rời trang bị bỏ qua.
- Popup nhóm và popup điện thoại chừa chỗ cho nút phóng to, nút đóng và nội dung dài.

## Kiểm thử

- Kiểm thử bản đồ và tìm kiếm: **11/11 đạt**.
- Kiểm thử frontend toàn bộ: **218/218 đạt**.
- Kiểm tra cú pháp: **253 tệp đạt**.
- Tích hợp ORM PostgreSQL: **đạt** trên CSDL kiểm thử riêng `vcraft_orm_test_*`.
- Ma trận trình duyệt dùng `agent-browser` đã chạy 6 ca 390/1366 px với nền bình thường, chặn vector và chặn cả hai nguồn. Các ca đều tìm được xưởng, mở popup nhóm, mở hồ sơ đúng, và ca chặn nền khôi phục được nền vector sau thử lại.

Ảnh bằng chứng nằm trong thư mục thử nghiệm cục bộ `C:\Users\Hp\AppData\Local\vcraft-demo-51\phase2`.

## Giới hạn

Nền bản đồ trực tuyến được xác minh từ môi trường thử nghiệm hiện tại. Chưa kiểm tra với mọi nhà cung cấp tile hoặc mạng doanh nghiệp có proxy riêng.
