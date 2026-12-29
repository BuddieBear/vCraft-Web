import assert from "node:assert/strict";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { basename, join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { uploadDirectory } from "../../src/services/media.service.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("workshop review, editing, certificates and product publishing respect artisan ownership", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const suffix = randomUUID().slice(0, 8);
    const email = "workshop-qa110-" + suffix + "@example.test";
    const password = "Workshop QA password 110";
    const identity = { workshopName: "Xưởng kiểm thử " + suffix, address: "Nha Xá, Ninh Bình", latitude: 20.4, longitude: 105.9 };
    const changed = { workshopName: identity.workshopName + " mới", address: "Địa chỉ xác minh mới, Ninh Bình", latitude: 20.5001234, longitude: 105.9876543 };
    const rejectionReason = "Bổ sung giấy chứng nhận chất lượng";
    const steps = ["Chọn tơ", "Chuẩn bị khung", "Dệt thủ công", "Nhuộm sợi", "Hoàn thiện khăn"];
    let ownerId;
    let workshopId;
    let quoteId;
    const uploadedImages = [];

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = token ? { Authorization: "Bearer " + token } : {};
        const form = body instanceof FormData;
        if (body !== undefined && !form) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method, headers, body: form ? body : JSON.stringify(body), signal: AbortSignal.timeout(12000),
        });
        return { status: response.status, headers: response.headers, json: response.status === 204 ? null : await response.json() };
    }
    function result(response, status, code) {
        assert.equal(response.status, status, JSON.stringify(response.json?.error));
        if (code) assert.equal(response.json.error.code, code);
        return response.json?.data;
    }
    const assertPrivate = response => assert.equal(response.headers.get("cache-control"), "private, no-store");
    async function login(identifier, secret = process.env.SEED_DEMO_PASSWORD) {
        return result(await call("/auth/login", { body: { identifier, password: secret } }), 200).accessToken;
    }
    const getOwn = token => call("/artisans/me", { token });
    const patch = async (token, body) => call("/artisans/me", {
        token, method: "PATCH", body: { expectedVersion: (await getOwn(token)).json.data?.reviewVersion ?? 0, ...body },
    });
    const submit = token => call("/artisans/me/resubmit", { token, method: "POST" });
    const add = (token, body) => call("/products", { token, body });
    const put = (token, id, body) => call("/products/" + id, { token, method: "PUT", body });
    const hide = (token, id) => call("/products/" + id, { token, method: "DELETE" });
    const publishedProduct = slug => call("/products/by-slug/" + slug);
    const authWorkshop = async token => result(await call("/auth/me", { token }), 200).artisanProfile;

    try {
        const [admin, buyer, otherArtisan] = await Promise.all(
            ["admin", "buyer", "luom-to"].map(name => login(name + "@nhaxa.example")),
        );
        async function assertStorefrontVisibility(workshop, visible) {
            assert.equal(workshop.isStorefrontVisible, visible);
            assert.equal("user" in workshop, false);
            assert.equal("email" in workshop, false);
            result(await call("/artisans/" + workshop.id + "?storefront=true"), visible ? 200 : 404);
        }
        const demo = result(await getOwn(otherArtisan), 200);
        result(await call("/artisans/" + demo.id), 200);
        await assertStorefrontVisibility(demo, false);
        const productBody = (name, extras = {}) => ({
            name, slug: "qa110-" + suffix + "-" + name.toLowerCase(), rawMaterial: "Tơ tằm",
            pricingMode: "FIXED", price: "1500.25", saleUnit: "METER", stockQuantity: 1,
            weaveType: "LUA_VAN", productionSteps: steps, mediaUrls: [], isUniquePiece: true, ...extras,
        });
        const offer = { proposedPrice: "2200", proposedCompletionDays: 7, maxQuantity: 100, earliestStartDate: vietnamToday(), note: "Báo giá kiểm thử" };
        const adminId = result(await call("/auth/me", { token: admin }), 200).id;
        const buyerId = result(await call("/auth/me", { token: buyer }), 200).id;
        const quote = await prisma.quotationRequest.create({ data: {
            buyerId, title: "Đơn sỉ kiểm thử " + suffix, specifications: "Dệt lụa theo mẫu", targetQuantity: 100,
            deadline: new Date(Date.now() + 7 * 86_400_000), status: "SENT_TO_ARTISANS",
        } });
        quoteId = quote.id;
        const bid = token => call("/wholesale/quotes/" + quoteId + "/bids", { token, body: offer });
        const openQuotes = token => call("/wholesale/open-quotes", { token });
        for (const [token, status, code] of [[undefined, 401, "UNAUTHENTICATED"], [buyer, 403, "FORBIDDEN"], [admin, 403, "FORBIDDEN"]]) {
            for (const response of [
                await getOwn(token), await patch(token, { openingHours: "08:00–17:00" }), await submit(token),
                await call("/artisans/me/certificates", { token, body: {} }),
                await call("/artisans/me/certificates/" + randomUUID(), { token, method: "DELETE" }),
                await call("/products/mine", { token }), await add(token, productBody("Denied")),
            ]) {
                result(response, status, code);
                assert.equal(response.headers.get("cache-control"), token ? "private, no-store" : "no-store");
            }
        }

        const issued = result(await call("/admin/artisans", { token: admin, body: {
            email, password, fullName: "Nghệ nhân kiểm thử", ...identity,
        } }), 201);
        ownerId = issued.id;
        workshopId = issued.artisanProfile.id;
        const artisan = await login(email, password);
        const reviewPath = "/admin/artisans/" + workshopId;
        const own = async () => {
            const response = await getOwn(artisan);
            assertPrivate(response);
            return result(response, 200);
        };
        const publicWorkshop = () => call("/artisans/" + workshopId);
        async function review(decision, reason) {
            const { reviewVersion } = await own();
            result(await call(reviewPath + "/verification", {
                method: "PATCH", token: admin, body: { status: decision, expectedVersion: reviewVersion, reason,
                    ...(decision === "APPROVED" && { basis: "Checked the test workshop", exceptionReason: "Test coordinates are outside the village" }) },
            }), 204);
        }
        async function suspend(isSuspended) {
            result(await call(reviewPath + "/suspension", { method: "PATCH", token: admin, body: { isSuspended } }), 204);
        }
        assert.deepEqual(await authWorkshop(artisan), { isSuspended: false, verificationStatus: "PENDING", rejectionReason: null });
        assert.equal((await own()).verificationStatus, "PENDING");
        await assertStorefrontVisibility(await own(), false);

        const pixels = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#514655" } }).webp().toBuffer();
        const form = new FormData();
        form.append("images", new Blob([pixels], { type: "image/webp" }), "cover.webp");
        form.append("images", new Blob([pixels], { type: "image/webp" }), "gallery.webp");
        const { urls } = result(await call("/media/images", { token: artisan, body: form }), 201);
        uploadedImages.push(...urls);
        const [coverImageUrl, galleryImageUrl] = urls;
        assert.match(coverImageUrl, /^\/uploads\/[a-f0-9-]{36}\.webp$/);
        const profile = { artisanTitle: "Nghệ nhân dệt", familyHistory: "Gia đình dệt lụa qua ba thế hệ", experienceYears: 15,
            openingHours: "08:00–17:00", isOpenForVisitors: true, coverImageUrl, galleryImages: [galleryImageUrl] };
        const updated = await patch(artisan, profile);
        assertPrivate(updated);
        await assertStorefrontVisibility(result(updated, 200), false);
        for (const [key, value] of Object.entries(profile)) assert.deepEqual(result(updated, 200)[key], value);
        const certificate = await call("/artisans/me/certificates", { token: artisan, body: {
            title: "Chứng nhận chất lượng", issuingAuthority: "Hội làng nghề", issuedYear: 2024, certificateImageUrl: coverImageUrl,
        } });
        assertPrivate(certificate);
        const removed = await call("/artisans/me/certificates/" + result(certificate, 201).id, { token: artisan, method: "DELETE" });
        assertPrivate(removed);
        result(removed, 204);
        assert.deepEqual((await own()).certificates, []);
        result(await add(artisan, productBody("Pending")), 403, "FORBIDDEN");
        result(await openQuotes(artisan), 403);
        result(await bid(artisan), 409);
        result(await submit(artisan), 409, "CONFLICT");

        await review("REJECTED", rejectionReason);
        assert.deepEqual(await authWorkshop(artisan), { isSuspended: false, verificationStatus: "REJECTED", rejectionReason });
        assert.equal((await own()).rejectionReason, rejectionReason);
        result(await add(artisan, productBody("Rejected")), 403, "FORBIDDEN");
        result(await openQuotes(artisan), 403);
        result(await bid(artisan), 409);
        const revised = result(await patch(artisan, { artisanTitle: "Nghệ nhân Nha Xá" }), 200);
        const otherSession = await login(email, password);
        const concurrentSubmissions = await Promise.all([submit(artisan), submit(otherSession)]);
        const [resubmitted, duplicate] = concurrentSubmissions.sort((first, second) => first.status - second.status);
        assertPrivate(resubmitted);
        assert.equal(result(resubmitted, 200).verificationStatus, "PENDING");
        assert.equal(resubmitted.json.data.reviewVersion, revised.reviewVersion + 1);
        assert.equal((await own()).reviewVersion, revised.reviewVersion + 1);
        result(duplicate, 409, "CONFLICT");
        result(await submit(artisan), 409, "CONFLICT");
        assert.equal(await prisma.notification.count({ where: {
            userId: adminId, title: "Hồ sơ xưởng nộp lại chờ duyệt", message: identity.workshopName,
        } }), 1);
        await review("APPROVED");
        assert.equal((await authWorkshop(artisan)).verificationStatus, "APPROVED");
        await assertStorefrontVisibility(await own(), true);
        result(await submit(artisan), 409, "CONFLICT");
        result(await openQuotes(artisan), 200);
        result(await bid(artisan), 201);

        const products = [];
        const operations = [
            ["Metro", "METER", "LUA_VAN"], ["Piece", "PIECE", "LUA_GAM"], ["Set", "SET", "LUA_SATIN"], ["Box", "BOX", "LUA_TWILL"],
        ];
        const images = [coverImageUrl, galleryImageUrl, "/public/images/silk-rose.webp"];
        for (const [label, saleUnit, weaveType] of operations) {
            const response = await add(artisan, productBody(label, { saleUnit, weaveType, mediaUrls: images }));
            assertPrivate(response);
            const product = result(response, 201);
            assert.equal(product.saleUnit, saleUnit);
            assert.equal(product.weaveType, weaveType);
            assert.equal(product.artisanId, workshopId);
            assert.equal(product.isUniquePiece, true);
            assert.deepEqual(product.productionSteps, steps);
            assert.deepEqual(product.mediaUrls, images);
            products.push(product);
        }
        const contact = result(await add(artisan, productBody("LienHe", { pricingMode: "CONTACT", price: null, weaveType: "LUA_TO_TAM_THO" })), 201);
        assert.equal(contact.price, null);
        for (const extra of [{ pricingMode: "CONTACT", price: "100" }, { price: null }, { price: "-1" }]) {
            result(await add(artisan, productBody("Invalid", extra)), 400);
        }
        const [original] = products;
        function assertSlugConflict(response) {
            result(response, 409, "CONFLICT");
            assert.equal(response.json.error.fields[0].name, "slug");
        }
        assertSlugConflict(await add(artisan, productBody("Duplicate", { slug: original.slug })));

        const editData = productBody("MetroEdit", {
            expectedStockQuantity: original.stockQuantity, expectedRevision: original.revision,
            productionSteps: [...steps.slice(0, 4), "Kiểm tra khăn"], mediaUrls: images.slice(1), weaveType: "PHU_KIEN_LUA",
        });
        result(await put(artisan, original.id, { ...editData, expectedStockQuantity: 6 }), 409, "STALE_STOCK");
        result(await put(artisan, original.id, { ...editData, expectedRevision: original.revision + 1 }), 409, "STALE_PRODUCT");
        result(await put(otherArtisan, original.id, editData), 404, "NOT_FOUND");
        result(await hide(otherArtisan, original.id), 404, "NOT_FOUND");
        const edited = await put(artisan, original.id, editData);
        assertPrivate(edited);
        const renamed = result(edited, 200);
        assert.deepEqual(renamed.productionSteps, editData.productionSteps);
        assert.deepEqual(renamed.mediaUrls, editData.mediaUrls);
        assertSlugConflict(await add(artisan, productBody("Reserved", { slug: original.slug })));
        result(await publishedProduct(renamed.slug), 200);
        const hidden = await hide(artisan, renamed.id);
        assertPrivate(hidden);
        result(hidden, 204);
        result(await publishedProduct(renamed.slug), 404);
        assert.ok(await prisma.auditLog.findFirst({ where: { targetRecordId: renamed.id, action: "PRODUCT_HIDDEN", userId: ownerId } }));
        const mine = await call("/products/mine", { token: artisan });
        assertPrivate(mine);
        assert.equal(result(mine, 200).length, products.length + 1);
        assert.ok(mine.json.data.every(item => item.artisanId === workshopId));
        const unpublished = mine.json.data.find(item => item.id === renamed.id);
        assert.equal(unpublished.isPublished, false);
        const publishData = { ...editData, isPublished: true, expectedStockQuantity: unpublished.stockQuantity, expectedRevision: unpublished.revision };
        const republished = result(await put(artisan, renamed.id, publishData), 200);
        result(await publishedProduct(renamed.slug), 200);

        const immediate = { openingHours: "10:00–15:00", experienceYears: 16, isOpenForVisitors: false, coverImageUrl: null, galleryImages: [] };
        const saved = result(await patch(artisan, immediate), 200);
        assert.equal(saved.pendingIdentity, null);
        await assertStorefrontVisibility(saved, true);
        const current = result(await publicWorkshop(), 200);
        for (const [key, value] of Object.entries(immediate)) assert.deepEqual(current[key], value);
        const requested = result(await patch(artisan, changed), 200);
        await assertStorefrontVisibility(requested, true);
        assert.equal(requested.pendingIdentity.workshopName, changed.workshopName);
        result(await patch(artisan, { ...identity, openingHours: "08–15", expectedVersion: requested.reviewVersion - 1 }), 409, "WORKSHOP_CHANGED");
        assert.equal(result(await getOwn(artisan), 200).pendingIdentity.workshopName, changed.workshopName);
        assert.equal(requested.pendingIdentity.address, changed.address);
        assert.equal(Number(requested.pendingIdentity.latitude), changed.latitude);
        const stillPublic = result(await publicWorkshop(), 200);
        assert.equal(stillPublic.workshopName, identity.workshopName);
        assert.equal(stillPublic.address, identity.address);
        assert.equal(Number(stillPublic.longitude), identity.longitude);
        assert.equal(result(await patch(artisan, identity), 200).pendingIdentity, null);
        assert.equal(result(await patch(artisan, changed), 200).pendingIdentity.workshopName, changed.workshopName);
        assert.ok(await prisma.notification.findFirst({ where: { userId: adminId, title: "Xưởng đề nghị đổi định danh", message: identity.workshopName } }));
        await review("APPROVED");
        const approved = result(await publicWorkshop(), 200);
        assert.equal(approved.workshopName, changed.workshopName);
        assert.equal(approved.address, changed.address);
        assert.equal(Number(approved.latitude), changed.latitude);
        assert.equal(Number(approved.longitude), changed.longitude);
        assert.equal((await own()).pendingIdentity, null);

        await suspend(true);
        await assertStorefrontVisibility(await own(), false);
        const suspended = await authWorkshop(artisan);
        assert.equal(suspended.verificationStatus, "APPROVED");
        assert.equal(suspended.isSuspended, true);
        result(await add(artisan, productBody("Suspended")), 403);
        result(await put(artisan, renamed.id, { ...publishData, expectedRevision: republished.revision }), 404);
        result(await hide(artisan, renamed.id), 404);
        result(await bid(artisan), 409);
        assert.equal(result(await openQuotes(artisan), 200).length, 0);
        result(await publishedProduct(renamed.slug), 404);
        result(await publicWorkshop(), 404);
        await suspend(false);
        await assertStorefrontVisibility(await own(), true);
        const expectedAuditEvents = [
            "ARTISAN_REJECTED",
            "ARTISAN_APPROVED",
            "ARTISAN_IDENTITY_APPROVED",
            "ARTISAN_SUSPENDED",
            "ARTISAN_REOPENED",
        ];

        const auditLogs = await prisma.auditLog.findMany({
            where: {
                targetTable: "artisan_profiles",
                targetRecordId: workshopId,
                userId: adminId,
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });

        const matchingAuditLogs = expectedAuditEvents.map((eventType) => {
            const matches = auditLogs.filter((auditLog) => auditLog.action === eventType);

            assert.equal(matches.length, 1, eventType);
            assert.ok(matches[0].createdAt instanceof Date);
            assert.ok(Number.isFinite(matches[0].createdAt.getTime()));

            return matches[0];
        });

        for (let index = 1; index < matchingAuditLogs.length; index += 1) {
            assert.ok(matchingAuditLogs[index].createdAt >= matchingAuditLogs[index - 1].createdAt);
        }
        assert.equal((await authWorkshop(artisan)).isSuspended, false);
        result(await publishedProduct(renamed.slug), 200);
        result(await publicWorkshop(), 200);
        result(await hide(artisan, renamed.id), 204);
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            if (quoteId) await prisma.quotationRequest.delete({ where: { id: quoteId } });
            if (workshopId) {
                const products = await prisma.product.findMany({ where: { artisanId: workshopId }, select: { id: true } });
                await prisma.auditLog.deleteMany({ where: { targetRecordId: { in: [workshopId, ...products.map(p => p.id)] } } });
                await prisma.product.deleteMany({ where: { artisanId: workshopId } });
                await prisma.artisanProfile.delete({ where: { id: workshopId } });
            }
            await prisma.notification.deleteMany({ where: { message: { contains: suffix } } });
            if (ownerId) await prisma.user.delete({ where: { id: ownerId } });
        } finally {
            await Promise.all([
                prisma.$disconnect(),
                ...uploadedImages.map(url => rm(join(uploadDirectory, basename(url)), { force: true })),
            ]);
        }
    }
});
