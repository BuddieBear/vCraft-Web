import { catalogImageUrl as imageUrl, normalizeGallery } from "../../../frontend/src/data/media-url.js";
import { metadata } from "./seo.js";
import { productPagePath, productTraceSegment, sitePaths } from "../../../frontend/src/site-paths.js";
import { icon } from "../../../frontend/src/components/ui.js";
import { qrTargetWarning } from "../../../frontend/src/data/qr-target.js";
import { batchLandingUrl } from "../config/trace-url.js";
import { escapeHtml as html, renderProductionGuide } from "../../../frontend/src/components/production-guide.js";
import { batchPath, renderProductLots, renderPublicTimeline } from "../../../frontend/src/components/public-lots.js";

function renderPage(product, { origin, path, title, eyebrow, attribution, cover, back, backLabel, body }) {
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
  <link rel="stylesheet" href="/src/styles/phase6-accessibility.css">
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

export function renderBatchPage(batch, origin) {
    const { product, batchCode } = batch;
    const target = batchLandingUrl(batchCode);
    const warning = qrTargetWarning(target);
    return renderPage(product, {
        origin, path: batchPath(batchCode), title: "Nhật ký lô " + batchCode + " · " + product.name,
        eyebrow: "Truy xuất nguồn gốc", attribution: product.artisan.workshopName,
        cover: normalizeGallery(product.mediaUrls, imageUrl)[0],
        back: "/trace/product/" + productTraceSegment(product.slug), backLabel: "Các lô cùng sản phẩm",
        body: renderPublicTimeline(batch) + `<details class="production-qr" open><summary>QR lô ${html(batchCode)}</summary>
            <img width="180" height="180" alt="QR truy xuất lô" src="/api/traceability/batches/${encodeURIComponent(batchCode)}/qr">
            <p class="batch-target">Địa chỉ khi quét: ${html(target)}</p>${warning ? `<p class="batch-warnings">${html(warning)}</p>` : ""}</details>`,
    });
}
