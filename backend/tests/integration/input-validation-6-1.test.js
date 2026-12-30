import sharp from "sharp";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { uploadDirectory } from "../../src/config/media-storage.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { bidPriceError, vietnamToday } from "../../../frontend/src/data/input-values.js";

test("Task 6.1 synchronizes boundary validation across auth, workshop, wholesale and products", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    async function request(path, { method = "GET", body, token } = {}) {
        const form = body instanceof FormData;
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        if (body !== undefined && !form) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, {
            method, headers, body: form ? body : body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: response.status, json: response.status === 204 ? null : await response.json() };
    }
    async function login(identifier) {
        const result = await request("/auth/login", { method: "POST", body: { identifier, password: process.env.SEED_DEMO_PASSWORD } });
        assert.equal(result.status, 200, JSON.stringify(result.json));
        return result.json.data.accessToken;
    }
    function assertValidation(result, field, message) {
        assert.equal(result.status, 400, JSON.stringify(result.json));
        assert.equal(result.json.error.code, "VALIDATION_ERROR");
        const found = result.json.error.fields.find(item => item.name === field);
        assert.ok(found, JSON.stringify(result.json));
        if (message) assert.equal(found.message, message);
    }

    try {
        const buyer = await login("buyer@nhaxa.example");
        const admin = await login("admin@nhaxa.example");
        const artisanRecord = await prisma.artisanProfile.findFirstOrThrow({ where: { verificationStatus: "APPROVED" }, include: { user: true } });
        const artisan = await login(artisanRecord.user.email);
        const email = `validation-${randomUUID()}@example.test`;

        assertValidation(await request("/auth/register", {
            method: "POST", body: { email, fullName: "Kiểm thử", password: "a".repeat(11) },
        }), "password", "Mật khẩu phải có ít nhất 12 byte UTF-8.");
        assertValidation(await request("/auth/register", {
            method: "POST", body: { email: `long-${email}`, fullName: "Kiểm thử", password: "😀".repeat(19) },
        }), "password", "Mật khẩu không được vượt quá 72 byte UTF-8.");
        const registration = await request("/auth/register", {
            method: "POST", body: { email, fullName: "Kiểm thử", password: "😀".repeat(18) },
        });
        assert.equal(registration.status, 201);

        const artisanBody = {
            email: `boundary-${email}`, password: "ế".repeat(4), fullName: "Nghệ nhân thử",
            workshopName: "Xưởng thử", address: "Nha Xá", latitude: 6.5, longitude: 117.5,
        };
        assertValidation(await request("/admin/artisans", {
            method: "POST", token: admin, body: { ...artisanBody, password: "😀".repeat(19) },
        }), "password", "Mật khẩu không được vượt quá 72 byte UTF-8.");
        const issuance = await request("/admin/artisans", { method: "POST", token: admin, body: artisanBody });
        assert.equal(issuance.status, 201);

        assertValidation(await request("/admin/artisans", {
            method: "POST", token: admin,
            body: {
                email: `artisan-${email}`, password: "matkhau-du-dai", fullName: "Nghệ nhân thử",
                workshopName: "Xưởng thử", address: "Nha Xa", latitude: 0, longitude: 0,
            },
        }), "latitude", "Vĩ độ phải nằm trong phạm vi Việt Nam (6,5–23,5).");
        assertValidation(await request("/admin/artisans", {
            method: "POST", token: admin,
            body: {
                email: `artisan-long-${email}`, password: "matkhau-du-dai", fullName: "Nghệ nhân thử",
                workshopName: "Xưởng thử", address: "Nha Xa", latitude: 20, longitude: 2.35,
            },
        }), "longitude", "Kinh độ phải nằm trong phạm vi Việt Nam (102–117,5).");
        assertValidation(await request("/artisans/me", {
            method: "PATCH", token: artisan, body: { expectedVersion: 0, latitude: 48.85, longitude: 2.35 },
        }), "latitude");

        const quoteBody = {
            title: "Yêu cầu kiểm thử", specifications: "Lụa thử nghiệm", targetQuantity: 5,
            deadline: "2099-01-01", artisanIds: [artisanRecord.id], submitMode: "SEND",
        };
        assertValidation(await request("/wholesale/quotes", {
            method: "POST", token: buyer, body: { ...quoteBody, deadline: "2026-02-31" },
        }), "deadline", "Chọn ngày cần hàng hợp lệ, từ hôm nay trở đi.");
        assertValidation(await request("/wholesale/quotes", {
            method: "POST", token: buyer, body: { ...quoteBody, deadline: "2000-01-01" },
        }), "deadline", "Chọn ngày cần hàng hợp lệ, từ hôm nay trở đi.");
        assertValidation(await request("/wholesale/quotes", {
            method: "POST", token: buyer, body: { ...quoteBody, deadline: null },
        }), "deadline", "Chọn ngày cần hàng hợp lệ, từ hôm nay trở đi.");
        assertValidation(await request("/wholesale/quotes", {
            method: "POST", token: buyer, body: { ...quoteBody, title: "Khăn\0lụa" },
        }), "title", "Nội dung chứa ký tự không hợp lệ.");
        const draft = await request("/wholesale/quotes", {
            method: "POST", token: buyer, body: { ...quoteBody, deadline: vietnamToday(), submitMode: "DRAFT" },
        });
        assert.equal(draft.status, 201, JSON.stringify(draft.json));
        const quote = await request("/wholesale/quotes", { method: "POST", token: buyer, body: quoteBody });
        assert.equal(quote.status, 201, JSON.stringify(quote.json));
        for (const proposedPrice of [0, -1, "abc", "1e2", "10000000000.00"]) {
            assertValidation(await request(`/wholesale/quotes/${quote.json.data.id}/bids`, {
                method: "POST", token: artisan, body: { proposedPrice, proposedCompletionDays: 3, maxQuantity: 5, earliestStartDate: vietnamToday() },
            }), "proposedPrice", bidPriceError);
        }
        assertValidation(await request(`/wholesale/quotes/${quote.json.data.id}/bids`, {
            method: "POST", token: artisan, body: { proposedPrice: "100.00", proposedCompletionDays: 1.5, maxQuantity: 5, earliestStartDate: vietnamToday() },
        }), "proposedCompletionDays");

        const product = await prisma.product.findFirstOrThrow({ where: { artisanId: artisanRecord.id }, include: { category: true } });
        const productBody = {
            name: "Sản phẩm kiểm thử", slug: `kiem-thu-${randomUUID()}`, categoryId: product.categoryId,
            weaveType: product.weaveType, rawMaterial: "Tơ tằm", description: null, culturalStory: null,
            pricingMode: "FIXED", price: "100.00", saleUnit: product.saleUnit, stockQuantity: 1,
            mediaUrls: [], productionSteps: ["Dệt"], isPublished: false,
        };
        assertValidation(await request("/products", { method: "POST", token: artisan, body: { ...productBody, stockQuantity: -1 } }), "stockQuantity");
        assertValidation(await request("/products", { method: "POST", token: artisan, body: { ...productBody, stockQuantity: 1.5 } }), "stockQuantity");
        assertValidation(await request("/products", { method: "POST", token: artisan, body: { ...productBody, price: -100 } }), "price");

        const normalized = await request("/auth/me", { method: "PATCH", token: buyer, body: { phone: "+84 912-345-678" } });
        assert.equal(normalized.status, 200);
        assert.equal(normalized.json.data.phone, "0912345678");
        const formatted21 = await request("/auth/me", { method: "PATCH", token: buyer, body: { phone: "+84  (912)  345 - 678" } });
        assert.equal(formatted21.status, 200);
        assert.equal(formatted21.json.data.phone, "0912345678");
        assertValidation(await request("/auth/me", {
            method: "PATCH", token: buyer, body: { phone: "+840912345678" },
        }), "phone", "Số điện thoại phải có từ 8 đến 15 chữ số.");

        const resetReq = await request("/auth/password/reset/request", { method: "POST", body: { identifier: "  BUYER@NHAXA.EXAMPLE  " } });
        assert.equal(resetReq.status, 200);
        assert.ok(typeof resetReq.json.data.resetToken === "string" && resetReq.json.data.resetToken.length >= 20);

        const suffix64 = randomUUID().slice(0, 8);
        const spacedPassword = "  Mật khẩu giữ trắng  ";
        const spacedReg = await request("/auth/register", {
            method: "POST",
            body: { email: `  Spaced-${suffix64}@EXAMPLE.TEST  `, username: `  Buyer_${suffix64}  `, fullName: "  Khách Thử 64  ", password: spacedPassword },
        });
        assert.equal(spacedReg.status, 201, JSON.stringify(spacedReg.json));
        assert.equal(spacedReg.json.data.email, `spaced-${suffix64}@example.test`);
        assert.equal(spacedReg.json.data.username, `buyer_${suffix64}`);
        assert.equal(spacedReg.json.data.fullName, "Khách Thử 64");
        assert.equal((await request("/auth/login", { method: "POST", body: { identifier: `buyer_${suffix64}`, password: spacedPassword.trim() } })).status, 401);
        const exactLogin = await request("/auth/login", { method: "POST", body: { identifier: `  BUYER_${suffix64.toUpperCase()}  `, password: spacedPassword } });
        assert.equal(exactLogin.status, 200, JSON.stringify(exactLogin.json));

        const make = (width, height) => sharp({ create: { width, height, channels: 4, background: "#22885580" } });
        const png = await make(80, 80).png().toBuffer();
        const jpg = await make(3200, 1600).jpeg().withMetadata({ orientation: 6 }).toBuffer();
        const webp = await make(90, 45).webp().toBuffer();
        const maxFile = Buffer.alloc(5 * 1024 * 1024);
        png.copy(maxFile);
        function upload(buffers) {
            const form = new FormData();
            for (const buffer of buffers) form.append("images", new Blob([buffer]), "test");
            return request("/media/images", { method: "POST", token: artisan, body: form });
        }
        const images = await upload([png, jpg, webp, maxFile]);
        assert.equal(images.status, 201);
        const urls = images.json.data.urls;
        try {
            assert.equal(urls.length, 4);
            const expected = [[80, 80], [800, 1600], [90, 45], [80, 80]];
            for (const [index, url] of urls.entries()) {
                assert.match(url, /^\/uploads\/[\da-f-]+\.webp$/);
                const res = await fetch(new URL(url, base));
                assert.equal(res.status, 200);
                assert.equal(res.headers.get("content-type"), "image/webp");
                const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
                assert.equal(meta.format, "webp");
                assert.deepEqual([meta.width, meta.height], expected[index]);
                if (index === 0) assert.ok(meta.hasAlpha);
            }
            const before = (await readdir(uploadDirectory)).sort();
            assert.equal((await upload([png, Buffer.from("broken")])).status, 400);
            assert.equal((await upload([Buffer.concat([maxFile, Buffer.alloc(1)])])).status, 413);
            assert.equal((await upload(Array(5).fill(png))).status, 400);
            assert.deepEqual((await readdir(uploadDirectory)).sort(), before);
        } finally {
            for (const url of urls) {
                if (/^\/uploads\/[\da-f-]+\.webp$/.test(url)) await rm(join(uploadDirectory, url.slice(9)), { force: true });
            }
        }
        const fake = new FormData();
        fake.append("images", new Blob(["<html>not an image</html>"], { type: "image/jpeg" }), "fake.jpg");
        assert.equal((await request("/media/images", { method: "POST", token: artisan, body: fake })).status, 400);
    } finally {
        server.closeAllConnections?.();
        server.closeIdleConnections?.();
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        await prisma.$disconnect();
    }
});
