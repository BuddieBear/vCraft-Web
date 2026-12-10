import { batchImageParts } from "../data/batch-media.js";

let token = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("vcraft-access-token") : null;
const listeners = new Set();

export function setToken(value) {
  token = value;
  if (typeof sessionStorage !== "undefined") {
    if (value) sessionStorage.setItem("vcraft-access-token", value);
    else sessionStorage.removeItem("vcraft-access-token");
  }
  listeners.forEach(listener => listener());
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

function networkError(cause) {
  return Object.assign(new Error("Không kết nối được với máy chủ. Hãy thử lại.", { cause }), { code: "NETWORK_ERROR" });
}

export async function request(path, { method = "GET", body, signal, auth = false, keepalive = false } = {}) {
  const headers = { Accept: "application/json" };
  const session = auth ? token : null;
  if (session) headers.Authorization = "Bearer " + session;
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch("/api" + path, {
      method, headers, signal, keepalive, body: multipart ? body : JSON.stringify(body),
    });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw networkError(error);
  }
  if (response.status === 204 || (method === "HEAD" && response.ok)) return {};
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    if (response.status === 401 && session && token === session && (!result || result.error?.code === "UNAUTHENTICATED")) setToken(null);
    const error = new Error(result?.error?.message || "Không nhận được phản hồi hợp lệ từ máy chủ.");
    error.status = response.status;
    error.code = result?.error?.code;
    error.fields = Array.isArray(result?.error?.fields) ? result.error.fields : [];
    throw error;
  }
  return result;
}

export async function requestBlob(path, { auth = false, accept = "*/*", signal } = {}) {
  const session = auth ? token : null;
  const headers = { Accept: accept };
  if (session) headers.Authorization = "Bearer " + session;
  let response;
  try {
    response = await fetch("/api" + path, { headers, cache: "no-store", redirect: "error", signal });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw networkError(error);
  }
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    if (response.status === 401 && session && token === session && (!result || result.error?.code === "UNAUTHENTICATED")) setToken(null);
    const error = new Error(result?.error?.message || "Không tải được tệp từ máy chủ.");
    error.status = response.status;
    error.code = result?.error?.code;
    throw error;
  }
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = /filename\*?=(?:UTF-8''|"?)([^";\r\n"]+)/i.exec(disposition);
  const filename = match ? decodeURIComponent(match[1].trim()) : "";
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
    const result = await response.json().catch(() => null);
    if (response.status === 401 && session && token === session && (!result || result.error?.code === "UNAUTHENTICATED")) setToken(null);
    const error = new Error(result?.error?.message || "Không mở được kênh thông báo trực tiếp.");
    error.status = response.status;
    error.code = result?.error?.code;
    throw error;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        completed = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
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
    if (response.status === 401 && session && token === session) setToken(null);
    throw new Error(response.status === 401 ? "Vui lòng đăng nhập lại để tải mã QR." : "Không tải được mã QR.");
  }
  return response.blob();
}

export function mediaUrl(path) {
  if (!path) return null;
  try {
    const url = new URL(path, location.origin);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Invalid media URL. */ }
  return null;
}

export function setEvidenceImage(image, path) {
  if (!batchImageParts(path)) {
    const src = mediaUrl(path);
    if (!src) return false;
    image.src = src;
    image.loading = "lazy";
    return true;
  }
  const session = token;
  if (!session) return false;
  fetch(path, { headers: { Authorization: "Bearer " + session }, cache: "no-store", redirect: "error" })
    .then(response => {
      if (!response.ok || response.headers.get("Content-Type") !== "image/webp") throw new Error("Image unavailable");
      return response.blob();
    })
    .then(blob => {
      if (session !== token || !image.isConnected) return;
      const source = URL.createObjectURL(blob);
      const release = () => URL.revokeObjectURL(source);
      image.addEventListener("load", release, { once: true });
      image.addEventListener("error", release, { once: true });
      image.src = source;
    })
    .catch(() => { image.hidden = true; });
  return true;
}

export function apiUrl(path) {
  return "/api" + path;
}
