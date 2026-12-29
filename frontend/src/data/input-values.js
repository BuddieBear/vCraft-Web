const vietnamDate = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Ho_Chi_Minh", calendar: "gregory", numberingSystem: "latn",
  year: "numeric", month: "2-digit", day: "2-digit",
});

export function vietnamToday(now = new Date()) {
  const parts = Object.fromEntries(vietnamDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
}

export const recipientPhoneError = "Số điện thoại người nhận phải có từ 8 đến 15 chữ số.";
export const accountPhoneError = "Số điện thoại phải có từ 8 đến 15 chữ số.";

export const slugError = "Chỉ dùng chữ thường không dấu, số và dấu gạch nối (ví dụ: lich-le-hoi-nha-xa).";
export const productPricingError = "Giá sản phẩm không hợp lệ với chế độ niêm yết đã chọn.";

export const shippingAddressMin = 8;

export function normalizeIdentifier(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function normalizeVietnamesePhone(value) {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  const digits = raw.replace(/[().\s-]/g, "");
  if (!/^\+?\d{8,15}$/.test(digits) || digits.startsWith("+840")) return raw;
  // Only replace the country code for Vietnamese mobile and landline formats.
  return digits.replace(/^\+84(?=[35789]\d{8}$|2\d{9}$)/, "0");
}

export function validRecipientPhone(value) {
  const phone = normalizeVietnamesePhone(value);
  return /^\+?\d{8,15}$/.test(phone) && !phone.startsWith("+840");
}

export const quoteBudgetMax = "999999999999.99";
export const quoteBudgetError = "Nhập ngân sách lớn hơn 0, tối đa 999.999.999.999,99 đồng, với tối đa 2 chữ số thập phân. Để trống nếu chưa xác định.";
export const bidPriceMax = "9999999999.99";
export const bidPriceError = "Nhập giá chào lớn hơn 0, tối đa 9.999.999.999,99 đồng, với tối đa 2 chữ số thập phân.";

export function validPositiveAmount(value, max) {
  if (typeof value !== "string" && typeof value !== "number") return false;
  const text = String(value ?? "").trim();
  const amount = Number(text);
  return text.length <= 20 && /^\d+(?:\.\d{1,2})?$/.test(text) && amount > 0 && amount <= Number(max);
}

export const VIETNAM_LAT_MIN = 6.5;
export const VIETNAM_LAT_MAX = 23.5;
export const VIETNAM_LNG_MIN = 102.0;
export const VIETNAM_LNG_MAX = 117.5;
export const vietnamLatitudeError = "Vĩ độ phải nằm trong phạm vi Việt Nam (6,5–23,5).";
export const vietnamLongitudeError = "Kinh độ phải nằm trong phạm vi Việt Nam (102–117,5).";
export const quoteDeadlineError = "Chọn ngày cần hàng hợp lệ, từ hôm nay trở đi.";
export const bidDeadlineError = "Hạn nhận báo giá phải từ hôm nay trở đi và không sau ngày cần hàng.";
export const bidCapacityError = "Nhập số lượng làm được từ 1 đến đúng số lượng cần đặt.";
export const bidStartDateError = "Chọn ngày có thể bắt đầu, từ hôm nay trở đi.";
export const declineReasonError = "Nhập lý do từ chối đề xuất.";

export function validVietnamLatitude(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= VIETNAM_LAT_MIN && number <= VIETNAM_LAT_MAX;
}

export function validVietnamLongitude(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= VIETNAM_LNG_MIN && number <= VIETNAM_LNG_MAX;
}

export function validFutureOrTodayDate(value, now = new Date()) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value && value >= vietnamToday(now);
}
export const usernamePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/;
export const usernameError = "Tên đăng nhập gồm 3–32 ký tự không dấu (chữ, số, ., _, -), bắt đầu bằng chữ cái hoặc chữ số.";
