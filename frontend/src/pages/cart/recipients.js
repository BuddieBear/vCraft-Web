import { request } from "../../api/http.js";
import { confirmAction } from "../../components/confirm-modal.js";
import { clearFormFieldError } from "../../components/form-errors.js";
import { normalizeVietnamesePhone, validRecipientPhone } from "../../data/input-values.js";
import { findRecipients, recentRecipients } from "../../data/recent-recipients.js";

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function button(label) {
  const node = element("button", label);
  node.type = "button";
  return node;
}

export function mountRecipients(dialog, form, profile, currentBuyerId, { load = request, confirm = confirmAction } = {}) {
  const buyerId = profile.id;
  const lifetime = new AbortController();
  const options = { signal: lifetime.signal };
  const fields = ["recipientName", "recipientPhone", "shippingAddress"].map(name => form.elements.namedItem(name));
  const [name, phone, address] = fields;
  name.value = profile.fullName?.trim() || "";
  phone.value = profile.phone && validRecipientPhone(profile.phone) ? normalizeVietnamesePhone(profile.phone) : "";
  phone.addEventListener("blur", () => { phone.value = normalizeVietnamesePhone(phone.value); }, options);
  const defaults = new Map(fields.map(field => [field, field.value]));
  const edited = new Set();
  for (const field of fields) {
    field.addEventListener("input", () => edited.add(field), options);
  }

  // Keep the search outside checkout so it cannot submit or enter its payload.
  const root = element("div");
  root.className = "recent-recipients";
  const toggle = button("Chọn thông tin từ đơn trước");
  toggle.className = "text-button";
  const panel = element("div");
  panel.id = "recent-recipient-panel";
  panel.hidden = true;
  toggle.setAttribute("aria-controls", panel.id);
  toggle.setAttribute("aria-expanded", "false");
  const label = element("label", "Tìm theo tên hoặc địa chỉ");
  const search = element("input");
  search.type = "search";
  search.autocomplete = "off";
  label.append(search);
  const results = element("div");
  results.className = "recipient-options";
  const retry = button("Thử lại");
  retry.className = "text-button";
  const status = element("p");
  status.setAttribute("role", "status");
  panel.append(label, results, retry);
  root.append(toggle, panel, status);
  form.before(root);

  let recipients;
  let pending;
  let composing = false;
  let choosing = false;
  const active = () => !lifetime.signal.aborted && dialog.open && form.isConnected && dialog.contains(form)
    && !form.hidden && currentBuyerId() === buyerId;

  function collapse(message = "") {
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    search.value = "";
    composing = false;
    results.replaceChildren();
    status.textContent = message;
  }

  async function choose(entry, trigger) {
    if (choosing || !active() || form.inert) return;
    const replace = fields.some(field => field.value !== entry[field.name] &&
      (edited.has(field) || field.value !== defaults.get(field)));
    if (replace) {
      choosing = true;
      try {
        if (!await confirm({
          title: "Thay thông tin nhận hàng?",
          message: "Tên, số điện thoại và địa chỉ đang nhập sẽ được thay bằng thông tin đã chọn.",
          confirmLabel: "Thay thông tin", cancelLabel: "Giữ nguyên", trigger, signal: lifetime.signal,
        })) return;
      } finally { choosing = false; }
    }
    if (!active() || form.inert || panel.hidden || !results.contains(trigger)) return;
    for (const field of fields) {
      field.value = entry[field.name];
      clearFormFieldError(field);
      defaults.set(field, field.value);
    }
    edited.clear();
    collapse("Đã điền thông tin nhận hàng. Bạn có thể sửa trước khi đặt.");
    address.focus();
  }

  function display() {
    if (!active() || panel.hidden || !recipients) return;
    const matches = findRecipients(recipients, search.value);
    results.replaceChildren();
    label.hidden = !recipients.length;
    status.textContent = !recipients.length ? "Chưa có thông tin nhận hàng phù hợp từ 20 đơn gần nhất."
      : !matches.length ? "Không tìm thấy người nhận. Hãy thử tên hoặc địa chỉ khác."
      : "Hiển thị " + matches.length + " lựa chọn.";
    for (const entry of matches) {
      const option = button();
      const digits = entry.recipientPhone.replace(/\D/g, "");
      option.append(element("strong", entry.recipientName), element("span", "•••• " + digits.slice(-4)),
        element("span", entry.shippingAddress));
      option.addEventListener("click", () => choose(entry, option));
      results.append(option);
    }
  }

  async function fetchRecipients() {
    if (!active() || pending) return;
    const controller = pending = new AbortController();
    retry.hidden = label.hidden = true;
    status.textContent = "Đang tải thông tin nhận hàng…";
    try {
      const { data } = await load("/retail/orders?page=1&limit=20", { auth: true, signal: controller.signal });
      if (!active() || pending !== controller) return;
      if (!Array.isArray(data)) throw new Error();
      recipients = recentRecipients(data);
      display();
    } catch (error) {
      if (!active() || pending !== controller) return;
      if (error.status === 401 || error.status === 403) {
        reset();
        status.textContent = "Không có quyền xem thông tin đơn hàng.";
      } else if (!panel.hidden) {
        status.textContent = "Không tải được thông tin. Bạn vẫn có thể nhập tay.";
        retry.hidden = false;
      }
    } finally {
      if (pending === controller) pending = null;
    }
  }

  function reset() {
    pending?.abort();
    pending = recipients = undefined;
    collapse();
  }

  toggle.addEventListener("click", () => {
    if (!panel.hidden) return collapse();
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    if (recipients) display();
    else if (pending) status.textContent = "Đang tải thông tin nhận hàng…";
    else fetchRecipients();
  }, options);
  retry.addEventListener("click", fetchRecipients, options);
  search.addEventListener("compositionstart", () => { composing = true; }, options);
  search.addEventListener("compositionend", () => { composing = false; display(); }, options);
  search.addEventListener("input", event => {
    if (!composing && !event.isComposing) display();
  }, options);
  dialog.addEventListener("keydown", event => {
    if (panel.hidden || composing || event.isComposing) return;
    if (event.key === "Enter" && event.target === search) event.preventDefault();
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      collapse();
      toggle.focus();
    }
  }, options);
  return {
    form, buyerId, reset,
    restore(placeholder) {
      placeholder.replaceWith(root, form);
    },
    destroy() {
      lifetime.abort();
      reset();
      root.remove();
      form.remove();
    },
  };
}
