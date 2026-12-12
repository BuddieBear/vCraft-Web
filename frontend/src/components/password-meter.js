import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_BYTES,
  evaluatePasswordStrength,
} from "../data/password-policy.js";

export function mountPasswordMeter(input, { idPrefix = "password-meter", hidden = false } = {}) {
  const meter = document.createElement("div");
  meter.className = "password-meter";
  meter.id = idPrefix + "-meter";
  const count = document.createElement("p");
  count.className = "password-meter-count";
  const level = document.createElement("p");
  level.className = "password-meter-level";
  level.setAttribute("aria-live", "polite");
  const segments = Array.from({ length: 4 }, (_, index) => {
    const segment = document.createElement("span");
    segment.className = "password-meter-segment";
    segment.setAttribute("aria-hidden", "true");
    segment.dataset.index = String(index + 1);
    return segment;
  });
  const bar = document.createElement("div");
  bar.className = "password-meter-bar";
  bar.setAttribute("aria-hidden", "true");
  bar.append(...segments);
  const criteria = document.createElement("ul");
  criteria.className = "password-meter-criteria";
  const criteriaItems = [
    ["min", `Tối thiểu ${PASSWORD_MIN_BYTES} byte UTF-8`],
    ["max", `Không quá ${PASSWORD_MAX_BYTES} byte UTF-8`],
    ["letters-digits", "Có chữ và số"],
    ["mixed", "Có chữ hoa hoặc ký tự đặc biệt"],
  ].map(([key, label]) => {
    const item = document.createElement("li");
    item.dataset.criteria = key;
    item.textContent = label;
    criteria.append(item);
    return item;
  });
  meter.append(count, level, bar, criteria);
  (input.closest?.("label") || input).after(meter);

  function setHidden(hidden) {
    meter.hidden = hidden;
    const ids = new Set((input.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean));
    if (hidden) ids.delete(meter.id);
    else ids.add(meter.id);
    if (ids.size) input.setAttribute("aria-describedby", [...ids].join(" "));
    else input.removeAttribute("aria-describedby");
  }

  function update() {
    const state = evaluatePasswordStrength(input.value);
    count.textContent = `${state.bytes} / ${PASSWORD_MAX_BYTES} byte UTF-8`;
    level.textContent = state.label;
    level.dataset.level = state.level;
    segments.forEach((segment, index) => segment.classList.toggle("is-active", index < state.score));
    criteriaItems[0].classList.toggle("is-valid", state.minOk);
    criteriaItems[1].classList.toggle("is-valid", state.maxOk);
    criteriaItems[2].classList.toggle("is-valid", state.hasLetter && state.hasDigit);
    criteriaItems[3].classList.toggle("is-valid", state.hasMixedCaseOrSymbol);
    meter.dataset.level = state.level;
    meter.dataset.invalid = state.bytes > PASSWORD_MAX_BYTES ? "true" : "false";
    return state;
  }

  function destroy() {
    setHidden(true);
    input.removeEventListener("input", update);
    input.removeEventListener("change", update);
    input.form?.removeEventListener("reset", onReset);
    meter.remove();
  }

  function onReset() {
    queueMicrotask(update);
  }

  input.addEventListener("input", update);
  input.addEventListener("change", update);
  input.form?.addEventListener("reset", onReset);
  setHidden(hidden);
  update();
  return { element: meter, count, level, segments, update, setHidden, destroy };
}
