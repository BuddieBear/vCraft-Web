import { formatPrice } from "./ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function shortMoney(value) {
  if (value <= 0) return "0";
  if (value >= 1_000_000_000) return (value / 1_000_000_000).toFixed(1).replace(".", ",") + " tỷ";
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(1).replace(".", ",") + " tr";
  if (value >= 1_000) return Math.round(value / 1_000) + " ng";
  return String(Math.round(value));
}

function niceUpperBound(maxValue) {
  if (maxValue <= 0) return 100_000;
  const magnitude = 10 ** Math.floor(Math.log10(maxValue));
  const scaled = maxValue / magnitude;
  if (scaled <= 1) return magnitude;
  if (scaled <= 2) return 2 * magnitude;
  if (scaled <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

function shortDate(isoDate) {
  const [, month, day] = isoDate.split("-");
  return `${day}/${month}`;
}

function fullDate(isoDate) {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

export function createTableScrollRegion(label) {
  const region = document.createElement("div");
  region.className = "dashboard-table-wrap";
  region.tabIndex = 0;
  region.setAttribute("role", "region");
  region.setAttribute("aria-label", label);
  return region;
}

export function renderDailyRevenueChart(series) {
  const wrapper = document.createElement("div");
  wrapper.className = "chart-box";

  const revenues = series.map(point => Number(point.revenue) || 0);
  const maxRevenue = Math.max(0, ...revenues);
  const totalOrders = series.reduce((sum, point) => sum + (point.orderCount || 0), 0);

  if (totalOrders === 0) {
    const note = document.createElement("p");
    note.className = "chart-empty-note";
    note.textContent = "Chưa phát sinh đơn bán lẻ trong khoảng thời gian đã chọn.";
    wrapper.append(note);
  }

  const width = 680;
  const height = 250;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const upper = niceUpperBound(maxRevenue);

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "dashboard-chart-svg",
    role: "img",
    "aria-label": `Biểu đồ doanh thu bán lẻ ${series.length} ngày gần đây`,
  });

  for (let step = 0; step <= 4; step++) {
    const ratio = step / 4;
    const y = padTop + plotH - ratio * plotH;
    svg.append(svgEl("line", {
      x1: padLeft,
      y1: y.toFixed(1),
      x2: width - padRight,
      y2: y.toFixed(1),
      class: step === 0 ? "chart-axis-line" : "chart-grid-line",
    }));
    svg.append(svgEl("text", {
      x: padLeft - 8,
      y: (y + 4).toFixed(1),
      "text-anchor": "end",
      class: "chart-tick-label",
    }, shortMoney(upper * ratio)));
  }

  const count = Math.max(1, series.length);
  const slotW = plotW / count;
  const barW = Math.max(2, Math.min(24, slotW * 0.68));
  const labelStride = count <= 10 ? 1 : count <= 35 ? 5 : count <= 100 ? 15 : 45;

  series.forEach((point, index) => {
    const val = Number(point.revenue) || 0;
    const barH = val > 0 ? Math.max(3, (val / upper) * plotH) : 0;
    const x = padLeft + index * slotW + (slotW - barW) / 2;
    const y = padTop + plotH - barH;
    const isPeak = maxRevenue > 0 && val === maxRevenue;

    if (barH > 0) {
      const rect = svgEl("rect", {
        x: x.toFixed(1),
        y: y.toFixed(1),
        width: barW.toFixed(1),
        height: barH.toFixed(1),
        rx: "2",
        class: isPeak ? "chart-bar is-peak" : "chart-bar",
      });
      rect.append(svgEl("title", {}, `${fullDate(point.date)}: ${formatPrice(point.revenue)} (${point.orderCount} đơn)`));
      svg.append(rect);
    }

    if (index === 0 || index === count - 1 || index % labelStride === 0) {
      const lx = padLeft + index * slotW + slotW / 2;
      svg.append(svgEl("text", {
        x: lx.toFixed(1),
        y: height - 10,
        "text-anchor": index === 0 ? "start" : index === count - 1 ? "end" : "middle",
        class: "chart-tick-label",
      }, shortDate(point.date)));
    }
  });

  wrapper.append(svg);

  const nonZero = series.filter(point => point.orderCount > 0 || Number(point.revenue) > 0);
  const tableRows = nonZero.length ? nonZero : series.slice(-7);
  const details = document.createElement("details");
  details.className = "chart-data-table";
  const summary = document.createElement("summary");
  summary.textContent = nonZero.length
    ? `Xem bảng số liệu theo ngày (${nonZero.length} ngày có đơn)`
    : "Xem bảng số liệu 7 ngày gần nhất";
  const tableWrap = createTableScrollRegion("Bảng số liệu doanh thu theo ngày, có thể cuộn ngang");
  const table = document.createElement("table");
  table.className = "dashboard-table";
  table.innerHTML = "<thead><tr><th>Ngày</th><th>Số đơn</th><th>Đã giao</th><th>Doanh thu</th></tr></thead><tbody></tbody>";
  const tbody = table.querySelector("tbody");
  for (const row of [...tableRows].reverse()) {
    const tr = document.createElement("tr");
    for (const text of [fullDate(row.date), String(row.orderCount), String(row.deliveredCount), formatPrice(row.revenue)]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    tbody.append(tr);
  }
  tableWrap.append(table);
  details.append(summary, tableWrap);
  wrapper.append(details);
  return wrapper;
}

export function renderDonutChart(segments, { centerLabel, centerValue }) {
  const layout = document.createElement("div");
  layout.className = "chart-donut-layout";

  const total = segments.reduce((sum, item) => sum + item.value, 0);
  const size = 180;
  const cx = 90;
  const cy = 90;
  const r = 64;
  const circumference = 2 * Math.PI * r;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${size} ${size}`,
    class: "chart-donut-svg",
    role: "img",
    "aria-label": `${centerLabel}: ${centerValue}`,
  });

  svg.append(svgEl("circle", {
    cx,
    cy,
    r,
    fill: "none",
    stroke: "#eee1cf",
    "stroke-width": 22,
  }));

  if (total > 0) {
    let offset = 0;
    for (const seg of segments) {
      if (!seg.value) continue;
      const slice = (seg.value / total) * circumference;
      const circle = svgEl("circle", {
        cx,
        cy,
        r,
        fill: "none",
        stroke: seg.color,
        "stroke-width": 22,
        "stroke-dasharray": `${slice.toFixed(2)} ${circumference.toFixed(2)}`,
        "stroke-dashoffset": (-offset).toFixed(2),
        transform: `rotate(-90 ${cx} ${cy})`,
      });
      circle.append(svgEl("title", {}, `${seg.label}: ${seg.value} (${Math.round((seg.value / total) * 100)}%)`));
      svg.append(circle);
      offset += slice;
    }
  }

  svg.append(svgEl("text", { x: cx, y: cy - 2, "text-anchor": "middle", class: "chart-donut-value" }, String(centerValue)));
  svg.append(svgEl("text", { x: cx, y: cy + 18, "text-anchor": "middle", class: "chart-donut-label" }, centerLabel));

  const legend = document.createElement("ul");
  legend.className = "chart-legend";
  for (const seg of segments) {
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "chart-legend-swatch";
    swatch.style.backgroundColor = seg.color;
    swatch.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.className = "chart-legend-name";
    label.textContent = seg.label;

    const value = document.createElement("strong");
    value.className = "chart-legend-value";
    const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
    value.textContent = `${seg.value} (${pct}%)`;

    item.append(swatch, label, value);
    legend.append(item);
  }

  layout.append(svg, legend);
  return layout;
}

export function renderHorizontalFunnel(items) {
  const list = document.createElement("ul");
  list.className = "funnel-list";
  const max = Math.max(1, ...items.map(item => item.count));

  for (const item of items) {
    const row = document.createElement("li");
    row.className = "funnel-item";

    const head = document.createElement("div");
    head.className = "funnel-head";
    const name = document.createElement("span");
    name.textContent = item.label;
    const metric = document.createElement("strong");
    metric.textContent = item.amount !== undefined
      ? `${item.count} · ${formatPrice(item.amount)}`
      : String(item.count);
    head.append(name, metric);

    const track = document.createElement("div");
    track.className = "funnel-track";
    const fill = document.createElement("div");
    fill.className = "funnel-bar";
    if (item.tone) fill.dataset.tone = item.tone;
    const widthPct = item.count > 0 ? Math.max(3, Math.round((item.count / max) * 100)) : 0;
    fill.style.width = `${widthPct}%`;
    track.append(fill);

    row.append(head, track);
    list.append(row);
  }
  return list;
}
