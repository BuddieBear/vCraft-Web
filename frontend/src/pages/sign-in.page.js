import { request, setToken } from "../api/http.js";
import { pageSegment, privateBatchTraceRoot, quoteJournalRoot, quotePageRoot, signInDestination, signInPath, sitePaths } from "../site-paths.js";
import { bindFormErrors, clearFormErrors, showFormErrors } from "../components/form-errors.js";
import { maxPasswordBytes, newPasswordError, passwordBytes } from "../components/password-fields.js";
import { mountPasswordMeter } from "../components/password-meter.js";
import { normalizeIdentifier, usernameError, usernamePattern } from "../data/input-values.js";
import { createSubmitGuard } from "../components/submit-guard.js";

const form = document.querySelector("#sign-in-form");
const title = document.querySelector("#sign-in-title");
const status = document.querySelector("#sign-in-status");
const toggle = document.querySelector(".sign-in-toggle");
const submit = form.querySelector('button[type="submit"]');
const nameField = document.querySelector("#name-field");
const fullName = form.elements.namedItem("fullName");
const usernameField = document.querySelector("#username-field");
const usernameInput = form.elements.namedItem("username");
const identifierLabel = document.querySelector("[data-identifier-label]");
const identifierInput = form.elements.namedItem("identifier");
const password = form.elements.namedItem("password");
const forgot = document.querySelector(".sign-in-forgot");
const resetRequest = document.querySelector("#reset-request-form");
const resetConfirm = document.querySelector("#reset-confirm-form");
const resetManual = document.querySelector(".reset-manual-token");
const tokenForm = document.querySelector("#reset-token-form");
const tokenInput = document.querySelector("#manual-reset-token");
const tokenSubmit = tokenForm.querySelector('button[type="submit"]');
const resetAgain = document.querySelector("#reset-again");
const resetPassword = resetConfirm.elements.namedItem("newPassword");
const passwordMeter = mountPasswordMeter(password, { idPrefix: "sign-in-password", hidden: true });
const resetPasswordMeter = mountPasswordMeter(resetPassword, { idPrefix: "reset-password" });
const updatePasswordMeter = () => passwordMeter.update();
const updateResetMeter = () => resetPasswordMeter.update();
const resetPattern = /^[A-Za-z0-9_-]{20,200}$/;
for (const fields of [form, resetRequest, resetConfirm, tokenForm]) bindFormErrors(fields);
const params = new URLSearchParams(location.search);
const reason = params.get("reason");
const requestedReturn = signInDestination(params);
let returnTo = "/";
let quoteSignIn = false;
let privateBatchSignIn = false;
let journalSignIn = false;
let checkoutSignIn = false;
if (requestedReturn?.startsWith("/") && !requestedReturn.startsWith("//") && !requestedReturn.includes("\\")) {
  try {
    const url = new URL(requestedReturn, location.origin);
    const path = url.pathname.toLowerCase().replace(/\/+$/, "");
    if (url.origin === location.origin && !url.pathname.startsWith("//") && ![signInPath, "/login.html"].includes(path)) {
      returnTo = url.pathname + url.search + url.hash;
      quoteSignIn = reason === "quote" && Boolean(pageSegment(path, quotePageRoot));
      journalSignIn = path === sitePaths.journal || Boolean(pageSegment(path, quoteJournalRoot));
      privateBatchSignIn = Boolean(pageSegment(url.pathname.replace(/\/+$/, ""), privateBatchTraceRoot));
      checkoutSignIn = reason === "checkout";
    }
  } catch { /* Use the home page for an invalid destination. */ }
}
document.querySelector(".sign-in-back").href = quoteSignIn ? sitePaths.wholesale : privateBatchSignIn || journalSignIn ? sitePaths.home : returnTo;
if (reason === "password-changed") {
  status.textContent = "Đã đổi mật khẩu thành công. Mọi phiên đăng nhập cũ đã được thu hồi. Vui lòng đăng nhập lại bằng mật khẩu mới.";
} else if (reason === "revoked") {
  status.textContent = "Phiên đăng nhập đã kết thúc do đăng xuất từ thiết bị khác hoặc đổi mật khẩu. Vui lòng đăng nhập lại.";
} else if (quoteSignIn) {
  status.textContent = "Vui lòng đăng nhập để xem yêu cầu báo giá.";
} else if (journalSignIn) {
  status.textContent = "Đăng nhập để theo dõi tiến độ các lô hàng bạn đã đặt.";
} else if (privateBatchSignIn) {
  status.textContent = "Nhật ký lô đã công khai. Bạn có thể tra mã lô mà không cần đăng nhập.";
} else if (checkoutSignIn) {
  status.textContent = "Vui lòng đăng nhập tài khoản người mua để hoàn tất thanh toán. Giỏ hàng của bạn sẽ được giữ nguyên.";
}

let registration = false;
let resetToken;
const authWrite = createSubmitGuard();
function updateMode() {
  clearFormErrors(form);
  form.hidden = false;
  resetRequest.hidden = true;
  resetConfirm.hidden = true;
  resetManual.hidden = resetAgain.hidden = true;
  forgot.hidden = registration;
  toggle.hidden = false;
  nameField.hidden = !registration;
  fullName.disabled = !registration;
  fullName.required = registration;
  usernameField.hidden = !registration;
  usernameInput.disabled = !registration;
  identifierLabel.textContent = registration ? "Email" : "Email hoặc tên đăng nhập";
  identifierInput.type = registration ? "email" : "text";
  identifierInput.autocomplete = registration ? "email" : "username";
  identifierInput.placeholder = registration ? "ten@example.com" : "Nhập email hoặc tên đăng nhập";
  password.autocomplete = registration ? "new-password" : "current-password";
  password.value = "";
  updatePasswordMeter();
  passwordMeter.setHidden(!registration);
  title.textContent = registration ? "Tạo tài khoản" : "Đăng nhập";
  document.title = title.textContent + " · vCraft";
  submit.textContent = title.textContent;
  toggle.textContent = registration ? "Đã có tài khoản? Đăng nhập" : "Tạo tài khoản người mua";
  status.textContent = "";
}
toggle.addEventListener("click", () => {
  registration = !registration;
  updateMode();
  status.textContent = registration
    ? "Đã chuyển sang tạo tài khoản người mua."
    : "Đã chuyển sang đăng nhập.";
  (registration ? fullName : identifierInput).focus();
});

forgot.addEventListener("click", () => {
  if (forgot.dataset.mode === "back") {
    forgot.dataset.mode = "";
    showLogin();
    return;
  }
  showResetRequest();
});

resetAgain.addEventListener("click", showResetRequest);

function showResetRequest() {
  resetToken = undefined;
  resetConfirm.reset();
  updateResetMeter();
  resetAgain.hidden = true;
  form.hidden = true;
  resetConfirm.hidden = true;
  resetRequest.hidden = false;
  resetManual.hidden = false;
  resetManual.open = false;
  tokenForm.reset();
  clearFormErrors(tokenForm);
  clearFormErrors(resetRequest);
  const identifier = resetRequest.elements.namedItem("identifier");
  if (!identifier.value) identifier.value = identifierInput.value;
  title.textContent = "Quên mật khẩu";
  document.title = title.textContent + " · vCraft";
  toggle.textContent = "Quay lại đăng nhập";
  toggle.hidden = true;
  forgot.textContent = "Quay lại đăng nhập";
  forgot.dataset.mode = "back";
  status.textContent = "";
  identifier.focus();
}

function showLogin() {
  resetToken = undefined;
  tokenForm.reset();
  registration = false;
  forgot.textContent = "Quên mật khẩu?";
  forgot.dataset.mode = "";
  resetConfirm.reset();
  updateResetMeter();
  clearFormErrors(resetConfirm);
  updateMode();
}

function validNewPassword(form, name, value) {
  const message = newPasswordError(value);
  if (!message) return true;
  showFormErrors(form, [{ name, message }]);
  return false;
}

function showReset(token) {
  resetToken = token;
  resetConfirm.reset();
  updateResetMeter();
  clearFormErrors(resetConfirm);
  form.hidden = resetRequest.hidden = toggle.hidden = true;
  resetManual.hidden = resetAgain.hidden = true;
  tokenInput.value = "";
  resetConfirm.hidden = false;
  forgot.hidden = false;
  forgot.textContent = "Quay lại đăng nhập";
  forgot.dataset.mode = "back";
  title.textContent = "Đặt lại mật khẩu";
  document.title = title.textContent + " · vCraft";
  status.textContent = "Nhập mật khẩu mới để hoàn tất.";
  resetConfirm.elements.namedItem("newPassword").focus();
}

function consumeResetHash() {
  const token = new URLSearchParams(location.hash.slice(1)).get("reset");
  if (token === null) return;
  history.replaceState(history.state, "", location.pathname + location.search);
  if (resetPattern.test(token)) return showReset(token);
  showLogin();
  status.textContent = "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã bị cắt. Hãy yêu cầu liên kết mới.";
  forgot.focus();
}
consumeResetHash();
window.addEventListener("hashchange", consumeResetHash);

tokenForm.addEventListener("submit", event => {
  event.preventDefault();
  if (tokenSubmit.disabled) return;
  clearFormErrors(tokenForm);
  const value = tokenInput.value.trim();
  let token = value;
  if (!resetPattern.test(token)) {
    try {
      const url = new URL(value, location.origin + signInPath);
      const path = url.pathname.toLowerCase().replace(/\/+$/, "");
      token = [signInPath, "/login.html"].includes(path) ? new URLSearchParams(url.hash.slice(1)).get("reset") : null;
    } catch { token = null; }
  }
  if (token && resetPattern.test(token)) showReset(token);
  else showFormErrors(tokenForm, [{ name: "token", message: "Mã khôi phục không hợp lệ. Hãy dán mã hoặc liên kết đặt lại mật khẩu đầy đủ." }]);
});

resetRequest.addEventListener("submit", async event => {
  event.preventDefault();
  const button = resetRequest.querySelector('button[type="submit"]');
  if (authWrite.pending || resetRequest.hidden || button.disabled) return;
  clearFormErrors(resetRequest);
  const identifierValue = normalizeIdentifier(resetRequest.elements.namedItem("identifier").value);
  if (!identifierValue) {
    status.textContent = "";
    showFormErrors(resetRequest, [{ name: "identifier", message: "Nhập email hoặc tên đăng nhập." }]);
    return;
  }
  try {
    await authWrite.run(button, () => request("/auth/password/reset/request", {
      method: "POST",
      body: { identifier: identifierValue },
    }), { lockControls: [forgot, tokenSubmit], statusEl: status, pendingLabel: "Đang gửi yêu cầu…" });
    if (!resetRequest.hidden) {
      status.textContent = "Đã nhận yêu cầu. Nếu tài khoản tồn tại, hãy kiểm tra email để đặt lại mật khẩu.";
      if (["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)) {
        status.textContent += " Khi chạy bản phát triển chưa cấu hình email, hãy xem liên kết trong cửa sổ chạy máy chủ.";
      }
    }
  } catch (error) {
    if (resetRequest.hidden) return;
    status.textContent = "";
    const fields = (error.fields || []).map(f => f.name === "email" ? { ...f, name: "identifier" } : f);
    if (!showFormErrors(resetRequest, fields)) status.textContent = error.message;
  }
});

resetConfirm.addEventListener("submit", async event => {
  event.preventDefault();
  const button = resetConfirm.querySelector('button[type="submit"]');
  if (authWrite.pending || resetConfirm.hidden || button.disabled) return;
  clearFormErrors(resetConfirm);
  status.textContent = "";
  const newPassword = resetPassword.value;
  if (!validNewPassword(resetConfirm, "newPassword", newPassword)) return;
  if (newPassword !== resetConfirm.elements.namedItem("confirmPassword").value) {
    showFormErrors(resetConfirm, [{ name: "confirmPassword", message: "Hai mật khẩu chưa khớp." }]);
    return;
  }
  const token = resetToken;
  resetAgain.hidden = true;
  try {
    await authWrite.run(button, () => request("/auth/password/reset/confirm", { method: "POST", body: { token, newPassword } }),
      { lockControls: [forgot], statusEl: status, pendingLabel: "Đang đặt lại mật khẩu…" });
    if (resetToken !== token) return;
    setToken(null);
    showLogin();
    status.textContent = "Đã đặt lại mật khẩu. Hãy đăng nhập bằng mật khẩu mới.";
    identifierInput.focus();
  } catch (error) {
    if (resetToken !== token) return;
    status.textContent = "";
    if (!showFormErrors(resetConfirm, error.fields)) status.textContent = error.message;
    if (error.code === "INVALID_RESET_TOKEN") {
      resetAgain.hidden = false;
      resetAgain.focus();
    }
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (authWrite.pending || form.hidden || submit.disabled) return;
  clearFormErrors(form);
  status.textContent = "";
  const values = Object.fromEntries(new FormData(form));
  const identifier = normalizeIdentifier(values.identifier);
  const trimmedFullName = (values.fullName || "").trim();
  const username = normalizeIdentifier(values.username);
  const fieldErrors = [];
  if (registration) {
    if (!trimmedFullName) fieldErrors.push({ name: "fullName", message: "Họ tên không được để trống." });
    if (username && !usernamePattern.test(username)) fieldErrors.push({ name: "username", message: usernameError });
    const passwordError = newPasswordError(values.password);
    if (passwordError) fieldErrors.push({ name: "password", message: passwordError });
  } else {
    if (!identifier) fieldErrors.push({ name: "identifier", message: "Nhập email hoặc tên đăng nhập." });
    if (passwordBytes(values.password) > maxPasswordBytes) fieldErrors.push({ name: "password", message: "Mật khẩu không được vượt quá 72 byte UTF-8." });
  }
  if (showFormErrors(form, fieldErrors)) return;
  const creatingAccount = registration;
  let registered = false;
  try {
    await authWrite.run(submit, async ({ setLabel, keepLocked }) => {
      if (creatingAccount) {
        const registerBody = {
          email: identifier, fullName: trimmedFullName, password: values.password,
          ...(username ? { username } : {}),
        };
        await request("/auth/register", { method: "POST", body: registerBody });
        registered = true;
        setLabel("Đang đăng nhập…");
      }
      const { data } = await request("/auth/login", {
        method: "POST",
        body: { identifier, password: values.password },
      });
      setToken(data.accessToken);
      keepLocked();
      if (quoteSignIn || journalSignIn || privateBatchSignIn) location.replace(returnTo);
      else location.assign(returnTo);
    }, { lockControls: [toggle, forgot], statusEl: status,
      pendingLabel: creatingAccount ? "Đang tạo tài khoản…" : "Đang đăng nhập…" });
  } catch (error) {
    if (registered) {
      registration = false;
      updateMode();
    }
    status.textContent = "";
    const fields = (error.fields || []).map(f => f.name === "email" ? { ...f, name: "identifier" } : f);
    if (!showFormErrors(form, fields)) status.textContent = error.message;
  }
});
