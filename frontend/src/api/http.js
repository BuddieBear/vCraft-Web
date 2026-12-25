import { catalogImageUrl as mediaUrl } from "../data/media-url.js";
import { batchImageParts } from "../data/batch-media.js";

const tokenKey = "vcraft-access-token";
let token = null;
try {
  token = globalThis.sessionStorage?.getItem(tokenKey) ?? null;
} catch {
  // A blocked storage getter must still allow public pages to load.
}
const listeners = new Set();
const sessionChannelName = "vcraft-session-events";
let sessionChannel = null;
let revalidating = false;

function ensureSessionChannel() {
  if (sessionChannel) return sessionChannel;
  if (typeof globalThis.BroadcastChannel !== "function") return null;
  try {
    const channel = new globalThis.BroadcastChannel(sessionChannelName);
    channel.addEventListener("message", event => {
      const data = event?.data;
      if (!data || data.type !== "session-revoked") return;
      if (data.scope !== "other" && data.scope !== "all") return;
      if (!token || revalidating) return;
      revalidating = true;
      // Confirm with the server; a 401 UNAUTHENTICATED clears token and notifies listeners.
      request("/auth/me", { auth: true }).catch(() => {}).finally(() => { revalidating = false; });
    });
    channel.unref?.();
    sessionChannel = channel;
    return channel;
  } catch {
    return null;
  }
}

ensureSessionChannel();

export function notifySessionRevoked(scope = "other") {
  const normalized = scope === "all" ? "all" : "other";
  const channel = ensureSessionChannel();
  if (!channel) return false;
  try {
    // Only send an anonymous signal; never transmit tokens or user IDs.
    channel.postMessage({ type: "session-revoked", scope: normalized });
    return true;
  } catch {
    return false;
  }
}

export function setToken(value, reason) {
  try {
    if (value) globalThis.sessionStorage?.setItem(tokenKey, value);
    else globalThis.sessionStorage?.removeItem(tokenKey);
  } catch {
    if (value) throw new Error("Trình duyệt đang chặn lưu phiên. Hãy cho phép lưu dữ liệu trang rồi đăng nhập lại.");
  }
  const hadToken = Boolean(token);
  token = value;
  listeners.forEach(listener => listener(reason));
  if (!value && hadToken && reason && reason !== "logout" && reason !== "password-changed") {
    try {
      globalThis.window?.dispatchEvent(new CustomEvent("vcraft:session-expired", { detail: { reason } }));
    } catch {
      // Non-browser environments may omit window event dispatch.
    }
  }
}

export function onSessionChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSessionToken() {
  return token;
}

export function signedIn() {
  return Boolean(token);
}

async function fetchApi(path, options) {
  try {
    if (options.body !== undefined && !(options.body instanceof FormData)) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(options.body);
    }
    return await fetch("/api" + path, options);
  } catch (cause) {
    if (!(cause instanceof TypeError)) throw cause;
    throw Object.assign(new Error("Không kết nối được với máy chủ. Hãy thử lại.", { cause }), { code: "NETWORK_ERROR" });
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch (error) {
    if (error.name === "AbortError") throw error;
    return null;
  }
}

function apiError(status, result, session, fallback) {
  const detail = result?.error;
  if (status === 401 && session && token === session && (!result || detail?.code === "UNAUTHENTICATED")) {
    setToken(null, "expired");
  }
  return Object.assign(new Error(detail?.message || fallback), { status, code: detail?.code });
}

export async function request(path, { method = "GET", body, signal, auth = false, keepalive = false } = {}) {
  const headers = { Accept: "application/json" };
  const session = auth ? token : null;
  if (session) headers.Authorization = "Bearer " + session;
  const response = await fetchApi(path, { method, headers, signal, keepalive, body });
  if (response.status === 204 || (method === "HEAD" && response.ok)) return {};
  const result = await readJson(response);
  if (!response.ok || !result) {
    const error = apiError(response.status, result, session, "Không nhận được phản hồi hợp lệ từ máy chủ.");
    error.fields = Array.isArray(result?.error?.fields) ? result.error.fields : [];
    throw error;
  }
  return result;
}

export async function requestBlob(path, { auth = false, accept = "*/*", signal } = {}) {
  const session = auth ? token : null;
  const headers = { Accept: accept };
  if (session) headers.Authorization = "Bearer " + session;
  const response = await fetchApi(path, { headers, mode: "same-origin", cache: "no-store", redirect: "error", signal });
  if (!response.ok) {
    const result = await readJson(response);
    throw apiError(response.status, result, session, "Không tải được tệp từ máy chủ.");
  }
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = /filename\*?=(?:UTF-8''|"?)([^";\r\n"]+)/i.exec(disposition);
  let filename = match?.[1].trim() ?? "";
  try {
    filename = decodeURIComponent(filename);
  } catch {
    // A literal percent sign is legal in a quoted filename.
  }
  return {
    blob: await response.blob(),
    filename,
    contentType: response.headers.get("Content-Type") || "",
  };
}

export async function openEventStream(path, { signal, onEvent } = {}) {
  const session = token;
  if (!session) {
    const error = new Error("Vui lòng đăng nhập.");
    error.status = 401;
    error.code = "UNAUTHENTICATED";
    throw error;
  }
  const response = await fetch("/api" + path, {
    headers: { Authorization: "Bearer " + session, Accept: "text/event-stream" },
    cache: "no-store",
    signal,
  });
  if (!response.ok || !response.headers.get("Content-Type")?.includes("text/event-stream") || !response.body) {
    const result = await readJson(response);
    throw apiError(response.status, result, session, "Không mở được kênh thông báo trực tiếp.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let previousCR = false;
  let completed = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        completed = true;
        break;
      }
      let chunk = decoder.decode(value, { stream: true });
      if (!chunk) continue;
      // Normalize CRLF even when the network splits the pair between reads.
      if (previousCR && chunk.startsWith("\n")) chunk = chunk.slice(1);
      previousCR = chunk.endsWith("\r");
      buffer += chunk.replace(/\r\n?/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
        if (!frame.trim()) continue;
        let eventName = "message";
        const dataLines = [];
        for (const line of frame.split("\n")) {
          if (!line || line.startsWith(":")) continue;
          const colon = line.indexOf(":");
          const field = colon === -1 ? line : line.slice(0, colon);
          const rawValue = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
          if (field === "event") eventName = rawValue || "message";
          else if (field === "data") dataLines.push(rawValue);
        }
        if (!dataLines.length) continue;
        const rawData = dataLines.join("\n");
        let parsed = rawData;
        try { parsed = JSON.parse(rawData); } catch { /* Keep raw payload if non-JSON. */ }
        onEvent?.(eventName, parsed);
      }
    }
  } finally {
    if (!completed) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function requestPng(path, { auth = false } = {}) {
  const session = auth ? token : null;
  const headers = { Accept: "image/png" };
  if (session) headers.Authorization = "Bearer " + session;
  const response = await fetch("/api" + path, {
    headers, cache: auth ? "no-store" : "default", redirect: "error",
  });
  if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/png")) {
    if (response.status === 401 && session && token === session) setToken(null, "expired");
    throw new Error(response.status === 401 ? "Vui lòng đăng nhập lại để tải mã QR." : "Không tải được mã QR.");
  }
  return response.blob();
}

export { mediaUrl };

export function setEvidenceImage(image, path) {
  const src = batchImageParts(path) ? path : mediaUrl(path);
  if (!src) return false;
  image.src = src;
  image.loading = "lazy";
  image.addEventListener("error", () => { image.hidden = true; }, { once: true });
  return true;
}
