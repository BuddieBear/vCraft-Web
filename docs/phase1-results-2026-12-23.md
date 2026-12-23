# Phase 1 · Kiểm thử các luồng bị chặn

[Nghiên cứu](research-phase1-blockers.md) dựa trên `a52bde7`. Chạy lại Chrome trên `9a7c3ab` với PostgreSQL riêng và bốn vai trò khách, người mua, nghệ nhân, quản trị viên.

| Mã | Kết quả và cách kiểm chứng |
|---|---|
| B-H01 | Khi chạy development mặc định, liên kết dùng một lần xuất hiện ở terminal máy chủ. Dùng liên kết đó đổi mật khẩu và đăng nhập thành công. Tài khoản có và không tồn tại đều nhận cùng phản hồi công khai. Production thiếu cấu hình trả 503. |
| B-H02 | Bảng xếp hạng giữ tên xưởng nội bộ dưới dạng văn bản. Trang quản lý chỉ dẫn tới hồ sơ công khai khi đủ điều kiện. API dùng cùng bộ lọc với danh mục. |
| B-H03 | Trang QR sản phẩm nội bộ dẫn về danh mục. URL bán lẻ cũ chuyển hướng một lần tới quy trình. Sản phẩm công khai dẫn về chi tiết, slug lạ trả 404. Lỗi cũ xảy ra khi người dùng bấm liên kết quay lại. |
| B-L02, B-L03 | Hồ sơ dùng lời nhắc riêng cho số điện thoại. Mã hoặc liên kết dán vào có thể đọc được và bị xóa khi rời luồng. Chrome kiểm tra cả liên kết sai và liên kết hợp lệ. |
| B-M17 | Chưa tái hiện hai phản hồi 200. Khi giữ yêu cầu đang gửi rồi kích hoạt lại, Chrome ghi nhận một POST, một lần tăng phiên bản và một thông báo cho quản trị viên thử nghiệm. Hai yêu cầu API đồng thời cho một 200 và một 409. |
| B#14 | Có tin gắn nhãn minh họa và một xưởng công khai trong DB thử. Danh sách storefront loại cả năm xưởng seed. Không thay đổi dữ liệu chạy thật hoặc schema. |

## Sau rà soát độc lập

Đã tái hiện lỗi liên kết IPv4 trên máy chủ chỉ nghe IPv6. [Kiểm thử loopback](../backend/tests/unit/reset-loopback.test.js) mở liên kết qua HTTP với cả 127.0.0.1 và [::1]. Sau sửa, 255/255 unit test và ca tích hợp auth-username trên PostgreSQL mới đều đạt. Chrome chạy lại đạt khi bắt buộc bấm liên kết quy trình của đúng sản phẩm nội bộ và kiểm tra HTTP 200, URL cùng tiêu đề trang đích cho cả hai nút quay về từ QR. Kết quả 49 ca bên dưới thuộc lượt trước rà soát.

## Chạy lại

1. Dùng cấu hình công cụ [Phase 0](phase0-baseline-2026-12-23.md) với `NODE_PATH`, `CHROME_PATH` và `PHASE0_POSTGRES_URL`. Chạy `npm run test:phase1`. [Script Chrome](../scripts/phase1/browser.js) kiểm tra ở 390 × 844 px. Hai ca fixture và ba nhóm kiểm tra Chrome đều đạt. Trình chạy đã xóa DB tạm.
2. Đặt URL PostgreSQL local hợp lệ cho ứng dụng. Chạy `npm run check:syntax` và `npm run test:unit`. Kiểm tra cú pháp đạt 280 tệp. Sau khi bổ sung tùy chọn mặc định cho hàm dựng trang QR, 254/254 unit test đạt.
3. Đặt `ORM_TEST_DATABASE_URL` tới DB thử rỗng riêng có tên bắt đầu bằng `vcraft_orm_test_`. Chạy `npm test`. Trong quá trình tích hợp, 49 ca thuộc 27 nhóm đạt, gồm migration mới và kiểm tra seed ở bộ bao ngoài. Lượt này mất khoảng 375 giây. Đã dọn DB sau kiểm thử.

Chưa gửi email thật qua Resend hoặc chạy MySQL trong đợt này. Hướng dẫn cấu hình email nằm trong [tài liệu triển khai](deploy.md). Giữ riêng terminal development vì liên kết khôi phục cho phép đổi mật khẩu.
