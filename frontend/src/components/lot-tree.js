import { batchQr } from "./batch-qr.js";
import { batchPath } from "./public-lots.js";
import { saleUnitLabel } from "../data/display-labels.js";
import { formatDateVN, formatNumberVN } from "../data/formatters.js";
import { productPagePath } from "../site-paths.js";

/**
 * Group public lots into the 3-level hierarchy:
 * Workshop/Artisan → Product → Lots (each lot links to its stage timeline & QR code).
 */
export function groupLotsByWorkshopAndProduct(lots = []) {
  const workshops = new Map();
  for (const lot of lots) {
    if (!lot?.batchCode) continue;
    const workshopName = lot.product?.artisan?.workshopName?.trim() || "Xưởng làng lụa Nha Xá";
    const workshopKey = lot.product?.artisan?.id || workshopName;
    if (!workshops.has(workshopKey)) {
      workshops.set(workshopKey, { id: workshopKey, workshopName, products: new Map() });
    }
    const workshop = workshops.get(workshopKey);
    const productName = lot.product?.name?.trim() || "Sản phẩm lụa Nha Xá";
    const productKey = lot.product?.id || lot.product?.slug || productName;
    if (!workshop.products.has(productKey)) {
      workshop.products.set(productKey, {
        id: productKey,
        name: productName,
        slug: lot.product?.slug || "",
        saleUnit: lot.product?.saleUnit || null,
        lots: [],
      });
    }
    workshop.products.get(productKey).lots.push(lot);
  }
  return [...workshops.values()].map(workshop => ({
    id: workshop.id,
    workshopName: workshop.workshopName,
    products: [...workshop.products.values()].map(product => ({
      ...product,
      lots: [...product.lots].sort((a, b) => a.batchCode.localeCompare(b.batchCode, "vi")),
    })),
  }));
}

function lotQuantityText(lot, saleUnit) {
  if (!Number.isFinite(Number(lot.totalQuantity)) || Number(lot.totalQuantity) <= 0) return "";
  const unit = saleUnit ? " " + saleUnitLabel(saleUnit) : " sản phẩm";
  return `${formatNumberVN(Number(lot.totalQuantity))}${unit}`;
}

export function renderPublicLotTree(lots = []) {
  const groups = groupLotsByWorkshopAndProduct(lots);
  const section = document.createElement("section");
  section.className = "public-lot-tree";
  section.setAttribute("aria-labelledby", "lot-tree-heading");

  const header = document.createElement("div");
  header.className = "lot-tree-heading";
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.innerHTML = "<span></span>Cấu trúc truy xuất nguồn gốc";
  const title = document.createElement("h2");
  title.id = "lot-tree-heading";
  title.textContent = "Sơ đồ xưởng → sản phẩm → lô sản xuất";
  const desc = document.createElement("p");
  desc.className = "lot-tree-lead";
  desc.textContent = "Mỗi sản phẩm có thể gồm nhiều lô sản xuất. Mỗi lô sở hữu một nhật ký công đoạn riêng và một mã QR dùng chung cho toàn bộ sản phẩm trong lô đó.";
  header.append(eyebrow, title, desc);
  section.append(header);

  const tree = document.createElement("div");
  tree.className = "lot-tree";

  for (const workshop of groups) {
    const wsNode = document.createElement("article");
    wsNode.className = "lot-tree-workshop";

    const wsHead = document.createElement("header");
    wsHead.className = "lot-tree-workshop-head";
    const wsTag = document.createElement("span");
    wsTag.className = "lot-tree-node-tag";
    wsTag.textContent = "Nghệ nhân / Xưởng";
    const wsName = document.createElement("h3");
    wsName.textContent = workshop.workshopName;
    wsHead.append(wsTag, wsName);
    wsNode.append(wsHead);

    const productList = document.createElement("div");
    productList.className = "lot-tree-products";

    for (const product of workshop.products) {
      const prodNode = document.createElement("section");
      prodNode.className = "lot-tree-product";

      const prodHead = document.createElement("div");
      prodHead.className = "lot-tree-product-head";
      const prodTitle = document.createElement("h4");
      if (product.slug) {
        const prodLink = document.createElement("a");
        prodLink.className = "text-link";
        prodLink.href = productPagePath(product.slug);
        prodLink.textContent = product.name;
        prodTitle.append(prodLink);
      } else {
        prodTitle.textContent = product.name;
      }
      const lotCountBadge = document.createElement("span");
      lotCountBadge.className = "lot-tree-count";
      lotCountBadge.textContent = `${product.lots.length} lô công khai`;
      prodHead.append(prodTitle, lotCountBadge);
      prodNode.append(prodHead);

      const batchGrid = document.createElement("div");
      batchGrid.className = "lot-tree-batches";

      for (const lot of product.lots) {
        const card = document.createElement("div");
        card.className = "lot-tree-card";

        const cardHead = document.createElement("div");
        cardHead.className = "lot-tree-card-head";
        const codeEl = document.createElement("strong");
        const qty = lotQuantityText(lot, product.saleUnit);
        codeEl.textContent = qty ? `Lô ${lot.batchCode} · ${qty}` : `Lô ${lot.batchCode}`;
        const statusEl = document.createElement("span");
        statusEl.className = "lot-tree-status " + (lot.status === "COMPLETED" ? "is-done" : "is-active");
        statusEl.textContent = lot.status === "COMPLETED" ? "Đã hoàn thành" : "Đang sản xuất";
        cardHead.append(codeEl, statusEl);
        card.append(cardHead);

        const branches = document.createElement("div");
        branches.className = "lot-tree-branches";

        // Branch 1: Nhật ký lô (stage chain)
        const journalBranch = document.createElement("div");
        journalBranch.className = "lot-tree-branch";
        const journalLabel = document.createElement("p");
        journalLabel.className = "lot-tree-branch-title";
        journalLabel.textContent = `Nhật ký lô (${lot.logCount ?? lot.logs?.length ?? 0} công đoạn)`;
        journalBranch.append(journalLabel);

        const stages = Array.isArray(lot.logs) ? lot.logs : [];
        if (stages.length) {
          const chain = document.createElement("ol");
          chain.className = "lot-stage-chain";
          for (const stage of stages) {
            const li = document.createElement("li");
            const step = document.createElement("span");
            step.className = "lot-stage-name";
            step.textContent = stage.stageTitle;
            li.append(step);
            if (stage.loggedAt) {
              const date = document.createElement("time");
              date.textContent = formatDateVN(stage.loggedAt);
              li.append(date);
            }
            chain.append(li);
          }
          journalBranch.append(chain);
        }
        const detailLink = document.createElement("a");
        detailLink.className = "text-link lot-tree-open-link";
        detailLink.href = batchPath(lot.batchCode);
        detailLink.textContent = `Xem chi tiết lô ${lot.batchCode} →`;
        journalBranch.append(detailLink);

        // Branch 2: QR lô (public scan-only; download/print is workshop-only)
        const qrBranch = document.createElement("div");
        qrBranch.className = "lot-tree-branch lot-tree-qr-branch";
        const qrLabel = document.createElement("p");
        qrLabel.className = "lot-tree-branch-title";
        qrLabel.textContent = `QR lô ${lot.batchCode}`;
        const qrWidget = batchQr(lot.batchCode, { label: `Quét mã QR lô ${lot.batchCode}`, forWorkshop: false });
        qrBranch.append(qrLabel, qrWidget);

        branches.append(journalBranch, qrBranch);
        card.append(branches);
        batchGrid.append(card);
      }

      prodNode.append(batchGrid);
      productList.append(prodNode);
    }

    wsNode.append(productList);
    tree.append(wsNode);
  }

  section.append(tree);
  return section;
}
