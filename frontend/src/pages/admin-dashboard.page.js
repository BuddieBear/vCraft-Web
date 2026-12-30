import { wholesaleStatusLabel } from "../data/display-labels.js";
import { VISITORS_ACCEPTED } from "../data/visitor-status.js";
import { bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { request, requestBlob, signedIn } from "../api/http.js";
import { formatPrice, icon, keepFocus } from "../components/ui.js";
import { createTableScrollRegion, renderDailyRevenueChart, renderDonutChart, renderHorizontalFunnel } from "../components/charts.js";
import { retailStatusLabel } from "../data/retail-status.js";
import { sitePaths, verifiedWorkshopPath } from "../site-paths.js";
import { createErrorState, createSkeleton } from "../components/ui-states.js";
import { formatDateTimeVN } from "../data/formatters.js";

const QUOTE_STEPS = [
  ["DRAFT", "muted"],
  ["PENDING_DISPATCH", "accent"],
  ["SENT_TO_ARTISANS", "primary"],
  ["ARTISANS_BIDDING", "primary"],
  ["BUYER_ACCEPTED", "primary"],
  ["IN_PRODUCTION", "accent"],
  ["DELIVERED", "success"],
  ["CANCELLED", "danger"],
];

const RETAIL_TONES = {
  PENDING: "accent",
  CONFIRMED: "primary",
  SHIPPING: "primary",
  DELIVERED: "success",
  CANCELLED: "danger",
};

export function buildWorkshopKpiHighlights(workshops = {}) {
  const highlights = [];
  if (Number.isFinite(workshops.storefrontVisible)) {
    highlights.push(`Hiển thị công khai trên gian hàng: ${workshops.storefrontVisible}`);
  }
  if (Number.isFinite(workshops.referenceCount)) {
    highlights.push(`Cơ sở tham khảo làng nghề: ${workshops.referenceCount}`);
  }
  highlights.push(
    `${VISITORS_ACCEPTED} (tài khoản xác minh): ${workshops.openForVisitors ?? 0}`,
    `Chờ duyệt mới: ${workshops.pending ?? 0}`,
    `Đổi định danh: ${workshops.identityReview ?? 0}`,
  );
  return highlights;
}

export function buildWorkshopBreakdownSubtitle(workshops = {}, liveLabel = "Hiện tại") {
  const parts = [`${liveLabel} · Tổng ${workshops.total ?? 0} hồ sơ tài khoản xưởng`];
  if (Number.isFinite(workshops.storefrontVisible)) {
    parts.push(`${workshops.storefrontVisible} hiển thị công khai trên gian hàng`);
  }
  parts.push(`${workshops.openForVisitors ?? 0} xưởng xác minh có nhận khách`);
  if (workshops.identityReview) parts.push(`${workshops.identityReview} chờ đổi định danh`);
  if (Number.isFinite(workshops.referenceCount)) {
    parts.push(`Không gộp ${workshops.referenceCount} cơ sở tham khảo làng nghề`);
  }
  return parts.join(" · ");
}

function kpiCard({ title, value, pictogram, days, highlights, action, alert = false }) {
  const card = document.createElement("article");
  card.className = "trade-card dashboard-kpi";
  card.classList.toggle("is-alert", alert);
  const top = document.createElement("div");
  top.className = "dashboard-kpi-top";
  const symbol = document.createElement("span");
  symbol.className = "dashboard-kpi-icon";
  symbol.innerHTML = icon(pictogram);
  const scope = document.createElement("span");
  scope.className = "dashboard-scope-badge " + (days ? "is-period" : "is-live");
  scope.textContent = days ? `Theo kỳ ${days} ngày` : "Hiện tại";
  top.append(symbol, scope);
  const label = document.createElement("p");
  label.className = "dashboard-kpi-label";
  label.textContent = title;
  const strong = document.createElement("strong");
  strong.className = "dashboard-kpi-value";
  strong.textContent = value;
  const detail = document.createElement("ul");
  detail.className = "dashboard-kpi-highlights";
  for (const highlight of highlights) {
    const item = document.createElement("li");
    item.textContent = highlight;
    detail.append(item);
  }
  const link = document.createElement("a");
  link.className = "text-link";
  link.href = action.href;
  link.textContent = action.label;
  card.append(top, label, strong, detail, link);
  return card;
}

function panelCard(title, subtitle, bodyNode, footerLink) {
  const card = document.createElement("section");
  card.className = "trade-card dashboard-panel";
  const head = document.createElement("header");
  head.className = "dashboard-panel-head";
  const h2 = document.createElement("h2");
  h2.textContent = title;
  head.append(h2);
  if (subtitle) {
    const p = document.createElement("p");
    p.textContent = subtitle;
    head.append(p);
  }
  card.append(head, bodyNode);
  if (footerLink) {
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = footerLink.href;
    link.textContent = footerLink.label;
    card.append(link);
  }
  return card;
}

function buildTopWorkshopsTable(topWorkshops) {
  if (!topWorkshops.length) {
    const empty = document.createElement("p");
    empty.className = "chart-empty-note";
    empty.textContent = "Chưa có dữ liệu giao dịch từ các xưởng đang hoạt động.";
    return empty;
  }
  const wrap = createTableScrollRegion("Bảng xếp hạng xưởng nổi bật, có thể cuộn ngang");
  const table = document.createElement("table");
  table.className = "dashboard-table";
  table.innerHTML = `
    <thead>
      <tr>
        <th scope="col">Xưởng dệt</th>
        <th scope="col">Bán lẻ</th>
        <th scope="col">Đặt sỉ</th>
        <th scope="col">Tổng giá trị</th>
        <th scope="col">Đánh giá</th>
      </tr>
    </thead>
    <tbody></tbody>`;
  const tbody = table.querySelector("tbody");
  for (const item of topWorkshops) {
    const tr = document.createElement("tr");
    const nameCell = document.createElement("th");
    nameCell.scope = "row";
    if (item.isStorefrontVisible) {
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = verifiedWorkshopPath(item.id);
      link.textContent = item.workshopName;
      nameCell.append(link);
    } else {
      nameCell.textContent = item.workshopName;
    }
    tr.append(nameCell);
    for (const text of [
      formatPrice(item.retailRevenue),
      formatPrice(item.wholesaleValue),
      formatPrice(item.totalValue),
      item.totalReviews ? `${item.averageRating} ★ (${item.totalReviews})` : "Chưa có đánh giá",
    ]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    tbody.append(tr);
  }
  wrap.append(table);
  return wrap;
}

export function mountAdminDashboard(section, account, notify = () => {}) {
  section.classList.add("phase4-dashboard-page");
  section.innerHTML = `
    <div class="section-heading">
      <div>
        <p class="eyebrow"><span></span> Ban quản lý làng nghề</p>
        <h1 id="dashboard-title" class="page-title">Tổng quan quản trị</h1>
      </div>
    </div>
    <p role="status" data-dashboard-status></p>
    <div data-dashboard-access></div>
    <div class="dashboard-content" hidden>
      <div class="trade-toolbar dashboard-toolbar">
        <div class="dashboard-period-group">
          <div class="dashboard-period-pills" role="group" aria-label="Chọn nhanh khoảng thống kê">
            <button type="button" class="dashboard-period-pill" data-day-pill="7" aria-pressed="false">7 ngày</button>
            <button type="button" class="dashboard-period-pill" data-day-pill="30" aria-pressed="true">30 ngày</button>
            <button type="button" class="dashboard-period-pill" data-day-pill="90" aria-pressed="false">90 ngày</button>
            <button type="button" class="dashboard-period-pill" data-day-pill="365" aria-pressed="false">365 ngày</button>
          </div>
          <label class="retail-filter sr-only">Khoảng thống kê
            <select name="days" data-days>
              <option value="7">7 ngày gần đây</option>
              <option value="30" selected>30 ngày gần đây</option>
              <option value="90">90 ngày gần đây</option>
              <option value="365">365 ngày</option>
            </select>
          </label>
        </div>
        <button class="button button-outline" type="button" data-refresh>Tải lại số liệu</button>
      </div>
      <section class="dashboard-export-group" aria-labelledby="dashboard-export-title">
        <div>
          <h2 id="dashboard-export-title">Xuất báo cáo</h2>
          <p>CSV dùng UTF-8 BOM để mở đúng tiếng Việt trong Excel. JSON chứa toàn bộ số liệu của kỳ đã chọn.</p>
        </div>
        <div class="trade-toolbar">
          <button class="button button-primary" type="button" data-export="csv">${icon("download")} <span>Xuất CSV</span></button>
          <button class="button button-outline" type="button" data-export="json">${icon("download")} <span>Xuất JSON</span></button>
        </div>
        <p role="status" data-export-status></p>
      </section>
      <div class="dashboard-data">
        <section class="dashboard-triage-strip" data-triage aria-labelledby="dashboard-triage-title" hidden>
          <div class="dashboard-triage-head">
            <h2 id="dashboard-triage-title">Việc cần xử lý ngay</h2>
          </div>
          <div class="dashboard-triage-grid" data-triage-grid></div>
        </section>
        <div class="dashboard-kpis" data-kpis></div>
        <div class="dashboard-trend" data-trend></div>
        <div class="dashboard-grid" data-breakdown></div>
        <div class="dashboard-wholesale" data-wholesale></div>
        <div class="dashboard-grid" data-bottom></div>
      </div>
    </div>`;

  const status = section.querySelector("[data-dashboard-status]");
  const access = section.querySelector("[data-dashboard-access]");
  const content = section.querySelector(".dashboard-content");
  const dataRegion = section.querySelector(".dashboard-data");
  const daysSelect = section.querySelector("[data-days]");
  const dayPills = [...section.querySelectorAll("[data-day-pill]")];
  const triageEl = section.querySelector("[data-triage]");
  const triageGridEl = section.querySelector("[data-triage-grid]");
  const refreshBtn = section.querySelector("[data-refresh]");
  const exportButtons = [...section.querySelectorAll("[data-export]")];
  const exportStatus = section.querySelector("[data-export-status]");
  const kpisEl = section.querySelector("[data-kpis]");
  const trendEl = section.querySelector("[data-trend]");
  const breakdownEl = section.querySelector("[data-breakdown]");
  const wholesaleEl = section.querySelector("[data-wholesale]");
  const bottomEl = section.querySelector("[data-bottom]");
  const requests = createLatestRequest();
  let paused = false;
  let exportController;
  let lastRole;

  function renderSnapshot(data) {
    const { workshops, retail, wholesale, topWorkshops, platform } = data;
    const periodLabel = `Theo kỳ ${data.rangeDays} ngày qua${data.periodStart && data.periodEnd ? ` (${data.periodStart} – ${data.periodEnd})` : ""}`;
    const liveLabel = "Hiện tại";
    const { pendingWorkshops, identityReviews, pendingDispatch, awaitingAllocation } = platform.actionRequired;
    const reviews = pendingWorkshops + identityReviews;
    const actionCount = reviews + pendingDispatch + awaitingAllocation;

    triageEl.hidden = false;
    triageGridEl.replaceChildren(
      ...[
        { label: "Hồ sơ xưởng chờ duyệt", count: reviews, href: sitePaths.administration },
        { label: "Yêu cầu đặt sỉ cần điều phối", count: pendingDispatch, href: sitePaths.wholesale },
        { label: "Yêu cầu chờ phân công xưởng", count: awaitingAllocation, href: sitePaths.wholesale },
      ].map(({ label, count, href }) => {
        const link = document.createElement("a");
        link.className = "dashboard-triage-card" + (count > 0 ? " is-urgent" : "");
        link.href = href;
        const text = document.createElement("span");
        text.textContent = label;
        const badge = document.createElement("span");
        badge.className = "dashboard-triage-count";
        badge.textContent = String(count);
        link.append(text, badge);
        return link;
      }),
    );

    kpisEl.replaceChildren(
      kpiCard({
        title: "Cần BQL xử lý", value: actionCount, pictogram: "bell", alert: actionCount > 0,
        highlights: [`Duyệt xưởng: ${reviews}`, `Điều phối sỉ: ${pendingDispatch}`, `Chờ phân công: ${awaitingAllocation}`],
        action: pendingDispatch + awaitingAllocation > 0
          ? { href: sitePaths.wholesale, label: "Mở điều phối đặt sỉ" }
          : { href: sitePaths.administration, label: "Kiểm duyệt xưởng" },
      }),
      kpiCard({
        title: "Xưởng có tài khoản đã duyệt", value: workshops.approved, pictogram: "thread",
        highlights: buildWorkshopKpiHighlights(workshops),
        action: { href: sitePaths.administration, label: "Quản lý hồ sơ xưởng" },
      }),
      kpiCard({
        title: "Doanh thu bán lẻ", value: formatPrice(retail.grossRevenue), pictogram: "bag", days: data.rangeDays,
        highlights: [`${retail.activeOrders} đơn hợp lệ`, `Đã thu tiền: ${formatPrice(retail.paidRevenue)}`, `Đã giao: ${retail.byStatus.DELIVERED} đơn`],
        action: { href: sitePaths.retailOrders, label: "Xem đơn bán lẻ" },
      }),
      kpiCard({
        title: "Giá trị đặt sỉ đã chốt", value: formatPrice(wholesale.committedValue), pictogram: "grid", days: data.rangeDays,
        highlights: [`${wholesale.totalAssignments} phân công`, `Hoàn thành: ${formatPrice(wholesale.completedValue)}`, `${wholesale.activePipeline} yêu cầu đang xử lý`],
        action: { href: sitePaths.wholesale, label: "Mở điều phối đặt sỉ" },
      }),
    );

    trendEl.replaceChildren(
      panelCard(
        `Xu hướng bán lẻ ${data.rangeDays} ngày`,
        `${periodLabel} · ${retail.activeOrders} đơn hợp lệ · Tổng ${formatPrice(retail.grossRevenue)} trong giai đoạn`,
        renderDailyRevenueChart(retail.dailySeries),
      ),
    );

    const workshopSegments = [
      { key: "approved", label: "Đang hoạt động", value: workshops.approved, color: "#192736" },
      { key: "pending", label: "Chờ duyệt mới", value: workshops.pending, color: "#973d2f" },
      { key: "suspended", label: "Đang đình chỉ", value: workshops.suspended, color: "#6f665f" },
      { key: "rejected", label: "Đã từ chối", value: workshops.rejected, color: "#a55a4c" },
    ];
    const retailItems = Object.entries(retail.byStatus).map(([state, count]) => ({
      label: retailStatusLabel(state),
      count,
      amount: retail.revenueByStatus[state],
      tone: RETAIL_TONES[state],
    }));

    breakdownEl.replaceChildren(
      panelCard(
        "Trạng thái hồ sơ xưởng",
        buildWorkshopBreakdownSubtitle(workshops, liveLabel),
        renderDonutChart(workshopSegments, { centerLabel: "Tài khoản xưởng", centerValue: workshops.total }),
        { href: sitePaths.administration, label: "Mở danh sách xưởng" },
      ),
      panelCard(
        "Đơn bán lẻ theo trạng thái",
        `${periodLabel} · ${retail.totalOrders} đơn trong kỳ · Doanh thu đã giao: ${formatPrice(retail.deliveredRevenue)}`,
        renderHorizontalFunnel(retailItems),
        { href: sitePaths.retailOrders, label: "Quản lý đơn bán lẻ" },
      ),
    );

    const quoteItems = QUOTE_STEPS.map(([key, tone]) => ({
      label: wholesaleStatusLabel(key),
      count: wholesale.byStatus[key] ?? 0,
      tone,
    }));
    wholesaleEl.replaceChildren(
      panelCard(
        "Tiến độ đặt sỉ",
        `${periodLabel} · ${wholesale.totalRequests} yêu cầu đã gửi · ${wholesale.activePipeline} đang xử lý · ${wholesale.totalBids} lượt chào giá`,
        renderHorizontalFunnel(quoteItems),
        { href: sitePaths.wholesale, label: "Mở trang điều phối đặt sỉ" },
      ),
    );

    const pulseList = document.createElement("dl");
    pulseList.className = "dashboard-pulse-list";
    for (const [label, value] of [
      ["Tài khoản người mua hoạt động", String(platform.totalBuyers)],
      ["Sản phẩm đang công bố", String(platform.publishedProducts)],
      ["Lô truy xuất đã hoàn thành", String(platform.completedBatches)],
      ["Tin cộng đồng & ưu đãi đã đăng", String(platform.publishedNews)],
      ["Bản nháp đặt sỉ chưa gửi", String(platform.draftCount)],
    ]) {
      const row = document.createElement("div");
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      row.append(dt, dd);
      pulseList.append(row);
    }

    bottomEl.replaceChildren(
      panelCard(
        "Xếp hạng xưởng nổi bật",
        `${periodLabel} · Xếp hạng theo tổng giá trị đơn bán lẻ hợp lệ và phân công đặt sỉ.`,
        buildTopWorkshopsTable(topWorkshops),
      ),
      panelCard(
        "Chỉ số hệ sinh thái vCraft",
        `${liveLabel} · Cập nhật lúc ${formatDateTimeVN(data.generatedAt)}`,
        pulseList,
        { href: sitePaths.news, label: "Quản lý tin & ưu đãi" },
      ),
    );
  }

  async function load(message = "") {
    if (paused) return;
    const { signal, isCurrent } = requests.next();
    const restoreFocus = keepFocus(status);
    const allowed = account.profile?.role === "ADMIN";
    content.hidden = !allowed;
    access.replaceChildren();
    dataRegion.querySelector("[data-error-state]")?.remove();
    if (!allowed) {
      exportController?.abort();
      exportStatus.textContent = "";
      dataRegion.removeAttribute("aria-busy");
      refreshBtn.disabled = false;
      dataRegion.querySelector("[data-skeleton]")?.remove();
      for (const panel of dataRegion.children) panel.replaceChildren();
      status.textContent = "";
      access.replaceChildren(createErrorState(account.profile ? {
        kind: "forbidden", requiredRole: "Ban quản lý", live: "assertive",
      } : { kind: "auth", title: "Đăng nhập để xem Tổng quan quản trị", live: "assertive" }));
      return;
    }
    const days = Number(daysSelect.value) || 30;
    status.textContent = "Đang tải thống kê quản trị…";
    refreshBtn.disabled = true;
    dataRegion.setAttribute("aria-busy", "true");
    if (!kpisEl.childElementCount && !dataRegion.querySelector("[data-skeleton]")) dataRegion.prepend(createSkeleton("dashboard"));
    try {
      const { data } = await request(`/admin/analytics?days=${encodeURIComponent(days)}`, { auth: true, signal });
      if (!isCurrent() || !section.isConnected) return;
      renderSnapshot(data);
      status.textContent = message;
    } catch (error) {
      if (isCurrent()) {
        for (const panel of dataRegion.children) panel.replaceChildren();
        dataRegion.prepend(createErrorState({
          error, requiredRole: "Ban quản lý", onRetry: () => load(), live: "assertive",
        }));
        status.textContent = "";
      }
    } finally {
      if (isCurrent()) {
        dataRegion.querySelector("[data-skeleton]")?.remove();
        refreshBtn.disabled = false;
        dataRegion.removeAttribute("aria-busy");
        restoreFocus();
      }
    }
  }

  async function downloadReport(format, button) {
    if (paused || exportController) return;
    const restoreFocus = keepFocus(exportStatus);
    const days = Number(daysSelect.value) || 30;
    exportController = new AbortController();
    const { signal } = exportController;
    const label = button.querySelector("span");
    const original = label.textContent;
    label.textContent = `Đang xuất ${format.toUpperCase()}…`;
    button.setAttribute("aria-busy", "true");
    exportButtons.forEach(item => { item.disabled = true; });
    exportStatus.textContent = label.textContent;
    try {
      const { blob, filename } = await requestBlob(
        `/admin/analytics/export?format=${encodeURIComponent(format)}&days=${encodeURIComponent(days)}`,
        { auth: true, signal, accept: format === "csv" ? "text/csv" : "application/json" },
      );
      if (signal.aborted || !section.isConnected) return;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename || `vcraft-bao-cao.${format}`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      exportStatus.textContent = `Đã tải xuống ${anchor.download}.`;
      notify(`Đã xuất báo cáo ${anchor.download} thành công.`, "success");
    } catch (error) {
      if (!signal.aborted) {
        exportStatus.textContent = error.message;
        notify(error.message, "error");
      }
    } finally {
      if (exportController?.signal === signal) exportController = undefined;
      label.textContent = original;
      button.removeAttribute("aria-busy");
      exportButtons.forEach(item => { item.disabled = false; });
      if (!signal.aborted) restoreFocus();
    }
  }

  function syncDayPills(value) {
    for (const pill of dayPills) {
      pill.setAttribute("aria-pressed", String(pill.dataset.dayPill === String(value)));
    }
  }
  for (const pill of dayPills) {
    pill.addEventListener("click", () => {
      if (daysSelect.value === pill.dataset.dayPill) return;
      daysSelect.value = pill.dataset.dayPill;
      syncDayPills(daysSelect.value);
      exportController?.abort();
      exportStatus.textContent = "";
      load();
    });
  }
  daysSelect.addEventListener("change", () => {
    syncDayPills(daysSelect.value);
    exportController?.abort();
    exportStatus.textContent = "";
    load();
  });
  refreshBtn.addEventListener("click", () => load("Đã cập nhật số liệu mới nhất."));
  for (const button of exportButtons) {
    button.addEventListener("click", () => downloadReport(button.dataset.export, button));
  }
  function syncRole() {
    const role = account.profile?.role ?? null;
    if (!role && signedIn()) return;
    if (role === lastRole) return;
    lastRole = role;
    load();
  }
  async function resolveAccess() {
    if (signedIn() && !account.profile) {
      access.replaceChildren();
      status.textContent = "Đang xác minh tài khoản…";
    }
    try {
      await account.resolveProfile();
      syncRole();
    } catch (error) {
      if (paused) return;
      if (!account.profile && signedIn()) {
        status.textContent = "";
        access.replaceChildren(createErrorState({ error, onRetry: resolveAccess, live: "assertive" }));
      } else syncRole();
    }
  }
  account.onChange(syncRole);
  bindPageLifecycle(() => {
    paused = true;
    requests.abort();
    exportController?.abort();
  }, () => { paused = false; lastRole = undefined; resolveAccess(); });
  resolveAccess();
}
