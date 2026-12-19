import { quotePagePath } from "../../site-paths.js";
import { wholesaleStatusLabel } from "../../data/display-labels.js";
import { renderTimeline } from "../traceability.page.js";
import { batchQr } from "../../components/batch-qr.js";
import { formatPrice } from "../../components/ui.js";
import { card, get, paragraph, quoteProgress, workshopName } from "./view.js";
import { formatUtcDateVN } from "../../data/formatters.js";

export async function buyerJournalView(root, { expand, quoteId, signal, setBreadcrumbLabel }) {
  const journal = await get("/wholesale/quotes/" + encodeURIComponent(quoteId) + "/journal", signal);
  if (signal.aborted) return;
  setBreadcrumbLabel?.("Nhật ký · " + journal.title, journal.id);

  const panel = card(root, journal.title, wholesaleStatusLabel(journal.status) + " · " + journal.targetQuantity + " sản phẩm");
  panel.classList.add("quote-detail");
  const order = document.createElement("a");
  order.className = "text-link";
  order.href = quotePagePath(journal.id);
  order.textContent = "Xem chi tiết đơn đặt sỉ";
  panel.append(order, quoteProgress(journal.status), paragraph("Ngày cần hàng · " + formatUtcDateVN(journal.deadline)));
  if (!journal.assignments.length) panel.append(paragraph("Đã chốt báo giá. Đang chờ phân công xưởng sản xuất."));
  for (const assignment of journal.assignments) {
    const section = document.createElement("section");
    section.className = "trade-batch";
    const title = document.createElement("h4");
    title.textContent = workshopName(assignment);
    section.append(title, paragraph(`${wholesaleStatusLabel(assignment.status)} · ${assignment.allocatedQuantity} sản phẩm · ${formatPrice(assignment.agreedPrice)}`));
    if (!assignment.batches.length) section.append(paragraph("Xưởng chưa đăng lô sản xuất cho đơn này."));
    for (const [index, batch] of assignment.batches.entries()) {
      expand(section, {
        key: "journal-" + batch.id,
        label: `Lô ${batch.batchCode} · ${batch.totalQuantity} sản phẩm`,
        defaultOpen: location.hash ? location.hash === "#lo-" + batch.id : index === 0,
        mount: details => {
          details.id = "lo-" + batch.id;
          if (location.hash === "#" + details.id) requestAnimationFrame(() => {
            if (details.isConnected) details.scrollIntoView({ block: "start" });
          });
          details.append(batchQr(batch.batchCode, { label: `Mã QR lô ${batch.batchCode}` }));
          loadTimeline(details, batch, signal);
        },
      });
    }
    panel.append(section);
  }
}

export async function privateBatchView(root, { batchCode, signal, setBreadcrumbLabel }) {
  const batch = await get("/traceability/private/" + encodeURIComponent(batchCode) + "/timeline", signal);
  if (signal.aborted) return;
  setBreadcrumbLabel?.("Lô " + batch.batchCode, batch.batchCode);
  const panel = document.createElement("div");
  panel.className = "trade-card";
  const heading = document.createElement("h2");
  heading.textContent = "Lô " + batch.batchCode;
  const timeline = document.createElement("div");
  panel.append(heading, batchQr(batch.batchCode, { label: `Mã QR lô ${batch.batchCode}` }), timeline);
  renderTimeline(timeline, batch, "private-" + batch.batchCode);
  root.append(panel);
}

function loadTimeline(details, batch, signal) {
  const body = document.createElement("div");
  const status = paragraph("");
  status.setAttribute("role", "status");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "text-button";
  retry.textContent = "Tải lại nhật ký lô";
  details.append(body, status, retry);
  retry.addEventListener("click", load);
  load();

  async function load() {
    retry.hidden = true;
    status.textContent = "Đang tải nhật ký lô…";
    try {
      const result = await get("/traceability/purchased/" + encodeURIComponent(batch.batchCode), signal);
      if (signal.aborted) return;
      renderTimeline(body, result, "order-" + batch.id);
      status.textContent = "";
    } catch (error) {
      if (signal.aborted) return;
      status.textContent = error.message;
      retry.hidden = false;
    }
  }
}
