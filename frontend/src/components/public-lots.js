import { escapeHtml as html, formatDateVN, formatUtcDateVN } from "../data/formatters.js";
import { vietnamToday } from "../data/input-values.js";
import { saleUnitLabel } from "../data/display-labels.js";

import { batchTracePath as batchPath } from "../site-paths.js";
export { batchPath };

const vietnamDay = value => value ? vietnamToday(new Date(value)) : "";

export function renderPublicTimeline(batch) {
  // Say plainly when the journal was typed in after the work, so buyers can judge it.
  const backfilled = log => vietnamDay(log.createdAt) > vietnamDay(log.loggedAt);
  return `<section class="lot-timeline">
    <h2>Nhật ký lô ${html(batch.batchCode)}</h2>
    <p>${batch.status === "COMPLETED" ? "Đã hoàn thành" : "Đang sản xuất"}</p>
    ${batch.startedAt ? `<p>Bắt đầu sản xuất: ${html(formatUtcDateVN(batch.startedAt))} · Lập lô trên hệ thống: ${html(formatDateVN(batch.createdAt))}</p>` : ""}
    ${batch.logs.some(backfilled) ? `<p class="lot-backfill">Nhật ký này có công đoạn được khai bổ sung sau ngày làm, không phải ghi ngay lúc sản xuất.</p>` : ""}
    ${batch.logs.length ? `<ol>${batch.logs.map(log => `<li>
      <time datetime="${html(new Date(log.loggedAt).toISOString())}">${html(formatDateVN(log.loggedAt))}</time>
      <h3>${html(log.stageTitle)}</h3>${log.createdAt ? `<p><small>Ghi vào nhật ký ngày ${html(formatDateVN(log.createdAt))}${backfilled(log) ? " · khai bổ sung sau ngày làm" : ""}</small></p>` : ""}<p>${html(log.description)}</p>
      <div>${log.evidenceImageUrls.map(url => `<img loading="lazy" src="${html(url)}" alt="Minh chứng · ${html(log.stageTitle)}">`).join("")}</div>
    </li>`).join("")}</ol>` : "<p>Xưởng chưa ghi nhận công đoạn nào.</p>"}
  </section>`;
}

export function renderProductLots(lots, timeline) {
  return `<section class="product-lots" id="nhat-ky">
    <h2>Nhật ký sản xuất thực tế</h2>
    ${lots.length ? `<ul>${lots.map(lot => `<li><a class="text-link" href="${batchPath(lot.batchCode)}">Lô ${html(lot.batchCode)} · ${lot._count.logs} công đoạn · ${lot.status === "COMPLETED" ? "Đã hoàn thành" : "Đang sản xuất"}</a></li>`).join("")}</ul>` : "<p>Chưa có lô sản xuất cho sản phẩm này.</p>"}
    ${timeline ? renderPublicTimeline(timeline) : ""}
  </section>`;
}

export function appendLotLinks(row, line) {
  const unit = line.saleUnitAtPurchase ? " " + saleUnitLabel(line.saleUnitAtPurchase) : "";
  let remaining = line.quantity;
  for (const { batch, quantity } of line.lots ?? []) {
    const link = document.createElement("a");
    link.className = "text-link order-lot";
    link.href = batchPath(batch.batchCode);
    link.textContent = `Lô ${batch.batchCode} · ${quantity}${unit} · Xem nhật ký`;
    row.append(link);
    remaining -= quantity;
  }
  if (remaining > 0 && line.product?.slug) {
    const link = document.createElement("a");
    link.className = "text-link order-lot";
    link.href = "/trace/product/" + encodeURIComponent(line.product.slug) + "#nhat-ky";
    link.textContent = `${remaining}${unit} chưa có mã lô · Xem các lô của sản phẩm`;
    row.append(link);
  }
}
