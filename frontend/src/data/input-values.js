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
export const usernamePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/;
export const usernameError = "Tên đăng nhập gồm 3–32 ký tự không dấu (chữ, số, ., _, -), bắt đầu bằng chữ cái hoặc chữ số.";
