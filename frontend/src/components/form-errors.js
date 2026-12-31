import { usernameError } from "../data/input-values.js";

const errors = new WeakMap();
let nextId = 0;

function clearError(field) {
  const entry = errors.get(field);
  if (!entry) return;
  entry.note.remove();
  const descriptions = describedBy(field).filter(id => id !== entry.note.id);
  if (descriptions.length) field.setAttribute("aria-describedby", descriptions.join(" "));
  else field.removeAttribute("aria-describedby");
  if (entry.invalid === null) field.removeAttribute("aria-invalid");
  else field.setAttribute("aria-invalid", entry.invalid);
  errors.delete(field);
}

function describedBy(field) {
  return (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
}

function snapshotFiles(field) {
  return field?.type === "file" && field.files ? Array.from(field.files) : null;
}

function filesEqual(a, b) {
  if (!a && !b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((file, index) => file === b[index]);
}

function hasFieldChanged(field) {
  const entry = errors.get(field);
  if (!entry) return false;
  return field.value !== entry.value
    || field.checked !== entry.checked
    || !filesEqual(snapshotFiles(field), entry.files);
}

function showError(field, message) {
  const snapshot = { value: field.value, checked: field.checked, files: snapshotFiles(field) };
  if (!errors.has(field)) {
    const note = document.createElement("span");
    note.id = "input-error-" + ++nextId;
    note.className = "field-error";
    note.setAttribute("role", "alert");
    const invalid = field.getAttribute("aria-invalid");
    (field.closest("label") || field).after(note);
    // A field inside a closed <details> could not show its message or take focus.
    const panel = field.closest("details");
    if (panel) panel.open = true;
    field.setAttribute("aria-describedby", [...describedBy(field), note.id].join(" "));
    field.setAttribute("aria-invalid", "true");
    errors.set(field, { note, invalid, ...snapshot });
  } else {
    Object.assign(errors.get(field), snapshot);
  }
  errors.get(field).note.textContent = message;
}

function nativeMessage(field) {
  const validity = field.validity || {};
  if (validity.valueMissing) return "Vui lòng điền mục này.";
  if (validity.badInput) {
    if (field.type === "date") return "Nhập ngày hợp lệ.";
    if (field.type === "datetime-local") return "Nhập ngày giờ hợp lệ.";
    return "Vui lòng nhập giá trị số hợp lệ.";
  }
  if (validity.typeMismatch && field.type === "url") return "Nhập đường dẫn http:// hoặc https:// hợp lệ.";
  if (validity.typeMismatch && field.type === "email") return "Nhập địa chỉ email hợp lệ.";
  if (validity.tooShort) return `Nhập ít nhất ${field.minLength} ký tự.`;
  if (validity.tooLong) return `Không được vượt quá ${field.maxLength} ký tự.`;
  if (validity.patternMismatch && field.name === "username") return usernameError;
  if (validity.patternMismatch) return field.title || "Nhập theo định dạng được yêu cầu.";
  if (validity.rangeUnderflow) return field.dataset.minMessage || `Giá trị tối thiểu là ${field.min}.`;
  if (validity.rangeOverflow) return field.dataset.maxMessage || `Giá trị tối đa là ${field.max}.`;
  if (validity.stepMismatch) return field.step === "1" || !field.step ? "Vui lòng nhập số nguyên hợp lệ." : "Giá trị không đúng bước nhảy cho phép.";
  return field.validationMessage || "Giá trị không hợp lệ.";
}

function focusFirstInvalid(field) {
  if (!field || field.isConnected === false || !field.willValidate) return;
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  field.scrollIntoView?.({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
  try { field.focus({ preventScroll: true }); } catch { field.focus?.(); }
}

function firstControl(field) {
  if (field?.willValidate) return field;
  if (field && typeof field.length === "number") return Array.from(field).find(control => control?.willValidate);
  return null;
}

export function bindFormErrors(form) {
  for (const event of ["input", "change"]) {
    form.addEventListener(event, ({ target }) => {
      if (event === "change" && target.type !== "radio" && !hasFieldChanged(target)) return;
      clearError(target);
      if (target.type === "radio" && target.name) {
        const group = form.elements.namedItem(target.name);
        if (group && typeof group.length === "number") {
          for (const control of Array.from(group)) clearError(control);
        }
      }
    });
  }
  let firstInvalid;
  let focusTimer;
  form.addEventListener("invalid", event => {
    event.preventDefault();
    const target = event.target;
    const field = target.type === "radio" && target.name
      ? firstControl(form.elements.namedItem(target.name)) || target
      : target;
    showError(field, nativeMessage(field));
    if (firstInvalid) return;
    firstInvalid = field;
    focusTimer = setTimeout(() => {
      if (errors.has(firstInvalid)) focusFirstInvalid(firstInvalid);
      firstInvalid = undefined;
    }, 0);
  }, true);
  form.addEventListener("reset", () => {
    clearTimeout(focusTimer);
    firstInvalid = undefined;
    clearFormErrors(form);
  });
}

export function clearFormErrors(form) {
  for (const field of form.elements) clearError(field);
}

export function clearFormFieldError(field) {
  clearError(field);
}

export function showFormErrors(form, fields = []) {
  if (!Array.isArray(fields)) return false;
  let first;
  for (const entry of fields) {
    const { name, message } = entry ?? {};
    if (typeof name !== "string" || typeof message !== "string" || !message) continue;
    const field = firstControl(form.elements.namedItem(name));
    if (!field?.willValidate) continue;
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
