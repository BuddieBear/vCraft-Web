import { request } from "../api/http.js";
import { bindFormErrors, clearFormErrors, showFormErrors } from "../components/form-errors.js";
import { keepFocus } from "../components/ui.js";
import { validateImageFiles } from "../data/upload-validation.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { formatNumberVN } from "../data/formatters.js";

const maxComment = 10000;
let nextForm = 0;

function targetKey({ targetType, productId, artisanId }) {
  return targetType + ":" + (targetType === "PRODUCT" ? productId : artisanId);
}

export function reviewForm(order, orderKey, items) {
  const targets = new Map();
  for (const { productId, productName, artisanId, workshopName } of items) {
    if (productId) targets.set("PRODUCT:" + productId, { name: "Sản phẩm · " + productName, targetType: "PRODUCT", productId, artisanId });
    targets.set("ARTISAN:" + artisanId, { name: "Xưởng · " + workshopName, targetType: "ARTISAN", artisanId });
  }
  for (const review of order.reviews || []) targets.delete(targetKey(review));
  if (!targets.size) return null;

  const details = document.createElement("details");
  details.className = "order-review";
  const countId = "review-comment-count-" + ++nextForm;
  details.innerHTML = `
    <summary>Viết đánh giá</summary>
    <form class="account-form" novalidate>
      <label>Đối tượng đánh giá<select name="target" required></select></label>
      <label>Số sao<select name="rating" required>
        <option value="5">5 sao — Rất hài lòng</option>
        <option value="4">4 sao — Hài lòng</option>
        <option value="3">3 sao — Bình thường</option>
        <option value="2">2 sao — Chưa tốt</option>
        <option value="1">1 sao — Không hài lòng</option>
      </select></label>
      <label>Nhận xét<textarea name="comment" required maxlength="${maxComment}" aria-describedby="${countId}"></textarea></label>
      <p class="field-hint" id="${countId}"></p>
      <label>Ảnh đính kèm (tùy chọn, tối đa 4 ảnh)
        <input name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple>
      </label>
      <p role="status"></p>
      <button class="button button-primary" type="submit">Gửi đánh giá</button>
    </form>`;
  const form = details.querySelector("form");
  const choice = form.elements.namedItem("target");
  const commentField = form.elements.namedItem("comment");
  const imageField = form.elements.namedItem("images");
  const count = form.querySelector("#" + countId);
  const status = form.querySelector("[role=status]");
  const submit = form.querySelector("button");
  let upload;
  const submitting = createSubmitGuard();
  bindFormErrors(form);
  const updateCount = () => { count.textContent = `${formatNumberVN(commentField.value.length)} / 10.000 ký tự`; };
  commentField.addEventListener("input", updateCount);
  imageField.addEventListener("change", () => { upload = undefined; });
  updateCount();
  for (const [id, { name }] of targets) choice.add(new Option(name, id));

  async function uploadImages(files) {
    if (!files.length) return [];
    if (upload && files.length === upload.files.length && files.every((file, index) => file === upload.files[index])) return upload.urls;
    await validateImageFiles(files, { maxCount: 4 });
    const formData = new FormData();
    for (const file of files) formData.append("images", file);
    const { data } = await request("/media/images", { method: "POST", auth: true, body: formData });
    upload = { files, urls: data.urls };
    return upload.urls;
  }

  function completeTarget(option, message) {
    targets.delete(option.value);
    option.remove();
    commentField.value = imageField.value = "";
    upload = undefined;
    updateCount();
    status.textContent = message;
    if (!targets.size) {
      details.querySelector("summary").textContent = "Đã gửi đánh giá";
      form.replaceChildren(status);
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting.pending) return;
    const option = choice.selectedOptions[0];
    if (!option || submit.disabled) return;
    clearFormErrors(form);
    status.textContent = "";
    const { name, ...target } = targets.get(option.value);
    const rawComment = commentField.value;
    const rating = Number(form.elements.namedItem("rating").value);
    const errors = [];
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.push({ name: "rating", message: "Chọn mức đánh giá nguyên từ 1 đến 5 sao." });
    if (!rawComment.trim()) errors.push({ name: "comment", message: "Nhập nhận xét trước khi gửi." });
    else if (rawComment.length > maxComment) errors.push({ name: "comment", message: "Nhận xét không được vượt quá 10.000 ký tự." });
    if (showFormErrors(form, errors)) return;
    const restoreFocus = keepFocus(choice, status);
    const files = Array.from(imageField.files);
    try {
      await submitting.run(submit, async ({ setLabel }) => {
        let mediaUrls;
        try { mediaUrls = await uploadImages(files); }
        catch (error) { throw Object.assign(error, { fields: [{ name: "images", message: error.message }] }); }
        setLabel("Đang gửi đánh giá…");
        await request("/reviews", {
          method: "POST", auth: true,
          body: { ...target, [orderKey]: order.id, rating, comment: rawComment.trim(), mediaUrls },
        });
      }, {
        inert: form, statusEl: status, pendingLabel: files.length ? "Đang tải ảnh…" : "Đang gửi đánh giá…",
      });
      completeTarget(option, "Đã gửi đánh giá cho " + name + ".");
    } catch (error) {
      status.textContent = "";
      if (error.status === 409 && error.code === "REVIEW_ALREADY_EXISTS") completeTarget(option, error.message);
      else if (!showFormErrors(form, error.fields?.map(field => field.name === "mediaUrls" || field.name.startsWith("mediaUrls.")
        ? { ...field, name: "images" } : field))) status.textContent = error.message;
    } finally {
      restoreFocus();
    }
  });
  return details;
}
