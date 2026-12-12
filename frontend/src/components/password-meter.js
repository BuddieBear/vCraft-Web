import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_BYTES,
  evaluatePasswordStrength,
} from "../data/password-policy.js";

function toggleClass(element, name, enabled) {
  element.classList.toggle(name, enabled);
}

export function mountPasswordMeter(input, { idPrefix = "password-meter" } = {}) {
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
    ["min", "Tối thiểu 12 byte UTF-8"],
    ["max", "Không quá 72 byte UTF-8"],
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
  const describedBy = input.getAttribute("aria-describedby");
  input.setAttribute("aria-describedby", [describedBy, meter.id].filter(Boolean).join(" "));
  input.after(meter);

  function update() {
    const state = evaluatePasswordStrength(input.value);
    count.textContent = `${state.bytes} / ${PASSWORD_MAX_BYTES} byte UTF-8`;
    level.textContent = state.label;
    level.dataset.level = state.level;
    segments.forEach((segment, index) => toggleClass(segment, "is-active", index < state.score));
    criteriaItems[0].classList.toggle("is-valid", state.minOk);
    criteriaItems[1].classList.toggle("is-valid", state.maxOk);
    criteriaItems[2].classList.toggle("is-valid", state.hasLetter && state.hasDigit);
    criteriaItems[3].classList.toggle("is-valid", state.hasMixedCaseOrSymbol);
    meter.dataset.level = state.level;
    meter.dataset.invalid = state.bytes > PASSWORD_MAX_BYTES ? "true" : "false";
    return state;
  }

  function destroy() {
    const ids = (input.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean).filter(id => id !== meter.id);
    if (ids.length) input.setAttribute("aria-describedby", ids.join(" "));
    else input.removeAttribute("aria-describedby");
    input.removeEventListener("input", update);
    meter.remove();
  }

  input.addEventListener("input", update);
  update();
  return { element: meter, count, level, segments, update, destroy };
}
