import { getSessionToken, request } from "./http.js";
import { validateImageFiles } from "../data/upload-validation.js";
import { wholesaleImageParts } from "../data/wholesale-media.js";

// Các form kiểm tra tệp và điều kiện lưu trước khi gửi multipart.
export async function uploadImages(files, { batchId, scope, signal } = {}) {
  const images = Array.from(files).filter(file => file?.name);
  if (!images.length) return [];
  const body = new FormData();
  for (const file of images) body.append("images", file);
  const query = new URLSearchParams();
  if (batchId != null) query.set("batchId", batchId);
  if (scope) query.set("scope", scope);
  const { data } = await request("/media/images" + (query.size ? "?" + query : ""), { method: "POST", auth: true, body, signal });
  if (!Array.isArray(data?.urls) || data.urls.length !== images.length ||
      data.urls.some(url => typeof url !== "string" || !url.trim() ||
        (scope === "wholesale" && wholesaleImageParts(url)?.legacy !== false))) {
    throw new Error("Máy chủ chưa trả về đủ đường dẫn ảnh. Vui lòng thử lại.");
  }
  return data.urls;
}

// Mỗi ô ảnh giữ riêng kết quả để thử lưu lại mà không tải lên lần nữa.
export function createAttachmentUploader(field, options) {
  let previous;
  let latest;
  const pending = new Set();

  return async files => {
    const selected = Array.from(files).filter(file => file?.name);
    if (!selected.length) {
      previous = undefined;
      latest = undefined;
      pending.clear();
      return [];
    }

    const session = getSessionToken();
    const entry = [...pending].find(item =>
      item.session === session &&
      item.files.length === selected.length &&
      item.files.every((file, index) => file === selected[index]));

    if (entry) {
      latest = entry;
      return entry.promise;
    }

    if (previous && session === previous.session && selected.length === previous.files.length &&
        selected.every((file, index) => file === previous.files[index])) {
      latest = undefined;
      return previous.urls;
    }

    const next = { session, files: selected, promise: undefined };
    pending.add(next);
    latest = next;

    next.promise = (async () => {
      try {
        await validateImageFiles(selected);
        if (session !== getSessionToken()) throw new DOMException("Phiên đã thay đổi.", "AbortError");
        const urls = await uploadImages(selected, options);
        if (session !== getSessionToken()) throw new DOMException("Phiên đã thay đổi.", "AbortError");

        if (latest === next) previous = { session, files: selected, urls };
        return urls;
      } catch (error) {
        if (error.name === "AbortError") throw error;
        throw Object.assign(error, { fields: [{ name: field, message: error.message }] });
      } finally {
        pending.delete(next);
      }
    })();

    return next.promise;
  };
}
