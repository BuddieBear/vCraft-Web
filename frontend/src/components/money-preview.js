import { formatPrice } from "../data/formatters.js";
import { validPositiveAmount } from "../data/input-values.js";

let previewId = 0;
const mounted = new WeakMap();

export function validMoneyInput(input) {
  if (!input.validity.valid || input.value.length > 20) return false;
  if (input.min === "0" && /^0+(?:\.0{1,2})?$/.test(input.value)) return true;
  return validPositiveAmount(input.value, input.max);
}

export function mountMoneyPreview(input, { format = formatPrice, label = "Số tiền", disabledText = "" } = {}) {
  if (mounted.has(input)) return mounted.get(input);
  const preview = document.createElement("p");
  preview.id = "money-preview-" + ++previewId;
  preview.className = "product-price-preview";
  preview.setAttribute("aria-live", "polite");
  const hint = input.getAttribute("aria-describedby");
  input.setAttribute("aria-describedby", [hint, preview.id].filter(Boolean).join(" "));
  (input.closest("label") || input).after(preview);

  function update() {
    const text = input.disabled ? disabledText
      : validMoneyInput(input) ? label + " · " + format(input.value) : "";
    if (preview.textContent !== text) preview.textContent = text;
    preview.hidden = !text;
  }
  input.addEventListener("input", update);
  input.addEventListener("change", update);
  input.form?.addEventListener("reset", () => queueMicrotask(update));
  mounted.set(input, update);
  update();
  return update;
}
