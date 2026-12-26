# vCraft · Nghiên cứu giao diện Phase 3–6

**PASS** cho phần nghiên cứu ngày 23/12/2026 tại SHA `6f89bf7b99d918cc89d47d6c820ec376f273e372`. Phạm vi gồm đối chiếu [yêu cầu mục 2–3](requirements/gdoc_requirements.txt), [API](api.md), [đường dẫn](../frontend/src/site-paths.js) với tài liệu chính thức. Các tiêu chí dưới đây là đề xuất kiểm thử. Chưa thực hiện giao dịch, kiểm thử trình duyệt hay đo hiệu năng trong đợt nghiên cứu này.

## Mua lẻ và thanh toán

[Etsy hướng dẫn mua hàng](https://help.etsy.com/hc/en-us/articles/115013196707-How-to-Purchase-an-Item-On-Etsy) cho phép chọn từng cửa hàng khi thanh toán giỏ nhiều nơi bán. vCraft yêu cầu tài khoản BUYER và xác nhận các dòng trong giỏ. Có thể học cách nhóm hàng theo xưởng mà vẫn giữ một lần xác nhận cho toàn giỏ.

- Tại trang sản phẩm có giá niêm yết, đặt đơn vị bán bên giá và số lượng. Mẫu tham khảo dẫn sang yêu cầu báo giá. Trước khi đặt hàng, cho khách rà lại từng xưởng, thành tiền, tổng cộng, người nhận, số điện thoại, địa chỉ và lựa chọn trả khi nhận hàng hoặc chuyển khoản.
- Khi API trả `409 CART_CHANGED`, tải lại giỏ, làm nổi bật giá, số lượng hoặc đơn vị thay đổi và yêu cầu xác nhận lại. Giữ thông tin người nhận trong phiên nhập liệu. Thử đổi đơn vị bán trong khi khách đang điền địa chỉ để kiểm tra ứng dụng không tự gửi lại đơn.
- Sau khi tạo đơn, hiển thị “Đã đặt hàng” và “Chưa thanh toán” cho cả hai phương thức. Trong lịch sử, thử đơn hai xưởng có một phần bị hủy. Tổng mới phải khớp API và phần còn lại vẫn có trạng thái giao, thu tiền riêng. Chỉ mở đánh giá xác minh cho phần đã giao khi đơn đã thanh toán.

## Nghệ nhân và Ban quản lý

| Nguồn và quan sát | Chức năng vCraft | Bài học UI và cách kiểm tra |
| --- | --- | --- |
| [Etsy Shop Dashboard](https://help.etsy.com/hc/en-us/articles/360000343908-How-to-Use-Your-Dashboard-to-Manage-Your-Shop) tập hợp nhắc việc và dẫn tới danh sách đơn. | Nghệ nhân cập nhật hồ sơ, sản phẩm, nhật ký và phản hồi báo giá. | Tại /xuong-cua-toi, ưu tiên lời mời cần trả lời và đơn đang xử lý. Mỗi số đếm dẫn đến danh sách tương ứng. Thử xưởng bị đình chỉ giữa phiên, giải thích vì sao không thể chào giá mới và giữ lối xử lý đơn được giao trước đó. |
| [Shopify quản lý đơn](https://help.shopify.com/en/manual/orders/search-view-print-orders) lọc độc lập theo tình trạng giao, thanh toán và khoảng ngày. | Ban quản lý duyệt xưởng, điều phối đơn sỉ và theo dõi hoạt động. | Tại /quan-tri, ghi kỳ thống kê và phạm vi của mỗi chỉ số. Tại /quan-ly-xuong, phân biệt xưởng đủ điều kiện nhận việc bằng văn bản. Tại /don-ban-le, tách cột giao hàng và thu tiền. Thử lọc qua nửa đêm giờ Việt Nam và đối chiếu số đếm với danh sách chi tiết. |

## Truy xuất bằng QR

[GS1 mô tả sự kiện EPCIS](https://support.gs1.org/support/solutions/articles/43000755325) theo đối tượng, thời điểm, địa điểm và bối cảnh nghiệp vụ. Có thể dùng các câu hỏi đó để sắp xếp nhật ký vCraft. Việc áp dụng cách trình bày này chưa đủ để xác nhận tương thích EPCIS.

1. QR sản phẩm mở `/trace/product/:slug`. Ghi rõ mã lô có nhật ký đang xem, liên kết các lô khác và tách phần “Quy trình minh họa”. Khi chưa có bản ghi thực tế, giữ thông báo trống cạnh phần minh họa.
2. QR lô mở `/trace/batch/:code`. Ưu tiên tên sản phẩm, mã lô, xưởng rồi đến từng mốc thời gian, công đoạn, mô tả và ảnh. Nếu ảnh lỗi, người đọc vẫn xem được nội dung mốc.
3. Đường dẫn cũ `/trace/private/:code` vẫn công khai theo API. Cảnh báo nghệ nhân khi nhập ghi chú và tải ảnh để tránh đưa thông tin cá nhân lên nhật ký. Thử quét mã cũ và mới khi chưa đăng nhập, đối chiếu đúng lô kể cả khi đã có lô mới hơn.

## Nghiệm thu khả năng tiếp cận và hiệu năng

- Theo [WCAG 2.2 của W3C](https://www.w3.org/TR/WCAG22/), thử đi hết quy trình đặt hàng và lọc đơn chỉ bằng bàn phím (2.1.1). Kiểm tra tiêu điểm nhìn thấy và không bị thanh cố định che hoàn toàn (2.4.7, 2.4.11). Gắn lỗi với trường cần sửa, cho phép rà lại giao dịch và kiểm tra trình đọc màn hình nhận được thay đổi tổng tiền (3.3.1, 3.3.4, 4.1.3). Thử bố cục ở chiều rộng 320 CSS px theo 1.4.10, có xét ngoại lệ nội dung cần bố cục hai chiều.
- Theo [Google web.dev về Web Vitals](https://web.dev/articles/vitals), mục tiêu tại phân vị 75 của dữ liệu thực tế, tách điện thoại và máy tính, là LCP ≤ 2,5 giây, INP ≤ 200 ms và CLS ≤ 0,1. Đo riêng danh mục, checkout, dashboard và trang quét QR. Dành chỗ sẵn cho ảnh, kiểm tra độ trễ khi lọc đơn và theo dõi dịch chuyển bố cục khi giỏ cập nhật. Ghi rõ nếu chỉ có số đo phòng thử nghiệm.

**ISSUES** cần xác minh khi nghiệm thu gồm thay đổi giỏ, quyền xưởng giữa phiên, đúng lô QR và các chỉ số trên. Đây là tình huống kiểm thử, chưa xác nhận lỗi. **BLOCKED** không có trở ngại đối với nghiên cứu.
