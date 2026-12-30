import { request, requestPng } from "../api/http.js";
import { qrTargetWarning } from "../data/qr-target.js";

// forWorkshop: only the lot's workshop prints labels, so only it gets Download/Print buttons and LAN warnings.
export function batchQr(code, { label, forWorkshop = false } = {}) {
  const details = document.createElement("details");
  details.className = "batch-qr";
  const workshopActions = forWorkshop
    ? `<div class="batch-actions">
      <button class="button button-outline" type="button" data-qr-download disabled>Tải PNG</button>
      <button class="button button-outline" type="button" data-qr-print disabled>In tem QR</button>
    </div>`
    : "";
  details.innerHTML = `<summary>Xem mã QR</summary>
    <p class="field-hint">Mã QR riêng của lô này: người quét mở nhật ký lô, không phải trang giới thiệu sản phẩm.</p>
    <p class="batch-target" hidden></p>
    <ul class="batch-warnings" hidden></ul>
    <img width="180" height="180" decoding="async" alt="" hidden>
    ${workshopActions}
    <p class="batch-feedback" role="status"></p>`;
  const image = details.querySelector("img");
  const downloadBtn = details.querySelector("[data-qr-download]");
  const printBtn = details.querySelector("[data-qr-print]");
  const status = details.querySelector("[role=status]");
  const target = details.querySelector(".batch-target");
  const warnings = details.querySelector(".batch-warnings");
  details.querySelector("summary").textContent = label || "Xem mã QR";
  const batchApi = `/traceability/batches/${encodeURIComponent(code)}`;
  const path = batchApi + "/qr";
  image.alt = `Mã QR truy xuất lô ${code}`;
  let previewUrl;
  let landingUrl = "";
  let loading = false;

  function setActionsDisabled(disabled) {
    if (downloadBtn) downloadBtn.disabled = disabled;
    if (printBtn) printBtn.disabled = disabled;
  }

  details.addEventListener("toggle", () => {
    if (!details.open) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = undefined;
      image.removeAttribute("src");
      image.hidden = true;
      target.hidden = true;
      warnings.hidden = true;
      setActionsDisabled(true);
      return;
    }
    if (loading || image.hasAttribute("src")) return;
    status.textContent = "Đang tải mã QR…";
    loading = true;
    // The address and warnings come first, so nobody downloads a code without seeing them.
    Promise.all([requestPng(path), request(batchApi + "/timeline")]).then(([blob, { data }]) => {
      if (details.open) {
        landingUrl = data.landingUrl || "";
        target.textContent = "Địa chỉ khi quét: " + landingUrl;
        target.hidden = false;
        const problems = [
          !data.logs.length && "Nhật ký lô chưa có công đoạn nào. Bạn vẫn in được, nhưng người quét lúc này chỉ thấy nhật ký trống.",
          forWorkshop && qrTargetWarning(landingUrl),
        ].filter(Boolean);
        warnings.replaceChildren(...problems.map(text => Object.assign(document.createElement("li"), { textContent: text })));
        warnings.hidden = !problems.length;
        previewUrl = URL.createObjectURL(blob);
        image.src = previewUrl;
      }
    }).catch(() => {
      status.textContent = "Chưa tải được mã QR. Đóng rồi mở lại để thử lại.";
    }).finally(() => { loading = false; });
  });
  image.addEventListener("load", () => {
    image.hidden = false;
    status.textContent = "";
    setActionsDisabled(false);
  });
  image.addEventListener("error", () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    image.removeAttribute("src");
    image.hidden = true;
    setActionsDisabled(true);
    status.textContent = "Chưa tải được mã QR. Đóng rồi mở lại để thử lại.";
  });
  downloadBtn?.addEventListener("click", async () => {
    setActionsDisabled(true);
    status.textContent = "";
    try {
      const url = URL.createObjectURL(await requestPng(path));
      const link = document.createElement("a");
      link.href = url;
      link.download = `vcraft-${code}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      status.textContent = "Không tải được tệp PNG. Hãy thử lại.";
    } finally {
      setActionsDisabled(!image.hasAttribute("src"));
    }
  });
  printBtn?.addEventListener("click", () => {
    if (!previewUrl) return;
    const escapeText = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[ch]);
    const win = window.open("", "_blank", "width=460,height=560");
    if (!win) {
      status.textContent = "Trình duyệt đang chặn cửa sổ in. Hãy cho phép popup hoặc bấm Tải PNG.";
      return;
    }
    // CSP (style-src 'self') drops style blocks in this window; style attributes are allowed.
    win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Tem QR lô ${escapeText(code)}</title></head>
      <body style="font-family:system-ui,sans-serif;text-align:center;padding:28px;color:#281917"><h1 style="font-size:20px;margin:0 0 12px">vCraft · Lô ${escapeText(code)}</h1><img style="width:240px;height:240px;border:1px solid #d5c8b5;padding:8px" src="${escapeText(previewUrl)}" alt="QR lô ${escapeText(code)}"><p style="font-size:12px;word-break:break-all;margin:10px 0 0">${escapeText(landingUrl)}</p></body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 200);
  });
  return details;
}
