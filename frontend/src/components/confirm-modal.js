const confirmStyles = {
  primary: "button-primary",
  warning: "button-warning",
  danger: "button-danger",
};
const svgNamespace = "http://www.w3.org/2000/svg";
let activeConfirm = false;
let nextConfirmId = 0;

function confirmationIcon(tone) {
  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svgNamespace, "path");
  path.setAttribute("d", tone === "primary" ? "M5 12l4 4L19 6" : "M12 3 2 21h20L12 3z M12 9v5m0 3h.01");
  svg.append(path);
  return svg;
}

export function confirmAction({
  title = "Xác nhận thao tác",
  message = "",
  confirmLabel = "Xác nhận",
  cancelLabel = "Hủy",
  tone = "primary",
  trigger = null,
  signal = null,
} = {}) {
  if (activeConfirm || signal?.aborted) return Promise.resolve(false);
  const opener = trigger instanceof HTMLElement ? trigger
    : document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const style = Object.hasOwn(confirmStyles, tone) ? tone : "primary";
  const hasMessage = Boolean(String(message ?? "").trim());
  const id = "confirm-modal-" + ++nextConfirmId;
  const dialog = document.createElement("dialog");
  dialog.className = "dialog confirm-dialog";
  dialog.dataset.tone = style;
  dialog.setAttribute("role", "alertdialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", id + "-title");
  if (hasMessage) dialog.setAttribute("aria-describedby", id + "-message");
  const panel = document.createElement("div");
  panel.className = "confirm-dialog-panel";
  const header = document.createElement("header");
  header.className = "confirm-dialog-header";
  const heading = document.createElement("h2");
  heading.id = id + "-title";
  heading.textContent = title;
  header.append(confirmationIcon(style), heading);
  const description = document.createElement("p");
  description.className = "confirm-dialog-message";
  description.id = id + "-message";
  description.textContent = message ?? "";
  description.hidden = !hasMessage;
  const actions = document.createElement("div");
  actions.className = "confirm-dialog-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "button button-outline";
  cancel.textContent = cancelLabel;
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "button " + confirmStyles[style];
  confirm.textContent = confirmLabel;
  const initialFocus = style === "primary" ? confirm : cancel;
  initialFocus.autofocus = true;
  actions.append(cancel, confirm);
  panel.append(header, description, actions);
  dialog.append(panel);

  return new Promise(resolve => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let settled = false;
    let backdropDown = false;
    function finish(accepted) {
      if (settled) return;
      settled = true;
      listeners.abort();
      if (dialog.open) dialog.close();
      dialog.remove();
      activeConfirm = false;
      if (opener?.isConnected && !opener.disabled) opener.focus({ preventScroll: true });
      resolve(accepted);
    }
    const dismiss = () => finish(false);
    cancel.addEventListener("click", dismiss, options);
    confirm.addEventListener("click", () => finish(true), options);
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      dismiss();
    }, options);
    dialog.addEventListener("close", dismiss, options);
    dialog.addEventListener("pointerdown", event => {
      backdropDown = (event.button === undefined || event.button === 0) && event.target === dialog;
    }, options);
    dialog.addEventListener("pointercancel", () => { backdropDown = false; }, options);
    dialog.addEventListener("click", event => {
      const hitBackdrop = backdropDown && event.target === dialog;
      backdropDown = false;
      if (hitBackdrop) dismiss();
    }, options);
    signal?.addEventListener("abort", dismiss, options);
    window.addEventListener("pagehide", dismiss, options);

    activeConfirm = true;
    document.body.append(dialog);
    try {
      dialog.showModal();
      initialFocus.focus();
    } catch {
      dismiss();
    }
  });
}
