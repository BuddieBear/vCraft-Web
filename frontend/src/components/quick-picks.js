export const materialPicks = ["Lụa tơ tằm trơn", "Đũi tơ tằm", "Lụa hoa gấm", "Khăn choàng tơ tằm"];
export const quantityPicks = [20, 50, 100, 200];

export function mountQuickPicks(input, label, values) {
  const group = document.createElement("div");
  group.className = "quick-picks";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  for (const value of values) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(value);
    button.addEventListener("click", () => {
      if (input.disabled || input.readOnly) return;
      input.value = String(value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    group.append(button);
  }
  input.closest("label").after(group);
}
