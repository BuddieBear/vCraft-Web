import { uploadImages } from "../api/media.js";
import { icon, keepFocus } from "../components/ui.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { signInPath, sitePaths } from "../site-paths.js";
import { mediaUrl, notifySessionRevoked, onSessionChange, request, setToken, signedIn } from "../api/http.js";
import { confirmAction } from "../components/confirm-modal.js";
import { enhanceDialog } from "../components/dialog-ux.js";
import { bindFormErrors, clearFormErrors, clearFormFieldError, showFormErrors } from "../components/form-errors.js";
import { maxPasswordBytes, newPasswordError, passwordBytes } from "../components/password-fields.js";
import { mountPasswordMeter } from "../components/password-meter.js";
import { formatDateTimeVN } from "../data/formatters.js";
import { accountPhoneError, normalizeIdentifier, normalizeVietnamesePhone, usernameError, usernamePattern, validRecipientPhone } from "../data/input-values.js";
import { validateImageFiles } from "../data/upload-validation.js";

import { roleLabel } from "../data/display-labels.js";

function initials(name) {
  const parts = String(name || "")
    .normalize("NFC")
    .replace(/\([^)]*\)/g, " ")
    .trim()
    .split(/\s+/)
    .map(part => part.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter(Boolean);
  if (!parts.length) return "VC";
  if (parts.length === 1) return [...parts[0]].slice(0, 2).join("").toUpperCase();
  const first = [...parts[0]][0] || "";
  const last = [...parts[parts.length - 1]][0] || "";
  return (first + last).toUpperCase();
}

function renderAvatar(target, src, name) {
  if (!src) {
    target.textContent = initials(name);
    return;
  }
  const image = document.createElement("img");
  image.className = "account-avatar-img";
  image.width = 64;
  image.height = 64;
  image.decoding = "async";
  image.alt = "";
  image.referrerPolicy = "no-referrer";
  image.addEventListener("error", () => {
    if (image.parentNode === target) target.textContent = initials(name);
  }, { once: true });
  image.src = src;
  target.replaceChildren(image);
}

function mountAvatarEditor(form, getProfile) {
  const input = form.elements.namedItem("avatarFile");
  const preview = form.querySelector("[data-avatar-preview]");
  const remove = form.querySelector("[data-remove-avatar]");
  let previewUrl;
  let removed = false;
  let disposed = false;
  let uploaded;

  function releasePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
  }

  function update() {
    if (disposed) return;
    const profile = getProfile();
    const src = removed ? null : previewUrl ?? mediaUrl(profile?.avatarUrl);
    renderAvatar(preview, src, form.elements.namedItem("fullName").value || profile?.fullName);
    remove.hidden = removed || !(input.files.length || profile?.avatarUrl);
  }

  input.addEventListener("change", async () => {
    releasePreview();
    removed = false;
    uploaded = undefined;
    const [file] = input.files;
    update();
    if (!file) return;
    try {
      await validateImageFiles([file], { maxCount: 1 });
      if (disposed || input.files[0] !== file) return;
      previewUrl = URL.createObjectURL(file);
      update();
    } catch (error) {
      if (!disposed && input.files[0] === file) showFormErrors(form, [{ name: "avatarFile", message: error.message }]);
    }
  });

  remove.addEventListener("click", () => {
    input.value = "";
    uploaded = undefined;
    removed = true;
    form.dataset.dirty = "1";
    releasePreview();
    clearFormFieldError(input);
    update();
    input.focus();
  });

  return {
    update,
    async changes(canSave) {
      const [file] = input.files;
      if (!file) return removed ? { avatarUrl: null } : {};
      if (uploaded?.file !== file) {
        try {
          await validateImageFiles([file], { maxCount: 1 });
          if (!canSave()) return {};
          const [url] = await uploadImages([file]);
          uploaded = { file, url };
        } catch (error) {
          error.fields = [{ name: "avatarFile", message: error.message }];
          throw error;
        }
      }
      return { avatarUrl: uploaded.url };
    },
    saved() {
      releasePreview();
      input.value = "";
      removed = false;
      uploaded = undefined;
    },
    dispose() {
      disposed = true;
      releasePreview();
      preview.replaceChildren();
    },
  };
}

const roleHintKey = "vcraft-role-hint";
const validRoleHints = new Set(["BUYER", "ARTISAN", "ADMIN"]);

function readRoleHint() {
  if (!signedIn()) return null;
  try {
    const value = globalThis.sessionStorage?.getItem(roleHintKey);
    return value && validRoleHints.has(value) ? value : null;
  } catch {
    return null;
  }
}

function writeRoleHint(role) {
  try {
    if (role && validRoleHints.has(role)) globalThis.sessionStorage?.setItem(roleHintKey, role);
    else globalThis.sessionStorage?.removeItem(roleHintKey);
  } catch {
    // Blocked storage must not break navigation or sign-in.
  }
}

export function mountAccount(dialog, trigger, { notify } = {}) {
  const lifecycle = new AbortController();
  const dialogUx = enhanceDialog(dialog, { trigger, signal: lifecycle.signal });
  const sessionExpiredMessage = "Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.";
  let profile;
  let version = 0;
  let loading;
  let profileError;
  let avatarEditor;
  let expiredNoticeShown = false;
  const profileWrite = createSubmitGuard();
  const passwordWrite = createSubmitGuard();
  const logoutWrite = createSubmitGuard();
  const sessionWrite = createSubmitGuard();
  const users = new Set();

  function syncDialog() {
    if (!dialog.open) return;
    if (!signedIn()) {
      dialog.close();
      return;
    }
    const card = dialog.querySelector(".account-identity");
    if (card) {
      card.hidden = !profile;
      if (profile) {
        renderAvatar(card.querySelector(".account-avatar"), mediaUrl(profile.avatarUrl), profile.fullName);
        card.querySelector(".account-name").textContent = profile.fullName;
        const badge = card.querySelector(".account-role-badge");
        badge.textContent = roleLabel(profile.role);
        badge.dataset.role = profile.role;
        const meta = [];
        if (profile.username) meta.push("@" + profile.username);
        if (profile.email) meta.push(profile.email);
        if (profile.phone) meta.push(profile.phone);
        card.querySelector(".account-meta").textContent = meta.join(" · ");
      }
    }
    const nav = dialog.querySelector(".account-links");
    if (nav) nav.hidden = !profile;
    const settings = dialog.querySelector(".account-settings");
    if (settings) settings.hidden = !profile;
    for (const link of dialog.querySelectorAll(".account-links [data-role]")) link.hidden = link.dataset.role !== profile?.role;
    const profileForm = dialog.querySelector("[data-profile-form]");
    if (profileForm && profile && !profileForm.dataset.dirty) {
      profileForm.elements.namedItem("fullName").value = profile.fullName || "";
      profileForm.elements.namedItem("username").value = profile.username || "";
      profileForm.elements.namedItem("phone").value = profile.phone || "";
      avatarEditor?.update();
    }
    const retry = dialog.querySelector("[data-retry-profile]");
    if (retry) retry.hidden = !profileError;
    const status = dialog.querySelector("[data-account-status]");
    if (status) status.textContent = profileError?.message || (loading ? "Đang tải tài khoản…" : "");
  }

  function loadProfile() {
    const pending = ++version;
    profile = null;
    profileError = undefined;
    if (signedIn()) expiredNoticeShown = false;
    else writeRoleHint(null);
    const label = signedIn() ? "Tài khoản" : "Đăng nhập";
    trigger.setAttribute("aria-label", label);
    trigger.querySelector("span").textContent = label;
    if (signedIn()) trigger.setAttribute("aria-haspopup", "dialog");
    else trigger.removeAttribute("aria-haspopup");
    loading = signedIn() ? fetchProfile(pending) : undefined;
    syncDialog();
    for (const listener of users) listener(profile);
    return loading;
  }

  async function fetchProfile(pending) {
    try {
      const { data } = await request("/auth/me", { auth: true });
      if (pending !== version) return;
      profile = data;
      writeRoleHint(data?.role);
      for (const listener of users) listener(profile);
    } catch (error) {
      if (pending === version) profileError = error;
    } finally {
      if (pending === version) {
        loading = undefined;
        syncDialog();
      }
    }
  }

  function navItem(href, label, role) {
    const attr = role ? ` data-role="${role}" hidden` : "";
    return `<a class="account-nav-item" href="${href}"${attr}><span>${label}</span>${icon("right")}</a>`;
  }

  function render() {
    avatarEditor?.dispose();
    avatarEditor = undefined;
    const header = `<div class="cart-header"><h2 id="account-title">Tài khoản</h2>
      <button class="icon-button" type="button" aria-label="Đóng tài khoản">${icon("close")}</button>
    </div>`;
    dialog.innerHTML = `<div class="account-drawer">${header}
      <div class="account-body">
        <section class="account-identity" aria-label="Thông tin tài khoản" hidden>
          <div class="account-avatar" aria-hidden="true"></div>
          <div class="account-identity-copy">
            <div class="account-name-row">
              <strong class="account-name"></strong>
              <span class="account-role-badge"></span>
            </div>
            <p class="account-meta"></p>
          </div>
        </section>
        <p class="account-status" data-account-status role="status" aria-live="polite"></p>
        <button class="text-button" type="button" data-retry-profile hidden>Tải lại hồ sơ</button>

        <nav class="account-links" aria-label="Điều hướng tài khoản" hidden>
          ${navItem(sitePaths.notifications, "Thông báo")}
          ${navItem(sitePaths.myOrders, "Đơn hàng của tôi", "BUYER")}
          ${navItem(sitePaths.wholesale, "Yêu cầu đặt sỉ", "BUYER")}
          ${navItem(sitePaths.journal, "Nhật ký lô", "BUYER")}
          ${navItem(sitePaths.workshop, "Xưởng của tôi", "ARTISAN")}
          ${navItem(sitePaths.bidding, "Đấu thầu đặt sỉ", "ARTISAN")}
          ${navItem(sitePaths.retailOrders, "Đơn bán của xưởng", "ARTISAN")}
          ${navItem(sitePaths.administration, "Duyệt và cấp tài khoản xưởng", "ADMIN")}
          ${navItem(sitePaths.dashboard, "Tổng quan thống kê", "ADMIN")}
          ${navItem(sitePaths.wholesale, "Điều phối đặt sỉ", "ADMIN")}
          ${navItem(sitePaths.retailOrders, "Đơn bán lẻ", "ADMIN")}
          ${navItem(sitePaths.news, "Quản lý tin & ưu đãi", "ADMIN")}
        </nav>

        <div class="account-settings" hidden>
          <details class="account-accordion">
            <summary><span>Chỉnh sửa thông tin cá nhân</span>${icon("plus")}</summary>
            <form class="account-form" data-profile-form>
              <div class="account-avatar-control">
                <div class="account-avatar" data-avatar-preview aria-hidden="true"></div>
                <div class="account-field">
                  <label>Ảnh đại diện<input name="avatarFile" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="account-avatar-hint"></label>
                  <span class="field-hint" id="account-avatar-hint">JPEG, PNG hoặc WebP, tối đa 5 MB.</span>
                  <button class="text-button" type="button" data-remove-avatar hidden>Gỡ ảnh đại diện</button>
                </div>
              </div>
              <label>Họ tên<input name="fullName" autocomplete="name" maxlength="120" required></label>
              <div class="account-field">
                <label>Tên đăng nhập<input name="username" autocomplete="username" autocapitalize="none" placeholder="Ví dụ: minh.nhaxa" aria-describedby="account-username-hint"></label>
                <span class="field-hint" id="account-username-hint">3–32 ký tự không dấu (chữ, số, ., _, -), bắt đầu bằng chữ cái hoặc chữ số.</span>
              </div>
              <label>Số điện thoại<input name="phone" type="tel" autocomplete="tel" placeholder="Ví dụ: 0912345678"></label>
              <button class="button button-primary" type="submit">Lưu thông tin</button>
              <p class="trade-feedback" role="status" aria-live="polite"></p>
            </form>
          </details>

          <details class="account-accordion">
            <summary><span>Đổi mật khẩu</span>${icon("plus")}</summary>
            <form class="account-form" data-password-form>
              <p class="field-hint">Sau khi đổi mật khẩu, tất cả phiên đăng nhập trên mọi thiết bị sẽ tự động đăng xuất để bảo vệ tài khoản.</p>
              <label>Mật khẩu hiện tại<input name="currentPassword" type="password" autocomplete="current-password" required></label>
              <div class="account-field">
                <label>Mật khẩu mới<input name="newPassword" type="password" autocomplete="new-password" required></label>
              </div>
              <label>Nhập lại mật khẩu mới<input name="confirmPassword" type="password" autocomplete="new-password" required></label>
              <button class="button button-primary" type="submit">Cập nhật mật khẩu</button>
              <p class="trade-feedback" role="status" aria-live="polite"></p>
            </form>
          </details>

          <details class="account-accordion" data-sessions-accordion>
            <summary><span>Phiên đăng nhập đang hoạt động</span>${icon("plus")}</summary>
            <div class="account-form" data-sessions-panel>
              <p class="field-hint">Danh sách các tab và trình duyệt đang giữ phiên đăng nhập của bạn.</p>
              <p class="trade-feedback" data-sessions-status role="status" aria-live="polite"></p>
              <div class="account-form" data-sessions-list></div>
            </div>
          </details>
        </div>
      </div>

      <footer class="account-footer">
        <button class="button button-outline" type="button" data-logout>Đăng xuất</button>
      </footer>
    </div>`;

    dialog.querySelector(".icon-button").addEventListener("click", () => dialog.close());
    dialog.querySelector("[data-retry-profile]").addEventListener("click", loadProfile);
    const status = dialog.querySelector("[data-account-status]");
    const logout = dialog.querySelector("[data-logout]");

    const profileForm = dialog.querySelector("[data-profile-form]");
    bindFormErrors(profileForm);
    const phoneInput = profileForm.elements.namedItem("phone");
    phoneInput.addEventListener("blur", () => { phoneInput.value = normalizeVietnamesePhone(phoneInput.value); });
    const editor = avatarEditor = mountAvatarEditor(profileForm, () => profile);
    const profileSaveBtn = profileForm.querySelector('button[type="submit"]');
    const getPasswordSaveBtn = () => dialog.querySelector('[data-password-form] button[type="submit"]');
    profileForm.addEventListener("input", () => { profileForm.dataset.dirty = "1"; });
    profileForm.addEventListener("submit", async event => {
      event.preventDefault();
      const saveBtn = profileSaveBtn;
      const feedback = profileForm.querySelector("[role=status]");
      if (profileWrite.pending || passwordWrite.pending || logoutWrite.pending) return;
      clearFormErrors(profileForm);
      const values = Object.fromEntries(new FormData(profileForm));
      const fullName = values.fullName.trim();
      const username = normalizeIdentifier(values.username);
      const phone = normalizeVietnamesePhone(values.phone);
      const fieldErrors = [];
      if (!fullName) fieldErrors.push({ name: "fullName", message: "Họ tên không được để trống." });
      if (username && !usernamePattern.test(username)) {
        fieldErrors.push({ name: "username", message: usernameError });
      }
      if (phone && !validRecipientPhone(phone)) {
        fieldErrors.push({ name: "phone", message: accountPhoneError });
      }
      if (fieldErrors.length) {
        feedback.textContent = "";
        showFormErrors(profileForm, fieldErrors);
        return;
      }
      const pending = version;
      const restoreFocus = keepFocus();
      try {
        const result = await profileWrite.run(saveBtn, async () => {
          const avatar = await editor.changes(() => pending === version && signedIn());
          if (pending !== version || !signedIn()) return;
          return request("/auth/me", {
            method: "PATCH", auth: true,
            body: { fullName, username: username || null, phone: phone || null, ...avatar },
          });
        }, { inert: profileForm, lockControls: [logout, getPasswordSaveBtn()], statusEl: feedback, pendingLabel: "Đang lưu…" });
        if (!result || pending !== version || !signedIn()) {
          if (feedback.textContent === "Đang lưu…") feedback.textContent = "";
          return;
        }
        profile = result.data;
        editor.saved();
        delete profileForm.dataset.dirty;
        for (const listener of users) listener(profile);
        syncDialog();
        feedback.textContent = "Đã cập nhật thông tin tài khoản.";
      } catch (error) {
        if (pending !== version || !signedIn()) return;
        if (!showFormErrors(profileForm, error.fields)) feedback.textContent = error.message;
        else feedback.textContent = "";
      } finally {
        if (dialog.open && pending === version) restoreFocus();
      }
    });

    const passwordForm = dialog.querySelector("[data-password-form]");
    bindFormErrors(passwordForm);
    mountPasswordMeter(passwordForm.elements.namedItem("newPassword"), { idPrefix: "account-password" });
    passwordForm.addEventListener("submit", async event => {
      event.preventDefault();
      const saveBtn = passwordForm.querySelector('button[type="submit"]');
      const feedback = passwordForm.querySelector("[role=status]");
      if (profileWrite.pending || passwordWrite.pending || logoutWrite.pending) return;
      clearFormErrors(passwordForm);
      feedback.textContent = "";
      const currentPassword = passwordForm.elements.namedItem("currentPassword").value;
      const newPassword = passwordForm.elements.namedItem("newPassword").value;
      const confirmPassword = passwordForm.elements.namedItem("confirmPassword").value;
      const fields = [];
      if (passwordBytes(currentPassword) > maxPasswordBytes) fields.push({ name: "currentPassword", message: "Mật khẩu không được vượt quá 72 byte UTF-8." });
      const message = newPasswordError(newPassword) || (newPassword === currentPassword ? "Mật khẩu mới phải khác mật khẩu hiện tại." : "");
      if (message) fields.push({ name: "newPassword", message });
      if (newPassword !== confirmPassword) fields.push({ name: "confirmPassword", message: "Hai mật khẩu chưa khớp." });
      if (fields.length) {
        showFormErrors(passwordForm, fields);
        return;
      }
      try {
        await passwordWrite.run(saveBtn, async ({ keepLocked }) => {
          await request("/auth/password/change", {
            method: "POST", auth: true, body: { currentPassword, newPassword },
          });
          notifySessionRevoked("all");
          if (signedIn()) setToken(null, "password-changed");
          keepLocked();
          location.assign(signInUrl("password-changed"));
        }, { lockControls: [logout, profileSaveBtn], statusEl: feedback, pendingLabel: "Đang cập nhật…" });
      } catch (error) {
        if (!showFormErrors(passwordForm, error.fields)) feedback.textContent = error.message;
        else feedback.textContent = "";
      }
    });

    const sessionsAccordion = dialog.querySelector("[data-sessions-accordion]");
    const sessionsStatus = dialog.querySelector("[data-sessions-status]");
    const sessionsList = dialog.querySelector("[data-sessions-list]");
    let sessionsRequestId = 0;

    function renderSessions(rows, pending) {
      if (pending !== sessionsRequestId || !dialog.open) return;
      if (!Array.isArray(rows) || !rows.length) {
        sessionsList.replaceChildren();
        sessionsStatus.textContent = "Chưa có phiên đăng nhập đang hoạt động.";
        return;
      }
      sessionsStatus.textContent = "";
      const cards = rows.map(session => {
        const card = document.createElement("article");
        card.className = "notification-item";
        card.dataset.sessionId = session.id;

        const head = document.createElement("header");
        head.className = "notification-item-head";
        const badge = document.createElement("span");
        badge.className = "account-role-badge";
        badge.textContent = session.isCurrent ? "Phiên hiện tại" : "Phiên khác";
        head.append(badge);

        const created = document.createElement("p");
        created.className = "field-hint";
        created.textContent = "Đăng nhập: " + (formatDateTimeVN(session.createdAt) || "Không rõ");

        const expires = document.createElement("p");
        expires.className = "field-hint";
        expires.textContent = "Hết hạn: " + (formatDateTimeVN(session.expiresAt) || "Không rõ");

        card.append(head, created, expires);

        if (!session.isCurrent) {
          const actions = document.createElement("div");
          actions.className = "trade-toolbar";
          const revokeBtn = document.createElement("button");
          revokeBtn.type = "button";
          revokeBtn.className = "button button-outline";
          revokeBtn.dataset.revokeSession = session.id;
          revokeBtn.textContent = "Thu hồi phiên này";
          revokeBtn.addEventListener("click", async () => {
            if (sessionWrite.pending || profileWrite.pending || passwordWrite.pending || logoutWrite.pending) return;
            const accepted = await confirmAction({
              title: "Thu hồi phiên đăng nhập",
              message: "Tab hoặc trình duyệt đang dùng phiên này sẽ bị đăng xuất ngay lập tức.",
              confirmLabel: "Thu hồi phiên này",
              cancelLabel: "Giữ lại",
              tone: "warning",
              trigger: revokeBtn,
            });
            if (!accepted || !dialog.open || !signedIn()) return;
            const revokeVersion = version;
            try {
              await sessionWrite.run(revokeBtn, async () => {
                await request(`/auth/sessions/${encodeURIComponent(session.id)}`, { method: "DELETE", auth: true });
                notifySessionRevoked("other");
              }, { statusEl: sessionsStatus, pendingLabel: "Đang thu hồi phiên…" });
              if (revokeVersion !== version || !dialog.open || !signedIn()) return;
              await loadSessions("Đã thu hồi phiên đăng nhập khác.");
            } catch (error) {
              if (revokeVersion === version && dialog.open) sessionsStatus.textContent = error.message;
            }
          });
          actions.append(revokeBtn);
          card.append(actions);
        }
        return card;
      });
      sessionsList.replaceChildren(...cards);
    }

    async function loadSessions(successMessage = "") {
      if (!signedIn() || !dialog.open) return;
      const pending = ++sessionsRequestId;
      const currentVersion = version;
      sessionsStatus.textContent = "Đang tải danh sách phiên…";
      try {
        const { data } = await request("/auth/sessions", { auth: true });
        if (pending !== sessionsRequestId || currentVersion !== version || !dialog.open || !signedIn()) return;
        renderSessions(data, pending);
        if (successMessage) sessionsStatus.textContent = successMessage;
      } catch (error) {
        if (pending !== sessionsRequestId || currentVersion !== version || !dialog.open) return;
        sessionsList.replaceChildren();
        sessionsStatus.textContent = error.message;
      }
    }

    sessionsAccordion.addEventListener("toggle", () => {
      if (sessionsAccordion.open) loadSessions();
    });

    logout.addEventListener("click", signOut);

    async function signOut() {
      if (profileWrite.pending || passwordWrite.pending || logoutWrite.pending) return;
      try {
        await logoutWrite.run(logout, async ({ keepLocked }) => {
          try { await request("/auth/logout", { method: "POST", auth: true }); }
          catch (error) { if (signedIn()) throw error; }
          if (signedIn()) setToken(null, "logout");
          keepLocked();
          location.replace(sitePaths.home);
        }, { lockControls: [profileSaveBtn, getPasswordSaveBtn()], statusEl: status, pendingLabel: "Đang đăng xuất…" });
      } catch (error) {
        status.textContent = error.message;
      }
    }
  }

  function showSessionExpiredNotice() {
    if (logoutWrite.pending || passwordWrite.pending || expiredNoticeShown) return;
    expiredNoticeShown = true;
    const status = dialog.querySelector?.("[data-account-status]");
    if (status) status.textContent = sessionExpiredMessage;
    if (notify) {
      notify(sessionExpiredMessage, "warning");
      return;
    }
    if (typeof document === "undefined") return;
    const notice = document.querySelector?.("#notice");
    if (!notice || notice.textContent?.includes("Phiên đăng nhập")) return;
    const banner = document.createElement("div");
    banner.className = "toast-item";
    banner.dataset.tone = "warning";
    banner.dataset.sessionExpiredNotice = "1";
    banner.setAttribute("role", "alert");
    banner.setAttribute("aria-live", "assertive");
    const text = document.createElement("p");
    text.className = "toast-message";
    text.textContent = sessionExpiredMessage;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Đóng thông báo");
    close.textContent = "×";
    close.addEventListener("click", () => banner.remove(), { once: true });
    banner.append(text, close);
    notice.append(banner);
  }

  const unsubscribeSession = onSessionChange(loadProfile);
  globalThis.window?.addEventListener("vcraft:session-expired", showSessionExpiredNotice, { signal: lifecycle.signal });
  trigger.addEventListener("click", open, { signal: lifecycle.signal });
  dialog.addEventListener("close", () => {
    if (!dialog.open) avatarEditor?.dispose();
  }, { signal: lifecycle.signal });
  loadProfile();

  function signInUrl(reason) {
    const destination = location.pathname + location.search + location.hash;
    const params = new URLSearchParams({ returnTo: destination });
    if (reason) params.set("reason", reason);
    return signInPath + "?" + params;
  }

  function open(event) {
    if (signedIn()) openProfile(event);
    else location.assign(signInUrl());
  }

  function openProfile(event) {
    if (logoutWrite.pending || passwordWrite.pending || profileWrite.pending) return;
    render();
    if (!dialog.open) {
      dialogUx.recordOpener(event?.currentTarget);
      dialog.showModal();
    }
    if (signedIn()) syncDialog();
  }

  return {
    open,
    requireSignIn(reason) { location.replace(signInUrl(reason)); },
    get profile() { return profile; },
    get roleHint() { return profile?.role ?? readRoleHint(); },
    get revokingSelf() { return logoutWrite.pending || passwordWrite.pending; },
    async refreshWorkshop() {
      const previous = profile;
      if (previous?.role !== "ARTISAN") return;
      const { data } = await request("/auth/me", { auth: true });
      if (previous !== profile || previous.id !== data.id) return;
      const changed = JSON.stringify(previous) !== JSON.stringify(data);
      if (changed) {
        profile = data;
        for (const listener of users) listener(profile);
      }
      return changed;
    },
    async resolveProfile() {
      if (!profile && signedIn()) await (loading || loadProfile());
      if (profileError) throw profileError;
      return profile;
    },
    onChange(listener) {
      users.add(listener);
      return () => users.delete(listener);
    },
    destroy() {
      lifecycle.abort();
      unsubscribeSession?.();
      avatarEditor?.dispose();
    },
  };
}
