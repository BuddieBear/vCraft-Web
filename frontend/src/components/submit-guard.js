export function createSubmitGuard() {
  let pending;

  return {
    get pending() { return Boolean(pending); },
    run(button, work, { pendingLabel = "Đang xử lý…", lockControls = [], inert, statusEl, keepLocked = false, onUnlock } = {}) {
      if (pending) return pending;
      const result = Promise.withResolvers();
      pending = result.promise;

      async function execute() {
        const controls = [...new Set([button, ...(lockControls ?? [])].filter(Boolean))]
          .map(control => [control, control.disabled]);
        const labelNodes = button ? [...button.childNodes] : [];
        const previousBusy = button?.getAttribute("aria-busy");
        const wasInert = inert?.inert;
        let completed = false;

        const setLabel = label => {
          if (button && label != null) button.textContent = label;
          if (statusEl && label != null) statusEl.textContent = label;
        };
        function unlock() {
          if (button) {
            button.replaceChildren(...labelNodes);
            if (previousBusy === null) button.removeAttribute("aria-busy");
            else button.setAttribute("aria-busy", previousBusy);
          }
          if (inert) inert.inert = wasInert;
          for (const [control, disabled] of controls) control.disabled = disabled;
          pending = undefined;
          onUnlock?.();
        }

        try {
          for (const [control] of controls) control.disabled = true;
          button?.setAttribute("aria-busy", "true");
          if (inert) inert.inert = true;
          setLabel(pendingLabel);
          const value = await work({ setLabel, keepLocked() { keepLocked = true; } });
          completed = true;
          return value;
        } finally {
          if (!completed || !keepLocked) unlock();
          else globalThis.window?.addEventListener("pageshow", unlock, { once: true });
        }
      }

      execute().then(result.resolve, result.reject);
      return result.promise;
    },
  };
}
