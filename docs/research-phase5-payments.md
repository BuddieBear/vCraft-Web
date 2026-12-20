# P5 · Thanh toán bán lẻ với VNPAY PAY 2.1.0

**PASS cho bước nghiên cứu, ISSUES cho mức sẵn sàng tích hợp. Sandbox chưa chạy.** Mốc đọc là `vCraft-Web` tại `4ab5d96d89e2f1558a3eee318a387bb8fa4bae33`. Đã kiểm tra HEAD, đọc mã và kiểm thử tĩnh, đối chiếu [đầu vào P5](phase-inputs.md#p5--thanh-toán), [lộ trình §5](roadmap-bao-ve.md#5-vnpay-sandbox-có-điều-kiện) với các đoạn tài liệu chính thức được công cụ tìm kiếm lập chỉ mục. Công cụ web không mở trực tiếp được toàn trang. Chưa kiểm chứng tương thích qua mạng, chưa chạy kiểm thử ứng dụng, chưa dùng thông tin xác thực hay gọi API thanh toán.

**Phạm vi đề xuất** chỉ dùng nhà cung cấp giả trong kiểm thử, cổng tắt mặc định. [Cấu hình backend](../backend/src/config/env.js) và [mẫu môi trường](../.env.example) chưa khai báo năm mục sau. Tên biến dưới đây là đề xuất, không suy ra tình trạng môi trường riêng của người vận hành.

| Mục thiếu trong cấu hình mã nguồn | Tên đề xuất |
|---|---|
| Mã đơn vị thử nghiệm | `VNP_TMN_CODE` |
| Bí mật ký | `VNP_HASH_SECRET` |
| Địa chỉ thanh toán sandbox | `VNP_URL` |
| URL trình duyệt quay lại | `VNP_RETURN_URL` |
| URL máy chủ nhận thông báo | `VNP_IPN_URL` |

## Hiện trạng và khoảng trống tại SHA trên

- [Dịch vụ checkout, dòng 45–61](../backend/src/services/retail.service.js#L45) nhận diện VNPAY và MOMO nhưng trả 422 `PAYMENT_METHOD_UNAVAILABLE`. [Giỏ hàng, dòng 199–205](../frontend/src/pages/cart.page.js#L199) chỉ cho chọn COD hoặc chuyển khoản xác nhận khi giao. [Kiểm thử hiện có](../backend/tests/integration/retail-checkout-1-9.test.js#L126) đã bao phủ việc chặn cổng và có ca chuyển khoản.
- [Danh sách dùng chung](../frontend/src/data/payment-labels.js#L3) còn được [nextPayment](../backend/src/repositories/retail.repository.js#L276) dùng để cho phép xác nhận thu tiền lúc giao. Thêm VNPAY trực tiếp vào danh sách này sẽ mở đường xác nhận thủ công. Phải tách quyền thu thủ công khỏi danh sách phương thức khả dụng. Chặn cả thao tác trên đơn và từng xưởng.
- [Checkout](../backend/src/repositories/retail.repository.js#L106) tính tiền theo giá trong CSDL, trừ kho, phân bổ lô và tạo phần đơn theo xưởng. [Hủy từng phần](../backend/src/repositories/retail.repository.js#L252) chỉ áp dụng khi chưa thu và còn chờ hoặc đã xác nhận, trả kho và [tính lại tổng](../backend/src/repositories/retail.repository.js#L305). [Hủy toàn đơn](../backend/src/repositories/retail.repository.js#L346) đưa tổng về 0. Vì vậy cần lưu số tiền gốc của từng lần thử.
- [Schema](../prisma/schema.prisma#L414) lưu trạng thái trên đơn và phần đơn, chưa có sổ lần thu, hoàn và đối soát. [Nhãn thu một phần](../frontend/src/data/payment-labels.js#L13) suy từ các phần đã thu và chưa thu, không mô tả hoàn một phần. [Báo cáo PostgreSQL](../backend/src/database/postgresql/analytics.js#L20) cộng giá trị dòng hàng theo phần đơn PAID, chưa trừ khoản hoàn. Chưa thấy luồng IPN, Return hoặc truy vấn VNPAY trong [tuyến bán lẻ](../backend/src/routes/retail.routes.js).

## Đối chiếu hợp đồng nhà cung cấp

| Chủ đề | Căn cứ chính thức và cách áp dụng cho giả lập |
|---|---|
| IPN và Return | [PAY, quy trình và IPN][pay] chuyển trình duyệt về Return để hiển thị, gửi IPN riêng tới máy chủ qua HTTPS để cập nhật. Return chỉ đọc trạng thái backend sau kiểm tra quyền sở hữu. Khi IPN chưa tới, hiển thị đang xác minh kể cả khi URL báo thành công. |
| Số tiền và mã giao dịch | [PAY, tham số yêu cầu][pay] dùng VND và số tiền nhân 100. 200.000 đồng thành `20000000`. Mỗi lần thử tạo `vnp_TxnRef` riêng, duy nhất toàn hệ thống để đáp ứng yêu cầu không trùng trong ngày. Dùng số nguyên hoặc Decimal chính xác, từ chối số âm, lẻ đồng hoặc vượt miền hỗ trợ trong P5. So khớp số tiền đã lưu, mã đơn vị và tham chiếu. Gắn VND vào lần thử, kiểm tra nếu phản hồi có mã tiền tệ, tránh giả định IPN luôn trả `vnp_CurrCode`. |
| Chữ ký PAY | Theo [hướng dẫn 2.1.0][hash], bỏ `vnp_SecureHash` và `vnp_SecureHashType` khỏi dữ liệu kiểm tra, sắp khóa tăng dần, mã hóa URL theo mẫu, nối các cặp bằng & và dùng HMAC-SHA512. Dùng thư viện chuẩn phía máy chủ, khóa giả sinh trong kiểm thử, so sánh an toàn, từ chối khóa lặp và chữ ký sai trước mọi cập nhật. |
| Kết quả thanh toán | [Bảng mã PAY][pay] phân biệt `vnp_ResponseCode` và `vnp_TransactionStatus`. Chính sách P5 chỉ ghi thu khi cả hai là `00` và các đối chiếu đều đạt. Mã phản hồi `24` là khách hủy, `11` là hết hạn. Trạng thái `01` chưa hoàn tất, `04` đảo giao dịch, `07` nghi gian lận. Mã mâu thuẫn hoặc chưa rõ chuyển kiểm tra, không tự thu lại. |
| Xác nhận IPN | [PAY, phản hồi IPN][pay] quy định JSON gồm `RspCode` và `Message`. `00` xác nhận đã xử lý, `02` đã ghi trước đó. Cả hai dừng gửi lại. Các mã `01/04/97/99` hoặc hết thời gian có thể dẫn đến gửi lại. Đây là phản hồi xử lý của merchant, tách biệt với kết quả thu tiền. Chỉ trả thành công sau khi giao dịch CSDL đã hoàn tất. |
| Truy vấn và hoàn | [QueryDR và Refund][qr] dùng chuỗi trường theo thứ tự riêng, phân cách bằng dấu `|` khi ký, khác cách ký URL PAY. Kiểm tra chữ ký phản hồi. `vnp_ResponseCode=00` cho biết yêu cầu thành công, còn phải đọc trạng thái giao dịch. Loại hoàn `02` toàn phần, `03` một phần. Trạng thái hoàn `05/06` còn xử lý, `09` bị từ chối. Chỉ ghi hoàn khi kết quả cuối xác nhận thành công. |
| Đối soát | [QueryDR][qr] tra cứu từng giao dịch. [Lộ trình §5](roadmap-bao-ve.md#5-vnpay-sandbox-có-điều-kiện) yêu cầu đối soát cuối ngày. Nguồn đã xem chưa xác định định dạng báo cáo quyết toán, lịch chốt hoặc quy tắc phí cho merchant này. Đối soát giả lập dưới đây chỉ kiểm tra sổ nội bộ với dữ liệu đối chứng giả. |

## Quy tắc đề xuất cho P5

1. Tiêm bộ giả lập vào kiểm thử, chặn kết nối ra ngoài và giữ giao diện công khai như cũ. Không tạo đường dẫn công khai để ép thành công. Lưu từng lần thử với tham chiếu, mã đơn, phiên bản đơn, số tiền theo xưởng, tiền tệ, hạn giữ kho, trạng thái và mã giao dịch nhà cung cấp. Chỉ cho một lần thử đang chờ trên mỗi phiên bản đơn.
2. Thu một lần cho toàn bộ phần đơn còn hiệu lực. Khóa đơn và lần thử trong cùng giao dịch CSDL, kiểm tra lại phiên bản, số tiền và trạng thái. Ràng buộc duy nhất cho lần ghi thu và mã giao dịch nhà cung cấp. Cập nhật các phần, đơn và sổ thu cùng lúc. IPN giống hệt chỉ xác nhận lại. Hai mã giao dịch khác nhau cùng báo thành công phải tạo cảnh báo đối soát.
3. Đề xuất giữ kho 15 phút bằng đồng hồ giả kể từ checkout. Không trừ kho lần hai khi nhận IPN. Hủy một xưởng trước thu làm mất hiệu lực lần thử cũ, trả đúng kho và lô của xưởng đó, tạo tham chiếu mới cho phần còn lại trong hạn ban đầu. Hết hạn thì hủy phần chưa thu còn đủ điều kiện một lần. IPN thành công đến sau hủy hoặc hết hạn phải lưu dấu vết để xác minh và xem xét hoàn, không mở lại đơn hay ghi doanh thu.
4. Sau thu, tách yêu cầu hoàn khỏi luồng hủy thủ công. Khóa theo lần thu và phần đơn, dùng mã yêu cầu duy nhất, giới hạn tổng đã hoàn cộng đang chờ trong số đã thu của từng xưởng. Khi mất phản hồi, tra cứu trước khi thử lại. Ghi thu ròng theo xưởng bằng tiền thu đã xác nhận trừ hoàn thành công. Chỉ trả kho khi xác nhận hủy hàng chưa giao hoặc nhận hàng trả, độc lập với thông báo hoàn tiền.
5. Cuối ngày theo giờ Việt Nam, so hai chiều sổ thu và hoàn với bảng giao dịch giả độc lập theo tham chiếu, mã giao dịch, loại, tiền tệ, số tiền và trạng thái. So cả số dòng và tổng theo xưởng. Liệt kê thiếu, thừa, trùng, lệch và đang chờ. Mô phỏng QueryDR cho từng ngoại lệ, giữ lịch sử xử lý, không tự sửa số dư. Chạy lại cùng dữ liệu phải cho cùng kết quả.

## Ca nghiệm thu đề xuất · tất cả chưa chạy

Dùng bộ dữ liệu độc lập cho mỗi ca. Đơn A mua 2 sản phẩm giá 100.000 đồng, kho và lô ban đầu 5, sau checkout còn 3. Đơn B gồm xưởng X 120.000 và Y 80.000 đồng, mỗi xưởng bán 1, kho và lô từng xưởng từ 5 còn 4. Đơn C giống A đã hủy, kho về 5. Mỗi lần thử có tham chiếu riêng trừ khi kiểm tra gửi lặp.

| Mã | Thao tác | Kỳ vọng |
|---|---|---|
| P5-01 | Tắt cổng, thử VNPAY/MOMO, sau đó COD và chuyển khoản | Hai cổng bị chặn 422, không đổi kho. Hai phương thức cũ chỉ ghi thu khi xác nhận giao đúng quyền. Xác nhận thủ công cho phiên giả bị chặn. |
| P5-02 | A, Return giả thành công trước IPN, sau đó IPN hợp lệ và tải lại | Trước IPN vẫn chưa thu. Sau IPN thu đúng 200.000 một lần, kho 3. Người khác không đọc được đơn. |
| P5-03 | A, IPN hợp lệ không có Return, gửi đồng thời hai bản và mất phản hồi sau khi ghi | Một bút toán, một lần chuyển trạng thái, lần lặp trả 02. Lỗi trước khi ghi phải hoàn tác và cho phép xử lý lại. |
| P5-04 | A, lần lượt sai chữ ký, khóa lặp, sai đơn vị, mã lạ, tiền 200000 hoặc 20000001, tiền tệ khác VND | Không ghi thu, không thay kho. Kiểm tra riêng chữ ký với khoảng trắng, dấu cộng và ký tự đã mã hóa. |
| P5-05 | A, phản hồi 24 hoặc 11, trạng thái 01/04/07 hoặc hai mã mâu thuẫn | Không ghi doanh thu. Phân biệt hủy phiên và hủy đơn. Khi hết hạn giữ kho, trả đúng một lần nếu chưa thu. |
| P5-06 | C nhận IPN thành công trễ. Cho IPN và tác vụ hết hạn A chạy đồng thời | C vẫn hủy, kho 5, tạo ngoại lệ. A chỉ có một kết quả nhất quán, không vừa trả kho vừa ghi thu. |
| P5-07 | B hủy X trước thu, gửi IPN cũ rồi thanh toán phiên Y mới | Kho X 5, Y 4. Cách ly khoản cũ để kiểm tra. Chỉ phân bổ 80.000 cho Y. |
| P5-08 | B thu đủ rồi hoàn Y 80.000, mô phỏng 05, 06, thành công lặp, từ chối 09 ở ca riêng và yêu cầu vượt hạn mức | Đang chờ hoặc bị từ chối giữ thu ròng 200.000. Thành công còn 120.000 của X. Không hoàn trùng, không tự cộng kho. |
| P5-09 | Mất IPN hoặc mất phản hồi hoàn, QueryDR trả yêu cầu thành công nhưng giao dịch chưa hoàn tất | Giữ chờ xác minh, không thu hay hoàn lần hai. Phản hồi sai chữ ký không đổi sổ. |
| P5-10 | Chèn dòng thiếu ở mỗi phía, dòng trùng, lệch tiền và trạng thái rồi chạy đối soát hai lần | Báo đúng từng sai lệch kể cả khi tổng bù trừ, không nhân đôi bút toán hoặc ngoại lệ. |

Khi thực thi, ghi SHA, môi trường, dữ liệu đã ẩn danh, kết quả trước và sau, bằng chứng và trạng thái từng ca theo [mẫu bàn giao](phase-inputs.md#mẫu-bàn-giao) trên CSDL kiểm thử riêng. Kết quả giả lập không chứng minh đạt sandbox.

[pay]: https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html
[hash]: https://sandbox.vnpayment.vn/apis/docs/chuyen-doi-thuat-toan/changeTypeHash.html
[qr]: https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html
