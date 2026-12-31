import { mountMoneyPreview } from "../../components/money-preview.js";
import { mountQuickPicks, quantityPicks } from "../../components/quick-picks.js";
import { bidDeadlineError, quoteBudgetError, quoteBudgetMax, quoteDeadlineError, validFutureOrTodayDate, validPositiveAmount, vietnamToday } from "../../data/input-values.js";
import { weaveTypes } from "../../data/weave-types.js";

export const quoteOptionalFields = `
  <details class="quote-optional-panel">
    <summary>Tùy chọn thêm</summary>
    <label>Hạn nhận báo giá (tùy chọn, bỏ trống thì nhận đến ngày cần hàng)<input name="bidDeadline" type="date"></label>
    <label>Ngân sách tối đa (đồng, tùy chọn)<input name="maxBudget" type="number" min="0.01" max="999999999999.99" step="0.01" placeholder="Bỏ trống nếu không giới hạn"></label>
  </details>`;

export const quoteDetailFields = `
  <div class="quote-pair">
    <label>Sản phẩm cần đặt<input name="title" required maxlength="255" placeholder="Ví dụ: Khăn lụa in logo"></label>
    <label>Loại lụa<select name="preferredWeaveType"><option value="">Chọn loại lụa</option>${Object.entries(weaveTypes).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label>
  </div>
  <div class="quote-pair">
    <div class="quote-qty-cell"><label>Số lượng<input name="targetQuantity" type="number" min="1" max="2147483647" step="1" required></label></div>
    <label>Ngày cần hàng<input name="deadline" type="date" required></label>
  </div>
  ${quoteOptionalFields}`;

export const quoteSpecificationsField = `<label>Ghi chú và quy cách<textarea name="specifications" rows="3" required maxlength="10000" placeholder="Ví dụ: khăn xanh chàm, 80 × 180 cm, in logo ở góc khăn"></textarea></label>`;

export function quoteDetails(values, priceNote = "") {
  function invalid(name, message) {
    throw Object.assign(new Error(message), { fields: [{ name, message }] });
  }
  const title = values.get("title").trim();
  if (!title) invalid("title", "Nhập tên sản phẩm cần đặt.");
  const notes = values.get("specifications").trim();
  if (!notes) invalid("specifications", "Nhập ghi chú hoặc quy cách của sản phẩm cần đặt.");
  if (priceNote.length + notes.length > 10000) {
    invalid("specifications", "Ghi chú và thông tin mẫu không được vượt quá 10.000 ký tự.");
  }
  const deadline = values.get("deadline");
  if (!validFutureOrTodayDate(deadline)) invalid("deadline", quoteDeadlineError);
  const bidDeadline = values.get("bidDeadline") || null;
  if (bidDeadline && (!validFutureOrTodayDate(bidDeadline) || bidDeadline > deadline)) invalid("bidDeadline", bidDeadlineError);
  const maxBudget = values.get("maxBudget")?.trim() || null;
  if (maxBudget && !validPositiveAmount(maxBudget, quoteBudgetMax)) invalid("maxBudget", quoteBudgetError);
  return {
    title, specifications: priceNote + notes, deadline, bidDeadline,
    targetQuantity: Number(values.get("targetQuantity")),
    maxBudget, preferredWeaveType: values.get("preferredWeaveType") || null,
  };
}

export function mountQuoteDetailFields(form) {
  const updateMoney = mountMoneyPreview(form.elements.namedItem("maxBudget"), { label: "Ngân sách tối đa" });
  const deadline = form.elements.namedItem("deadline");
  deadline.min = vietnamToday();
  deadline.dataset.minMessage = quoteDeadlineError;
  const bidDeadline = form.elements.namedItem("bidDeadline");
  bidDeadline.min = vietnamToday();
  bidDeadline.dataset.minMessage = bidDeadline.dataset.maxMessage = bidDeadlineError;
  deadline.addEventListener("input", () => { bidDeadline.max = deadline.value; });
  mountQuickPicks(form.elements.namedItem("targetQuantity"), "Chọn nhanh số lượng", quantityPicks);
  return updateMoney;
}

export function mountDraftDetails(form, quote, { onChange, save }) {
  const editor = form(quoteDetailFields + quoteSpecificationsField, "Lưu thông tin yêu cầu", async values => {
    if (!isDirty()) return false;
    const result = await save(quoteDetails(values));
    if (result !== false) {
      reset();
      onChange(false);
    }
    return result;
  }, { preserveOnConflict: true });
  const fields = ["title", "preferredWeaveType", "targetQuantity", "deadline", "bidDeadline", "maxBudget", "specifications"]
    .map(name => [name, editor.elements.namedItem(name)]);
  const updateMoney = mountQuoteDetailFields(editor);
  let savedValues;
  function isDirty() {
    return fields.some(([, field], index) => field.validity.badInput || field.value !== savedValues[index]);
  }
  function reset() {
    for (const [name, field] of fields) {
      field.value = name === "deadline" || name === "bidDeadline" ? quote[name]?.slice(0, 10) ?? "" : String(quote[name] ?? "");
    }
    savedValues = fields.map(([, field]) => field.value);
    editor.elements.namedItem("bidDeadline").max = quote.deadline.slice(0, 10);
    // A saved value must be visible; an empty draft keeps the panel as the buyer left it.
    if (quote.bidDeadline || quote.maxBudget != null) editor.elements.namedItem("maxBudget").closest("details").open = true;
    updateMoney();
  }
  reset();
  const sync = () => onChange(isDirty());
  editor.addEventListener("input", sync);
  editor.addEventListener("change", sync);
  return editor;
}
