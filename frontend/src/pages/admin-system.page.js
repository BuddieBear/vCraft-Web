import { request, signedIn } from "../api/http.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { createTableScrollRegion } from "../components/charts.js";
import { confirmAction } from "../components/confirm-modal.js";
import { bindFormErrors, clearFormErrors, showFormErrors } from "../components/form-errors.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { formatPrice, icon, keepFocus } from "../components/ui.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { labelFor, pricingModeLabels, roleLabel, saleUnitLabel } from "../data/display-labels.js";
import { formatDateTimeVN, formatNumberVN, slugifyVietnamese } from "../data/formatters.js";
import { weaveTypeLabel } from "../data/weave-types.js";

const DEFAULT_LIMIT = 20;

export const ADMIN_SYSTEM_TABS = Object.freeze([
  Object.freeze({ id: "audit-logs", label: "Nhật ký hệ thống" }),
  Object.freeze({ id: "buyers", label: "Người mua" }),
  Object.freeze({ id: "products", label: "Sản phẩm" }),
  Object.freeze({ id: "categories", label: "Danh mục" }),
]);

export const AUDIT_ACTION_LABELS = Object.freeze({
  ARTISAN_CREATED: "Cấp tài khoản xưởng",
  ARTISAN_APPROVED: "Duyệt hồ sơ xưởng",
  ARTISAN_REJECTED: "Từ chối hồ sơ xưởng",
  ARTISAN_IDENTITY_APPROVED: "Duyệt đổi định danh xưởng",
  ARTISAN_IDENTITY_REJECTED: "Từ chối đổi định danh xưởng",
  ARTISAN_SUSPENDED: "Đình chỉ xưởng",
  ARTISAN_REOPENED: "Mở lại xưởng",
  BUYER_LOCKED: "Khóa tài khoản người mua",
  BUYER_UNLOCKED: "Mở khóa tài khoản người mua",
  PRODUCT_HIDDEN: "Xưởng ẩn sản phẩm",
  PRODUCT_HIDDEN_BY_ADMIN: "Ban quản lý ẩn sản phẩm",
  PRODUCT_PUBLISHED_BY_ADMIN: "Ban quản lý hiện lại sản phẩm",
  CATEGORY_CREATED: "Tạo danh mục",
  CATEGORY_UPDATED: "Cập nhật danh mục",
  CATEGORY_DELETED: "Xóa danh mục",
  BATCH_HIDDEN_BY_ADMIN: "Ban quản lý ẩn lô sản xuất",
  BATCH_UNHIDDEN_BY_ADMIN: "Ban quản lý hiện lại lô sản xuất",
});

export const AUDIT_TARGET_LABELS = Object.freeze({
  users: "Tài khoản người dùng",
  artisan_profiles: "Hồ sơ xưởng",
  products: "Sản phẩm",
  product_batches: "Lô sản xuất",
  categories: "Danh mục",
  community_news: "Tin cộng đồng",
  quotation_requests: "Yêu cầu đặt sỉ",
});

export function auditActionLabel(action) {
  return labelFor(AUDIT_ACTION_LABELS, action, "Thao tác hệ thống khác");
}

export function auditTargetLabel(targetTable) {
  return labelFor(AUDIT_TARGET_LABELS, targetTable, "Dữ liệu hệ thống");
}

export function formatAuditSummary(entry) {
  const meta = entry?.metadata;
  if (!meta || typeof meta !== "object") return "Không có chi tiết bổ sung";
  const parts = [];
  if (meta.reason) parts.push(`Lý do: ${meta.reason}`);
  if (meta.oldValues?.isActive !== undefined && meta.newValues?.isActive !== undefined) {
    const before = meta.oldValues.isActive ? "Đang hoạt động" : "Đã khóa";
    const after = meta.newValues.isActive ? "Đang hoạt động" : "Đã khóa";
    parts.push(`${before} → ${after}`);
  }
  if (meta.oldValues?.isPublished !== undefined && meta.newValues?.isPublished !== undefined) {
    const before = meta.oldValues.isPublished ? "Đang hiển thị" : "Đã ẩn";
    const after = meta.newValues.isPublished ? "Đang hiển thị" : "Đã ẩn";
    parts.push(`${before} → ${after}`);
  } else if (meta.isPublished === false) {
    parts.push("Chuyển sang trạng thái đã ẩn");
  }
  if (meta.newValues?.name && meta.newValues?.slug) {
    parts.push(`${meta.newValues.name} (${meta.newValues.slug})`);
  } else if (meta.oldValues?.name && meta.oldValues?.slug) {
    parts.push(`${meta.oldValues.name} (${meta.oldValues.slug})`);
  }
  return parts.length ? parts.join(" · ") : "Đã ghi nhận thay đổi";
}

export function buildAdminSystemQuery(tab, state) {
  const params = new URLSearchParams({
    page: String(state.page || 1),
    limit: String(state.limit || DEFAULT_LIMIT),
  });
  if (tab === "audit-logs") {
    if (state.action) params.set("action", state.action);
    if (state.targetTable) params.set("targetTable", state.targetTable);
    if (state.userId) params.set("userId", state.userId);
    return `/admin/audit-logs?${params}`;
  }
  if (tab === "buyers") {
    if (state.q) params.set("q", state.q);
    if (state.status && state.status !== "ALL") params.set("status", state.status);
    return `/admin/buyers?${params}`;
  }
  if (tab === "products") {
    if (state.q) params.set("q", state.q);
    if (state.status && state.status !== "ALL") params.set("status", state.status);
    return `/admin/products?${params}`;
  }
  return `/admin/categories?${params}`;
}

function resolveInitialTab() {
  try {
    const param = new URLSearchParams(globalThis.location?.search || "").get("tab");
    if (ADMIN_SYSTEM_TABS.some(tab => tab.id === param)) return param;
  } catch { /* Ignore invalid location in non-browser tests. */ }
  return ADMIN_SYSTEM_TABS[0].id;
}

function createElement(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function createBadge(text, active) {
  const badge = createElement("span", "dashboard-scope-badge " + (active ? "is-live" : "is-period"), text);
  return badge;
}

function createPaginationBar(pagination, onPageChange, disabled = false) {
  const nav = createElement("nav", "pagination");
  nav.setAttribute("aria-label", "Phân trang danh sách");
  const prevBtn = createElement("button", "button button-outline");
  prevBtn.type = "button";
  prevBtn.disabled = disabled || !pagination.hasPrev;
  prevBtn.setAttribute("aria-label", "Trang trước");
  prevBtn.innerHTML = icon("left");
  prevBtn.append("Trước");
  prevBtn.addEventListener("click", () => {
    if (pagination.hasPrev) onPageChange(pagination.page - 1);
  });

  const totalPages = Math.max(1, pagination.totalPages || 0);
  const summary = createElement(
    "span",
    "",
    `Trang ${formatNumberVN(pagination.page)} / ${formatNumberVN(totalPages)} · ${formatNumberVN(pagination.total || 0)} mục`,
  );

  const nextBtn = createElement("button", "button button-outline");
  nextBtn.type = "button";
  nextBtn.disabled = disabled || !pagination.hasNext;
  nextBtn.setAttribute("aria-label", "Trang sau");
  nextBtn.append("Sau");
  nextBtn.insertAdjacentHTML("beforeend", icon("right"));
  nextBtn.addEventListener("click", () => {
    if (pagination.hasNext) onPageChange(pagination.page + 1);
  });

  nav.append(prevBtn, summary, nextBtn);
  return nav;
}

function createTable(headers, captionLabel) {
  const wrap = createTableScrollRegion(captionLabel);
  const table = createElement("table", "dashboard-table");
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const label of headers) {
    const th = createElement("th", "", label);
    th.scope = "col";
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = document.createElement("tbody");
  table.append(thead, tbody);
  wrap.append(table);
  return { wrap, tbody };
}

function createSelectField(labelText, name, entries, selectedValue) {
  const label = createElement("label", "retail-filter", labelText);
  const select = document.createElement("select");
  select.name = name;
  for (const [value, text] of entries) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    if (value === selectedValue) option.selected = true;
    select.append(option);
  }
  label.append(select);
  return { label, select };
}

function createTextField(labelText, name, placeholder, value = "") {
  const label = createElement("label", "retail-filter", labelText);
  const input = document.createElement("input");
  input.type = "text";
  input.name = name;
  input.placeholder = placeholder;
  input.value = value;
  label.append(input);
  return { label, input };
}

export function mountAdminSystem(section, account, notify = () => {}) {
  section.classList.add("phase4-dashboard-page");
  section.innerHTML = `
    <div class="section-heading">
      <div>
        <p class="eyebrow"><span></span> Ban quản lý làng nghề</p>
        <h1 id="admin-system-title" class="page-title">Quản trị hệ thống</h1>
      </div>
    </div>
    <p role="status" data-system-status></p>
    <div data-system-access></div>
    <div class="dashboard-content" data-system-workspace hidden>
      <div class="catalog-switch" role="tablist" aria-label="Các mục quản trị hệ thống" data-system-tabs></div>
      <div class="trade-card dashboard-panel" data-system-panel role="tabpanel">
        <div data-panel-toolbar></div>
        <div data-panel-editor></div>
        <p role="status" class="workspace-note" data-panel-feedback hidden></p>
        <div data-panel-body></div>
        <div data-panel-pagination></div>
      </div>
    </div>`;

  const statusEl = section.querySelector("[data-system-status]");
  const accessEl = section.querySelector("[data-system-access]");
  const workspaceEl = section.querySelector("[data-system-workspace]");
  const tabListEl = section.querySelector("[data-system-tabs]");
  const panelEl = section.querySelector("[data-system-panel]");
  const toolbarEl = section.querySelector("[data-panel-toolbar]");
  const editorEl = section.querySelector("[data-panel-editor]");
  const feedbackEl = section.querySelector("[data-panel-feedback]");
  const bodyEl = section.querySelector("[data-panel-body]");
  const paginationEl = section.querySelector("[data-panel-pagination]");

  const requests = createLatestRequest();
  const mutationGuard = createSubmitGuard();
  let searchBinding;
  let paused = false;
  let lastRole;
  let activeTab = resolveInitialTab();
  let editingCategory = null;
  let slugEditedManually = false;

  const stateByTab = {
    "audit-logs": { page: 1, limit: DEFAULT_LIMIT, action: "", targetTable: "", userId: "" },
    buyers: { page: 1, limit: DEFAULT_LIMIT, q: "", status: "ALL", reason: "" },
    products: { page: 1, limit: DEFAULT_LIMIT, q: "", status: "ALL", reason: "" },
    categories: { page: 1, limit: DEFAULT_LIMIT },
  };

  function showFeedback(message = "", isError = false) {
    feedbackEl.textContent = message;
    feedbackEl.hidden = !message;
    feedbackEl.classList.toggle("is-error", Boolean(message && isError));
  }

  function renderTabs() {
    tabListEl.replaceChildren();
    for (const tab of ADMIN_SYSTEM_TABS) {
      const btn = createElement("button", "button button-outline", tab.label);
      btn.type = "button";
      btn.id = `tab-${tab.id}`;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-controls", "admin-system-tabpanel");
      const isSelected = tab.id === activeTab;
      btn.setAttribute("aria-selected", String(isSelected));
      if (isSelected) btn.setAttribute("aria-current", "page");
      btn.addEventListener("click", () => {
        if (activeTab === tab.id || mutationGuard.pending) return;
        activeTab = tab.id;
        editingCategory = null;
        slugEditedManually = false;
        showFeedback("");
        renderTabs();
        renderToolbar();
        loadActiveTab();
      });
      tabListEl.append(btn);
    }
    panelEl.id = "admin-system-tabpanel";
    panelEl.setAttribute("aria-labelledby", `tab-${activeTab}`);
  }

  function disposeSearch() {
    searchBinding?.dispose();
    searchBinding = undefined;
  }

  function renderAuditToolbar() {
    const state = stateByTab["audit-logs"];
    const form = createElement("form", "trade-toolbar");
    const actionField = createSelectField(
      "Hành động",
      "action",
      [["", "Tất cả hành động"], ...Object.entries(AUDIT_ACTION_LABELS)],
      state.action,
    );
    const tableField = createSelectField(
      "Nhóm dữ liệu",
      "targetTable",
      [["", "Tất cả nhóm dữ liệu"], ...Object.entries(AUDIT_TARGET_LABELS)],
      state.targetTable,
    );
    const userField = createTextField("Mã người dùng (nếu lọc)", "userId", "Dán mã định danh tài khoản", state.userId);
    const applyBtn = createElement("button", "button button-primary", "Áp dụng bộ lọc");
    applyBtn.type = "submit";
    const resetBtn = createElement("button", "button button-outline", "Xóa lọc");
    resetBtn.type = "button";
    resetBtn.addEventListener("click", () => {
      state.action = "";
      state.targetTable = "";
      state.userId = "";
      state.page = 1;
      renderToolbar();
      loadActiveTab("Đã xóa bộ lọc nhật ký.");
    });
    const refreshBtn = createElement("button", "button button-outline", "Tải lại");
    refreshBtn.type = "button";
    refreshBtn.addEventListener("click", () => loadActiveTab("Đã làm mới nhật ký hệ thống."));
    form.addEventListener("submit", event => {
      event.preventDefault();
      state.action = actionField.select.value;
      state.targetTable = tableField.select.value;
      state.userId = userField.input.value.trim();
      state.page = 1;
      loadActiveTab();
    });
    form.append(actionField.label, tableField.label, userField.label, applyBtn, resetBtn, refreshBtn);
    toolbarEl.replaceChildren(form);
    editorEl.replaceChildren();
  }

  function renderBuyersToolbar() {
    const state = stateByTab.buyers;
    const wrap = createElement("div", "trade-toolbar");
    const searchField = createTextField("Tìm người mua", "q", "Tên, email, điện thoại…", state.q);
    searchField.input.type = "search";
    const statusField = createSelectField(
      "Trạng thái tài khoản",
      "status",
      [["ALL", "Tất cả"], ["ACTIVE", "Đang hoạt động"], ["LOCKED", "Đã khóa"]],
      state.status,
    );
    const reasonField = createTextField("Lý do khóa / mở khóa (tùy chọn)", "reason", "Ghi vào nhật ký hệ thống", state.reason);
    const refreshBtn = createElement("button", "button button-outline", "Tải lại");
    refreshBtn.type = "button";

    statusField.select.addEventListener("change", () => {
      state.status = statusField.select.value;
      state.page = 1;
      loadActiveTab();
    });
    reasonField.input.addEventListener("input", () => {
      state.reason = reasonField.input.value;
    });
    refreshBtn.addEventListener("click", () => loadActiveTab("Đã cập nhật danh sách người mua."));
    searchBinding = bindDebouncedSearch(searchField.input, {
      onSearch() {
        state.q = searchField.input.value.trim();
        state.page = 1;
        loadActiveTab();
      },
    });
    wrap.append(searchField.label, statusField.label, reasonField.label, refreshBtn);
    toolbarEl.replaceChildren(wrap);
    editorEl.replaceChildren();
  }

  function renderProductsToolbar() {
    const state = stateByTab.products;
    const wrap = createElement("div", "trade-toolbar");
    const searchField = createTextField("Tìm sản phẩm", "q", "Tên sản phẩm, xưởng dệt, danh mục…", state.q);
    searchField.input.type = "search";
    const statusField = createSelectField(
      "Trạng thái hiển thị",
      "status",
      [["ALL", "Tất cả"], ["PUBLISHED", "Đang hiển thị"], ["HIDDEN", "Đã ẩn"]],
      state.status,
    );
    const reasonField = createTextField("Lý do ẩn / hiện lại (gửi chủ xưởng)", "reason", "Ví dụ: cần bổ sung ảnh thật", state.reason);
    const refreshBtn = createElement("button", "button button-outline", "Tải lại");
    refreshBtn.type = "button";

    statusField.select.addEventListener("change", () => {
      state.status = statusField.select.value;
      state.page = 1;
      loadActiveTab();
    });
    reasonField.input.addEventListener("input", () => {
      state.reason = reasonField.input.value;
    });
    refreshBtn.addEventListener("click", () => loadActiveTab("Đã cập nhật danh sách sản phẩm."));
    searchBinding = bindDebouncedSearch(searchField.input, {
      onSearch() {
        state.q = searchField.input.value.trim();
        state.page = 1;
        loadActiveTab();
      },
    });
    wrap.append(searchField.label, statusField.label, reasonField.label, refreshBtn);
    toolbarEl.replaceChildren(wrap);
    editorEl.replaceChildren();
  }

  function renderCategoryEditor() {
    const isEdit = Boolean(editingCategory);
    const form = createElement("form", "account-form trade-card");
    form.noValidate = true;
    const heading = createElement("h2", "", isEdit ? `Chỉnh sửa danh mục: ${editingCategory.name}` : "Thêm danh mục mới");
    const nameLabel = createElement("label", "", "Tên danh mục");
    const nameInput = document.createElement("input");
    nameInput.name = "name";
    nameInput.required = true;
    nameInput.maxLength = 100;
    nameInput.placeholder = "Ví dụ: Lụa vân truyền thống";
    nameInput.value = editingCategory?.name ?? "";
    nameLabel.append(nameInput);

    const slugLabel = createElement("label", "", "Mã đường dẫn");
    const slugInput = document.createElement("input");
    slugInput.name = "slug";
    slugInput.required = true;
    slugInput.maxLength = 120;
    slugInput.placeholder = "vi-du: lua-van-truyen-thong";
    slugInput.value = editingCategory?.slug ?? "";
    slugLabel.append(slugInput);

    const descLabel = createElement("label", "", "Mô tả ngắn");
    const descInput = document.createElement("textarea");
    descInput.name = "description";
    descInput.rows = 2;
    descInput.maxLength = 2000;
    descInput.placeholder = "Mô tả ngắn về nhóm sản phẩm lụa";
    descInput.value = editingCategory?.description ?? "";
    descLabel.append(descInput);

    const thumbLabel = createElement("label", "", "Ảnh đại diện (tùy chọn)");
    const thumbInput = document.createElement("input");
    thumbInput.name = "thumbnailUrl";
    thumbInput.maxLength = 500;
    thumbInput.placeholder = "Đường dẫn ảnh /public/... hoặc https://...";
    thumbInput.value = editingCategory?.thumbnailUrl ?? "";
    thumbLabel.append(thumbInput);

    nameInput.addEventListener("input", () => {
      if (!isEdit && !slugEditedManually) slugInput.value = slugifyVietnamese(nameInput.value);
    });
    slugInput.addEventListener("input", () => {
      slugEditedManually = slugInput.value.trim().length > 0;
    });

    const actions = createElement("div", "trade-toolbar");
    const submitBtn = createElement("button", "button button-primary", isEdit ? "Lưu cập nhật" : "Thêm danh mục");
    submitBtn.type = "submit";
    actions.append(submitBtn);

    if (isEdit) {
      const cancelBtn = createElement("button", "button button-outline", "Hủy chỉnh sửa");
      cancelBtn.type = "button";
      cancelBtn.addEventListener("click", () => {
        editingCategory = null;
        slugEditedManually = false;
        renderCategoryEditor();
      });
      actions.append(cancelBtn);
    }

    form.append(heading, nameLabel, slugLabel, descLabel, thumbLabel, actions);
    bindFormErrors(form);

    form.addEventListener("submit", event => {
      event.preventDefault();
      clearFormErrors(form);
      const name = nameInput.value.trim();
      const slug = slugInput.value.trim().toLowerCase();
      const description = descInput.value.trim();
      const thumbnailUrl = thumbInput.value.trim();

      const clientErrors = [];
      if (!name) clientErrors.push({ name: "name", message: "Vui lòng nhập tên danh mục." });
      if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        clientErrors.push({ name: "slug", message: "Mã đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch nối." });
      }
      if (clientErrors.length) {
        showFormErrors(form, clientErrors);
        return;
      }

      const payload = {
        name,
        slug,
        description: description || null,
        thumbnailUrl: thumbnailUrl || null,
      };
      mutationGuard.run(
        submitBtn,
        async () => {
          try {
            if (isEdit) {
              await request(`/admin/categories/${encodeURIComponent(editingCategory.id)}`, {
                method: "PATCH",
                auth: true,
                body: payload,
              });
              notify(`Đã cập nhật danh mục "${name}".`, "success");
              showFeedback(`Đã cập nhật danh mục "${name}".`);
            } else {
              await request("/admin/categories", {
                method: "POST",
                auth: true,
                body: payload,
              });
              notify(`Đã tạo danh mục "${name}".`, "success");
              showFeedback(`Đã tạo danh mục "${name}".`);
            }
            editingCategory = null;
            slugEditedManually = false;
            stateByTab.categories.page = 1;
            renderCategoryEditor();
            await loadActiveTab();
          } catch (error) {
            if (error.fields?.length) showFormErrors(form, error.fields);
            showFeedback(error.message || "Không thể lưu danh mục.", true);
            notify(error.message || "Không thể lưu danh mục.", "error");
          }
        },
        { pendingLabel: isEdit ? "Đang lưu…" : "Đang tạo…" },
      );
    });

    editorEl.replaceChildren(form);
  }

  function renderCategoriesToolbar() {
    const wrap = createElement("div", "trade-toolbar");
    const note = createElement("p", "workspace-note", "Danh mục chỉ xóa được khi không còn sản phẩm nào thuộc danh mục đó.");
    const refreshBtn = createElement("button", "button button-outline", "Tải lại");
    refreshBtn.type = "button";
    refreshBtn.addEventListener("click", () => loadActiveTab("Đã cập nhật danh sách danh mục."));
    wrap.append(note, refreshBtn);
    toolbarEl.replaceChildren(wrap);
    renderCategoryEditor();
  }

  function renderToolbar() {
    disposeSearch();
    if (activeTab === "audit-logs") renderAuditToolbar();
    else if (activeTab === "buyers") renderBuyersToolbar();
    else if (activeTab === "products") renderProductsToolbar();
    else renderCategoriesToolbar();
  }

  function renderAuditLogsBody(items) {
    if (!items.length) {
      return createEmptyState({
        title: "Chưa có bản ghi nhật ký phù hợp",
        description: "Thử thay đổi bộ lọc hành động hoặc nhóm dữ liệu.",
      });
    }
    const { wrap, tbody } = createTable(
      ["Thời gian", "Người thực hiện", "Hành động", "Nhóm dữ liệu", "Chi tiết"],
      "Bảng nhật ký hệ thống, có thể cuộn ngang",
    );
    for (const entry of items) {
      const tr = document.createElement("tr");
      const actorText = entry.user
        ? `${entry.user.fullName} (${roleLabel(entry.user.role)})`
        : "Hệ thống";
      const cells = [
        formatDateTimeVN(entry.createdAt) || "—",
        actorText,
        auditActionLabel(entry.action),
        auditTargetLabel(entry.targetTable),
        formatAuditSummary(entry),
      ];
      for (let i = 0; i < cells.length; i++) {
        const cell = createElement(i === 0 ? "th" : "td", "", cells[i]);
        if (i === 0) cell.scope = "row";
        tr.append(cell);
      }
      tbody.append(tr);
    }
    return wrap;
  }

  function renderBuyersBody(items) {
    if (!items.length) {
      return createEmptyState({
        title: "Không tìm thấy tài khoản người mua",
        description: "Thử xóa từ khóa tìm kiếm hoặc chọn trạng thái tất cả.",
      });
    }
    const { wrap, tbody } = createTable(
      ["Người mua", "Đơn bán lẻ", "Trạng thái", "Ngày tạo", "Thao tác"],
      "Bảng quản lý tài khoản người mua, có thể cuộn ngang",
    );
    for (const buyer of items) {
      const tr = document.createElement("tr");
      const nameCell = createElement("th");
      nameCell.scope = "row";
      nameCell.append(
        createElement("strong", "", buyer.fullName),
        createElement("div", "", buyer.username ? `${buyer.email} · @${buyer.username}` : buyer.email),
      );
      const countCell = createElement("td", "", `${formatNumberVN(buyer.retailOrderCount ?? buyer._count?.retailOrders ?? 0)} đơn`);
      const statusCell = createElement("td");
      statusCell.append(createBadge(buyer.isActive ? "Đang hoạt động" : "Đã khóa", buyer.isActive));
      const dateCell = createElement("td", "", formatDateTimeVN(buyer.createdAt) || "—");
      const actionCell = createElement("td");
      const nextActive = !buyer.isActive;
      const btn = createElement(
        "button",
        "button " + (nextActive ? "button-outline" : "button-danger-outline"),
        nextActive ? "Mở khóa" : "Khóa tài khoản",
      );
      btn.type = "button";
      btn.addEventListener("click", async () => {
        const reason = stateByTab.buyers.reason.trim();
        const confirmed = await confirmAction({
          title: nextActive ? "Mở khóa tài khoản người mua?" : "Khóa tài khoản người mua?",
          message: nextActive
            ? `Cho phép ${buyer.fullName} (${buyer.email}) đăng nhập và mua hàng trở lại.${reason ? ` Lý do: ${reason}` : ""}`
            : `Tài khoản ${buyer.fullName} (${buyer.email}) sẽ bị khóa ngay, toàn bộ phiên đăng nhập hiện tại bị thu hồi.${reason ? ` Lý do: ${reason}` : ""}`,
          confirmLabel: nextActive ? "Mở khóa" : "Khóa tài khoản",
          tone: nextActive ? "primary" : "danger",
          trigger: btn,
        });
        if (!confirmed) return;
        mutationGuard.run(
          btn,
          async () => {
            try {
              await request(`/admin/buyers/${encodeURIComponent(buyer.id)}/status`, {
                method: "PATCH",
                auth: true,
                body: { isActive: nextActive, ...(reason ? { reason } : {}) },
              });
              const msg = nextActive
                ? `Đã mở khóa tài khoản ${buyer.fullName}.`
                : `Đã khóa tài khoản ${buyer.fullName} và thu hồi mọi phiên đăng nhập.`;
              showFeedback(msg);
              notify(msg, "success");
              await loadActiveTab();
            } catch (error) {
              showFeedback(error.message || "Không thể cập nhật trạng thái tài khoản.", true);
              notify(error.message || "Không thể cập nhật trạng thái tài khoản.", "error");
            }
          },
          { pendingLabel: nextActive ? "Đang mở…" : "Đang khóa…" },
        );
      });
      actionCell.append(btn);
      tr.append(nameCell, countCell, statusCell, dateCell, actionCell);
      tbody.append(tr);
    }
    return wrap;
  }

  function renderProductsBody(items) {
    if (!items.length) {
      return createEmptyState({
        title: "Không tìm thấy sản phẩm",
        description: "Thử thay đổi từ khóa hoặc bộ lọc trạng thái hiển thị.",
      });
    }
    const { wrap, tbody } = createTable(
      ["Sản phẩm", "Xưởng dệt", "Danh mục", "Giá & tồn kho", "Trạng thái", "Thao tác"],
      "Bảng kiểm soát hiển thị sản phẩm, có thể cuộn ngang",
    );
    for (const product of items) {
      const tr = document.createElement("tr");
      const nameCell = createElement("th");
      nameCell.scope = "row";
      nameCell.append(
        createElement("strong", "", product.name),
        createElement("div", "", `${weaveTypeLabel(product.weaveType)} · ${product.slug}`),
      );
      const workshopCell = createElement("td", "", product.artisan?.workshopName || "Chưa rõ xưởng");
      const categoryCell = createElement("td", "", product.category?.name || "Chưa phân loại");
      const priceText = product.pricingMode === "CONTACT"
        ? labelFor(pricingModeLabels, "CONTACT")
        : formatPrice(product.price, saleUnitLabel(product.saleUnit));
      const priceCell = createElement("td", "", `${priceText} · Còn ${formatNumberVN(product.stockQuantity)}`);
      const statusCell = createElement("td");
      statusCell.append(createBadge(product.isPublished ? "Đang hiển thị" : "Đã ẩn", product.isPublished));
      const actionCell = createElement("td");
      const nextPublished = !product.isPublished;
      const btn = createElement(
        "button",
        "button " + (nextPublished ? "button-outline" : "button-warning-outline"),
        nextPublished ? "Hiện lại" : "Ẩn sản phẩm",
      );
      btn.type = "button";
      btn.addEventListener("click", async () => {
        const reason = stateByTab.products.reason.trim();
        const confirmed = await confirmAction({
          title: nextPublished ? "Cho hiển thị lại sản phẩm?" : "Tạm ẩn sản phẩm khỏi cửa hàng?",
          message: nextPublished
            ? `Sản phẩm "${product.name}" sẽ hiển thị trở lại và thông báo được gửi tới xưởng ${product.artisan?.workshopName || ""}.${reason ? ` Lý do: ${reason}` : ""}`
            : `Sản phẩm "${product.name}" sẽ bị tạm ẩn khỏi cửa hàng và thông báo được gửi tới xưởng ${product.artisan?.workshopName || ""}.${reason ? ` Lý do: ${reason}` : ""}`,
          confirmLabel: nextPublished ? "Hiện lại" : "Ẩn sản phẩm",
          tone: nextPublished ? "primary" : "warning",
          trigger: btn,
        });
        if (!confirmed) return;
        mutationGuard.run(
          btn,
          async () => {
            try {
              await request(`/admin/products/${encodeURIComponent(product.id)}/visibility`, {
                method: "PATCH",
                auth: true,
                body: { isPublished: nextPublished, ...(reason ? { reason } : {}) },
              });
              const msg = nextPublished
                ? `Đã hiển thị lại sản phẩm "${product.name}".`
                : `Đã tạm ẩn sản phẩm "${product.name}" và báo cho chủ xưởng.`;
              showFeedback(msg);
              notify(msg, "success");
              await loadActiveTab();
            } catch (error) {
              showFeedback(error.message || "Không thể cập nhật trạng thái sản phẩm.", true);
              notify(error.message || "Không thể cập nhật trạng thái sản phẩm.", "error");
            }
          },
          { pendingLabel: nextPublished ? "Đang hiện…" : "Đang ẩn…" },
        );
      });
      actionCell.append(btn);
      tr.append(nameCell, workshopCell, categoryCell, priceCell, statusCell, actionCell);
      tbody.append(tr);
    }
    return wrap;
  }

  function renderCategoriesBody(items) {
    if (!items.length) {
      return createEmptyState({
        title: "Chưa có danh mục nào",
        description: "Sử dụng biểu mẫu phía trên để tạo danh mục đầu tiên.",
      });
    }
    const { wrap, tbody } = createTable(
      ["Tên danh mục", "Mã đường dẫn", "Mô tả", "Sản phẩm", "Thao tác"],
      "Bảng quản lý danh mục sản phẩm, có thể cuộn ngang",
    );
    for (const category of items) {
      const productCount = category.productCount ?? category._count?.products ?? 0;
      const tr = document.createElement("tr");
      const nameCell = createElement("th", "", category.name);
      nameCell.scope = "row";
      const slugCell = createElement("td", "", category.slug);
      const descCell = createElement("td", "", category.description || "—");
      const countCell = createElement("td", "", `${formatNumberVN(productCount)} sản phẩm`);
      const actionCell = createElement("td");
      const actions = createElement("div", "trade-toolbar");

      const editBtn = createElement("button", "button button-outline", "Sửa");
      editBtn.type = "button";
      editBtn.addEventListener("click", () => {
        editingCategory = category;
        slugEditedManually = true;
        renderCategoryEditor();
        editorEl.querySelector("input[name='name']")?.focus();
      });

      const deleteBtn = createElement("button", "button button-danger-outline", "Xóa");
      deleteBtn.type = "button";
      deleteBtn.disabled = productCount > 0;
      if (productCount > 0) {
        deleteBtn.title = `Không thể xóa vì còn ${productCount} sản phẩm thuộc danh mục này.`;
      }
      deleteBtn.addEventListener("click", async () => {
        const confirmed = await confirmAction({
          title: "Xóa danh mục sản phẩm?",
          message: `Bạn có chắc muốn xóa vĩnh viễn danh mục "${category.name}" (${category.slug})?`,
          confirmLabel: "Xóa danh mục",
          tone: "danger",
          trigger: deleteBtn,
        });
        if (!confirmed) return;
        mutationGuard.run(
          deleteBtn,
          async () => {
            try {
              await request(`/admin/categories/${encodeURIComponent(category.id)}`, {
                method: "DELETE",
                auth: true,
              });
              const msg = `Đã xóa danh mục "${category.name}".`;
              showFeedback(msg);
              notify(msg, "success");
              if (editingCategory?.id === category.id) {
                editingCategory = null;
                slugEditedManually = false;
                renderCategoryEditor();
              }
              await loadActiveTab();
            } catch (error) {
              showFeedback(error.message || "Không thể xóa danh mục.", true);
              notify(error.message || "Không thể xóa danh mục.", "error");
            }
          },
          { pendingLabel: "Đang xóa…" },
        );
      });

      actions.append(editBtn, deleteBtn);
      actionCell.append(actions);
      tr.append(nameCell, slugCell, descCell, countCell, actionCell);
      tbody.append(tr);
    }
    return wrap;
  }

  async function loadActiveTab(message = "") {
    if (paused) return;
    const allowed = account.profile?.role === "ADMIN";
    workspaceEl.hidden = !allowed;
    accessEl.replaceChildren();
    if (!allowed) {
      requests.abort();
      bodyEl.replaceChildren();
      paginationEl.replaceChildren();
      statusEl.textContent = "";
      accessEl.replaceChildren(createErrorState(account.profile ? {
        kind: "forbidden",
        requiredRole: "Ban quản lý",
        live: "assertive",
      } : {
        kind: "auth",
        title: "Đăng nhập để mở Quản trị hệ thống",
        live: "assertive",
      }));
      return;
    }

    const currentTab = activeTab;
    const state = stateByTab[currentTab];
    const { signal, isCurrent } = requests.next();
    const restoreFocus = keepFocus(statusEl);
    statusEl.textContent = "Đang tải dữ liệu…";
    bodyEl.setAttribute("aria-busy", "true");
    if (!bodyEl.childElementCount) bodyEl.replaceChildren(createSkeleton("card-list", { count: 4 }));
    try {
      const response = await request(buildAdminSystemQuery(currentTab, state), { auth: true, signal });
      if (!isCurrent() || !section.isConnected || currentTab !== activeTab) return;
      const items = Array.isArray(response?.data) ? response.data : [];
      const pagination = response?.pagination ?? {
        page: state.page,
        limit: state.limit,
        total: items.length,
        totalPages: items.length ? 1 : 0,
        hasNext: false,
        hasPrev: false,
      };
      const rendered = currentTab === "audit-logs"
        ? renderAuditLogsBody(items)
        : currentTab === "buyers"
          ? renderBuyersBody(items)
          : currentTab === "products"
            ? renderProductsBody(items)
            : renderCategoriesBody(items);
      bodyEl.replaceChildren(rendered);
      paginationEl.replaceChildren(createPaginationBar(pagination, nextPage => {
        state.page = nextPage;
        loadActiveTab();
      }));
      statusEl.textContent = message;
    } catch (error) {
      if (isCurrent()) {
        bodyEl.replaceChildren(createErrorState({
          error,
          requiredRole: "Ban quản lý",
          onRetry: () => loadActiveTab(),
          live: "assertive",
        }));
        paginationEl.replaceChildren();
        statusEl.textContent = "";
      }
    } finally {
      if (isCurrent()) {
        bodyEl.removeAttribute("aria-busy");
        restoreFocus();
      }
    }
  }

  function syncRole() {
    const role = account.profile?.role ?? null;
    if (!role && signedIn()) return;
    if (role === lastRole) return;
    lastRole = role;
    if (role === "ADMIN") {
      renderTabs();
      renderToolbar();
    }
    loadActiveTab();
  }

  async function resolveAccess() {
    if (signedIn() && !account.profile) {
      accessEl.replaceChildren();
      statusEl.textContent = "Đang xác minh tài khoản…";
    }
    try {
      await account.resolveProfile();
      syncRole();
    } catch (error) {
      if (paused) return;
      if (!account.profile && signedIn()) {
        statusEl.textContent = "";
        accessEl.replaceChildren(createErrorState({ error, onRetry: resolveAccess, live: "assertive" }));
      } else {
        syncRole();
      }
    }
  }

  account.onChange(syncRole);
  bindPageLifecycle(
    () => {
      paused = true;
      requests.abort();
      disposeSearch();
    },
    () => {
      paused = false;
      lastRole = undefined;
      resolveAccess();
    },
  );
  renderTabs();
  renderToolbar();
  resolveAccess();
}
