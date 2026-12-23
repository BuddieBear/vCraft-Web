import assert from "node:assert/strict";
import test from "node:test";
import { setToken } from "../src/api/http.js";
import { createAttachmentUploader, uploadImages } from "../src/api/media.js";

function image(name) {
  return new File([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], name, { type: "image/png" });
}

function fixture(t, handler) {
  setToken("test-session");
  t.after(() => setToken(null));
  return t.mock.method(globalThis, "fetch", handler).mock;
}

test("multipart preserves order, session, browser boundary, batch scope and signal", async t => {
  const controller = new AbortController();
  const files = [image("b.png"), image("a.png")];
  const urls = ["/uploads/b.webp", "/uploads/a.webp"];
  const calls = fixture(t, async (url, options) => {
    assert.equal(url, "/api/media/images?batchId=a%2Fb");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer test-session");
    assert.equal(options.headers["Content-Type"], undefined);
    assert.equal(options.signal, controller.signal);
    assert.deepEqual([...options.body.keys()], ["images", "images"]);
    assert.deepEqual(options.body.getAll("images").map(file => file.name), ["b.png", "a.png"]);
    return Response.json({ data: { urls } });
  });
  assert.deepEqual(await uploadImages([new File([], "")]), []);
  assert.deepEqual(await uploadImages({ 0: files[0], 1: files[1], length: 2 }, {
    signal: controller.signal, batchId: "a/b",
  }), urls);
  assert.equal(calls.callCount(), 1);
});

test("invalid attachments produce inline errors before any request", async t => {
  const calls = fixture(t, () => assert.fail("unexpected fetch"));
  const upload = createAttachmentUploader("attachments");
  assert.deepEqual(await upload([]), []);
  for (const files of [[new File([], "a.png")], [new File(["x"], "a.png")], [image("x.txt")],
    [new File([new Uint8Array(5242881)], "big.png")], Array(5).fill(image("a.png"))]) {
    await assert.rejects(upload(files), error => error.fields[0].name === "attachments");
  }
  assert.equal(calls.callCount(), 0);
});

test("retry after network, incomplete response and save failures is scoped by form, selection and session", async t => {
  let n = 0;
  const calls = fixture(t, async url => {
    assert.equal(url, "/api/media/images");
    if (++n === 1) throw new TypeError("offline");
    return Response.json({ data: { urls: n === 2 ? [] : ["/uploads/" + n + ".webp"] } });
  });
  const file = image("one.png");
  const upload = createAttachmentUploader("images");
  await assert.rejects(upload([file]), { code: "NETWORK_ERROR" });
  await assert.rejects(upload([file]), error => error.fields[0].name === "images");
  assert.deepEqual(await upload([file]), ["/uploads/3.webp"]);
  assert.deepEqual(await upload([file]), ["/uploads/3.webp"]);
  await createAttachmentUploader("images")([file]);
  await upload([image("one.png")]);
  await upload([]);
  await upload([file]);
  setToken("another-session");
  await upload([file]);
  assert.equal(calls.callCount(), 7);
});

test("private evidence stays scoped and a late response cannot complete another session's save", async t => {
  fixture(t, async url => {
    assert.equal(url, "/api/media/images?batchId=fixture");
    setToken(null);
    return Response.json({ data: { urls: ["/private.webp"] } });
  });
  await assert.rejects(createAttachmentUploader("evidence", { batchId: "fixture" })([image("a.png")]), { name: "AbortError" });
});

test("wholesale uploads use separate storage and retry unexpected public URLs", async t => {
  const privateUrl = "/api/media/wholesale/12345678-abcd-4321-9876-123456789abc.webp";
  const controller = new AbortController();
  let uploads = 0;
  const calls = fixture(t, async (url, options) => {
    assert.equal(url, "/api/media/images?scope=wholesale");
    assert.equal(options.signal, controller.signal);
    assert.equal(options.headers.Authorization, "Bearer test-session");
    return Response.json({ data: { urls: [++uploads === 1 ? "/uploads/123.webp" : privateUrl] } });
  });
  const upload = createAttachmentUploader("attachments", { scope: "wholesale", signal: controller.signal });
  const file = image("sample.png");
  await assert.rejects(upload([file]), { fields: [{ name: "attachments", message: "Máy chủ chưa trả về đủ đường dẫn ảnh. Vui lòng thử lại." }] });
  assert.deepEqual(await upload([file]), [privateUrl]);
  assert.deepEqual(await upload([file]), [privateUrl]);
  assert.equal(calls.callCount(), 2);
});

test("upload abort keeps AbortError without mapping it to a field", async t => {
  fixture(t, async () => { throw new DOMException("cancel", "AbortError"); });
  await assert.rejects(createAttachmentUploader("sampleImages")([image("b.png")]),
    error => error.name === "AbortError" && !error.fields);
});

test("concurrent identical uploads coalesce and prevent duplicate fetches", async t => {
  const calls = fixture(t, async () => Response.json({ data: { urls: ["/u.png"] } }));
  const upload = createAttachmentUploader("img");
  const file = image("a.png");

  const p1 = upload([file]);
  const p2 = upload([file]);

  assert.deepEqual(await p1, ["/u.png"]);
  assert.deepEqual(await p2, ["/u.png"]);
  assert.equal(calls.callCount(), 1);
});

test("latest selection wins cache on overlapping different files", async t => {
  let resolver1, resolver2;
  const calls = fixture(t, (url, opts) => {
    const body = [...opts.body.getAll("images")].map(f => f.name);
    if (body[0] === "first.png") {
      return new Promise(res => { resolver1 = res; });
    } else {
      return new Promise(res => { resolver2 = res; });
    }
  });

  const upload = createAttachmentUploader("img");
  const first = image("first.png");
  const second = image("second.png");

  const p1 = upload([first]);
  const p2 = upload([second]);

  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.callCount(), 2);

  resolver2(Response.json({ data: { urls: ["/second.webp"] } }));
  const r2 = await p2;
  assert.deepEqual(r2, ["/second.webp"]);

  const initialCalls = calls.callCount();
  const r2cached = await upload([second]);
  assert.deepEqual(r2cached, ["/second.webp"]);
  assert.equal(calls.callCount(), initialCalls);

  resolver1(Response.json({ data: { urls: ["/first.webp"] } }));
  const r1 = await p1;
  assert.deepEqual(r1, ["/first.webp"]);

  const pending = upload([second]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.callCount(), initialCalls);
  const finalCheck = await pending;
  assert.deepEqual(finalCheck, ["/second.webp"]);
});

test("A B A reuses the earlier pending selection", async t => {
  const calls = fixture(t, async () => Response.json({ data: { urls: ["/u.png"] } }));
  const upload = createAttachmentUploader("img");
  const a = [image("a.png")];
  const b = [image("b.png")];

  assert.deepEqual(await Promise.all([upload(a), upload(b), upload(a)]), [
    ["/u.png"],
    ["/u.png"],
    ["/u.png"],
  ]);
  assert.equal(calls.callCount(), 2);
});
