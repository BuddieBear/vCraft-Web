const vietnamDate = new Intl.DateTimeFormat("en", {
  timeZone: "Asia/Ho_Chi_Minh", calendar: "gregory", numberingSystem: "latn",
  year: "numeric", month: "2-digit", day: "2-digit",
});

export function vietnamToday(now = new Date()) {
  const parts = Object.fromEntries(vietnamDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export const recipientPhoneError = "Số điện thoại người nhận phải có từ 8 đến 15 chữ số.";

export const slugError = "Chỉ dùng chữ thường không dấu, số và dấu gạch nối (ví dụ: lich-le-hoi-nha-xa).";
export const productPricingError = "Giá sản phẩm không hợp lệ với chế độ niêm yết đã chọn.";

export const shippingAddressMin = 8;

export function validRecipientPhone(value) {
  return /^\+?\d{8,15}$/.test(value.trim().replace(/[().\s-]/g, ""));
}

export const quoteBudgetMax = "999999999999.99";
export const quoteBudgetError = "Nhập ngân sách lớn hơn 0, tối đa 999.999.999.999,99 đồng, với tối đa 2 chữ số thập phân. Để trống nếu chưa xác định.";

export function validPositiveAmount(value, max) {
  const text = String(value ?? "").trim();
  const amount = Number(text);
  return /^\d+(?:\.\d{1,2})?$/.test(text) && amount > 0 && amount <= Number(max);
}

export const VIETNAM_LAT_MIN = 6.5;
export const VIETNAM_LAT_MAX = 23.5;
export const VIETNAM_LNG_MIN = 102.0;
export const VIETNAM_LNG_MAX = 117.5;
export const vietnamLatitudeError = "Vĩ độ phải nằm trong phạm vi Việt Nam (6,5–23,5).";
export const vietnamLongitudeError = "Kinh độ phải nằm trong phạm vi Việt Nam (102–117,5).";
export const quoteDeadlineError = "Chọn ngày cần hàng hợp lệ, từ hôm nay trở đi.";

export function validVietnamLatitude(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= VIETNAM_LAT_MIN && number <= VIETNAM_LAT_MAX;
}

export function validVietnamLongitude(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= VIETNAM_LNG_MIN && number <= VIETNAM_LNG_MAX;
}

export function validFutureOrTodayDate(value, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false;
  return value >= vietnamToday(now);
}
export const usernamePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/;
export const usernameError = "Tên đăng nhập gồm 3–32 ký tự không dấu (chữ, số, ., _, -), bắt đầu bằng chữ cái hoặc chữ số.";
