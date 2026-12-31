import { catalogImageUrl as imageUrl, normalizeGallery } from "../../../frontend/src/data/media-url.js";
import { metadata } from "./seo.js";
import { productPagePath, productTraceSegment, sitePaths } from "../../../frontend/src/site-paths.js";
import { icon } from "../../../frontend/src/components/ui.js";
import { batchLandingUrl } from "../config/trace-url.js";
import { escapeHtml as html, renderProductionGuide } from "../../../frontend/src/components/production-guide.js";
import { batchPath, renderProductLots, renderPublicTimeline } from "../../../frontend/src/components/public-lots.js";
import { formatDateVN, formatNumberVN } from "../../../frontend/src/data/formatters.js";

function renderPage(product, { origin, path, title, eyebrow, attribution, cover, back, backLabel, body, script }) {
    const story = product.culturalStory || product.description;
    return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  ${metadata(origin, { path, title, description: title + " · " + product.name + " · " + attribution })}
  <link rel="icon" href="/public/favicon.svg">
  <link rel="stylesheet" href="/src/styles/main.css">
  <link rel="stylesheet" href="/src/styles/trace.css">
  <link rel="stylesheet" href="/src/styles/vcraft-v2-craft.css">
  <link rel="stylesheet" href="/src/styles/phase6-accessibility.css">
  ${script ? `<script type="module" src="${html(script)}" defer></script>` : ""}
</head>
<body>
  <a class="skip-link" href="#main-content">Đến nội dung chính</a>
  <header class="trace-header">
    <nav class="section-shell" aria-label="Điều hướng truy xuất">
      <a class="brand" href="${sitePaths.home}" aria-label="vCraft — Trang chủ"><img src="/public/favicon.svg" width="38" height="38" alt=""><span>vCraft</span></a>
      <a class="text-link" href="${html(back)}">${icon("left")} ${html(backLabel)}</a>
    </nav>
  </header>
  <main id="main-content" class="trace-main section-shell">
    <section class="trace-hero${cover ? " trace-hero-with-cover" : ""}" aria-labelledby="trace-title">
      <div class="trace-intro">
        <p class="eyebrow"><span></span> ${html(eyebrow)}</p>
        <h1 id="trace-title">${html(product.name)}</h1>
        ${story ? `<p class="trace-story">${html(story)}</p>` : ""}
        <dl class="trace-meta">
          <div><dt>Cơ sở</dt><dd>${html(attribution)}</dd></div>
        </dl>
      </div>
      ${cover ? `<img class="trace-cover" width="800" height="600" src="${html(cover)}" alt="${html(product.name)}" fetchpriority="high" referrerpolicy="no-referrer">` : ""}
    </section>
    ${body}
  </main>
</body>
</html>`;
}

export function renderProductProductionPage(product, reference, origin, { hasProductDetail = reference, lots = [], timeline } = {}) {
    const cover = normalizeGallery(product.mediaUrls, imageUrl)[0];
    return renderPage(product, {
        origin, path: "/trace/product/" + productTraceSegment(product.slug, reference),
        title: "Quy trình " + product.name,
        eyebrow: "Quy trình sản xuất",
        attribution: product.artisan.workshopName,
        cover,
        back: hasProductDetail ? productPagePath(product.slug, reference) : sitePaths.catalog,
        backLabel: hasProductDetail ? "Về chi tiết sản phẩm" : "Xem danh mục lụa tham khảo",
        body: (reference ? "" : renderProductLots(lots, timeline)) + renderProductionGuide(product, { reference, cover, showQr: true }),
    });
}

function renderProvenanceCertificate(batch) {
    const { product, batchCode } = batch;
    const stageCount = Array.isArray(batch.logs) ? batch.logs.length : 0;
    const statusText = batch.status === "COMPLETED" ? "Đã hoàn thành" : "Đang sản xuất";
    const quantity = Number(batch.totalQuantity);
    const hasQuantity = Number.isFinite(quantity) && quantity > 0;
    const sealPathId = "trace-seal-ring-" + String(batchCode).replace(/[^a-zA-Z0-9_-]/g, "");
    const facts = [
        ["Mã lô", batchCode],
        ["Sản phẩm", product.name],
        ["Xưởng chế tác", product.artisan.workshopName],
        ["Trạng thái", statusText],
        ["Số công đoạn ghi nhận", `${stageCount} công đoạn`],
    ];
    if (hasQuantity) facts.push(["Số lượng lô", `${formatNumberVN(quantity)} sản phẩm`]);
    if (batch.createdAt) facts.push(["Ngày lập lô", formatDateVN(batch.createdAt)]);
    if (batch.completedAt) facts.push(["Hoàn thành", formatDateVN(batch.completedAt)]);

    return `<section class="trace-certificate" aria-labelledby="trace-cert-title">
      <div class="trace-cert-head">
        <div class="trace-cert-heading">
          <p class="eyebrow"><span></span> Chứng thư xuất xứ số · Làng lụa Nha Xá</p>
          <h2 id="trace-cert-title">Xác thực nguồn gốc lô ${html(batchCode)}</h2>
          <p class="trace-cert-subtitle">Ghi nhận trực tiếp từ ${html(product.artisan.workshopName)} trên nền tảng triển lãm số vCraft.</p>
        </div>
        <figure class="trace-cert-seal">
          <svg class="trace-seal-svg" viewBox="0 0 132 132" width="118" height="118" aria-hidden="true">
            <defs>
              <path id="${sealPathId}" d="M 66,66 m -46,0 a 46,46 0 1,1 92,0 a 46,46 0 1,1 -92,0" />
            </defs>
            <circle cx="66" cy="66" r="61" fill="none" stroke="#9e1b24" stroke-width="3" />
            <circle cx="66" cy="66" r="55" fill="none" stroke="#9e1b24" stroke-width="1" stroke-dasharray="3 2" />
            <circle cx="66" cy="66" r="34" fill="rgba(158, 27, 36, 0.05)" stroke="#9e1b24" stroke-width="1.5" />
            <text fill="#9e1b24" font-size="8.2" font-weight="700" letter-spacing="1.15">
              <textPath href="#${sealPathId}" startOffset="50%" text-anchor="middle">CHỨNG THỰC NGUỒN GỐC · LÀNG LỤA NHA XÁ ·</textPath>
            </text>
            <rect x="40" y="49" width="52" height="34" rx="3" fill="none" stroke="#9e1b24" stroke-width="1.4" />
            <text x="66" y="64" text-anchor="middle" fill="#9e1b24" font-size="11.5" font-weight="700" letter-spacing="1">NHA XÁ</text>
            <line x1="47" y1="68.5" x2="85" y2="68.5" stroke="#9e1b24" stroke-width="1" />
            <text x="66" y="79" text-anchor="middle" fill="#9e1b24" font-size="8.5" font-weight="700" letter-spacing="0.8">vCraft</text>
          </svg>
          <figcaption>Bản xác thực điện tử · Tra cứu qua mã QR</figcaption>
        </figure>
      </div>
      <dl class="trace-cert-grid">
        ${facts.map(([label, value]) => `<div><dt>${html(label)}</dt><dd>${html(value)}</dd></div>`).join("")}
      </dl>
      <div class="trace-cert-actions">
        <button type="button" class="button button-primary trace-print-btn" data-print-certificate>In / Lưu chứng thư PDF</button>
        <span class="trace-print-note">Chọn “Lưu dưới dạng PDF” trong hộp thoại in để giữ bản gốc.</span>
      </div>
    </section>`;
}

export function renderBatchPage(batch, origin) {
    const { product, batchCode } = batch;
    const target = batchLandingUrl(batchCode);
    return renderPage(product, {
        origin, path: batchPath(batchCode), title: "Nhật ký lô " + batchCode + " · " + product.name,
        eyebrow: "Truy xuất nguồn gốc", attribution: product.artisan.workshopName,
        cover: normalizeGallery(product.mediaUrls, imageUrl)[0],
        back: "/trace/product/" + productTraceSegment(product.slug), backLabel: "Các lô cùng sản phẩm",
        script: "/src/trace-certificate.js",
        body: renderProvenanceCertificate(batch) + renderPublicTimeline(batch) + `<details class="production-qr" open><summary>QR lô ${html(batchCode)}</summary>
            <img width="180" height="180" alt="QR truy xuất lô" src="/api/traceability/batches/${encodeURIComponent(batchCode)}/qr">
            <p class="batch-target">Địa chỉ khi quét: ${html(target)}</p></details>`,
    });
}
