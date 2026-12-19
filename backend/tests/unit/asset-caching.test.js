import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";

function requestRaw(baseUrl, path, headers = {}) {
  const url = new URL(path, baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: "GET", headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("static assets, HTML routes, and public/private APIs enforce tiered Cache-Control, ETag 304, and BREACH-safe gzip compression", async () => {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Self-hosted WOFF2 fonts: immutable 1-year cache
    const fontRes = await requestRaw(baseUrl, "/public/fonts/lora-normal-vi.woff2", { "Accept-Encoding": "gzip" });
    assert.equal(fontRes.status, 200);
    assert.match(fontRes.headers["cache-control"] ?? "", /public,\s*max-age=31536000,\s*immutable/);

    // 2. Public static images: 1-day cache
    const imageRes = await requestRaw(baseUrl, "/public/images/nha-xa-weaver.webp");
    assert.equal(imageRes.status, 200);
    assert.match(imageRes.headers["cache-control"] ?? "", /public,\s*max-age=86400/);

    // 3. Unhashed JS/CSS: must-revalidate + ETag 304 + gzip compression
    for (const assetPath of ["/src/styles/main.css", "/src/main.js"]) {
      const assetRes = await requestRaw(baseUrl, assetPath, { "Accept-Encoding": "gzip" });
      assert.equal(assetRes.status, 200);
      assert.match(assetRes.headers["cache-control"] ?? "", /public,\s*max-age=0,\s*must-revalidate/);
      assert.equal(assetRes.headers["content-encoding"], "gzip", `${assetPath} should compress with gzip`);
      assert.ok(assetRes.headers.etag, `${assetPath} must expose ETag`);

      const revalidated = await requestRaw(baseUrl, assetPath, {
        "Accept-Encoding": "gzip",
        "If-None-Match": assetRes.headers.etag,
      });
      assert.equal(revalidated.status, 304, `${assetPath} should return 304 Not Modified on ETag match`);
    }

    // 4. Home HTML: no-cache + Hero preload Link + gzip
    const homeRes = await requestRaw(baseUrl, "/", { "Accept-Encoding": "gzip" });
    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.headers["cache-control"], "no-cache");
    assert.match(homeRes.headers.link ?? "", /nha-xa-weaver\.webp>;\s*rel=preload;\s*as=image/);
    assert.equal(homeRes.headers["content-encoding"], "gzip");

    // 5. Private batch HTML: private, no-store and NO gzip (BREACH protection)
    const privateRes = await requestRaw(baseUrl, "/trace/private/TEST-01", { "Accept-Encoding": "gzip" });
    assert.equal(privateRes.status, 200);
    assert.equal(privateRes.headers["cache-control"], "private, no-store");
    assert.equal(privateRes.headers["content-encoding"], undefined);

    // 6. Low-churn public catalog references: short public cache + gzip
    const refRes = await requestRaw(baseUrl, "/api/artisans/reference", { "Accept-Encoding": "gzip" });
    assert.equal(refRes.status, 200);
    assert.equal(refRes.headers["cache-control"], "public, max-age=60");
    assert.equal(refRes.headers["content-encoding"], "gzip");

    // 7. Authenticated API endpoints: no-store and NO gzip even on 401
    for (const apiPath of ["/api/auth/me", "/api/notifications/unread-count"]) {
      const apiRes = await requestRaw(baseUrl, apiPath, { "Accept-Encoding": "gzip" });
      assert.equal(apiRes.status, 401);
      assert.match(apiRes.headers["cache-control"] ?? "", /\bno-store\b/);
      assert.equal(apiRes.headers["content-encoding"], undefined);
    }
  } finally {
    server.closeAllConnections?.();
    server.closeIdleConnections?.();
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await prisma.$disconnect();
  }
});
