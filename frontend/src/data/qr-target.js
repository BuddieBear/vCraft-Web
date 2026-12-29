const askAdmin = " Đừng in tem cho đến khi quản trị viên cấu hình địa chỉ công khai.";

/** @param {string} url Địa chỉ mà mã QR mở. @returns {string} Cảnh báo nếu điện thoại của khách không mở được, ngược lại "". */
export function qrTargetWarning(url) {
  let host;
  try {
    // A trailing dot names the same host.
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
  // URL writes an IPv4-mapped IPv6 address as two hex groups; judge it as the IPv4 it reaches.
  const mapped = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(host);
  if (mapped) {
    const value = parseInt(mapped[1], 16) * 65536 + parseInt(mapped[2], 16);
    host = [24, 16, 8, 0].map(shift => (value >>> shift) & 255).join(".");
  }
  const ipv4 = /^\d+\.\d+\.\d+\.\d+$/.test(host);
  if (host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || host === "[::]" || host === "0.0.0.0" || (ipv4 && host.startsWith("127."))) {
    return "Địa chỉ này chỉ mở được trên chính máy chủ, điện thoại quét sẽ không vào được." + askAdmin;
  }
  // 100.64.0.0/10 is carrier-grade NAT (also used by VPNs such as Tailscale).
  if ((ipv4 && /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(host))
    || /^\[f[cde]/.test(host) || host.endsWith(".local") || (!host.includes(".") && !host.startsWith("["))) {
    return "Đây là địa chỉ mạng nội bộ, điện thoại ngoài mạng này không mở được." + askAdmin;
  }
  return "";
}
