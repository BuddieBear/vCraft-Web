import { quoteJournalPath, sitePaths } from "../site-paths.js";
import { wholesaleStatusLabel } from "../data/display-labels.js";
import { formatUtcDateVN } from "../data/formatters.js";
import { batchProgress } from "./traceability.page.js";
import { paragraph } from "./wholesale/view.js";

function orderCard(order) {
  const card = document.createElement("article");
  card.className = "journal-order";
  const header = document.createElement("header");
  const status = document.createElement("span");
  status.textContent = wholesaleStatusLabel(order.status);
  const heading = document.createElement("h2");
  const link = document.createElement("a");
  link.href = quoteJournalPath(order.id);
  link.textContent = order.title;
  heading.append(link);
  header.append(heading, status);
  card.append(header, paragraph(`${order.targetQuantity} sản phẩm · Ngày cần hàng ${formatUtcDateVN(order.deadline)}`));

  if (!order.assignments.length) card.append(paragraph("Đã chốt báo giá, đang chờ phân công xưởng."));
  for (const assignment of order.assignments) {
    const workshop = document.createElement("section");
    const title = document.createElement("h3");
    title.textContent = assignment.artisan.workshopName;
    workshop.append(title);
    if (!assignment.batches.length) workshop.append(paragraph("Xưởng chưa tạo lô sản xuất."));
    for (const batch of assignment.batches) {
      const row = document.createElement("div");
      row.className = "journal-lot";
      const name = document.createElement("a");
      name.className = "text-link";
      name.href = link.href + "#lo-" + batch.id;
      name.textContent = "Lô " + batch.batchCode;
      const info = document.createElement("div");
      info.append(name, paragraph(batch.totalQuantity + " sản phẩm"));
      row.append(info, batchProgress(batch));
      workshop.append(row);
    }
    card.append(workshop);
  }
  const details = document.createElement("a");
  details.className = "text-link";
  details.href = link.href;
  details.textContent = "Xem nhật ký đơn →";
  card.append(details);
  return card;
}

export function mountJournalList(root, { list }) {
  const section = document.createElement("section");
  section.className = "journal-orders";
  section.setAttribute("aria-label", "Đơn đặt sỉ của tôi");
  root.append(section);
  list(section, {
    key: "buyer-journals", path: "/wholesale/journals", label: "nhật ký đơn đặt sỉ",
    empty: "Bạn chưa có đơn đặt sỉ đã chốt",
    emptyAction: {
      description: "Khi bạn chấp nhận báo giá, đơn hàng sẽ xuất hiện tại đây. Xưởng sẽ cập nhật từng công đoạn sau khi tạo lô.",
      label: "Xem yêu cầu đặt sỉ", href: sitePaths.wholesale,
    },
    render(orders, target) {
      for (const order of orders) target.append(orderCard(order));
    },
  });
}
