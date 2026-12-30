import { mediaUrl, request, signedIn } from "../api/http.js";
import { applyResponsiveImage } from "../data/media-url.js";
import { refreshBackofficeBadge } from "../components/backoffice-nav.js";
import { bindFormErrors, clearFormErrors, showFormErrors } from "../components/form-errors.js";
import { mountCoordinatePicker } from "../components/coordinate-picker.js";
import { mountPasswordMeter } from "../components/password-meter.js";
import { validatePasswordBytes } from "../data/password-policy.js";
import { normalizeIdentifier, usernameError, usernamePattern, validVietnamLatitude, validVietnamLongitude, vietnamLatitudeError, vietnamLongitudeError,
  VIETNAM_LAT_MIN, VIETNAM_LAT_MAX, VIETNAM_LNG_MIN, VIETNAM_LNG_MAX } from "../data/input-values.js";
import { confirmAction, icon, keepFocus } from "../components/ui.js";
import { sitePaths } from "../site-paths.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { workshopStatusLabel, workshopStatusLabels } from "../data/display-labels.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { formatDateTimeVN, formatNumberVN } from "../data/formatters.js";
import { captureDetails, preserveScroll, readListPages, restoreDetails } from "../components/partial-updates.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";

function evidencePhoto(value, label, lazy = true) {
  const src = mediaUrl(value);
  if (!src) return null;
  const link = document.createElement("a");
  link.href = src;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.setAttribute("aria-label", "Mở ảnh đầy đủ · " + label);
  const image = document.createElement("img");
  applyResponsiveImage(image, src, "240px");
  image.width = 240;
  image.height = 180;
  image.alt = label;
  if (lazy) image.loading = "lazy";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";
  link.append(image);
  return link;
}

function renderIdentityDiffTable(workshop) {
  const pending = workshop.pendingIdentity;
  const rows = [
    [
      "Tên xưởng",
      workshop.workshopName,
      pending.workshopName,
      workshop.workshopName !== pending.workshopName,
    ],
    [
      "Địa chỉ",
      workshop.address,
      pending.address,
      workshop.address !== pending.address,
    ],
    [
      "Vĩ độ / Kinh độ",
      `${workshop.latitude}, ${workshop.longitude}`,
      `${pending.latitude}, ${pending.longitude}`,
      Number(workshop.latitude) !== Number(pending.latitude) || Number(workshop.longitude) !== Number(pending.longitude),
    ],
  ];
  const section = document.createElement("section");
  section.className = "admin-identity-diff";
  section.setAttribute("aria-label", "So sánh thay đổi định danh");
  const title = document.createElement("h4");
  title.textContent = "So sánh thông tin định danh (Trước / Sau)";
  const table = document.createElement("table");
  table.className = "admin-identity-diff-table";
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of ["Trường thông tin", "Hiện tại", "Đề nghị mới"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = document.createElement("tbody");
  for (const [label, before, after, changed] of rows) {
    const tr = document.createElement("tr");
    tr.className = changed ? "is-changed" : "is-unchanged";
    const fieldCell = document.createElement("th");
    fieldCell.scope = "row";
    fieldCell.textContent = label;
    const beforeCell = document.createElement("td");
    beforeCell.textContent = before ?? "Chưa cung cấp";
    const afterCell = document.createElement("td");
    afterCell.textContent = after ?? "Chưa cung cấp";
    if (changed) {
      const badge = document.createElement("span");
      badge.className = "identity-diff-badge";
      badge.textContent = "Thay đổi";
      afterCell.append(" ", badge);
    }
    tr.append(fieldCell, beforeCell, afterCell);
    tbody.append(tr);
  }
  table.append(thead, tbody);
  section.append(title, table);
  return section;
}

const reviewDecisionLabels = {
  ARTISAN_APPROVED: "Duyệt hồ sơ",
  ARTISAN_IDENTITY_APPROVED: "Duyệt thay đổi định danh",
  ARTISAN_REJECTED: "Từ chối hồ sơ",
  ARTISAN_IDENTITY_REJECTED: "Từ chối thay đổi định danh",
};

function decisionRows(decision) {
  const approved = decision.action.endsWith("APPROVED");
  return [
    ["Quyết định", reviewDecisionLabels[decision.action] ?? decision.action],
    ["Người quyết định", decision.decidedBy ?? "Không còn thông tin tài khoản"],
    ["Thời điểm", formatDateTimeVN(decision.decidedAt)],
    approved ? ["Căn cứ duyệt", decision.basis ?? "Chưa ghi căn cứ"] : ["Lý do từ chối", decision.reason],
    ...(decision.exceptionReason ? [["Lý do ngoại lệ", decision.exceptionReason]] : []),
    ...(decision.outsideArea ? [["Khoảng cách khi duyệt", `${formatNumberVN(decision.distanceKm)} km từ làng Nha Xá`]] : []),
  ];
}

// Board-only record of the latest decision; an approved profile without a recorded basis says so.
function renderDecisionHistory(workshop) {
  const { latestDecision, latestApproval } = workshop;
  const approved = workshop.verificationStatus === "APPROVED";
  if (!latestDecision && !approved) return [];
  const rows = latestDecision ? decisionRows(latestDecision) : [];
  if (approved && !latestDecision?.action.endsWith("APPROVED")) {
    rows.push(...(latestApproval ? decisionRows(latestApproval) : [["Căn cứ duyệt", "Chưa ghi căn cứ"]]));
  }
  const heading = document.createElement("h4");
  heading.textContent = "Quyết định gần nhất của Ban quản lý";
  const list = document.createElement("dl");
  for (const [label, value] of rows) {
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value || "Chưa cung cấp";
    list.append(term, detail);
  }
  return [heading, list];
}

export function renderEvidence(target, workshop) {
  target.replaceChildren();
  const info = document.createElement("dl");
  const { user } = workshop;
  for (const [label, value] of [
    ["Tên xưởng", workshop.workshopName],
    ["Người phụ trách", user.fullName],
    ["Tên đăng nhập", user.username ? "@" + user.username : "Chưa đặt"],
    ["Email", user.email],
    ["Điện thoại", user.phone],
    ["Địa chỉ", workshop.address],
    ["Tọa độ", workshop.latitude + ", " + workshop.longitude],
    ["Giờ đón khách", workshop.isOpenForVisitors ? (workshop.openingHours || "Đang mở cửa đón khách") : "Chưa mở cửa tham quan"],
    ["Danh xưng", workshop.artisanTitle],
    ["Số năm kinh nghiệm", workshop.experienceYears],
    ["Lịch sử xưởng và tiểu sử", workshop.familyHistory],
    ...(workshop.rejectionReason ? [["Lý do từ chối gần nhất", workshop.rejectionReason]] : []),
  ]) {
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value ?? "Chưa cung cấp";
    if (value === "") detail.textContent = "Chưa cung cấp";
    info.append(term, detail);
  }
  const heading = document.createElement("h4");
  heading.textContent = "Ảnh xưởng";
  const gallery = document.createElement("div");
  gallery.className = "workshop-pictures";
  const urls = [workshop.coverImageUrl, ...workshop.galleryImages].filter(Boolean);
  for (const [index, value] of [...new Set(urls)].entries()) {
    const photo = evidencePhoto(value, "Ảnh xưởng " + (index + 1));
    if (photo) gallery.append(photo);
  }
  const missing = document.createElement("p");
  missing.textContent = "Xưởng chưa cung cấp ảnh.";
  const certificates = document.createElement("h4");
  certificates.textContent = "Chứng nhận chất lượng";
  const list = document.createElement("ul");
  list.className = "admin-proof-list";
  for (const certificate of workshop.certificates) {
    const item = document.createElement("li");
    const summary = document.createElement("p");
    summary.textContent = [certificate.title, certificate.issuingAuthority, certificate.issuedYear].join(" · ");
    item.append(summary);
    const photo = evidencePhoto(certificate.certificateImageUrl, certificate.title);
    if (photo) item.append(photo);
    list.append(item);
  }
  if (!list.childElementCount) {
    const item = document.createElement("li");
    item.textContent = "Xưởng chưa cung cấp chứng nhận.";
    list.append(item);
  }
  const blocks = [];
  const { areaCheck } = workshop;
  if (areaCheck?.outsideArea) {
    const warning = document.createElement("p");
    warning.className = "admin-area-warning";
    warning.textContent = `${areaCheck.warning}. ${workshop.pendingIdentity ? "Tọa độ đề nghị" : "Tọa độ hồ sơ"} cách làng Nha Xá khoảng ${formatNumberVN(areaCheck.distanceKm)} km (ngưỡng ${areaCheck.radiusKm} km). Đây chưa phải kết luận về tính xác thực của hồ sơ.`;
    blocks.push(warning);
  }
  blocks.push(info);
  if (workshop.pendingIdentity) blocks.push(renderIdentityDiffTable(workshop));
  blocks.push(...renderDecisionHistory(workshop), heading, gallery.childElementCount ? gallery : missing, certificates, list);
  target.append(...blocks);
}

function reviewPanel(item, decide, listStatus, mutations) {
  const details = document.createElement("details");
  details.className = "admin-review";
  details.dataset.contextKey = item.id;
  const summary = document.createElement("summary");
  summary.textContent = "Xem hồ sơ và minh chứng";
  const result = document.createElement("div");
  result.className = "workshop-review-evidence";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  details.append(summary, status, result);

  let loaded = false;
  let loading = false;
  async function load() {
    if (loading || loaded) return;
    loading = true;
    status.textContent = "Đang tải minh chứng…";
    result.replaceChildren();
    try {
      const { data } = await request("/admin/artisans/" + encodeURIComponent(item.id), { auth: true });
      if (!details.isConnected) return;
      renderEvidence(result, data);
      loaded = true;
      status.textContent = "";
      if (decide) {
        if (!data.user.isActive || (data.verificationStatus !== "PENDING" && !data.pendingIdentity)) {
          status.textContent = "Hồ sơ không còn chờ duyệt. Tải lại danh sách để xem trạng thái mới.";
          return;
        }
        const form = document.createElement("form");
        form.className = "account-form";
        const flagged = Boolean(data.areaCheck?.outsideArea);
        form.innerHTML = `<div class="account-field">
            <label>Căn cứ duyệt<textarea name="basis" maxlength="500" aria-describedby="basis-hint-${encodeURIComponent(item.id)}"></textarea></label>
            <span class="field-hint" id="basis-hint-${encodeURIComponent(item.id)}">Bắt buộc khi duyệt (5–500 ký tự): Ban quản lý đã kiểm tra những gì. Chỉ Ban quản lý xem được.</span>
          </div>
          ${flagged ? '<label>Lý do ngoại lệ (ngoài khu vực Nha Xá)<textarea name="exceptionReason" maxlength="500"></textarea></label>' : ""}
          <label>Lý do từ chối<textarea name="reason" required maxlength="2000"></textarea></label>
          <div class="trade-toolbar">
            <button class="button button-primary" type="submit" value="APPROVED" formnovalidate>${data.pendingIdentity ? "Duyệt thay đổi" : "Duyệt hồ sơ"}</button>
            <button class="button button-danger-outline" type="submit" value="REJECTED">${data.pendingIdentity ? "Từ chối thay đổi" : "Từ chối"}</button>
          </div>`;
        bindFormErrors(form);
        form.addEventListener("submit", async event => {
          event.preventDefault();
          if (mutations.pending) return;
          clearFormErrors(form);
          const decision = event.submitter?.value ?? "REJECTED";
          const reason = form.elements.namedItem("reason").value.trim();
          if (decision === "REJECTED" && !reason) {
            showFormErrors(form, [{ name: "reason", message: "Nhập lý do từ chối để xưởng có thể bổ sung hồ sơ." }]);
            return;
          }
          const basis = form.elements.namedItem("basis").value.trim();
          const exceptionReason = flagged ? form.elements.namedItem("exceptionReason").value.trim() : "";
          if (decision === "APPROVED") {
            const errors = [];
            if (basis.length < 5) errors.push({ name: "basis", message: "Ghi căn cứ duyệt từ 5 đến 500 ký tự: Ban quản lý đã kiểm tra những gì." });
            if (flagged && exceptionReason.length < 5) errors.push({ name: "exceptionReason", message: "Ghi lý do ngoại lệ từ 5 đến 500 ký tự." });
            if (showFormErrors(form, errors)) return;
          }
          const restoreFocus = keepFocus(status, listStatus);
          let shouldRestoreFocus = true;
          const buttons = [...form.querySelectorAll('button[type="submit"]')];
          const trigger = event.submitter ?? buttons.find(button => button.value === decision);
          try {
            await mutations.run(trigger, () => decide({
              status: decision, expectedVersion: data.reviewVersion,
              ...(decision === "REJECTED" ? { reason } : { basis, ...(flagged && { exceptionReason }) }),
            }), {
              lockControls: buttons, inert: form,
              pendingLabel: decision === "APPROVED" ? "Đang duyệt…" : "Đang từ chối…",
            });
          } catch (error) {
            if (error.status === 409) {
              refreshBackofficeBadge("administration");
              shouldRestoreFocus = false;
              loaded = false;
              const warning = document.createElement("p");
              warning.setAttribute("role", "status");
              warning.tabIndex = -1;
              warning.textContent = error.message;
              const reload = document.createElement("button");
              reload.type = "button";
              reload.className = "text-button";
              reload.textContent = "Tải bản hồ sơ mới";
              reload.addEventListener("click", async () => {
                if (loading) return;
                await load();
                if (!details.isConnected) return;
                const target = result.querySelector("textarea, button") ?? (status.textContent ? status : summary);
                if (target === status) status.tabIndex = -1;
                target.focus();
                target.scrollIntoView({ block: "nearest" });
              });
              const notice = document.createElement("div");
              notice.append(warning, reload);
              status.textContent = "";
              form.replaceWith(notice);
              warning.focus({ preventScroll: true });
              warning.scrollIntoView({ block: "center", inline: "nearest" });
            } else {
              if (!showFormErrors(form, error.fields)) status.textContent = error.message;
            }
          } finally {
            if (shouldRestoreFocus) restoreFocus();
          }
        });
        result.append(form);
      }
    } catch (error) {
      status.textContent = error.message;
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "text-button";
      retry.textContent = "Thử tải lại hồ sơ";
      retry.addEventListener("click", load);
      result.append(retry);
    } finally {
      loading = false;
    }
  }
  details.addEventListener("toggle", () => { if (details.open && details.isConnected) load(); });
  return details;
}

function workshopBadges(item) {
  const badges = [];
  if (item.verificationStatus === "PENDING") badges.push([workshopStatusLabel("PENDING"), "is-pending"]);
  if (item.verificationStatus === "REJECTED") badges.push([workshopStatusLabel("REJECTED"), "is-rejected"]);
  if (item.verificationStatus === "APPROVED" && !item.isSuspended) badges.push([workshopStatusLabel("APPROVED"), "is-approved"]);
  if (item.verificationStatus === "APPROVED" && item.isSuspended) badges.push([workshopStatusLabel("SUSPENDED"), "is-suspended"]);
  if (item.verificationStatus === "APPROVED" && item.pendingIdentity) badges.push([workshopStatusLabel("IDENTITY_REVIEW"), "is-identity"]);
  if (!badges.length) badges.push([workshopStatusLabel(item.verificationStatus), ""]);
  if (!item.user.isActive) badges.push(["Tài khoản đã khóa", "is-suspended"]);
  return badges;
}

export function buildWorkshopCard(item, { previousCard, cardSnapshots, status, mutations, onReload, onSave, confirmSignal, confirmState }) {
  const snapshot = JSON.stringify(item);
  if (previousCard && cardSnapshots.get(previousCard) === snapshot) return previousCard;
  const card = document.createElement("article");
  card.className = "trade-card";
  card.dataset.workshopId = item.id;
  cardSnapshots.set(card, snapshot);
  const header = document.createElement("div");
  header.className = "workshop-card-header";
  const heading = document.createElement("h3");
  heading.textContent = item.workshopName;
  const badges = document.createElement("div");
  badges.className = "workshop-status-badges";
  for (const [text, tone] of workshopBadges(item)) {
    const badge = document.createElement("span");
    badge.className = `workshop-status-badge ${tone}`;
    badge.textContent = text;
    badges.append(badge);
  }
  header.append(heading, badges);
  const body = document.createElement("p");
  body.textContent = [item.user.fullName, item.user.username ? "@" + item.user.username : null, item.user.email, item.address].filter(Boolean).join(" · ");
  const actions = document.createElement("div");
  actions.className = "trade-toolbar";
  const review = item.verificationStatus === "PENDING" || (item.verificationStatus === "APPROVED" && Boolean(item.pendingIdentity));
  const actionOptions = item.verificationStatus === "APPROVED"
    ? [[item.isSuspended ? "Mở lại xưởng" : "Đình chỉ xưởng", "/suspension", { isSuspended: !item.isSuspended }, item.isSuspended ? "Đã mở lại xưởng." : "Đã đình chỉ xưởng."]]
    : [];
  let confirming = false;
  for (const [label, endpoint, payloadBody, actionMessage] of actionOptions) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = payloadBody.isSuspended ? "button button-danger-outline" : "button button-outline";
    button.textContent = label;
    button.disabled = !item.user.isActive;
    button.addEventListener("click", async () => {
      if (mutations?.pending || confirming || confirmState?.pending) return;
      confirming = true;
      if (confirmState) confirmState.pending = true;
      let confirmed = false;
      try {
        confirmed = await confirmAction(payloadBody.isSuspended ? {
          title: "Đình chỉ xưởng",
          message: `Đình chỉ “${item.workshopName}”? Cho đến khi mở lại, hồ sơ và sản phẩm bị ẩn khỏi trang công khai; xưởng không thể đăng hay sửa sản phẩm, tạo lô độc lập, nhận đơn lẻ mới hoặc gửi chào giá; chào giá đã gửi không được chọn hay phân công. Nhật ký lô đã có vẫn công khai; đơn đã phân công vẫn tiếp tục.`,
          confirmLabel: "Xác nhận đình chỉ",
          cancelLabel: "Quay lại",
          tone: "danger",
          trigger: button,
          signal: confirmSignal?.(),
        } : {
          title: "Mở lại xưởng",
          message: `Mở lại “${item.workshopName}”? Hồ sơ và các sản phẩm đang công bố sẽ hiển thị trở lại trên trang công khai; xưởng có thể đăng hoặc sửa sản phẩm, nhận đơn lẻ và gửi chào giá mới.`,
          confirmLabel: "Xác nhận mở lại",
          cancelLabel: "Quay lại",
          tone: "primary",
          trigger: button,
          signal: confirmSignal?.(),
        });
      } finally {
        confirming = false;
        if (confirmState) confirmState.pending = false;
      }
      if (!confirmed) return;
      if (!button.isConnected) {
        status.textContent = "Danh sách vừa tải lại. Hãy kiểm tra và thử lại.";
        status.tabIndex = -1;
        status.focus({ preventScroll: true });
        status.scrollIntoView({ block: "center" });
        return;
      }
      if (mutations?.pending) return;
      onSave(button, async () => {
        const payload = {
          ...payloadBody,
          ...(typeof item.reviewVersion === "number" && { expectedVersion: item.reviewVersion }),
        };
        await request("/admin/artisans/" + encodeURIComponent(item.id) + endpoint, {
          method: "PATCH",
          auth: true,
          body: payload,
        });
        await onReload(false, actionMessage, true);
      }, error => {
        if (error.status !== 409) return false;
        onReload(false, error.message, true);
        return true;
      }, { lockControls: actions.querySelectorAll("button") });
    });
    actions.append(button);
  }
  card.append(header, body, reviewPanel(item, review ? async decision => {
    await request(`/admin/artisans/${encodeURIComponent(item.id)}/verification`, { method: "PATCH", auth: true, body: decision });
    const message = decision.status === "APPROVED"
      ? (item.pendingIdentity ? "Đã duyệt thay đổi định danh." : "Đã duyệt hồ sơ.")
      : (item.pendingIdentity
        ? "Đã từ chối thay đổi định danh. Xưởng vẫn giữ trạng thái đang hoạt động."
        : "Đã từ chối hồ sơ.");
    await onReload(false, message, true);
  } : null, status, mutations));
  if (item.rejectionReason) {
    const reason = document.createElement("p");
    reason.className = "field-hint";
    reason.textContent = `Lý do từ chối gần nhất: ${item.rejectionReason}`;
    card.append(reason);
  }
  if (actionOptions.length) card.append(actions);
  return card;
}

export function mountArtisanAdministration(section, account) {
  section.classList.add("phase4-admin-page");
  section.innerHTML = `
    <div class="section-heading">
      <div><p class="eyebrow"><span></span>Ban quản lý làng nghề</p><h1 id="admin-title" class="page-title">Quản lý hồ sơ xưởng</h1></div>
      <a class="button button-outline" href="${sitePaths.dashboard}" data-admin-dashboard-link hidden>${icon("chart")} Tổng quan thống kê</a>
    </div>
    <p role="status"></p>
    <div data-admin-access></div>
    <div class="admin-content" hidden>
      <details class="trade-card" data-issue-artisan>
        <summary>Cấp tài khoản nghệ nhân</summary>
        <form class="account-form">
          <label>Email<input name="email" type="email" required maxlength="255"></label>
          <div class="account-field">
            <label>Tên đăng nhập (tùy chọn)<input name="username" autocapitalize="none" placeholder="Ví dụ: xuong-lua-a" aria-describedby="admin-artisan-username-hint"></label>
            <span class="field-hint" id="admin-artisan-username-hint">3–32 ký tự không dấu (chữ, số, ., _, -), bắt đầu bằng chữ cái hoặc chữ số.</span>
          </div>
          <div class="account-field">
            <label>Mật khẩu ban đầu<input name="password" type="password" autocomplete="new-password" required></label>
          </div>
          <label>Họ tên<input name="fullName" required maxlength="120"></label>
          <label>Tên xưởng<input name="workshopName" required maxlength="200"></label>
          <label>Địa chỉ<input name="address" required maxlength="255"></label>
          <div class="workshop-coordinates">
            <div class="account-field"><label>Vĩ độ<input name="latitude" type="number" step="any" min="${VIETNAM_LAT_MIN}" max="${VIETNAM_LAT_MAX}" data-min-message="${vietnamLatitudeError}" data-max-message="${vietnamLatitudeError}" required></label></div>
            <div class="account-field"><label>Kinh độ<input name="longitude" type="number" step="any" min="${VIETNAM_LNG_MIN}" max="${VIETNAM_LNG_MAX}" data-min-message="${vietnamLongitudeError}" data-max-message="${vietnamLongitudeError}" required></label></div>
          </div>
          <button class="button button-primary" type="submit">Cấp tài khoản</button>
        </form>
      </details>
      <div class="admin-filter-bar" data-workshop-filter>
        <div class="admin-search-row"><label class="search-field">${icon("search")}<span class="sr-only">Tìm kiếm xưởng</span><input id="admin-workshop-search" type="search" maxlength="100" placeholder="Tìm tên xưởng, nghệ nhân, email, @tên đăng nhập…"></label><button class="button button-outline" id="clear-admin-search" type="button" hidden>Xóa tìm kiếm</button></div>
        <div class="admin-status-tabs" role="group" aria-label="Lọc xưởng theo trạng thái"></div>
      </div>
      <div class="trade-content"></div>
      <button class="button button-outline" type="button" data-more hidden>Xem thêm</button>
    </div>`;
  const status = section.querySelector("[role=status]");
  const content = section.querySelector(".admin-content");
  const list = content.querySelector(".trade-content");
  const form = content.querySelector("form");
  mountPasswordMeter(form.elements.namedItem("password"), { idPrefix: "admin-artisan-password" });
  mountCoordinatePicker({
    latInput: form.elements.namedItem("latitude"),
    lngInput: form.elements.namedItem("longitude"),
    after: form.querySelector(".workshop-coordinates"),
  });
  const access = section.querySelector("[data-admin-access]");
  const dashboardLink = section.querySelector("[data-admin-dashboard-link]");
  const more = section.querySelector("[data-more]");
  const search = section.querySelector("#admin-workshop-search");
  const clearSearch = section.querySelector("#clear-admin-search");
  const tabs = section.querySelector(".admin-status-tabs");
  const validStatuses = new Set(Object.keys(workshopStatusLabels));
  const url = new URL(location.href);
  let activeStatus = validStatuses.has(url.searchParams.get("status")) ? url.searchParams.get("status") : "PENDING";
  search.value = (url.searchParams.get("q") || "").slice(0, 100);
  let page = 0;
  let displayedStatus;
  let displayedQuery;
  const cardSnapshots = new WeakMap();
  const requests = createLatestRequest();
  const mutations = createSubmitGuard();
  const confirmState = { pending: false };
  let paused = false;
  let countsQuery;
  let confirmations = new AbortController();

  function resetStaleCounts(query) {
    if (countsQuery === undefined || countsQuery === query) return;
    countsQuery = undefined;
    for (const count of tabs.querySelectorAll("[data-count]")) count.textContent = "…";
  }

  function syncUrl() {
    const next = new URL(location.href);
    next.search = "";
    next.searchParams.set("status", activeStatus);
    const query = search.value.trim().slice(0, 100);
    if (query) next.searchParams.set("q", query);
    history.replaceState(history.state, "", next);
  }

  function renderTabs(counts) {
    if (!tabs.childElementCount) {
      for (const [value, label] of Object.entries(workshopStatusLabels)) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "admin-status-tab";
        button.dataset.status = value;
        const text = document.createElement("span");
        text.className = "tab-label";
        text.textContent = label;
        const count = document.createElement("span");
        count.className = "tab-count";
        count.dataset.count = value;
        count.textContent = "…";
        button.append(text, count);
        button.addEventListener("click", () => { if (mutations.pending || confirmState.pending) return; activeStatus = value; load(); });
        tabs.append(button);
      }
    }
    for (const button of tabs.querySelectorAll(".admin-status-tab")) {
      const value = button.dataset.status;
      button.setAttribute("aria-pressed", String(value === activeStatus));
      if (!counts || !Object.prototype.hasOwnProperty.call(counts, value) || counts[value] == null) continue;
      const count = button.querySelector(`.tab-count[data-count="${value}"]`);
      if (count) count.textContent = String(counts[value]);
    }
  }

  function renderEmpty(query, counts) {
    const actions = [];
    if (query) actions.push({
      label: "Xóa từ khóa tìm kiếm", primary: true,
      onClick() { search.value = ""; search.focus({ preventScroll: true }); load(); },
    });
    if (activeStatus !== "ALL") actions.push({
      label: query && counts?.ALL > 0 ? `Xem ${counts.ALL} kết quả ở mục Tất cả` : "Xem tất cả xưởng",
      primary: !query,
      onClick() { activeStatus = "ALL"; renderTabs(); tabs.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); load(); },
    });
    if (!actions.length) actions.push({ label: "Về tổng quan quản trị", href: sitePaths.dashboard, primary: true });
    return createEmptyState({
      title: query ? "Không tìm thấy xưởng phù hợp" : "Chưa có xưởng trong mục này",
      description: query ? `Thử đổi từ khóa “${query}” hoặc chọn trạng thái khác.` : "Bạn có thể xem hồ sơ xưởng ở các mục khác hoặc quay về tổng quan.",
      actions,
    });
  }

  async function load(append = false, message = "", keepPages = false) {
    if (paused) return;
    const savedScrollY = window.scrollY;
    searchControl.cancel();
    const { signal, isCurrent } = requests.next();
    const restoreFocus = keepFocus(status);
    access.replaceChildren();
    list.querySelector("[data-error-state]")?.remove();
    renderTabs();
    if (!account.profile && signedIn()) {
      status.textContent = "Đang xác minh tài khoản…";
      try { await account.resolveProfile(); }
      catch (error) {
        if (isCurrent()) {
          status.textContent = "";
          access.replaceChildren(createErrorState({ error, onRetry: () => load(), live: "assertive" }));
        }
        return;
      }
      if (!isCurrent()) return;
    }
    const allowed = account.profile?.role === "ADMIN";
    content.hidden = !allowed;
    dashboardLink.hidden = !allowed;
    if (!allowed) {
      list.removeAttribute("aria-busy");
      list.replaceChildren();
      status.textContent = "";
      access.replaceChildren(createErrorState(account.profile ? {
        kind: "forbidden", requiredRole: "Ban quản lý", live: "assertive",
      } : { kind: "auth", title: "Đăng nhập để quản lý hồ sơ xưởng", live: "assertive" }));
      return;
    }
    const query = search.value.trim().slice(0, 100);
    append = append && displayedStatus === activeStatus && displayedQuery === query;
    search.value = search.value.slice(0, 100);
    resetStaleCounts(query);
    clearSearch.hidden = !query;
    syncUrl();
    status.textContent = "Đang tải hồ sơ…";
    more.disabled = true;
    list.setAttribute("aria-busy", "true");
    const skeleton = !append && !list.querySelector(".trade-card") && createSkeleton("card-list", { count: 4 });
    if (skeleton) list.replaceChildren(skeleton);
    try {
      const requestedStatus = activeStatus;
      const params = new URLSearchParams({ limit: 24, status: requestedStatus });
      if (query) params.set("q", query);
      const fetchPage = number => {
        params.set("page", number);
        return request("/admin/artisans?" + params, { auth: true, signal });
      };
      const sameTab = displayedStatus === requestedStatus;
      const response = append ? await fetchPage(page + 1)
        : await readListPages(fetchPage, keepPages && sameTab && displayedQuery === query ? page : 1);
      if (!isCurrent()) return;
      const details = sameTab ? captureDetails(list) : new Map();
      const previousCards = sameTab && !append
        ? new Map(Array.from(list.querySelectorAll("[data-workshop-id]"), card => [card.dataset.workshopId, card]))
        : new Map();
      countsQuery = query;
      const cards = response.data.map(item => buildWorkshopCard(item, {
        previousCard: previousCards.get(item.id),
        cardSnapshots,
        status,
        mutations,
        onReload: (...args) => {
          refreshBackofficeBadge("administration");
          return load(...args);
        },
        onSave: save,
        confirmSignal: () => confirmations.signal,
        confirmState,
      }));
      preserveScroll(() => {
        if (append) list.append(...cards);
        else {
          list.replaceChildren(...(cards.length ? cards : [renderEmpty(query, response.counts)]));
          restoreDetails(list, details);
        }
        renderTabs(response.counts);
        status.textContent = message || (cards.length ? `Đang hiển thị ${list.querySelectorAll(".trade-card").length} xưởng.` : "");
        more.textContent = "Xem thêm";
        more.hidden = !response.pagination.hasNext;
      }, savedScrollY);
      page = response.pagination.page;
      displayedStatus = requestedStatus;
      displayedQuery = query;
    } catch (error) {
      if (isCurrent()) {
        status.textContent = message;
        more.hidden = true;
        list.append(createErrorState({
          error, requiredRole: "Ban quản lý", onRetry: () => load(append, message, keepPages), live: "assertive",
        }));
      }
    } finally {
      if (skeleton) skeleton.remove();
      if (isCurrent()) {
        list.removeAttribute("aria-busy");
        more.disabled = false;
        restoreFocus();
      }
    }
  }

  async function save(trigger, work, onError, options) {
    if (mutations.pending) return;
    const restoreFocus = keepFocus(status);
    let failure;
    try { await mutations.run(trigger, work, options); }
    catch (error) { failure = error; }
    finally { restoreFocus(); }
    if (failure && account.profile?.role === "ADMIN") {
      if (!onError?.(failure)) status.textContent = failure.message;
    }
  }

  bindFormErrors(form);
  const issueSection = content.querySelector("[data-issue-artisan]");
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (mutations.pending || confirmState.pending) return;
    clearFormErrors(form);
    status.textContent = "";
    const raw = Object.fromEntries(new FormData(form));
    const body = {
      email: normalizeIdentifier(raw.email),
      ...(raw.username?.trim() ? { username: normalizeIdentifier(raw.username) } : {}),
      password: raw.password,
      fullName: raw.fullName.trim(),
      workshopName: raw.workshopName.trim(),
      address: raw.address.trim(),
      latitude: Number(raw.latitude),
      longitude: Number(raw.longitude),
    };
    const passwordError = validatePasswordBytes(body.password);
    const fields = [
      { name: "password", message: passwordError },
      { name: "username", message: body.username && !usernamePattern.test(body.username) ? usernameError : "" },
      { name: "fullName", message: body.fullName ? "" : "Vui lòng điền mục này." },
      { name: "workshopName", message: body.workshopName ? "" : "Vui lòng điền mục này." },
      { name: "address", message: body.address ? "" : "Vui lòng điền mục này." },
      { name: "latitude", message: validVietnamLatitude(body.latitude) ? "" : vietnamLatitudeError },
      { name: "longitude", message: validVietnamLongitude(body.longitude) ? "" : vietnamLongitudeError },
    ];
    if (showFormErrors(form, fields)) return;
    const trigger = event.submitter ?? form.querySelector('button[type="submit"]');
    save(trigger, async () => {
      await request("/admin/artisans", { method: "POST", auth: true, body });
      refreshBackofficeBadge("administration");
      form.reset();
      if (issueSection) issueSection.open = false;
      activeStatus = "PENDING";
      search.value = "";
      await load(false, "Đã cấp tài khoản. Hồ sơ đang chờ duyệt.");
    }, error => showFormErrors(form, error.fields), { inert: form, pendingLabel: "Đang cấp tài khoản…" });
  });
  clearSearch.addEventListener("click", () => {
    if (mutations.pending || confirmState.pending) return;
    search.value = "";
    search.focus({ preventScroll: true });
    load();
  });
  const searchControl = bindDebouncedSearch(search, {
    shouldIgnore: () => mutations.pending || paused,
    onImmediate() {
      requests.abort();
      list.removeAttribute("aria-busy");
      const query = search.value.trim().slice(0, 100);
      resetStaleCounts(query);
      clearSearch.hidden = !query;
      list.querySelector("[data-skeleton]")?.remove();
      if (status.textContent === "Đang tải hồ sơ…") status.textContent = "";
      more.disabled = false;
    },
    onSearch: () => load(),
  });
  bindPageLifecycle(persisted => {
    paused = true;
    if (persisted) searchControl.cancel();
    else searchControl.dispose();
    requests.abort();
    list.removeAttribute("aria-busy");
    more.disabled = false;
  }, () => { paused = false; load(); });
  more.addEventListener("click", () => { if (!mutations.pending && !confirmState.pending) load(true); });
  account.onChange(() => {
    confirmations.abort();
    confirmations = new AbortController();
    load();
  });
  load();
}
