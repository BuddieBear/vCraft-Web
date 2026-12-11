export const viCurrencyFormat = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 2,
});

export const viNumberFormat = new Intl.NumberFormat("vi-VN");
export const viDecimal1Format = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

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

export function formatPrice(price, unit) {
  if (price === null || price === undefined || price === "") return "Liên hệ";
  return unit === "mét" ? `${viCurrencyFormat.format(price)} / mét` : viCurrencyFormat.format(price);
}

export function formatNumberVN(value, { maximumFractionDigits } = {}) {
  if (maximumFractionDigits === undefined) return viNumberFormat.format(value);
  if (maximumFractionDigits === 1) return viDecimal1Format.format(value);
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits }).format(value);
}

function toValidDate(value) {
  if (value === null || value === undefined || value === "") return null;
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
