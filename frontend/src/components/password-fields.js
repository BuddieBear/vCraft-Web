const encoder = new TextEncoder();
export const maxPasswordBytes = 72;
const minPasswordBytes = 12;

export const passwordBytes = value => encoder.encode(value).length;

export function newPasswordError(value) {
  const bytes = passwordBytes(value);
  return bytes < minPasswordBytes || bytes > maxPasswordBytes ? "Mật khẩu phải từ 12 đến 72 byte UTF-8." : "";
}

export function bindPasswordMeter(input, meter) {
  function update() {
    const bytes = passwordBytes(input.value);
    const valid = bytes >= minPasswordBytes && bytes <= maxPasswordBytes;
    const hint = valid ? " · Đạt yêu cầu" : bytes > 0 ? " · Chưa đạt yêu cầu" : "";
    meter.textContent = `${bytes} / ${minPasswordBytes}–${maxPasswordBytes} byte UTF-8${hint}`;
    meter.classList.toggle("is-valid", valid);
    meter.classList.toggle("is-invalid", bytes > 0 && !valid);
  }
  input.addEventListener("input", update);
  update();
  return update;
}
