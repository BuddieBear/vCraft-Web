import { highlightParts, suggestionValue } from "../data/search-highlight.js";
import { foldVietnamese } from "../data/formatters.js";

export function mountSearchSuggestions(input, select) {
  const wrapper = document.createElement("div");
  wrapper.className = "search-suggestions";
  const field = input.closest("label");
  field.replaceWith(wrapper);
  const list = document.createElement("ul");
  list.id = input.id + "-suggestions";
  list.className = "search-matches";
  list.role = "listbox";
  list.setAttribute("aria-label", "Gợi ý sản phẩm");
  list.hidden = true;
  wrapper.append(field, list);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-expanded", "false");

  let options = [];
  let active = -1;
  let dismissed = false;
  let composing = false;

  function setActive(index) {
    active = index;
    for (const [position, option] of [...list.children].entries()) {
      option.setAttribute("aria-selected", String(position === index));
    }
    if (index < 0) input.removeAttribute("aria-activedescendant");
    else {
      input.setAttribute("aria-activedescendant", list.children[index].id);
      list.children[index].scrollIntoView({ block: "nearest" });
    }
  }

  function show(visible) {
    list.hidden = !visible;
    input.setAttribute("aria-expanded", String(visible));
    if (!visible) setActive(-1);
  }

  function choose(index) {
    const product = options[index];
    if (!product || list.hidden) return;
    input.value = suggestionValue(product.name, input.maxLength);
    clear();
    dismissed = true;
    select();
  }

  function clear() {
    dismissed = false;
    options = [];
    list.replaceChildren();
    show(false);
  }
  function dismiss() {
    dismissed = true;
    show(false);
  }
  function outside(event) {
    if (!wrapper.contains(event.target)) dismiss();
  }
  input.addEventListener("compositionstart", () => { composing = true; clear(); });
  input.addEventListener("compositionend", () => { composing = false; });
  input.addEventListener("input", clear);
  input.addEventListener("click", () => {
    if (composing || !list.hidden || !options.length) return;
    dismissed = false;
    show(true);
  });
  input.addEventListener("blur", () => {
    document.removeEventListener("pointerdown", outside, true);
    dismiss();
  });
  input.addEventListener("focus", () => {
    document.addEventListener("pointerdown", outside, true);
    show(options.length > 0 && !dismissed);
  });
  input.addEventListener("keydown", event => {
    if (composing || event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && (input.value || !list.hidden)) {
      event.preventDefault();
      dismiss();
    } else if (options.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      dismissed = false;
      show(true);
      const next = event.key === "ArrowDown" ? active + 1 : active < 0 ? options.length - 1 : active - 1;
      setActive((next + options.length) % options.length);
    } else if (event.key === "Enter" && !list.hidden && active >= 0) {
      event.preventDefault();
      choose(active);
    }
  });

  return function showMatches(matches, expectedQuery) {
    if (expectedQuery !== undefined && expectedQuery !== input.value.trim()) return;
    const query = input.value.trim();
    options = !composing && [...foldVietnamese(query)].length >= 2 ? matches.slice(0, 5) : [];
    list.replaceChildren(...options.map((product, index) => {
      const option = document.createElement("li");
      option.id = list.id + "-" + index;
      option.role = "option";
      for (const { text, match } of highlightParts(product.name, query)) {
        if (!match) option.append(text);
        else {
          const mark = document.createElement("mark");
          mark.textContent = text;
          option.append(mark);
        }
      }
      option.addEventListener("pointerdown", event => event.preventDefault());
      option.addEventListener("mousedown", event => event.preventDefault());
      option.addEventListener("click", () => {
        if (list.children[index] === option) choose(index);
      });
      return option;
    }));
    list.scrollTop = 0;
    setActive(-1);
    show(document.activeElement === input && Boolean(options.length) && !dismissed);
  };
}
