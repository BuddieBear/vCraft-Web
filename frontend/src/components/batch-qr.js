import { request, requestPng } from "../api/http.js";
import { qrTargetWarning } from "../data/qr-target.js";

// forWorkshop: only the lot's workshop prints labels, so only it is told the address is unusable.
export function batchQr(code, { label, forWorkshop = false } = {}) {
  const details = document.createElement("details");
  details.className = "batch-qr";
  details.innerHTML = `<summary>Xem mã QR</summary>
    <p class="field-hint">Mã QR riêng của lô này: người quét mở nhật ký lô, không phải trang giới thiệu sản phẩm.</p>
    <p class="batch-target" hidden></p>
    <ul class="batch-warnings" hidden></ul>
    <img width="180" height="180" decoding="async" alt="" hidden>
    <div class="batch-actions">
      <button class="button button-outline" type="button" disabled>Tải PNG</button>
    </div>
    <p class="batch-feedback" role="status"></p>`;
  const image = details.querySelector("img");
  const button = details.querySelector("button");
  const status = details.querySelector("[role=status]");
  const target = details.querySelector(".batch-target");
  const warnings = details.querySelector(".batch-warnings");
  details.querySelector("summary").textContent = label || "Xem mã QR";
  const batchApi = `/traceability/batches/${encodeURIComponent(code)}`;
  const path = batchApi + "/qr";
  image.alt = `Mã QR truy xuất lô ${code}`;
  let previewUrl;
  let loading = false;

  details.addEventListener("toggle", () => {
    if (!details.open) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = undefined;
      image.removeAttribute("src");
      image.hidden = true;
      target.hidden = true;
      warnings.hidden = true;
      button.disabled = true;
      return;
    }
    if (loading || image.hasAttribute("src")) return;
    status.textContent = "Đang tải mã QR…";
    loading = true;
    // The address and warnings come first, so nobody downloads a code without seeing them.
    Promise.all([requestPng(path), request(batchApi + "/timeline")]).then(([blob, { data }]) => {
      if (details.open) {
        target.textContent = "Địa chỉ khi quét: " + data.landingUrl;
        target.hidden = false;
        const problems = [
          !data.logs.length && "Nhật ký lô chưa có công đoạn nào. Bạn vẫn in được, nhưng người quét lúc này chỉ thấy nhật ký trống.",
          forWorkshop && qrTargetWarning(data.landingUrl),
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
    button.disabled = false;
  });
  image.addEventListener("error", () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
    image.removeAttribute("src");
    image.hidden = true;
    button.disabled = true;
    status.textContent = "Chưa tải được mã QR. Đóng rồi mở lại để thử lại.";
  });
  button.addEventListener("click", async () => {
    button.disabled = true;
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
      button.disabled = !image.hasAttribute("src");
    }
  });
  return details;
}
