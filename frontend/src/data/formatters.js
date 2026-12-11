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

export function formatPrice(price, unit) {
  const amount = toFiniteNumber(price);
  if (amount === null) return "Liên hệ";
  return unit === "mét" ? `${viCurrencyFormat.format(amount)} / mét` : viCurrencyFormat.format(amount);
}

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

export function formatDateTimeVN(value) {
  const date = toValidDate(value);
  return date ? viDateTimeFormat.format(date) : "";
}

export function formatDateVN(value) {
  const date = toValidDate(value);
  return date ? viDateFormat.format(date) : "";
}

export function formatUtcDateVN(value) {
  const date = toValidDate(value);
  return date ? utcDateFormat.format(date) : "";
}

export function foldVietnamese(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("đ", "d")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifyVietnamese(value) {
  return foldVietnamese(value)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const htmlEscapes = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => htmlEscapes[character]);
}
