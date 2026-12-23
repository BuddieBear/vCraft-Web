# Từ làng lụa đến đơn đặt làm trên vCraft

Khảo sát ngày 23/12/2026. Đối chiếu nội dung công khai của các trang chính thức với [yêu cầu vCraft, mục 2–4](requirements/gdoc_requirements.txt) và [đường dẫn hiện có](../frontend/src/site-paths.js). Các đề xuất dưới đây chỉ liên quan đến cách trình bày dữ liệu và thao tác sẵn có. Chưa kiểm thử giao dịch trên các website tham khảo.

## Quyết định quan trọng trên trang chủ

Đề bài xác định mua sỉ là luồng giao thương chính. Đặt **Yêu cầu báo giá** dẫn đến `/dat-si` cạnh **Xem sản phẩm** dẫn đến `/danh-muc`. Dùng một câu ngắn để người mua hiểu khi nào cần báo giá, chẳng hạn “Đặt dệt theo mẫu, số lượng và ngày cần nhận”. Giữ **Bản đồ làng nghề** dễ tìm trong điều hướng cho người chuẩn bị đến thăm. Ảnh nên cho thấy người dệt bên khung cửi hoặc chi tiết sợi lụa, với chú thích đúng xưởng nếu có dữ liệu.

## Quan sát từ nguồn và cách áp dụng

| Nguồn chính thức | Điều quan sát được | Ứng dụng cho vCraft |
| --- | --- | --- |
| [Visit Hanoi · Làng lụa Vạn Phúc](https://visithanoi.hanoi.gov.vn/experience-hanoi/article/hanoi-van-phuc-silk) | Bài giới thiệu gắn câu chuyện nghề dệt với cảnh quan làng và có mục bản đồ GPS. | Từ phần giới thiệu làng dẫn đến bản đồ. Khi mở hồ sơ xưởng, cho thấy tên người làm nghề, ảnh xưởng và sản phẩm để khách nhận ra nơi mình muốn đến. |
| [Bát Tràng Museum · Thông tin tham quan](https://battrang.museum/contact/) | Bảo tàng công bố địa chỉ, giờ theo từng buổi và điều kiện tham quan từng khu vực. | Ghim ở `/ban-do` cần ưu tiên tên, địa chỉ, giờ riêng của xưởng và liên kết **Xem xưởng**. Giữ nguyên giờ nghỉ giữa buổi nếu có. Khi thiếu lịch, ghi “Chưa có giờ mở cửa”. |
| [UNESCO · Nghề thủ công truyền thống](https://ich.unesco.org/en/traditionalcraftsmanship-00057) | Tri thức, kỹ năng và cách truyền nghề là phần cốt lõi của di sản. Một số kỹ thuật là bí quyết của cộng đồng. | Đặt câu chuyện nghệ nhân gần ảnh công đoạn. Trên trang QR, tách phần giới thiệu cách dệt khỏi **Nhật ký lô** chứa ngày, ảnh và ghi chú thực tế được phép hiển thị. |
| [Ten Thousand Villages · Ink Splatters Silk Scarf](https://www.tenthousandvillages.com/products/ink-splatters-silk-scarf) | Trang khăn lụa có nhiều ảnh, giá, đánh giá, nút thêm vào giỏ, chất liệu, xuất xứ và phần giới thiệu đơn vị sản xuất. | Trên trang bán lẻ, nhóm tên sản phẩm, xưởng, giá theo đơn vị, tình trạng hàng và hành động mua cạnh ảnh. Trên trang mẫu lụa, ghi rõ **Mẫu tham khảo** và ưu tiên lối sang đặt sỉ. |
| [Etsy Seller Handbook · Ảnh sản phẩm](https://www.etsy.com/seller-handbook/article/22504064051) | Ảnh trong bối cảnh sử dụng, ảnh nhóm và ảnh quá trình làm giúp trả lời những câu hỏi khác nhau. Etsy lưu ý ảnh được hiển thị theo nhiều tỉ lệ. | Trong biểu mẫu đăng sản phẩm, gợi ý ảnh toàn bộ khăn, cận vân dệt và ảnh khi choàng. Kiểm tra ảnh bìa khi thu nhỏ trên thẻ danh mục. Ảnh minh họa kỹ thuật cần được phân biệt với ảnh ghi nhận một lô cụ thể. |
| [Etsy Help · Đặt sản phẩm theo yêu cầu](https://help.etsy.com/hc/en-us/articles/115015440167-How-to-Request-a-Personalized-or-Custom-Item?segment=shopping) | Người mua có thể bắt đầu từ sản phẩm mẫu, mô tả yêu cầu, nêu ngày cần nhận và trao đổi chi phí. | Ở `/dat-si`, đặt số lượng, đơn vị, ngày cần nhận và mô tả mẫu gần nhau. Khi xem phản hồi, cho khách so sánh cùng một thứ tự thông tin giữa các xưởng. |

## Những điểm cần kiểm tra khi duyệt giao diện

Các tình huống sau xuất phát từ yêu cầu riêng của vCraft. Thử ở chiều rộng 390 px và 1366 px, dùng dữ liệu sẵn có và đúng quyền từng vai trò.

1. **Khách tham quan** mở ghim có nhiều xưởng, phân biệt từng địa chỉ và giờ mở cửa, rồi vào đúng hồ sơ. Kiểm tra nút đóng và liên kết vẫn nhìn thấy khi tên xưởng dài.
2. **Khách quét QR** nhận ra sản phẩm và xưởng trước khi cuộn. Khi đổi lô, mã lô và các mốc ảnh phải cùng thuộc lô đang xem. Nếu chưa có mốc, thông báo rõ “Lô này chưa có nhật ký” bên dưới mã lô.
3. **Người mua lẻ** lọc theo xưởng, nhận ra hàng còn bán, kiểm tra số lượng và tổng tiền trước thanh toán. Trong lịch sử đơn, trạng thái giao hàng và quyền đánh giá phải dễ nhận biết bằng chữ.
4. **Người mua sỉ** đối chiếu hai chào giá theo tên xưởng, giá kèm đơn vị và thời gian cam kết. Trên điện thoại, mỗi chào giá giữ đủ nhãn. Trước khi chốt, khách thấy rõ xưởng được chọn. Sau khi chốt, trạng thái hiện tại và lối xem nhật ký nổi bật hơn các chào giá cũ.
5. **Nghệ nhân** phân biệt hạn khách cần nhận với thời gian xưởng cam kết trong màn hình đấu thầu. Khi cập nhật nhật ký, kiểm tra tên sản phẩm, mã lô và công đoạn ngay cạnh vùng chọn ảnh.
6. **Ban quản lý** nhận biết hồ sơ chờ duyệt, yêu cầu cần điều phối và tin cộng đồng ở các khu vực riêng. Trạng thái có nhãn chữ để người dùng vẫn phân biệt được khi khó nhận ra màu.
