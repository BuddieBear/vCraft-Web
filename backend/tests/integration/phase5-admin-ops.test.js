import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { closeAllNotificationStreams } from "../../src/services/notification-stream.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

async function startServer(t) {
    const server = await new Promise(resolve => {
        const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    });
    t.after(async () => {
        closeAllNotificationStreams();
        await new Promise(resolve => server.close(resolve));
    });
    const { port } = server.address();
    return `http://127.0.0.1:${port}`;
}

async function login(base, identifier, password) {
    const res = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
    });
    assert.equal(res.status, 200, `Login failed for ${identifier}: ${res.status}`);
    const body = await res.json();
    return body.data.accessToken;
}

test("phase5 admin-ops RBAC, audit logs, buyer lock, product visibility, and category CRUD", async (t) => {
    assertIsolatedTestDatabase();
    const base = await startServer(t);
    const suffix = randomUUID().slice(0, 8);
    const password = `AdminOps!${suffix}Aa1`;
    const passwordHash = await hash(password, 4);

    const createdUserIds = [];
    const createdProductIds = [];
    const createdCategoryIds = [];
    const createdAuditIds = [];
    let createdArtisanId = null;

    t.after(async () => {
        await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.auditLog.deleteMany({
            where: {
                OR: [
                    { id: { in: createdAuditIds } },
                    { userId: { in: createdUserIds } },
                    { targetRecordId: { in: [...createdUserIds, ...createdProductIds, ...createdCategoryIds] } },
                ],
            },
        });
        await prisma.passwordResetToken.deleteMany({ where: { userId: { in: createdUserIds } } });
        await prisma.authSession.deleteMany({ where: { userId: { in: createdUserIds } } });
        if (createdProductIds.length) {
            await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
        }
        if (createdCategoryIds.length) {
            await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
        }
        if (createdArtisanId) {
            await prisma.artisanProfile.deleteMany({ where: { id: createdArtisanId } });
        }
        if (createdUserIds.length) {
            await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
        }
    });

    const adminUser = await prisma.user.create({
        data: {
            email: `p5-admin-${suffix}@test.local`,
            username: `p5adm_${suffix}`,
            fullName: "Quản trị Phase 5",
            role: "ADMIN",
            passwordHash,
            isActive: true,
        },
        select: { id: true, email: true },
    });
    createdUserIds.push(adminUser.id);

    const buyerUser = await prisma.user.create({
        data: {
            email: `p5-buyer-${suffix}@test.local`,
            username: `p5buy_${suffix}`,
            fullName: `Người mua ${suffix}`,
            role: "BUYER",
            passwordHash,
            isActive: true,
        },
        select: { id: true, email: true },
    });
    createdUserIds.push(buyerUser.id);

    const artisanUser = await prisma.user.create({
        data: {
            email: `p5-artisan-${suffix}@test.local`,
            username: `p5art_${suffix}`,
            fullName: "Nghệ nhân Phase 5",
            role: "ARTISAN",
            passwordHash,
            isActive: true,
            artisanProfile: {
                create: {
                    workshopName: `Xưởng Phase 5 ${suffix}`,
                    address: "Làng lụa Nha Xá, Duy Tân",
                    latitude: 20.618,
                    longitude: 105.973,
                    verificationStatus: "APPROVED",
                    isSuspended: false,
                },
            },
        },
        select: { id: true, email: true, artisanProfile: { select: { id: true } } },
    });
    createdUserIds.push(artisanUser.id);
    createdArtisanId = artisanUser.artisanProfile.id;

    const resetToken = await prisma.passwordResetToken.create({
        data: {
            userId: buyerUser.id,
            tokenHash: `hash-${suffix}`,
            expiresAt: new Date(Date.now() + 3600_000),
        },
        select: { id: true },
    });

    const adminToken = await login(base, adminUser.email, password);
    const buyerToken = await login(base, buyerUser.email, password);
    const artisanToken = await login(base, artisanUser.email, password);

    // 1. RBAC checks for all new endpoints
    const adminEndpoints = [
        ["GET", "/api/admin/audit-logs"],
        ["GET", "/api/admin/buyers"],
        ["PATCH", `/api/admin/buyers/${buyerUser.id}/status`, { isActive: false }],
        ["GET", "/api/admin/products"],
        ["PATCH", `/api/admin/products/${randomUUID()}/visibility`, { isPublished: false }],
        ["GET", "/api/admin/categories"],
        ["POST", "/api/admin/categories", { name: "Test", slug: `test-${suffix}` }],
        ["PATCH", `/api/admin/categories/${randomUUID()}`, { name: "Test 2" }],
        ["DELETE", `/api/admin/categories/${randomUUID()}`],
    ];
    for (const [method, url, body] of adminEndpoints) {
        const unauthRes = await fetch(base + url, {
            method,
            headers: body ? { "Content-Type": "application/json" } : {},
            body: body ? JSON.stringify(body) : undefined,
        });
        assert.equal(unauthRes.status, 401, `Expected 401 for unauthenticated ${method} ${url}`);

        for (const [role, token] of [["BUYER", buyerToken], ["ARTISAN", artisanToken]]) {
            const forbiddenRes = await fetch(base + url, {
                method,
                headers: {
                    Authorization: `Bearer ${token}`,
                    ...(body ? { "Content-Type": "application/json" } : {}),
                },
                body: body ? JSON.stringify(body) : undefined,
            });
            assert.equal(forbiddenRes.status, 403, `Expected 403 for ${role} ${method} ${url}`);
        }
    }

    // 2. Category CRUD + duplicate slug + in-use delete block
    const catSlug = `lua-p5-${suffix}`;
    const createCatRes = await fetch(`${base}/api/admin/categories`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: `Danh mục P5 ${suffix}`, slug: catSlug, description: "Mô tả thử nghiệm" }),
    });
    assert.equal(createCatRes.status, 201);
    assert.equal(createCatRes.headers.get("cache-control"), "private, no-store");
    const createdCat = (await createCatRes.json()).data;
    createdCategoryIds.push(createdCat.id);
    assert.equal(createdCat.slug, catSlug);

    const dupCatRes = await fetch(`${base}/api/admin/categories`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: `Danh mục P5 khác ${suffix}`, slug: catSlug }),
    });
    assert.equal(dupCatRes.status, 409);
    assert.equal((await dupCatRes.json()).error.code, "CATEGORY_SLUG_EXISTS");

    const updatedCatRes = await fetch(`${base}/api/admin/categories/${createdCat.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: `Danh mục P5 sửa ${suffix}` }),
    });
    assert.equal(updatedCatRes.status, 200);
    assert.equal((await updatedCatRes.json()).data.name, `Danh mục P5 sửa ${suffix}`);

    const product = await prisma.product.create({
        data: {
            artisanId: createdArtisanId,
            categoryId: createdCat.id,
            name: `Lụa kiểm thử P5 ${suffix}`,
            slug: `lua-kiem-thu-p5-${suffix}`,
            price: "550000.00",
            stockQuantity: 10,
            isPublished: true,
        },
        select: { id: true, revision: true },
    });
    createdProductIds.push(product.id);

    const listCatsRes = await fetch(`${base}/api/admin/categories?page=1&limit=100`, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listCatsRes.status, 200);
    assert.equal(listCatsRes.headers.get("cache-control"), "private, no-store");
    const catsBody = await listCatsRes.json();
    assert.ok(catsBody.pagination.total >= 1);
    const matchedCat = catsBody.data.find(c => c.id === createdCat.id);
    assert.equal(matchedCat._count.products, 1);

    // Block delete while product references category
    const blockedDeleteRes = await fetch(`${base}/api/admin/categories/${createdCat.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(blockedDeleteRes.status, 409);
    assert.equal((await blockedDeleteRes.json()).error.code, "CATEGORY_IN_USE");

    // 3. Product visibility hide/publish + revision bump + notification + audit log
    const listProdRes = await fetch(`${base}/api/admin/products?status=PUBLISHED&q=${encodeURIComponent(suffix)}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listProdRes.status, 200);
    assert.equal(listProdRes.headers.get("cache-control"), "private, no-store");
    const prodBody = await listProdRes.json();
    assert.equal(prodBody.data.length, 1);
    assert.equal(prodBody.data[0].artisan.workshopName, `Xưởng Phase 5 ${suffix}`);

    const hideRes = await fetch(`${base}/api/admin/products/${product.id}/visibility`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: false, reason: "Thiếu ảnh cận cảnh mặt vải" }),
    });
    assert.equal(hideRes.status, 200);
    const hiddenProd = (await hideRes.json()).data;
    assert.equal(hiddenProd.isPublished, false);
    assert.equal(hiddenProd.revision, product.revision + 1);

    const artisanNotifs = await prisma.notification.findMany({ where: { userId: artisanUser.id } });
    assert.equal(artisanNotifs.length, 1);
    assert.match(artisanNotifs[0].message, /Thiếu ảnh cận cảnh mặt vải/);

    const showRes = await fetch(`${base}/api/admin/products/${product.id}/visibility`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: true, reason: "Đã bổ sung ảnh đầy đủ" }),
    });
    assert.equal(showRes.status, 200);
    const shownProd = (await showRes.json()).data;
    assert.equal(shownProd.isPublished, true);
    assert.equal(shownProd.revision, product.revision + 2);

    // 4. Buyer list & lock/unlock + session revocation + token invalidation + reject non-BUYER
    const listBuyersRes = await fetch(`${base}/api/admin/buyers?status=ACTIVE&q=${encodeURIComponent(suffix)}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listBuyersRes.status, 200);
    assert.equal(listBuyersRes.headers.get("cache-control"), "private, no-store");
    const buyersBody = await listBuyersRes.json();
    assert.equal(buyersBody.data.length, 1);
    assert.equal(buyersBody.data[0].id, buyerUser.id);
    assert.equal(buyersBody.data[0].isActive, true);
    assert.equal(typeof buyersBody.data[0].retailOrderCount, "number");

    const rejectArtisanLock = await fetch(`${base}/api/admin/buyers/${artisanUser.id}/status`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: false }),
    });
    assert.equal(rejectArtisanLock.status, 400);

    const lockRes = await fetch(`${base}/api/admin/buyers/${buyerUser.id}/status`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: false, reason: "Phát hiện đơn ảo" }),
    });
    assert.equal(lockRes.status, 200);
    assert.equal((await lockRes.json()).data.isActive, false);

    // Existing buyer sessions and reset token must be invalidated
    const activeSessions = await prisma.authSession.count({ where: { userId: buyerUser.id, revokedAt: null } });
    assert.equal(activeSessions, 0);
    const updatedToken = await prisma.passwordResetToken.findUnique({ where: { id: resetToken.id } });
    assert.ok(updatedToken.usedAt instanceof Date);

    const lockedMeRes = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(lockedMeRes.status, 401);

    const unlockRes = await fetch(`${base}/api/admin/buyers/${buyerUser.id}/status`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: true, reason: "Đã xác minh xong" }),
    });
    assert.equal(unlockRes.status, 200);
    assert.equal((await unlockRes.json()).data.isActive, true);

    // 5. Audit logs pagination and filters
    const invalidLimitRes = await fetch(`${base}/api/admin/audit-logs?limit=101`, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(invalidLimitRes.status, 400);

    const auditRes = await fetch(`${base}/api/admin/audit-logs?page=1&limit=2&userId=${adminUser.id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(auditRes.status, 200);
    assert.equal(auditRes.headers.get("cache-control"), "private, no-store");
    const auditBody = await auditRes.json();
    assert.equal(auditBody.data.length, 2);
    assert.equal(auditBody.pagination.page, 1);
    assert.equal(auditBody.pagination.limit, 2);
    assert.ok(auditBody.pagination.total >= 6);
    assert.equal(auditBody.pagination.hasPrev, false);
    assert.equal(auditBody.pagination.hasNext, true);
    assert.equal(auditBody.data[0].user.id, adminUser.id);
    assert.equal(auditBody.data[0].user.role, "ADMIN");
    assert.equal(auditBody.data[0].action, "BUYER_UNLOCKED");

    const filteredAuditRes = await fetch(`${base}/api/admin/audit-logs?action=PRODUCT_HIDDEN_BY_ADMIN&targetTable=products&userId=${adminUser.id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(filteredAuditRes.status, 200);
    const filteredAudit = await filteredAuditRes.json();
    assert.equal(filteredAudit.data.length, 1);
    assert.equal(filteredAudit.data[0].targetRecordId, product.id);

    // 6. Detach product from category and delete empty category -> 204
    await prisma.product.update({ where: { id: product.id }, data: { categoryId: null } });
    const delCatRes = await fetch(`${base}/api/admin/categories/${createdCat.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delCatRes.status, 204);
});
