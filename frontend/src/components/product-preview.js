export function addProductPreview(link, text) {
  const overlay = document.createElement("span");
  overlay.className = "silk-summary";
  const copy = document.createElement("span");
  copy.textContent = text;
  overlay.append(copy);
  const frame = link.querySelector(".product-image, .reference-product-image");
  const image = frame.querySelector("img");
  image?.addEventListener("error", () => image.remove(), { once: true });
  frame.append(overlay);
  link.setAttribute("aria-description", text);
}
