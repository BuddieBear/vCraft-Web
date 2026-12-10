import { request } from "../api/http.js";
import { createSubmitGuard } from "./submit-guard.js";

const writes = new WeakMap();

function readKey(account, id) {
  return account.profile?.id + ":" + (id ?? "all");
}

export function notificationReadPending(account, id) {
  return writes.get(account)?.has(readKey(account, id)) ?? false;
}

export async function markNotificationRead(account, id, button) {
  let inFlight = writes.get(account);
  if (!inFlight) {
    inFlight = new Map();
    writes.set(account, inFlight);
  }
  const key = readKey(account, id);
  if (inFlight.has(key)) return inFlight.get(key);

  const path = id == null ? "/notifications/read-all" : "/notifications/" + encodeURIComponent(id) + "/read";
  const guard = createSubmitGuard();
  const pending = guard.run(button, () => request(path, {
    method: "PATCH", auth: true, keepalive: id != null,
  }), { pendingLabel: "Đang cập nhật…" });
  inFlight.set(key, pending);
  try { return await pending; }
  finally { inFlight.delete(key); }
}
