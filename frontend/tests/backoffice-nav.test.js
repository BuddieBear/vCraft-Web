import assert from "node:assert/strict";
import test from "node:test";
import { formatBackofficeBadge, mountBackofficeNav, refreshBackofficeBadge, resolveBackofficeNav } from "../src/components/backoffice-nav.js";
import "../src/api/http.js";

test("local writes update the global badge even when older counts arrive later or the tab is hidden", async t => {
  const links = [];
  const element = () => ({
    children: [], setAttribute() {}, prepend() {},
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
  });
  const original = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch };
  t.after(() => {
    window.dispatchEvent(new Event("pagehide"));
    Object.assign(globalThis, original);
  });
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), {
    createElement(tag) {
      const node = element();
      if (tag === "a") links.push(node);
      return node;
    },
  });
  const calls = [];
  const pending = [];
  globalThis.fetch = async url => {
    calls.push(url);
    if (url === "/api/retail/sales?limit=1") {
      const count = await new Promise(resolve => pending.push(resolve));
      return Response.json({ counts: { PENDING: count } });
    }
    return Response.json({ counts: {}, data: { unreadCount: 0 } });
  };
  const tick = () => new Promise(resolve => setImmediate(resolve));
  mountBackofficeNav(element(), { profile: { id: "seller", role: "ARTISAN" }, onChange() {} }, "/don-ban-le");
  await tick();
  const [pill, description] = links.find(link => link.href === "/don-ban-le").children;
  pending.shift()(2);
  await tick();
  assert.equal(pill.textContent, "2");
  calls.length = 0;
  refreshBackofficeBadge("retailOrders");
  await tick();
  refreshBackofficeBadge("retailOrders");
  await tick();
  assert.deepEqual(calls, Array(2).fill("/api/retail/sales?limit=1"));
  pending.pop()(0);
  await tick();
  pending.pop()(1);
  await tick();
  assert.equal(pill.hidden, true);
  assert.equal(description.textContent, "");
  document.hidden = true;
  refreshBackofficeBadge("retailOrders");
  await tick();
  assert.equal(pending.length, 0);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  await tick();
  pending.shift()(1);
  await tick();
  assert.equal(pill.hidden, false);
  assert.match(description.textContent, /1 đơn chờ xác nhận/);
});

test("back-office navigation follows role, route, active link and badge boundaries", () => {
  const admin = [
    ["/quan-tri", "dashboard"], ["/Quan-Tri/", "dashboard"],
    ["/quan-ly-xuong", "administration"], ["/dat-si", "wholesale"],
    ["/dat-si/yeu-cau/abc", "wholesale"], ["/don-ban-le", "retailOrders"],
    ["/tin-tuc", "news"], ["/TIN-TUC/bai-1/", "news"], ["/quan-tri-he-thong", "adminSystem"], ["/Quan-Tri-He-Thong/", "adminSystem"], ["/thong-bao", "notifications"],
  ];
  const artisan = [
    ["/xuong-cua-toi", "workshop"], ["/DAU-THAU/", "bidding"],
    ["/dau-thau/abc", "bidding"], ["/don-ban-le", "retailOrders"], ["/thong-bao", "notifications"],
  ];
  const publicPaths = ["/", "/danh-muc", "/san-pham/lua", "/mau-lua/van", "/ho-so-xuong", "/ban-do", "/gioi-thieu", "/nhat-ky-lo"];
  for (const role of [undefined, null, "BUYER"]) {
    for (const path of [...publicPaths, ...admin.map(([path]) => path), ...artisan.map(([path]) => path)]) {
      assert.equal(resolveBackofficeNav(role, path), null);
    }
  }
  for (const role of ["ADMIN", "ARTISAN"]) {
    for (const path of [...publicPaths, "/dat-si-khac", "/tin-tuc/-/thua", "/dau-thau/%invalid"]) assert.equal(resolveBackofficeNav(role, path), null);
  }
  for (const path of ["/quan-tri", "/quan-ly-xuong", "/quan-tri-he-thong", "/tin-tuc", "/tin-tuc/bai-1", "/dat-si"]) {
    assert.equal(resolveBackofficeNav("ARTISAN", path), null);
  }
  for (const path of ["/xuong-cua-toi", "/dau-thau", "/dau-thau/abc"]) assert.equal(resolveBackofficeNav("ADMIN", path), null);

  for (const [role, paths, heading, ariaLabel, keys] of [
    ["ADMIN", admin, "Ban quản lý", "Điều hướng phân hệ Ban quản lý", ["dashboard", "administration", "wholesale", "retailOrders", "news", "adminSystem", "notifications"]],
    ["ARTISAN", artisan, "Không gian xưởng", "Điều hướng phân hệ xưởng dệt", ["workshop", "bidding", "retailOrders", "notifications"]],
  ]) {
    for (const [path, active] of paths) {
      const model = resolveBackofficeNav(role, path);
      assert.equal(model.role, role);
      assert.equal(model.heading, heading);
      assert.equal(model.ariaLabel, ariaLabel);
      assert.deepEqual(model.items.map(item => item.key), keys);
      assert.deepEqual(model.items.filter(item => item.active).map(item => item.key), [active]);
    }
  }
  const adminItems = resolveBackofficeNav("ADMIN", "/quan-tri").items;
  assert.deepEqual(adminItems.find(item => item.key === "wholesale"), {
    key: "wholesale", href: "/dat-si", label: "Điều phối đặt sỉ", active: false, badgeLabel: "yêu cầu cần xử lý",
  });
  assert.deepEqual(adminItems.find(item => item.key === "retailOrders"), {
    key: "retailOrders", href: "/don-ban-le", label: "Đơn bán lẻ", active: false, badgeLabel: "đơn chờ xác nhận",
  });
  assert.equal(resolveBackofficeNav("ARTISAN", "/dau-thau").items.find(item => item.key === "bidding").badgeLabel, "yêu cầu đang mở");
  for (const [value, label] of [[0, ""], [-1, ""], [undefined, ""], [NaN, ""], [1, "1"], [88, "88"], [99, "99"], [100, "99+"], [250, "99+"]]) {
    assert.equal(formatBackofficeBadge(value), label);
  }
});
