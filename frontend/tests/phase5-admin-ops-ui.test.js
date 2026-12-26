import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  ADMIN_SYSTEM_TABS,
  AUDIT_ACTION_LABELS,
  AUDIT_TARGET_LABELS,
  auditActionLabel,
  auditTargetLabel,
  buildAdminSystemQuery,
  formatAuditSummary,
} from "../src/pages/admin-system.page.js";
import { sitePaths } from "../src/site-paths.js";

const frontendDir = fileURLToPath(new URL("../", import.meta.url));

test("admin-system route and navigation wiring are registered", () => {
  assert.equal(sitePaths.adminSystem, "/quan-tri-he-thong");
  const mainSource = readFileSync(path.join(frontendDir, "src/main.js"), "utf8");
  assert.match(mainSource, /sitePaths\.adminSystem/);
  assert.match(mainSource, /import\("\.\/pages\/admin-system\.page\.js"\)/);
});

test("admin-system defines four tabs in exact roadmap order with Vietnamese labels", () => {
  assert.deepEqual(
    ADMIN_SYSTEM_TABS.map(tab => tab.label),
    ["Nhật ký hệ thống", "Người mua", "Sản phẩm", "Danh mục"],
  );
  assert.deepEqual(
    ADMIN_SYSTEM_TABS.map(tab => tab.id),
    ["audit-logs", "buyers", "products", "categories"],
  );
});

test("audit log formatters produce readable Vietnamese labels without raw enum leakage", () => {
  assert.equal(auditActionLabel("BUYER_LOCKED"), "Khóa tài khoản người mua");
  assert.equal(auditActionLabel("BUYER_UNLOCKED"), "Mở khóa tài khoản người mua");
  assert.equal(auditActionLabel("PRODUCT_HIDDEN_BY_ADMIN"), "Ban quản lý ẩn sản phẩm");
  assert.equal(auditActionLabel("PRODUCT_PUBLISHED_BY_ADMIN"), "Ban quản lý hiện lại sản phẩm");
  assert.equal(auditActionLabel("CATEGORY_CREATED"), "Tạo danh mục");
  assert.equal(auditActionLabel("CATEGORY_UPDATED"), "Cập nhật danh mục");
  assert.equal(auditActionLabel("CATEGORY_DELETED"), "Xóa danh mục");
  assert.equal(auditActionLabel("UNKNOWN_FUTURE_EVENT"), "Thao tác hệ thống khác");
  assert.equal(auditTargetLabel("users"), "Tài khoản người dùng");
  assert.equal(auditTargetLabel("products"), "Sản phẩm");
  assert.equal(auditTargetLabel("categories"), "Danh mục");
  assert.equal(auditTargetLabel("unknown_table"), "Dữ liệu hệ thống");

  for (const label of [...Object.values(AUDIT_ACTION_LABELS), ...Object.values(AUDIT_TARGET_LABELS)]) {
    assert.doesNotMatch(label, /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/);
  }

  assert.match(
    formatAuditSummary({
      metadata: {
        oldValues: { isActive: true },
        newValues: { isActive: false },
        reason: "Vi phạm chính sách",
      },
    }),
    /Lý do: Vi phạm chính sách.*Đang hoạt động → Đã khóa/,
  );
  assert.match(
    formatAuditSummary({
      metadata: {
        oldValues: { isPublished: true },
        newValues: { isPublished: false },
      },
    }),
    /Đang hiển thị → Đã ẩn/,
  );
  assert.match(
    formatAuditSummary({
      metadata: {
        newValues: { name: "Lụa vân", slug: "lua-van" },
      },
    }),
    /Lụa vân \(lua-van\)/,
  );
  assert.equal(formatAuditSummary({ metadata: null }), "Không có chi tiết bổ sung");
});

test("buildAdminSystemQuery encodes tab filters and pagination safely", () => {
  assert.equal(
    buildAdminSystemQuery("audit-logs", { page: 2, limit: 15, action: "BUYER_LOCKED", targetTable: "users", userId: "abc" }),
    "/admin/audit-logs?page=2&limit=15&action=BUYER_LOCKED&targetTable=users&userId=abc",
  );
  assert.equal(
    buildAdminSystemQuery("buyers", { page: 1, limit: 20, q: "nguyễn", status: "LOCKED" }),
    "/admin/buyers?page=1&limit=20&q=nguy%E1%BB%85n&status=LOCKED",
  );
  assert.equal(
    buildAdminSystemQuery("buyers", { page: 1, limit: 20, q: "", status: "ALL" }),
    "/admin/buyers?page=1&limit=20",
  );
  assert.equal(
    buildAdminSystemQuery("products", { page: 3, limit: 10, q: "satin", status: "HIDDEN" }),
    "/admin/products?page=3&limit=10&q=satin&status=HIDDEN",
  );
  assert.equal(
    buildAdminSystemQuery("categories", { page: 1, limit: 20 }),
    "/admin/categories?page=1&limit=20",
  );
});

test("admin-system page follows strict CSP, concurrency guards, and confirm modal requirements", () => {
  const source = readFileSync(path.join(frontendDir, "src/pages/admin-system.page.js"), "utf8");
  assert.match(source, /import\s*\{\s*confirmAction\s*\}\s*from\s*"\.\.\/components\/confirm-modal\.js"/);
  assert.match(source, /createSubmitGuard/);
  assert.match(source, /createLatestRequest/);
  assert.match(source, /bindDebouncedSearch/);
  assert.match(source, /bindPageLifecycle/);
  assert.doesNotMatch(source, /\bconsole\.(log|debug)\s*\(/);
  assert.doesNotMatch(source, /\bstyle\s*=/i);
  assert.doesNotMatch(source, /<script/i);
  assert.doesNotMatch(source, /\bprompt\s*\(/);
  assert.doesNotMatch(source, /\bconfirm\s*\(/);
});
