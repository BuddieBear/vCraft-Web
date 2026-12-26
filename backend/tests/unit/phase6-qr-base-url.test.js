import assert from "node:assert/strict";
import test from "node:test";
import { batchLandingUrl, productLandingUrl } from "../../src/config/trace-url.js";

function withEnv(t, overrides) {
  const keys = ["QR_BASE_URL", "PUBLIC_APP_URL", "PORT", "NODE_ENV"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });
}

test("QR_BASE_URL takes priority over PUBLIC_APP_URL and trims trailing slashes", t => {
  withEnv(t, {
    QR_BASE_URL: "https://qr.nhaxa.example/custom///",
    PUBLIC_APP_URL: "https://shop.nhaxa.example/",
    PORT: "5000",
    NODE_ENV: "production",
  });

  assert.equal(batchLandingUrl("NX-001"), "https://qr.nhaxa.example/custom/batch/NX-001");
  assert.equal(productLandingUrl("lua-van"), "https://qr.nhaxa.example/custom/product/lua-van");
});

test("PUBLIC_APP_URL is used for QR base URL when QR_BASE_URL is unset or blank", t => {
  withEnv(t, {
    QR_BASE_URL: "   ",
    PUBLIC_APP_URL: "https://nhaxa.vcraft.vn/",
    PORT: "5000",
    NODE_ENV: "production",
  });

  assert.equal(batchLandingUrl("LO 01"), "https://nhaxa.vcraft.vn/trace/batch/LO%2001");
  assert.equal(productLandingUrl("khan-lua-van"), "https://nhaxa.vcraft.vn/trace/product/khan-lua-van");
});

test("loopback fallback applies when QR_BASE_URL and PUBLIC_APP_URL are absent or invalid", t => {
  withEnv(t, {
    QR_BASE_URL: undefined,
    PUBLIC_APP_URL: undefined,
    PORT: "5055",
    NODE_ENV: "test",
  });

  assert.equal(batchLandingUrl("NX-002"), "http://127.0.0.1:5055/trace/batch/NX-002");

  process.env.NODE_ENV = "production";
  process.env.PUBLIC_APP_URL = "http://insecure.example.com";
  assert.equal(batchLandingUrl("NX-002"), "http://127.0.0.1:5055/trace/batch/NX-002");
});

test("invalid explicit QR_BASE_URL still throws", t => {
  withEnv(t, {
    QR_BASE_URL: "https://user:pass@qr.example.com/trace",
    PUBLIC_APP_URL: "https://nhaxa.vcraft.vn",
    PORT: "5000",
    NODE_ENV: "production",
  });

  assert.throws(() => batchLandingUrl("NX-003"), /QR_BASE_URL/);
});
