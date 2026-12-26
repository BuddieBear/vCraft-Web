import { getSessionToken, onSessionChange, requestBlob } from "../../api/http.js";
import { createAttachmentUploader } from "../../api/media.js";
import { publicMediaUrl } from "../../data/media-url.js";
import { wholesaleImageParts } from "../../data/wholesale-media.js";
import { get, paragraph, write } from "./view.js";

export const draftImageAudience = "Chỉ người tạo bản nháp xem được ảnh tải lên.";
export const bidImageAudience = "Xưởng chào giá và người mua xem được ảnh tải lên.";

export function quoteImageAudience(status) {
  if (status === "DRAFT") return draftImageAudience;
  if (status === "PENDING_DISPATCH") return "Người mua và Ban quản lý xem được ảnh tải lên.";
  return "Người mua, Ban quản lý và các xưởng đủ điều kiện xem được ảnh tải lên.";
}

export function publicImageLink(value) {
  const address = publicMediaUrl(value);
  if (!address || !/^https?:\/\//i.test(address)) return null;
  const url = new URL(address);
  if (url.origin === globalThis.location?.origin) {
    try {
      if (/^\/+(?:api|uploads)(?:[\/\\]|$)/i.test(decodeURIComponent(url.pathname))) return null;
    } catch { return null; }
  }
  return address;
}

export async function saveDraftAttachments(id, expectedVersion, attachmentUrls, signal) {
  const path = "/wholesale/quotes/" + encodeURIComponent(id);
  try {
    await write(path + "/attachments", { attachmentUrls, expectedVersion }, "PATCH");
  } catch (error) {
    // A previous PATCH may have committed before the browser received the reply.
    if (error.code !== "DRAFT_CHANGED" || signal?.aborted) throw error;
    const current = await get(path, signal);
    if (current.status !== "DRAFT" || current.revision !== expectedVersion + 1 ||
        current.attachmentUrls.length !== attachmentUrls.length ||
        !current.attachmentUrls.every((url, i) => url === attachmentUrls[i])) throw error;
  }
}

function sourceLabel(url) {
  if (/^https?:\/\//i.test(url)) return "Liên kết công khai";
  if (typeof url === "string" && url.startsWith("/uploads/")) return "Tệp tải lên công khai";
  return "Tệp tải lên";
}

function bindPrivatePreview(link, image, url, entry, signal) {
  const status = paragraph("");
  status.setAttribute("role", "status");
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "text-button";
  retry.textContent = "Thử tải lại ảnh";
  retry.hidden = true;
  entry.append(status, retry);
  let objectUrl;
  let loading = false;

  function clear() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
    image.removeAttribute("src");
    link.removeAttribute("href");
    link.hidden = true;
  }

  function showError() {
    clear();
    status.textContent = "Chưa tải được ảnh.";
    retry.hidden = false;
  }

  async function load() {
    if (signal.aborted || loading || !getSessionToken()) return;
    loading = true;
    status.textContent = "Đang tải ảnh…";
    retry.hidden = true;
    try {
      const { blob, contentType } = await requestBlob(url.slice(4), { auth: true, accept: "image/webp", signal });
      if (signal.aborted) return;
      if (contentType.toLowerCase().split(";")[0].trim() !== "image/webp" || !blob.size) {
        showError();
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      link.href = objectUrl;
      image.src = objectUrl;
      link.hidden = false;
      status.textContent = "";
    } catch {
      if (!signal.aborted) showError();
    } finally {
      loading = false;
    }
  }
  link.hidden = true;
  retry.addEventListener("click", load);
  image.addEventListener("error", () => { if (objectUrl) showError(); });
  signal.addEventListener("abort", () => {
    clear();
    status.textContent = "";
    retry.hidden = true;
  }, { once: true });
  load();
}

export function imageGallery(urls, label, audience, signal) {
  const gallery = document.createElement("div");
  gallery.className = "bid-sample-gallery";
  const session = getSessionToken();
  const lifetime = new AbortController();
  const previewSignal = AbortSignal.any([signal, lifetime.signal]);
  let privatePreviews = false;
  for (const [index, url] of (urls ?? []).entries()) {
    const protectedImage = Boolean(wholesaleImageParts(url));
    const publicUrl = protectedImage ? null : publicImageLink(url) ||
      (typeof url === "string" && url.startsWith("/uploads/") && publicMediaUrl(url));
    if (!publicUrl && (!protectedImage || !session || previewSignal.aborted)) continue;
    const entry = document.createElement("figure");
    const caption = document.createElement("figcaption");
    const description = `${label} ${index + 1}`;
    caption.textContent = `${description} · ${sourceLabel(url)}`;
    if (protectedImage) caption.append(document.createTextNode(" " + audience));
    const link = document.createElement("a");
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const image = document.createElement("img");
    image.width = 150;
    image.height = 113;
    image.alt = description;
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    link.append(image);
    entry.append(link, caption);
    gallery.append(entry);
    if (protectedImage) {
      privatePreviews = true;
      bindPrivatePreview(link, image, url, entry, previewSignal);
    } else {
      link.href = publicUrl;
      image.src = publicUrl;
    }
  }
  if (privatePreviews && !previewSignal.aborted) {
    const unsubscribe = onSessionChange(() => lifetime.abort());
    previewSignal.addEventListener("abort", unsubscribe, { once: true });
  }
  return gallery;
}

export function mountImageSelection(slot, field, { urls = [], externalField, signal, onChange } = {}) {
  const upload = createAttachmentUploader(field.name, { scope: "wholesale", signal });
  const entries = document.createElement("ul");
  const count = paragraph("");
  count.setAttribute("role", "status");
  const clearFiles = document.createElement("button");
  clearFiles.type = "button";
  clearFiles.className = "text-button";
  clearFiles.textContent = "Bỏ các tệp mới chọn";
  clearFiles.addEventListener("click", () => {
    field.value = "";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    field.focus();
  });
  slot.append(entries, count, clearFiles);
  let removed, saved;

  const externalAddress = () => externalField?.value.trim() ?? "";
  const isDirty = () => removed.size > 0 || field.files.length > 0 || Boolean(externalAddress());

  function sync() {
    const total = saved.length - removed.size + field.files.length + Number(Boolean(externalAddress()));
    count.textContent = total > 4 && saved.length > 4
      ? `${total} ảnh từ hồ sơ cũ. Có thể giữ hoặc gỡ. Khi thêm ảnh, tổng số tối đa là 4.`
      : `${total}/4 ảnh đã chọn`;
    clearFiles.hidden = !field.files.length;
    onChange?.(isDirty());
  }

  function reset(nextUrls) {
    saved = [...nextUrls];
    removed = new Set();
    entries.hidden = !saved.length;
    entries.replaceChildren(...saved.map((url, index) => {
      const item = document.createElement("li");
      const label = `Ảnh ${index + 1} · ${sourceLabel(url)}`;
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "text-button";
      function update() {
        const action = removed.has(index) ? "Giữ lại" : "Gỡ";
        toggle.textContent = action;
        toggle.setAttribute("aria-label", action + " " + label);
      }
      toggle.addEventListener("click", () => {
        if (!removed.delete(index)) removed.add(index);
        update();
        field.dispatchEvent(new Event("change", { bubbles: true }));
      });
      update();
      item.append(document.createTextNode(label + " "), toggle);
      return item;
    }));
    field.value = "";
    if (externalField) externalField.value = "";
    sync();
  }

  async function collect(values) {
    const retained = saved.filter((_url, index) => !removed.has(index));
    const files = values.getAll(field.name).filter(file => file.name);
    const rawAddress = externalField && values.get(externalField.name)?.trim();
    const address = rawAddress && publicImageLink(rawAddress);
    if (rawAddress && !address) {
      const message = "Liên kết ảnh mẫu không hợp lệ.";
      throw Object.assign(new Error(message), { fields: [{ name: externalField.name, message }] });
    }
    if ((files.length || address) && retained.length + files.length + Number(Boolean(address)) > 4) {
      const message = "Chỉ đính kèm tối đa 4 ảnh, kể cả ảnh đã lưu và liên kết.";
      throw Object.assign(new Error(message), { fields: [{ name: field.name, message }] });
    }
    return [...retained, ...await upload(files), ...(address ? [rawAddress] : [])];
  }

  reset(urls);
  field.addEventListener("change", sync);
  externalField?.addEventListener("input", sync);
  return { collect, reset, isDirty };
}
