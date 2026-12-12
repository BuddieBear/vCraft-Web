const errors = new WeakMap();
let nextId = 0;

function clearError(field) {
  const entry = errors.get(field);
  if (!entry) return;
  entry.note.remove();
  if (entry.describedBy === null) field.removeAttribute("aria-describedby");
  else field.setAttribute("aria-describedby", entry.describedBy);
  field.removeAttribute("aria-invalid");
  errors.delete(field);
}

function showError(field, message) {
  if (!errors.has(field)) {
    const note = document.createElement("span");
    note.id = "input-error-" + ++nextId;
    note.className = "field-error";
    note.setAttribute("role", "alert");
    const describedBy = field.getAttribute("aria-describedby");
    (field.closest("label") || field).after(note);
    field.setAttribute("aria-describedby", [describedBy, note.id].filter(Boolean).join(" "));
    field.setAttribute("aria-invalid", "true");
    errors.set(field, { note, describedBy });
  }
  errors.get(field).note.textContent = message;
}

function nativeMessage(field) {
  const validity = field.validity || {};
  if (validity.valueMissing) return "Vui lòng điền mục này.";
  if (validity.badInput) return "Vui lòng nhập giá trị số hợp lệ.";
  if (validity.typeMismatch && field.type === "url") return "Nhập đường dẫn http:// hoặc https:// hợp lệ.";
  if (validity.typeMismatch && field.type === "email") return "Nhập địa chỉ email hợp lệ.";
  if (validity.tooShort) return `Nhập ít nhất ${field.minLength} ký tự.`;
  if (validity.tooLong) return `Không được vượt quá ${field.maxLength} ký tự.`;
  if (validity.patternMismatch && field.name === "username") return "Tên đăng nhập gồm 3–32 ký tự không dấu (chữ, số, ., _, -), bắt đầu bằng chữ cái hoặc chữ số.";
  if (validity.patternMismatch && field.title) return field.title;
  if (validity.rangeUnderflow) return field.dataset.minMessage || `Giá trị tối thiểu là ${field.min}.`;
  if (validity.rangeOverflow) return `Giá trị tối đa là ${field.max}.`;
  if (validity.stepMismatch) return field.step === "1" || !field.step ? "Vui lòng nhập số nguyên hợp lệ." : "Giá trị không đúng bước nhảy cho phép.";
  return field.validationMessage || "Giá trị không hợp lệ.";
}

function focusFirstInvalid(field) {
  if (!field) return;
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  field.scrollIntoView?.({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
  try { field.focus({ preventScroll: true }); } catch { field.focus?.(); }
}

function firstControl(field) {
  if (field?.willValidate) return field;
  if (field && typeof field.length === "number") return [...field].find(control => control?.willValidate) || field[0];
  return null;
}

export function bindFormErrors(form) {
  for (const event of ["input", "change"]) {
  form.addEventListener(event, ({ target }) => clearError(target));
  }
  let firstInvalid;
  form.addEventListener("invalid", event => {
    event.preventDefault();
    const field = event.target;
    showError(field, nativeMessage(field));
    if (firstInvalid) return;
    firstInvalid = field;
    setTimeout(() => {
      focusFirstInvalid(firstInvalid);
      firstInvalid = undefined;
    }, 0);
  }, true);
  form.addEventListener("reset", () => clearFormErrors(form));
}

export function clearFormErrors(form) {
  for (const field of form.elements) clearError(field);
}

export function clearFormFieldError(field) {
  clearError(field);
}

export function showFormErrors(form, fields = []) {
  let first;
  for (const { name, message } of fields) {
    const field = firstControl(form.elements.namedItem(name));
    if (!field?.willValidate || !message) continue;
    showError(field, message);
    first ??= field;
  }
  focusFirstInvalid(first);
  return Boolean(first);
}

export function setFormFieldError(field, message) {
  if (!field || !message) return false;
  showError(field, message);
  focusFirstInvalid(field);
  return true;
}
