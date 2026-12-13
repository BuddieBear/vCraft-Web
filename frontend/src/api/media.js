import { getSessionToken, request } from "./http.js";
import { validateImageFiles } from "../data/upload-validation.js";

// Các form kiểm tra tệp và điều kiện lưu trước khi gửi multipart.
export async function uploadImages(files, { batchId, signal } = {}) {
  const images = Array.from(files).filter(file => file?.name);
  if (!images.length) return [];
  const body = new FormData();
  for (const file of images) body.append("images", file);
  const query = batchId == null ? "" : "?batchId=" + encodeURIComponent(batchId);
  const { data } = await request("/media/images" + query, { method: "POST", auth: true, body, signal });
  if (!Array.isArray(data?.urls) || data.urls.length !== images.length ||
      data.urls.some(url => typeof url !== "string" || !url.trim())) {
    throw new Error("Máy chủ chưa trả về đủ đường dẫn ảnh. Vui lòng thử lại.");
  }
  return data.urls;
}

// Mỗi ô ảnh giữ riêng kết quả để thử lưu lại mà không tải lên lần nữa.
export function createAttachmentUploader(field, { batchId } = {}) {
  let previous;
  return async files => {
    const selected = Array.from(files).filter(file => file?.name);
    if (!selected.length) {
      previous = undefined;
      return [];
    }
    const session = getSessionToken();
    if (previous && session === previous.session && selected.length === previous.files.length &&
        selected.every((file, i) => file === previous.files[i])) return previous.urls;

    function checkSession() {
      if (session !== getSessionToken()) throw new DOMException("Phiên đã thay đổi.", "AbortError");
    }
    try {
      await validateImageFiles(selected);
      checkSession();
      const urls = await uploadImages(selected, { batchId });
      checkSession();
      previous = { session, files: selected, urls };
      return urls;
    } catch (error) {
      if (error.name === "AbortError") throw error;
      throw Object.assign(error, { fields: [{ name: field, message: error.message }] });
    }
  };
}
