# P1 · Quản lý hồ sơ xưởng

**PASS trong phạm vi đã chạy** · SHA `1e759516d694913042e3b612828b63ee3bf7dee1`. Theo [ma trận quản trị](research-phase1-admin.md), dùng agent-browser trong phiên `phase1axadmin` trên `http://127.0.0.1:5176/quan-ly-xuong`, CSDL riêng `vcraft_phase1a`. Thao tác qua biểu mẫu, đọc cây trợ năng và nội dung DOM, so chiều rộng trang và kiểm tra tên xưởng qua GET công khai `/api/artisans`. Đã đóng phiên.

| Kích thước | Thao tác | Kết quả |
|---|---|---|
| 390 × 844 và 1366 × 768 | Mở trực tiếp bằng khách, buyer, nghệ nhân p1form1366, admin | Giao diện khách báo 401 và mời đăng nhập. Buyer và nghệ nhân thấy 403, không có biểu mẫu. Admin thấy danh sách và mục cấp tài khoản. Chiều rộng tài liệu tương ứng 375 và 1366 px, không tràn ngang. |
| 390 × 844 | Gửi trống rồi cấp tài khoản p1form390 | Bảy trường bắt buộc báo lỗi. Sau khi điền hợp lệ, tổng số xưởng tăng từ 5 lên 6, một hồ sơ chờ duyệt. |
| 390 × 844 | Xem minh chứng, từ chối với ba dấu cách rồi nhập `P1 missing evidence` | Lần đầu báo cần nhập lý do, hồ sơ vẫn chờ. Lần sau thẻ trong mục Bị từ chối giữ đúng lý do. |
| 1366 × 768 | Nhấp đúp Cấp tài khoản cho p1form1366, mở hồ sơ, duyệt, tìm theo tên đăng nhập | Tổng tăng từ 6 lên 7, chỉ một hồ sơ chờ. Sau duyệt có 6 xưởng hoạt động, 0 chờ. Tìm được đúng một thẻ đang hoạt động. |
| 1366 × 768 → 390 × 844 | Hai tab admin cùng xem p1form1366, tab thứ hai đình chỉ, tab cũ gửi lại, mở lại xưởng từ danh sách đình chỉ | Tab cũ báo trạng thái đã đổi ở phiên khác và cập nhật bộ đếm thành 0 hoạt động, 1 đình chỉ cho từ khóa này. Mở lại thành công. GET công khai có tên P1 Forms 1366 trước đình chỉ, mất khi đình chỉ và xuất hiện lại khi mở. |

## Phiên bản khi đình chỉ

[UI](../frontend/src/pages/admin.page.js#L253-L263) gửi `expectedVersion` khi có số phiên bản. [API](../backend/src/routes/admin.routes.js#L54) cho phép bỏ qua. [Repository](../backend/src/repositories/users.repository.js#L113-L131) chỉ so phiên bản khi được cung cấp, vẫn kiểm tra trạng thái và tăng phiên bản khi ghi. [features.test.js](../backend/tests/integration/features.test.js#L397-L399) gửi riêng `isSuspended` và đòi 204 khi đình chỉ hoặc mở lại hợp lệ ở dòng 762 và 789. [edge-cases-section-1-5.test.js](../backend/tests/integration/edge-cases-section-1-5.test.js#L196-L220) đòi 409 cho phiên bản cũ. Đã đọc mã kiểm thử, chưa chạy lại hai tệp. Bắt buộc phiên bản sẽ phá tương thích. Client bỏ phiên bản vẫn có thể ghi sau khi trạng thái quay lại giá trị cũ. Chưa thấy lỗi cần sửa trong luồng UI.

Hai hồ sơ thử còn trong CSDL riêng, p1form390 bị từ chối và p1form1366 đang hoạt động. Không sửa xưởng có sẵn. Chưa thử đổi định danh, hết hạn token giữa thao tác hoặc lặp toàn bộ phép ghi ở cả hai kích thước.
