import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("server warms Prisma connection before calling app.listen", () => {
  const source = readFileSync(new URL("../../backend/src/server.js", import.meta.url), "utf8");
  const connectIndex = source.indexOf("await prisma.$connect()");
  const listenIndex = source.indexOf("app.listen(");
  assert.ok(connectIndex >= 0, "server.js must await prisma.$connect()");
  assert.ok(listenIndex > connectIndex, "prisma.$connect() must complete before app.listen()");
});

test("index.html preloads v2 craft stylesheet and modulepreloads main.js", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<link\s+rel="preload"\s+href="\/src\/styles\/vcraft-v2-craft\.css"\s+as="style">/);
  assert.match(html, /<link\s+rel="modulepreload"\s+href="\/src\/main\.js">/);
});

test("wholesale.page.js skips duplicate load during initial resolveProfile and reloads on real account change", () => {
  const source = readFileSync(new URL("../src/pages/wholesale.page.js", import.meta.url), "utf8");
  assert.match(source, /settledProfileKey\s*=\s*profileKey\(profile\)/);
  assert.match(source, /if\s*\(settledProfileKey === undefined \|\| nextKey === settledProfileKey\)\s*return;/);
});

test("buyer-orders.page.js waits for initial resolveProfile before reacting to account.onChange", () => {
  const source = readFileSync(new URL("../src/pages/buyer-orders.page.js", import.meta.url), "utf8");
  assert.match(source, /initialResolved\s*=\s*true;/);
  assert.match(source, /if\s*\(!initialResolved \|\| \(actorKey !== null && nextKey === actorKey\)\)\s*return;/);
});

test("main.js reads cached roleHint to avoid guest nav flash on reload", () => {
  const mainSource = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const loginSource = readFileSync(new URL("../src/pages/login.page.js", import.meta.url), "utf8");
  assert.match(mainSource, /const role = profile\?\.role \|\| account\.roleHint \|\| "GUEST";/);
  assert.match(loginSource, /get roleHint\(\)/);
});
