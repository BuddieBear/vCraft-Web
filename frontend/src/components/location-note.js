/** Renders the result of `locationNote` with its source or contact links. */
export function appendLocationNote(element, { text, links }) {
  element.append(text);
  for (const { href, label } of links) {
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = href;
    link.textContent = label;
    if (href.startsWith("http")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    element.append(" ", link);
  }
}
