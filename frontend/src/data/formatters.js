export const viCurrencyFormat = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 2,
});

export const viNumberFormat = new Intl.NumberFormat("vi-VN");
export const viDecimal1Format = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const numberFormatCache = new Map([[1, viDecimal1Format]]);

export const viDateTimeFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

export const viDateFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeZone: "Asia/Ho_Chi_Minh",
});

export const utcDateFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeZone: "UTC",
});

function toFiniteNumber(value) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

/** @param {number|string|null} price @param {string} [unit] @returns {string} Giá VND hoặc nhãn liên hệ. */
export function formatPrice(price, unit) {
  const amount = toFiniteNumber(price);
  if (amount === null) return "Liên hệ";
  return unit === "mét" ? `${viCurrencyFormat.format(amount)} / mét` : viCurrencyFormat.format(amount);
}

/** @param {number|string|null} value @param {object} [options] @returns {string} Số theo locale vi-VN. */
export function formatNumberVN(value, { maximumFractionDigits } = {}) {
  const number = toFiniteNumber(value);
  if (number === null) return "";
  if (maximumFractionDigits === undefined) return viNumberFormat.format(number);
  if (Number.isInteger(maximumFractionDigits) && maximumFractionDigits >= 0 && maximumFractionDigits <= 20) {
    let formatter = numberFormatCache.get(maximumFractionDigits);
    if (!formatter) {
      formatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits });
      numberFormatCache.set(maximumFractionDigits, formatter);
    }
    return formatter.format(number);
  }
  return viNumberFormat.format(number);
}

function toValidDate(value) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (typeof value === "string" && !value.trim()) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.valueOf()) ? date : null;
}

/** @param {string|Date|null} value @returns {string} Ngày giờ theo múi giờ Việt Nam. */
export function formatDateTimeVN(value) {
  const date = toValidDate(value);
  return date ? viDateTimeFormat.format(date) : "";
}

/** @param {string|Date|null} value @returns {string} Ngày theo múi giờ Việt Nam. */
export function formatDateVN(value) {
  const date = toValidDate(value);
  return date ? viDateFormat.format(date) : "";
}

/** @param {string|Date|null} value @returns {string} Ngày diễn giải theo UTC. */
export function formatUtcDateVN(value) {
  const date = toValidDate(value);
  return date ? utcDateFormat.format(date) : "";
}

/** @param {unknown} value @returns {string} Chuỗi tiếng Việt thường, bỏ dấu và chuẩn hóa khoảng trắng. */
export function foldVietnamese(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {unknown} value @returns {string} Slug ASCII ổn định từ chuỗi tiếng Việt. */
export function slugifyVietnamese(value) {
  return foldVietnamese(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function resolveSlug(title, manual, saved) {
  return manual?.trim() || saved || slugifyVietnamese(title);
}

const htmlEscapes = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** @param {unknown} value @returns {string} Chuỗi HTML đã escape các ký tự nguy hiểm. */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => htmlEscapes[character]);
}
