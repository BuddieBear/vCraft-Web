export function addProductPreview(link, text) {
  const overlay = document.createElement("span");
  overlay.className = "silk-summary";
  const copy = document.createElement("span");
  copy.textContent = text;
  overlay.append(copy);
  link.querySelector("img").after(overlay);
  link.setAttribute("aria-description", text);
}
