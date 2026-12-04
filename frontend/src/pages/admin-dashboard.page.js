import { request, requestBlob, signedIn } from "../api/http.js";
import { formatPrice, icon, keepFocus } from "../components/ui.js";
import { renderDailyRevenueChart, renderDonutChart, renderHorizontalFunnel } from "../components/charts.js";
import { retailStatusLabels } from "../data/retail-status.js";
import { sitePaths } from "../site-paths.js";

const QUOTE_STEPS = [
  ["DRAFT", "Bản nháp riêng", "muted"],
  ["PENDING_DISPATCH", "Chờ BQL điều phối", "accent"],
  ["SENT_TO_ARTISANS", "Đã gửi tới xưởng", "primary"],
  ["ARTISANS_BIDDING", "Đang nhận báo giá", "primary"],
  ["BUYER_ACCEPTED", "Khách đã chốt", "primary"],
  ["IN_PRODUCTION", "Đang sản xuất", "accent"],
  ["DELIVERED", "Đã giao", "success"],
  ["CANCELLED", "Đã hủy", "danger"],
];

const RETAIL_TONES = {
  PENDING: "accent",
  CONFIRMED: "primary",
  SHIPPING: "primary",
  DELIVERED: "success",
  CANCELLED: "danger",
};

const timestampFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

function kpiCard(title, value, meta, action) {
  const card = document.createElement("article");
  card.className = "trade-card dashboard-kpi";
  const label = document.createElement("p");
  label.className = "dashboard-kpi-label";
  label.textContent = title;
  const strong = document.createElement("strong");
  strong.className = "dashboard-kpi-value";
  strong.textContent = value;
  const detail = document.createElement("p");
  detail.className = "dashboard-kpi-meta";
  detail.textContent = meta;
  card.append(label, strong, detail);
  if (action) {
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = action.href;
    link.textContent = action.label;
    card.append(link);
  }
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
  const wrap = document.createElement("div");
  wrap.className = "dashboard-table-wrap";
  const table = document.createElement("table");
  table.className = "dashboard-table";
  table.innerHTML = `
    <thead>
      <tr>
        <th>Xưởng dệt</th>
        <th>Bán lẻ</th>
        <th>Đặt sỉ</th>
        <th>Tổng giá trị</th>
        <th>Đánh giá</th>
      </tr>
    </thead>
    <tbody></tbody>`;
  const tbody = table.querySelector("tbody");
  for (const item of topWorkshops) {
    const tr = document.createElement("tr");
    const nameCell = document.createElement("td");
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = sitePaths.artisans + "?" + new URLSearchParams({ xuong: item.id });
    link.textContent = item.workshopName;
    nameCell.append(link);
    tr.append(nameCell);
    for (const text of [
      formatPrice(item.retailRevenue),
      formatPrice(item.wholesaleValue),
      formatPrice(item.totalValue),
      `${item.averageRating} ★ (${item.totalReviews})`,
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

export function mountAdminDashboard(section, account) {
  section.innerHTML = `
    <div class="section-heading">
      <div>
        <p class="eyebrow"><span></span> Ban quản lý làng nghề</p>
        <h1 id="dashboard-title" class="page-title">Tổng quan quản trị</h1>
      </div>
      <nav class="admin-subnav" aria-label="Điều hướng quản trị">
        <a class="button button-outline" href="${sitePaths.dashboard}" aria-current="page">${icon("chart")} Tổng quan</a>
        <a class="button button-outline" href="${sitePaths.administration}">Hồ sơ xưởng</a>
        <a class="button button-outline" href="${sitePaths.wholesale}">Điều phối đặt sỉ</a>
        <a class="button button-outline" href="${sitePaths.retailOrders}">Đơn bán lẻ</a>
        <a class="button button-outline" href="${sitePaths.news}">Tin cộng đồng</a>
      </nav>
    </div>
    <p role="status" data-dashboard-status></p>
    <button class="button button-outline" type="button" data-sign-in>Đăng nhập</button>
    <div class="dashboard-content" hidden>
      <div class="trade-toolbar dashboard-toolbar">
        <label class="retail-filter">Khoảng thống kê
          <select name="days" data-days>
            <option value="7">7 ngày gần đây</option>
            <option value="30" selected>30 ngày gần đây</option>
            <option value="90">90 ngày gần đây</option>
            <option value="365">365 ngày</option>
          </select>
        </label>
        <button class="button button-outline" type="button" data-refresh>Tải lại số liệu</button>
        <button class="button button-primary" type="button" data-export="csv">${icon("download")} Xuất CSV (Excel)</button>
        <button class="button button-outline" type="button" data-export="json">${icon("download")} Xuất JSON</button>
      </div>
      <div class="dashboard-kpis" data-kpis></div>
      <div class="dashboard-trend" data-trend></div>
      <div class="dashboard-grid" data-breakdown></div>
      <div class="dashboard-wholesale" data-wholesale></div>
      <div class="dashboard-grid" data-bottom></div>
    </div>`;

  const status = section.querySelector("[data-dashboard-status]");
  const signIn = section.querySelector("[data-sign-in]");
  const content = section.querySelector(".dashboard-content");
  const daysSelect = section.querySelector("[data-days]");
  const refreshBtn = section.querySelector("[data-refresh]");
  const exportButtons = [...section.querySelectorAll("[data-export]")];
  const kpisEl = section.querySelector("[data-kpis]");
  const trendEl = section.querySelector("[data-trend]");
  const breakdownEl = section.querySelector("[data-breakdown]");
  const wholesaleEl = section.querySelector("[data-wholesale]");
  const bottomEl = section.querySelector("[data-bottom]");
  let version = 0;

  function renderSnapshot(data) {
    const { workshops, retail, wholesale, topWorkshops, platform } = data;
    const periodLabel = `Theo kỳ ${data.rangeDays} ngày qua${data.periodStart && data.periodEnd ? ` (${data.periodStart} – ${data.periodEnd})` : ""}`;
    const liveLabel = "Hiện trạng hiện tại";
    const actionCount =
      platform.actionRequired.pendingWorkshops
      + platform.actionRequired.identityReviews
      + platform.actionRequired.pendingDispatch;

    kpisEl.replaceChildren(
      kpiCard(
        "Xưởng đang hoạt động",
        String(workshops.approved),
        `${liveLabel} · Đón khách: ${workshops.openForVisitors} · Chờ duyệt mới: ${workshops.pending} · Chờ đổi định danh: ${workshops.identityReview}`,
        { href: sitePaths.administration, label: "Quản lý hồ sơ xưởng" },
      ),
      kpiCard(
        "Doanh thu bán lẻ",
        formatPrice(retail.grossRevenue),
        `${periodLabel} · ${retail.activeOrders} đơn hợp lệ · Đã thu COD: ${formatPrice(retail.paidRevenue)}`,
        { href: sitePaths.retailOrders, label: "Xem đơn bán lẻ" },
      ),
      kpiCard(
        "Giá trị đặt sỉ đã chốt",
        formatPrice(wholesale.committedValue),
        `${periodLabel} · ${wholesale.totalAssignments} phân công · Hoàn thành: ${formatPrice(wholesale.completedValue)}`,
        { href: sitePaths.wholesale, label: "Mở điều phối đặt sỉ" },
      ),
      kpiCard(
        "Cần BQL xử lý",
        String(actionCount),
        `${liveLabel} · Duyệt xưởng: ${platform.actionRequired.pendingWorkshops + platform.actionRequired.identityReviews} · Điều phối sỉ: ${platform.actionRequired.pendingDispatch}`,
        platform.actionRequired.pendingDispatch > 0
          ? { href: sitePaths.wholesale, label: "Điều phối ngay" }
          : { href: sitePaths.administration, label: "Kiểm duyệt xưởng" },
      ),
    );

    const periodRevenue = retail.dailySeries.reduce((sum, day) => sum + Number(day.revenue), 0);
    const periodOrders = retail.dailySeries.reduce((sum, day) => sum + day.orderCount, 0);
    trendEl.replaceChildren(
      panelCard(
        `Xu hướng bán lẻ ${data.rangeDays} ngày`,
        `${periodLabel} · ${periodOrders} đơn hợp lệ · Tổng ${formatPrice(periodRevenue.toFixed(2))} trong giai đoạn`,
        renderDailyRevenueChart(retail.dailySeries),
      ),
    );

    const workshopSegments = [
      { key: "approved", label: "Đang hoạt động", value: workshops.approved, color: "#192736" },
      { key: "pending", label: "Chờ duyệt mới", value: workshops.pending, color: "#973d2f" },
      { key: "identityReview", label: "Chờ đổi định danh", value: workshops.identityReview, color: "#c27d38" },
      { key: "suspended", label: "Đang đình chỉ", value: workshops.suspended, color: "#6f665f" },
      { key: "rejected", label: "Đã từ chối", value: workshops.rejected, color: "#a55a4c" },
    ];
    const retailItems = Object.entries(retail.byStatus).map(([state, count]) => ({
      label: retailStatusLabels[state] || state,
      count,
      amount: retail.revenueByStatus[state],
      tone: RETAIL_TONES[state],
    }));

    breakdownEl.replaceChildren(
      panelCard(
        "Trạng thái hồ sơ xưởng",
        `${liveLabel} · Tổng ${workshops.total} hồ sơ xưởng · ${workshops.openForVisitors} xưởng mở cửa tham quan`,
        renderDonutChart(workshopSegments, { centerLabel: "Tổng xưởng", centerValue: workshops.total }),
        { href: sitePaths.administration, label: "Mở danh sách xưởng" },
      ),
      panelCard(
        "Đơn bán lẻ theo trạng thái",
        `${periodLabel} · ${retail.totalOrders} đơn trong kỳ · Doanh thu đã giao: ${formatPrice(retail.deliveredRevenue)}`,
        renderHorizontalFunnel(retailItems),
        { href: sitePaths.retailOrders, label: "Quản lý đơn bán lẻ" },
      ),
    );

    const quoteItems = QUOTE_STEPS.map(([key, label, tone]) => ({
      label,
      count: wholesale.byStatus[key] ?? 0,
      tone,
    }));
    wholesaleEl.replaceChildren(
      panelCard(
        "Luồng đặt sỉ (Quotation State Machine)",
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
      ["Tin cộng đồng đã đăng", String(platform.publishedNews)],
      ["Bản nháp đặt sỉ chưa gửi", String(wholesale.draftCount)],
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
        "Top xưởng nổi bật",
        `${periodLabel} · Xếp hạng theo tổng giá trị đơn bán lẻ hợp lệ và phân công đặt sỉ.`,
        buildTopWorkshopsTable(topWorkshops),
      ),
      panelCard(
        "Chỉ số hệ sinh thái vCraft",
        `${liveLabel} · Cập nhật lúc ${timestampFormat.format(new Date(data.generatedAt))}`,
        pulseList,
        { href: sitePaths.news, label: "Quản lý tin cộng đồng" },
      ),
    );
  }

  async function load(message = "") {
    const restoreFocus = keepFocus(status);
    const current = ++version;
    const allowed = account.profile?.role === "ADMIN";
    content.hidden = !allowed;
    signIn.hidden = signedIn();
    if (!allowed) {
      status.textContent = "Trang này dành cho ban quản lý.";
      return;
    }
    const days = Number(daysSelect.value) || 30;
    status.textContent = "Đang tải thống kê quản trị…";
    refreshBtn.disabled = daysSelect.disabled = true;
    try {
      const { data } = await request(`/admin/analytics?days=${encodeURIComponent(days)}`, { auth: true });
      if (current !== version || !section.isConnected) return;
      renderSnapshot(data);
      status.textContent = message;
    } catch (error) {
      if (current === version) status.textContent = error.message;
    } finally {
      if (current === version) refreshBtn.disabled = daysSelect.disabled = false;
      restoreFocus();
    }
  }

  async function downloadReport(format, button) {
    const restoreFocus = keepFocus(status);
    const days = Number(daysSelect.value) || 30;
    exportButtons.forEach(item => { item.disabled = true; });
    status.textContent = `Đang tạo báo cáo ${format.toUpperCase()}…`;
    try {
      const { blob, filename } = await requestBlob(
        `/admin/analytics/export?format=${encodeURIComponent(format)}&days=${encodeURIComponent(days)}`,
        { auth: true, accept: format === "csv" ? "text/csv" : "application/json" },
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename || `vcraft-bao-cao.${format}`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = `Đã tải xuống ${anchor.download}.`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      exportButtons.forEach(item => { item.disabled = false; });
      restoreFocus();
    }
  }

  signIn.addEventListener("click", account.open);
  daysSelect.addEventListener("change", () => load());
  refreshBtn.addEventListener("click", () => load("Đã cập nhật số liệu mới nhất."));
  for (const button of exportButtons) {
    button.addEventListener("click", () => downloadReport(button.dataset.export, button));
  }
  account.onChange(() => load());
  load();
}
