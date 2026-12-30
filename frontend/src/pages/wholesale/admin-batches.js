import { request } from "../../api/http.js";
import { batchPath } from "../../components/public-lots.js";
import { batchQr } from "../../components/batch-qr.js";
import { saleUnitLabel } from "../../data/display-labels.js";
import { formatDateVN, formatNumberVN } from "../../data/formatters.js";
import { card, paragraph } from "./view.js";

const STATUS_TABS = [
  ["ALL", "Tất cả"],
  ["IN_PROGRESS", "Đang sản xuất"],
  ["COMPLETED", "Hoàn thành"],
  ["HIDDEN", "Đang bị ẩn"],
  ["CANCELLED", "Đã hủy"],
];

const STATUS_LABEL = {
  PLANNING: "Lập kế hoạch",
  IN_PROGRESS: "Đang sản xuất",
  COMPLETED: "Đã hoàn thành",
  CANCELLED: "Đã hủy",
};

export function adminBatchesView(root, { button, form, signal }) {
  const wrapper = document.createElement("section");
  wrapper.className = "admin-batch-console";

  const heading = document.createElement("h2");
  heading.textContent = "Giám sát tất cả các lô sản xuất";
  const lead = paragraph("Ban quản lý theo dõi nhật ký lô của toàn bộ xưởng và có thể tạm ẩn nội dung vi phạm khỏi trang công khai.");

  const controls = document.createElement("div");
  controls.className = "admin-batch-controls";
  const searchForm = document.createElement("form");
  searchForm.className = "trade-toolbar";
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.placeholder = "Tìm mã lô, sản phẩm hoặc xưởng…";
  searchInput.setAttribute("aria-label", "Tìm lô sản xuất");
  const searchBtn = document.createElement("button");
  searchBtn.type = "submit";
  searchBtn.className = "button button-outline";
  searchBtn.textContent = "Tìm";
  searchForm.append(searchInput, searchBtn);

  const tabBar = document.createElement("div");
  tabBar.className = "admin-status-tabs";
  tabBar.setAttribute("role", "tablist");
  const statusEl = paragraph("");
  statusEl.setAttribute("role", "status");
  const listEl = document.createElement("div");
  listEl.className = "admin-batch-list";

  controls.append(searchForm, tabBar);
  wrapper.append(heading, lead, controls, statusEl, listEl);
  root.append(wrapper);

  let currentStatus = "ALL";
  let currentQuery = "";
  let counts = {};

  function renderTabs() {
    tabBar.replaceChildren();
    for (const [key, label] of STATUS_TABS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "admin-status-tab";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(currentStatus === key));
      const count = counts[key];
      btn.textContent = typeof count === "number" ? `${label} (${count})` : label;
      btn.addEventListener("click", () => {
        if (currentStatus === key) return;
        currentStatus = key;
        load();
      });
      tabBar.append(btn);
    }
  }

  function renderRows(rows) {
    listEl.replaceChildren();
    if (!rows.length) {
      listEl.append(paragraph("Không có lô sản xuất phù hợp."));
      return;
    }
    for (const batch of rows) {
      const unit = batch.product?.saleUnit ? " " + saleUnitLabel(batch.product.saleUnit) : " sản phẩm";
      const qtyText = `${formatNumberVN(Number(batch.totalQuantity))}${unit}`;
      const panel = card(listEl, `Lô ${batch.batchCode} · ${batch.product?.name || "Sản phẩm"}`, qtyText);
      const workshopName = batch.product?.artisan?.workshopName || "Chưa rõ xưởng";
      const stateText = STATUS_LABEL[batch.status] || batch.status;
      panel.append(paragraph(`Xưởng: ${workshopName} · ${stateText} · ${batch.logs?.length ?? 0} công đoạn`));

      if (batch.isHidden) {
        const warn = paragraph(`Đang bị ẩn bởi Ban quản lý${batch.hiddenReason ? " · Lý do: " + batch.hiddenReason : ""}`);
        warn.className = "batch-hidden-banner";
        panel.append(warn);
      } else if (["IN_PROGRESS", "COMPLETED"].includes(batch.status)) {
        const link = document.createElement("a");
        link.className = "text-link";
        link.href = batchPath(batch.batchCode);
        link.textContent = "Xem trang công khai";
        panel.append(link);
        panel.append(batchQr(batch.batchCode, { label: `Xem QR lô ${batch.batchCode}`, forWorkshop: false }));
      }

      if (batch.logs?.length) {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = `Xem ${batch.logs.length} công đoạn`;
        const ol = document.createElement("ol");
        ol.className = "lot-stage-chain";
        for (const entry of batch.logs) {
          const li = document.createElement("li");
          const strong = document.createElement("strong");
          strong.textContent = entry.stageTitle;
          const date = document.createElement("time");
          date.textContent = formatDateVN(entry.loggedAt);
          const desc = document.createElement("p");
          desc.textContent = entry.description;
          li.append(strong, " · ", date, desc);
          ol.append(li);
        }
        details.append(summary, ol);
        panel.append(details);
      }

      if (batch.isHidden) {
        panel.append(button("Hiện lại lô", async () => {
          await request(`/admin/batches/${encodeURIComponent(batch.id)}/visibility`, {
            method: "PATCH",
            auth: true,
            body: { isHidden: false },
          });
          await load();
        }));
      } else {
        const hideDetails = document.createElement("details");
        const hideSummary = document.createElement("summary");
        hideSummary.textContent = "Ẩn nội dung vi phạm";
        const hideForm = form(
          `<p class="field-hint">Lô bán lẻ bị ẩn cũng tạm ngừng bán phần hàng còn lại. Đơn đã đặt và tiến độ đơn sỉ giữ nguyên.</p>
          <label>Lý do ẩn (tối thiểu 5 ký tự)<textarea name="reason" minlength="5" maxlength="500" required></textarea></label>`,
          "Xác nhận ẩn lô",
          async values => {
            const reason = String(values.get("reason") ?? "").trim();
            if (reason.length < 5) {
              const message = "Nhập lý do ẩn nội dung vi phạm (tối thiểu 5 ký tự).";
              throw Object.assign(new Error(message), { fields: [{ name: "reason", message }] });
            }
            await request(`/admin/batches/${encodeURIComponent(batch.id)}/visibility`, {
              method: "PATCH",
              auth: true,
              body: { isHidden: true, reason },
            });
            await load();
          },
          { primary: false },
        );
        hideDetails.append(hideSummary, hideForm);
        panel.append(hideDetails);
      }
    }
  }

  async function load() {
    statusEl.textContent = "Đang tải danh sách lô…";
    try {
      const params = new URLSearchParams({ status: currentStatus, limit: "30" });
      if (currentQuery) params.set("q", currentQuery);
      const result = await request("/admin/batches?" + params, { auth: true, signal });
      if (signal?.aborted) return;
      counts = result.counts ?? {};
      renderTabs();
      renderRows(result.data ?? []);
      statusEl.textContent = "";
    } catch (error) {
      if (signal?.aborted) return;
      statusEl.textContent = error.message || "Chưa tải được danh sách lô.";
    }
  }

  searchForm.addEventListener("submit", event => {
    event.preventDefault();
    currentQuery = searchInput.value.trim();
    load();
  }, { signal });

  renderTabs();
  return load();
}
