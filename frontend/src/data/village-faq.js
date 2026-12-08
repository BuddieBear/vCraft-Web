import { sitePaths } from "../site-paths.js";

export const faqCategories = Object.freeze([
  { id: "all", label: "Tất cả" },
  { id: "retail", label: "Mua lẻ & Giao hàng" },
  { id: "wholesale", label: "Đặt sỉ & Đấu thầu" },
  { id: "traceability", label: "Tem QR & Truy xuất" },
  { id: "quality", label: "Bảo đảm chất lượng BQL" },
]);

export const faqItems = Object.freeze([
  {
    id: "retail-no-login-cart",
    category: "retail",
    question: "Khách vãng lai mua lẻ có bắt buộc đăng nhập trước không?",
    answer:
      "Không. Bạn có thể xem toàn bộ mẫu lụa, sản phẩm đang bán, thêm vào giỏ và chỉnh số lượng mà chưa cần đăng nhập. Khi bấm Thanh toán, hệ thống mời bạn đăng nhập hoặc tạo tài khoản Khách hàng và tự động giữ nguyên toàn bộ giỏ lụa.",
    linkLabel: "Xem sản phẩm đang bán",
    linkHref: `${sitePaths.catalog}?mua=1`,
  },
  {
    id: "retail-cod",
    category: "retail",
    question: "Đơn mua lẻ thanh toán như thế nào? Có hỗ trợ COD không?",
    answer:
      "Hệ thống hỗ trợ đặt hàng thanh toán khi nhận hàng (COD). Sau khi giao hàng thành công và xác nhận thu tiền, bạn có thể theo dõi trạng thái từng kiện hàng và gửi đánh giá xác minh ngay trong ngăn kéo giỏ hàng.",
    linkLabel: "Mở danh mục sản phẩm",
    linkHref: `${sitePaths.catalog}?mua=1`,
  },
  {
    id: "retail-multi-workshop",
    category: "retail",
    question: "Đặt cùng lúc sản phẩm từ nhiều xưởng trong 1 đơn lẻ thì giao ra sao?",
    answer:
      "Đơn hàng sẽ tự động tách phần giao (fulfillment) theo từng xưởng dệt để xưởng chủ động đóng gói đúng tiến độ. Bạn theo dõi được trạng thái xác nhận, đang giao và đã giao riêng của từng xưởng ngay trên chi tiết đơn.",
  },
  {
    id: "wholesale-submit",
    category: "wholesale",
    question: "Quy trình đặt sỉ hoạt động ra sao? Khác gì giữa tự chọn xưởng và nhờ BQL điều phối?",
    answer:
      "Khi tạo yêu cầu đặt sỉ (chất liệu dệt, số lượng, hạn giao, ngân sách dự kiến và ảnh mẫu), bạn có thể chủ động gửi thẳng tới các xưởng đã chọn hoặc chọn Nhờ Ban quản lý điều phối để BQL chọn xưởng phù hợp đang hoạt động.",
    linkLabel: "Mở trang đặt sỉ",
    linkHref: sitePaths.wholesale,
  },
  {
    id: "wholesale-bidding",
    category: "wholesale",
    question: "Đấu thầu đặt sỉ: xưởng chào giá và người mua chốt đơn nhiều xưởng như thế nào?",
    answer:
      "Các xưởng nhận yêu cầu sẽ gửi báo giá kèm thời gian hoàn thiện và ảnh mẫu đối chiếu (có thể cập nhật báo giá hoặc rút để chào lại trước khi chốt). Người mua có thể chọn 1 hoặc phân bổ số lượng cho nhiều xưởng cùng thực hiện trong giới hạn ngân sách.",
    linkLabel: "Xem hồ sơ các xưởng",
    linkHref: sitePaths.artisans,
  },
  {
    id: "wholesale-contact-product",
    category: "wholesale",
    question: "Vì sao có những sản phẩm ghi giá “Liên hệ” thay vì thêm vào giỏ lẻ?",
    answer:
      "Những dòng lụa dệt thêu công phu, bộ quà tặng đặt riêng hoặc tác phẩm độc bản cần thỏa thuận quy cách và thời gian dệt trước. Bạn hãy bấm “Yêu cầu báo giá / Đặt sỉ mẫu này” trên trang sản phẩm để gửi thông số trực tiếp cho xưởng.",
    linkLabel: "Xem mẫu lụa tham khảo",
    linkHref: sitePaths.catalog,
  },
  {
    id: "trace-public",
    category: "traceability",
    question: "Quét tem QR công khai (/trace/:code) xem được những thông tin nào?",
    answer:
      "Tem QR công khai không yêu cầu đăng nhập và hiển thị đầy đủ câu chuyện sản phẩm, tên xưởng dệt cùng nhật ký 5 công đoạn (Ươm tơ, Mắc cửi, Dệt lụa, Nhuộm màu, Cán láng) kèm ngày ghi nhận và ảnh minh chứng của từng bước.",
    linkLabel: "Tra cứu mã lô QR",
    linkHref: sitePaths.journal,
  },
  {
    id: "trace-private",
    category: "traceability",
    question: "Lô sản xuất riêng tư của đơn đặt sỉ (/trace/private/:code) bảo mật thế nào?",
    answer:
      "Mỗi phân công sản xuất đơn sỉ sinh tem QR riêng tư tách biệt. Chỉ đúng tài khoản người mua sở hữu đơn và xưởng thực hiện đơn mới mở được nhật ký và ảnh tiến độ riêng tư; mọi tài khoản khác hoặc khách vãng lai đều bị chặn truy cập.",
    linkLabel: "Kiểm tra mã lô trên Nhật ký lô",
    linkHref: sitePaths.journal,
  },
  {
    id: "quality-workshop-review",
    category: "quality",
    question: "Ban quản lý làng lụa Nha Xá kiểm duyệt xưởng mới và đổi thông tin ra sao?",
    answer:
      "Mọi xưởng tham gia hệ thống đều do BQL cấp hoặc duyệt hồ sơ (tên cơ sở, nghệ nhân phụ trách, địa chỉ và tọa độ thực tế tại Nha Xá). Khi xưởng đổi tên cơ sở, địa chỉ hoặc tọa độ GPS, thay đổi phải qua hàng đợi duyệt định danh trước khi hiển thị công khai.",
    linkLabel: "Xem bản đồ làng nghề",
    linkHref: sitePaths.map,
  },
  {
    id: "quality-suspension",
    category: "quality",
    question: "Xưởng bị tạm đình chỉ thì đơn hàng và nhật ký lô cũ có bị mất không?",
    answer:
      "Khi xưởng bị BQL đình chỉ, sản phẩm của xưởng lập tức ẩn khỏi danh mục mua sắm mới để bảo vệ khách hàng. Tuy nhiên, các nhật ký lô công khai đã phát hành trước đó và dữ liệu đơn hàng cũ vẫn được lưu giữ để đối chiếu minh bạch.",
  },
  {
    id: "quality-verified-reviews",
    category: "quality",
    question: "Đánh giá trên trang sản phẩm có được kiểm chứng giao dịch thực không?",
    answer:
      "Có. Hệ thống chỉ cho phép gửi đánh giá sau khi đơn bán lẻ hoặc đơn đặt sỉ tương ứng đã hoàn tất giao hàng (DELIVERED), mỗi giao dịch tối đa một lần, giúp điểm trung bình và nhận xét phản ánh đúng trải nghiệm mua thực tế.",
  },
]);

export const villageContactInfo = Object.freeze({
  title: "Giới thiệu làng lụa Nha Xá",
  subtitle: "Hơn bảy trăm năm giữ nhịp thoi đưa bên bờ sông Hồng, kết hợp dệt thủ công và truy xuất nguồn gốc số.",
  heritageParagraphs: [
    "Nằm tại phường Duy Tân, tỉnh Ninh Bình, làng lụa Nha Xá nổi tiếng với các dòng lụa vân, lụa gấm, satin, đũi tơ tằm và sắc nhuộm tự nhiên từ củ nâu, lá bàng, cánh kiến.",
    "Nền tảng vCraft do Ban quản lý (BQL) làng nghề phối hợp cùng các hộ nghệ nhân vận hành nhằm chuẩn hóa hồ sơ xưởng, minh bạch nhật ký 5 công đoạn qua mã QR và kết nối song hành giao thương bán lẻ lẫn đặt sỉ theo yêu cầu.",
  ],
  craftSteps: ["Ươm tơ", "Mắc cửi", "Dệt lụa", "Nhuộm tự nhiên", "Cán láng"],
  commitmentTitle: "Cam kết bảo đảm chất lượng của Ban quản lý Nha Xá",
  commitmentText:
    "Kiểm duyệt chặt định danh xưởng, theo dõi điều phối các đơn sỉ nhiều xưởng, xử lý phản hồi khách hàng và tạm ngưng hiển thị ngay các cơ sở vi phạm tiêu chuẩn làng nghề.",
  address: "Làng lụa Nha Xá, phường Duy Tân, tỉnh Ninh Bình",
  visitingHours: "07:30 – 17:30 hằng ngày (kể cả cuối tuần & ngày lễ)",
  supportEmail: "bql.nhaxa@vcraft.example",
  supportNote:
    "Ban quản lý hỗ trợ xác minh tem QR, kết nối đặt may/đặt dệt số lượng lớn và sắp xếp lịch đón đoàn tham quan, trải nghiệm khung cửi tại các xưởng mở cửa.",
});

function normalizeVietnamese(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLocaleLowerCase("vi");
}

export function filterFaqItems(items, { category = "all", query = "" } = {}) {
  const normalizedQuery = normalizeVietnamese(query).trim();
  return items.filter(item => {
    if (category !== "all" && item.category !== category) return false;
    if (!normalizedQuery) return true;
    return normalizeVietnamese(`${item.question} ${item.answer}`).includes(normalizedQuery);
  });
}
