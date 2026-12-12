import { PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES, utf8ByteLength, validatePasswordBytes } from "../data/password-policy.js";
export const maxPasswordBytes = PASSWORD_MAX_BYTES;
const minPasswordBytes = PASSWORD_MIN_BYTES;

export const passwordBytes = utf8ByteLength;

export function newPasswordError(value) {
  return validatePasswordBytes(value);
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
