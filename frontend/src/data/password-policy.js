export const PASSWORD_MIN_BYTES = 12;
export const PASSWORD_MAX_BYTES = 72;
export const passwordMinError = "Mật khẩu phải có ít nhất 12 byte UTF-8.";
export const passwordMaxError = "Mật khẩu không được vượt quá 72 byte UTF-8.";

const encoder = new TextEncoder();

export function utf8ByteLength(value) {
  return encoder.encode(String(value ?? "")).length;
}

export function validatePasswordBytes(value) {
  const bytes = utf8ByteLength(value);
  if (bytes < PASSWORD_MIN_BYTES) return passwordMinError;
  if (bytes > PASSWORD_MAX_BYTES) return passwordMaxError;
  return "";
}

export function evaluatePasswordStrength(value) {
  const text = String(value ?? "");
  const bytes = utf8ByteLength(text);
  const minOk = bytes >= PASSWORD_MIN_BYTES;
  const maxOk = bytes <= PASSWORD_MAX_BYTES;
  const hasLetter = /\p{L}/u.test(text);
  const hasDigit = /\p{N}/u.test(text);
  const hasMixedCaseOrSymbol = /\p{Lu}|[^\p{L}\p{N}\s]/u.test(text);
  const score = !text || !minOk || !maxOk
    ? 0
    : Math.max(1, [hasLetter, hasDigit, hasMixedCaseOrSymbol, bytes >= 16].filter(Boolean).length);
  const level = !text ? "empty"
    : !minOk ? "too-short"
      : !maxOk ? "too-long"
        : ["empty", "weak", "fair", "good", "strong"][score];
  const label = {
    empty: "Chưa nhập mật khẩu",
    "too-short": "Chưa đủ độ dài",
    "too-long": "Vượt giới hạn 72 byte UTF-8",
    weak: "Yếu",
    fair: "Khá",
    good: "Tốt",
    strong: "Mạnh",
  }[level];
  return { bytes, minOk, maxOk, hasLetter, hasDigit, hasMixedCaseOrSymbol, score, level, label };
}
