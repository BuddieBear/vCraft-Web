# Từ làng lụa đến gian hàng vCraft

Ngày 23/12/2026, đối chiếu nội dung công khai của bốn website lụa Việt Nam với yêu cầu và mã giao diện tại `54f931eef2c48ba3ba45051c8551b8d7705e9310`. Các mô tả về chất liệu và xuất xứ là thông tin do từng đơn vị công bố. Chưa kiểm thử giao diện trên trình duyệt.

**PASS** Đã đọc các trang nguồn được dẫn bên dưới và kiểm tra đường dẫn tệp trong Git tại phiên bản trên.

**SHA** `54f931eef2c48ba3ba45051c8551b8d7705e9310`  
**METHOD** Đọc requirements và bốn module frontend, rồi đối chiếu trang chính, sản phẩm và liên hệ của các website nguồn.  
**ISSUES** Dữ liệu giờ mở cửa, địa chỉ và thông số sản phẩm không đồng nhất giữa các xưởng.  
**BLOCKED** Không có.

## Trang chủ — từ khung cửi đến sản phẩm

[Nha Xá](https://nhaxa.vn/) giải thích sự khác nhau giữa khung cửi cũ và máy dệt hiện đại. [Hạnh Silk](https://hanhsilk.com/) kể chuyện nghề lụa đũi Nam Cao và đặt liên kết mua sắm theo nhóm thời trang.

[Mục tiêu triển lãm và giao thương](requirements/gdoc_requirements.txt#L33) đã thể hiện qua [hai ảnh đầu trang](../frontend/src/pages/home.page.js#L19-L30) dẫn đến sản phẩm và xưởng. **Đề xuất** giữ nút “Khám phá sản phẩm” trên ảnh khung cửi, thêm liên kết “Gặp gỡ các xưởng” ngay cạnh để người muốn ghé làng không phải chờ chuyển ảnh.

## Chi tiết — phân biệt thông số và nhật ký

[Vạn Phúc Silk](https://luavanvanphuc.com/khan-lua-ve-nghe-thuat-hoa-hong) ghi kích thước 80 × 180 cm và kỹ thuật vẽ tay cho mẫu Hoa Hồng. [SenSilk](https://khanluatotam.com/en/about-us) giới thiệu cả lụa dệt máy và dệt thủ công từ Nha Xá và Bảo Lộc.

[Yêu cầu chi tiết sản phẩm](requirements/gdoc_requirements.txt#L49) gồm ảnh, giá, câu chuyện và nhật ký. [Trang chi tiết](../frontend/src/pages/product-detail.page.js#L18-L28) có ô chất liệu. [Nhật ký theo lô](../frontend/src/pages/product-detail.page.js#L106-L122) chỉ tải cho sản phẩm bán, còn hướng dẫn quy trình xuất hiện cả trên mẫu tham khảo. **Đề xuất** đặt kích thước và kỹ thuật cạnh chất liệu khi xưởng cung cấp dữ liệu cho mẫu đó. Ghi rõ “Quy trình minh họa” cho hướng dẫn chung và dành “Nhật ký sản xuất” cho dữ liệu theo lô.

## Danh bạ — chọn đúng nơi để ghé

[Hạnh Silk](https://hanhsilk.com/contact/) tách giờ làm việc và vùng nguyên liệu Nam Cao. [Vạn Phúc Silk](https://luavanvanphuc.com/khan-lua-ve-nghe-thuat-hoa-hong) công bố địa chỉ kiốt và giờ làm việc ngay trên trang bán khăn.

[Yêu cầu về ghim bản đồ](requirements/gdoc_requirements.txt#L53-L55) gồm thông tin ngắn, giờ mở cửa và đường dẫn đến gian hàng. [Danh bạ bản đồ](../frontend/src/pages/artisan-map.page.js#L186-L194) đã có tìm theo tên và lọc xưởng đón khách. [Hồ sơ cơ sở](../frontend/src/pages/workshop-reference.page.js#L91-L106) có địa chỉ, giờ làm việc và nguồn. **Đề xuất** hiển thị giờ làm việc cùng nút “Xem gian hàng” trên từng ghim và dòng kết quả. Ghi riêng tình trạng đón khách trải nghiệm, tránh suy ra khả năng tham quan từ giờ mở cửa.
