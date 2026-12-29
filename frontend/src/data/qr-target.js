const askAdmin = " Đừng in tem cho đến khi quản trị viên cấu hình địa chỉ công khai.";

/** @param {string} url Địa chỉ mà mã QR mở. @returns {string} Cảnh báo nếu điện thoại của khách không mở được, ngược lại "". */
export function qrTargetWarning(url) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
  const ipv4 = /^\d+\.\d+\.\d+\.\d+$/.test(host);
  if (host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || host === "0.0.0.0" || (ipv4 && host.startsWith("127."))) {
    return "Địa chỉ này chỉ mở được trên chính máy chủ, điện thoại quét sẽ không vào được." + askAdmin;
  }
  if ((ipv4 && /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host))
    || /^\[f[cde]/.test(host) || host.endsWith(".local") || (!host.includes(".") && !host.startsWith("["))) {
    return "Đây là địa chỉ mạng nội bộ, điện thoại ngoài mạng này không mở được." + askAdmin;
  }
  return "";
}
