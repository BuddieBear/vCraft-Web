import test from "node:test";
import assert from "node:assert/strict";
import { request, requestBlob, requestPng, openEventStream, setToken, getSessionToken, onSessionChange } from "../src/api/http.js";

function mock(t, handler) {
  t.mock.method(globalThis, "fetch", handler);
  t.after(() => setToken(null));
}

test("JSON, HEAD and 204 responses keep their contracts", async t => {
  mock(t, async (_, options) => {
    if (options.method === "HEAD") return new Response(null);
    if (options.method === "DELETE") return new Response(null, { status: 204 });
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.equal(options.keepalive, true);
    return Response.json({ data: JSON.parse(options.body) });
  });
  assert.deepEqual(await request("/test", { method: "POST", body: { n: 1 }, keepalive: true }), { data: { n: 1 } });
  for (const method of ["HEAD", "DELETE"]) assert.deepEqual(await request("/test", { method }), {});
});

test("JSON, downloads and streams preserve status, message, code and session on ordinary failures", async t => {
  let status;
  const fields = [{ name: "price", message: "Giá không hợp lệ" }];
  setToken("fixture");
  mock(t, async () => Response.json({ error: { message: "Thử lại", code: "CUSTOM", fields } }, { status }));
  for (status of [400, 401, 403, 404, 409, 413, 429, 500]) {
    for (const send of [request, requestBlob, openEventStream]) {
      await assert.rejects(send("/test", { auth: true }), error => {
        assert.equal(error.message, "Thử lại");
        assert.equal(error.status, status);
        assert.equal(error.code, "CUSTOM");
        assert.deepEqual(error.fields, send === request ? fields : undefined);
        return true;
      });
      assert.ok(getSessionToken());
    }
  }
});

test("aborting a response body does not invalidate the session", async t => {
  setToken("fixture");
  const aborted = new DOMException("Cancelled", "AbortError");
  mock(t, async () => ({ ok: false, status: 401, json: async () => { throw aborted; } }));
  for (const send of [request, requestBlob, openEventStream]) {
    await assert.rejects(send("/example", { auth: true }), error => error === aborted);
    assert.ok(getSessionToken());
  }
});

test("malformed bodies retain per-endpoint fallbacks and empty validation fields", async t => {
  setToken("fixture");
  mock(t, async () => new Response("<html>", { status: 500 }));
  await assert.rejects(request("/x"), { message: "Không nhận được phản hồi hợp lệ từ máy chủ.", fields: [] });
  await assert.rejects(requestBlob("/x"), { message: "Không tải được tệp từ máy chủ." });
  await assert.rejects(openEventStream("/x"), { message: "Không mở được kênh thông báo trực tiếp." });
  await assert.rejects(requestPng("/x"), { message: "Không tải được mã QR." });
});

test("late and concurrent 401 responses clear only the matching session once", async t => {
  const responses = [];
  mock(t, () => new Promise(resolve => responses.push(() => resolve(Response.json({
    error: { code: "UNAUTHENTICATED" },
  }, { status: 401 })))));
  setToken("old");
  const stale = requestBlob("/file", { auth: true });
  setToken("current");
  let changes = 0;
  const remove = onSessionChange(() => changes++);
  try {
    responses.shift()();
    await assert.rejects(stale, { status: 401 });
    assert.equal(getSessionToken(), "current");
    const calls = [request("/data", { auth: true }), openEventStream("/events")];
    responses.forEach(resolve => resolve());
    await Promise.all(calls.map(call => assert.rejects(call, { status: 401 })));
    assert.equal(changes, 1);
    assert.equal(getSessionToken(), null);
  } finally { remove(); }
});

test("network failures preserve cause and AbortError propagates unchanged", async t => {
  let cause = new TypeError("offline");
  mock(t, async () => { throw cause; });
  for (const send of [request, requestBlob]) await assert.rejects(send("/x"), { code: "NETWORK_ERROR", cause });
  cause = new DOMException("cancel", "AbortError");
  for (const send of [request, requestBlob]) await assert.rejects(send("/x"), error => error === cause);
});

test("file, PNG and SSE success never parse the body as JSON", async t => {
  setToken("fixture");
  const events = [];
  mock(t, async path => {
    if (path.endsWith("/stream")) return new Response('event: notice\ndata: {"id":1}\n\n', { headers: { "Content-Type": "text/event-stream" } });
    return new Response("bytes", { headers: { "Content-Type": "image/png", "Content-Disposition": 'attachment; filename="a%20b.png"' } });
  });
  const file = await requestBlob("/file");
  assert.equal(file.filename, "a b.png");
  assert.equal(file.contentType, "image/png");
  assert.equal(await file.blob.text(), "bytes");
  assert.equal(await (await requestPng("/qr")).text(), "bytes");
  await openEventStream("/stream", { onEvent: (...args) => events.push(args) });
  assert.deepEqual(events, [["notice", { id: 1 }]]);
});

test("SSE keeps a single event across split CRLF pairs and UTF-8 characters", async t => {
  const events = [];
  const bytes = new TextEncoder().encode('event: notice\r\ndata: {"title":"Lụa"}\r\n\r\n');
  setToken("fixture");
  mock(t, async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  }), { headers: { "Content-Type": "text/event-stream" } }));
  await openEventStream("/stream", { onEvent: (...args) => events.push(args) });
  assert.deepEqual(events, [["notice", { title: "Lụa" }]]);
});

test("a literal percent in a download filename does not discard the file", async t => {
  mock(t, async () => new Response("bytes", { headers: { "Content-Disposition": 'attachment; filename="100%.csv"' } }));
  const file = await requestBlob("/file");
  assert.equal(file.filename, "100%.csv");
  assert.equal(await file.blob.text(), "bytes");
});

test("public requests can initialize when the browser blocks session storage", async t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get() { throw new DOMException("blocked", "SecurityError"); },
  });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, "sessionStorage", before);
    else delete globalThis.sessionStorage;
  });
  const http = await import("../src/api/http.js?blocked");
  assert.equal(http.getSessionToken(), null);
  assert.throws(() => http.setToken("fixture"), /chặn lưu phiên/);
  assert.equal(http.getSessionToken(), null);
  http.setToken(null);
});
