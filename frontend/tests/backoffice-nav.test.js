import assert from "node:assert/strict";
import test from "node:test";
import { formatBackofficeBadge, resolveBackofficeNav } from "../src/components/backoffice-nav.js";

test("back-office navigation follows role, route, active link and badge boundaries", () => {
  const admin = [
    ["/quan-tri", "dashboard"], ["/Quan-Tri/", "dashboard"],
    ["/quan-ly-xuong", "administration"], ["/dat-si", "wholesale"],
    ["/dat-si/yeu-cau/abc", "wholesale"], ["/don-ban-le", "retailOrders"],
    ["/tin-tuc", "news"], ["/TIN-TUC/bai-1/", "news"], ["/thong-bao", "notifications"],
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
  for (const path of ["/quan-tri", "/quan-ly-xuong", "/tin-tuc", "/tin-tuc/bai-1", "/dat-si"]) {
    assert.equal(resolveBackofficeNav("ARTISAN", path), null);
  }
  for (const path of ["/xuong-cua-toi", "/dau-thau", "/dau-thau/abc"]) assert.equal(resolveBackofficeNav("ADMIN", path), null);

  for (const [role, paths, heading, ariaLabel, keys] of [
    ["ADMIN", admin, "Ban quản lý", "Điều hướng phân hệ Ban quản lý", ["dashboard", "administration", "wholesale", "retailOrders", "news", "notifications"]],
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
  assert.equal(resolveBackofficeNav("ARTISAN", "/dau-thau").items.find(item => item.key === "bidding").badgeLabel, "yêu cầu đang mở");
  for (const [value, label] of [[0, ""], [-1, ""], [undefined, ""], [NaN, ""], [1, "1"], [88, "88"], [99, "99"], [100, "99+"], [250, "99+"]]) {
    assert.equal(formatBackofficeBadge(value), label);
  }
});
