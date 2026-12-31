import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { coveredLot, evidenceImage } from "../lot-fixtures.js";

const recipient = {
    recipientName: "Khách kiểm thử", recipientPhone: "0912345678",
    shippingAddress: "Làng lụa Nha Xá, phường Duy Tân, Ninh Bình", shippingNote: null,
};

test("retail checkout scopes buyer access, handles payments and reserves the final item once", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const suffix = randomUUID().slice(0, 8);
    const buyers = [];
    const fixtures = [];
    let suspendedWorkshop;
    const fakeBank = {
        BANK_TRANSFER_BANK_BIN: "970436", BANK_TRANSFER_ACCOUNT_NUMBER: "0000000000", BANK_TRANSFER_ACCOUNT_NAME: "TAI KHOAN THU",
    };
    // Empty, not deleted: the repo .env must not decide whether the first attempt is rejected.
    for (const key of Object.keys(fakeBank)) process.env[key] = "";

    async function call(path, { token, body, method = body === undefined ? "GET" : "POST" } = {}) {
        const headers = token ? { Authorization: "Bearer " + token } : {};
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + path, { method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
        return { status: response.status, headers: response.headers, json: await response.json() };
    }
    async function login(identifier, password = process.env.SEED_DEMO_PASSWORD) {
        const result = await call("/auth/login", { body: { identifier, password } });
        assert.equal(result.status, 200, JSON.stringify(result.json.error));
        return result.json.data.accessToken;
    }
    async function buyer(name) {
        const email = "retail-qa19-" + suffix + "-" + name + "@example.test";
        const password = "Retail QA19 buyer password";
        const created = await call("/auth/register", { body: { email, fullName: "Khách " + name, password } });
        assert.equal(created.status, 201, JSON.stringify(created.json.error));
        buyers.push(created.json.data.id);
        return login(email, password);
    }
    async function product(workshop, name, price, stockQuantity, covered = stockQuantity) {
        const item = await prisma.product.create({ data: {
            artisanId: workshop.id, name, slug: "retail-qa19-" + suffix + "-" + fixtures.length,
            price, stockQuantity, isPublished: true,
        } });
        fixtures.push(item.id);
        // Retail buying needs stock that a completed lot covers.
        if (covered) await coveredLot(prisma, item.id, covered);
        return item;
    }

    const cart = token => call("/retail/cart", { token });
    const set = (token, item, quantity) => call("/retail/cart/" + item.id, { token, method: "PUT", body: { quantity } });
    const checked = (item, quantity = 1) => ({ productId: item.id, saleUnit: item.saleUnit, quantity, unitPrice: item.price.toString() });
    const checkout = (token, confirmedItems, paymentMethod = "COD") => call("/retail/checkout", {
        token, body: { ...recipient, confirmedItems, paymentMethod },
    });
    const status = (token, order, state, artisan, paymentCollected) => call(
        "/retail/orders/" + order.id + (artisan ? "/workshops/" + artisan.id : "") + "/status",
        { token, method: "PATCH", body: { status: state, paymentCollected } },
    );
    const assertPrivate = result => assert.equal(result.headers.get("cache-control"), "private, no-store");
    const expectStatus = (result, expected, code) => {
        assert.equal(result.status, expected, JSON.stringify(result.json.error));
        if (code) assert.equal(result.json.error.code, code);
        return result.json.data;
    };
    const stock = async item => (await prisma.product.findUniqueOrThrow({ where: { id: item.id } })).stockQuantity;

    try {
        const [workshopA, workshopB] = await Promise.all(["luom-to", "moc-sac"].map(name => (
            prisma.artisanProfile.findFirstOrThrow({ where: { user: { email: name + "@nhaxa.example" }, verificationStatus: "APPROVED" } })
        )));
        const [buyer1, buyer2, artisanA, artisanB, admin] = await Promise.all([
            buyer("a"), buyer("b"), login("luom-to@nhaxa.example"), login("moc-sac@nhaxa.example"), login("admin@nhaxa.example"),
        ]);
        const a = await product(workshopA, "Khăn lụa QA", "101.25", 5);
        const b = await product(workshopB, "Hộp lụa QA", "202.10", 5);
        const traced = await product(workshopA, "Lụa truy xuất", "10", 4, 0);
        for (const number of [1, 2]) {
            const batch = expectStatus(await call("/traceability/batches", {
                token: artisanA, body: { productId: traced.id, batchCode: "LOT-" + suffix + number, totalQuantity: 1 },
            }), 201);
            for (let stepOrder = 1; stepOrder <= batch.productionSteps.length; stepOrder++) {
                expectStatus(await call("/traceability/batches/" + batch.id + "/logs", {
                    token: artisanA, body: { stepOrder, stageTitle: "Bước " + stepOrder, description: "Lô " + number,
                        evidenceImageUrls: stepOrder === 1 ? [await evidenceImage(batch.id)] : [] },
                }), 201);
            }
            expectStatus(await call("/traceability/batches/" + batch.id + "/complete", { token: artisanA, method: "POST" }), 200);
        }
        const lotBuyer = await buyer("lots");
        // Stock is 4 but the two completed lots cover only 2.
        expectStatus(await set(lotBuyer, traced, 3), 409, "INSUFFICIENT_STOCK");
        expectStatus(await set(lotBuyer, traced, 2), 200);
        const split = expectStatus(await checkout(lotBuyer, [checked(traced, 2)]), 201);
        const lotPath = "/traceability/purchased/LOT-" + suffix + "1";
        assert.deepEqual(split.items[0].lots.map(lot => lot.quantity), [1, 1]);
        expectStatus(await call(lotPath, { token: lotBuyer }), 200);
        expectStatus(await call(lotPath, { token: buyer2 }), 404);
        expectStatus(await status(lotBuyer, split, "CANCELLED"), 200);
        expectStatus(await call(lotPath, { token: lotBuyer }), 404);
        assert.equal(await prisma.retailItemLot.count({ where: { itemId: split.items[0].id } }), 0);
        const last = await product(workshopB, "Lụa cuối kho QA", "11.99", 1);
        for (const token of [artisanA, admin]) {
            expectStatus(await cart(token), 403, "FORBIDDEN");
            expectStatus(await set(token, a, 1), 403, "FORBIDDEN");
            expectStatus(await checkout(token, [checked(a)]), 403, "FORBIDDEN");
            expectStatus(await call("/retail/orders", { token }), 403, "FORBIDDEN");
            expectStatus(await call("/retail/orders/" + randomUUID(), { token }), 403, "FORBIDDEN");
        }

        assertPrivate(await set(buyer1, a, 1));
        expectStatus(await set(buyer1, a, 2), 200);
        expectStatus(await set(buyer1, a, 6), 409, "INSUFFICIENT_STOCK");
        assert.equal(expectStatus(await cart(buyer1), 200)[0].quantity, 2);
        expectStatus(await set(buyer1, a, 1), 200);
        expectStatus(await set(buyer1, a, 0), 200);
        assert.deepEqual(expectStatus(await cart(buyer1), 200), []);
        expectStatus(await set(buyer1, a, 2), 200);
        expectStatus(await set(buyer1, b, 1), 200);
        const gathered = await cart(buyer1);
        assertPrivate(gathered);
        assert.deepEqual(expectStatus(gathered, 200).map(({ product, quantity }) => ({
            quantity, artisan: product.artisan, unavailableReason: product.unavailableReason, isAvailable: product.isAvailable,
        })), [
            { quantity: 2, artisan: { id: workshopA.id, workshopName: workshopA.workshopName }, unavailableReason: null, isAvailable: true },
            { quantity: 1, artisan: { id: workshopB.id, workshopName: workshopB.workshopName }, unavailableReason: null, isAvailable: true },
        ]);
        for (const method of ["VNPAY", "MOMO"]) {
            expectStatus(await checkout(buyer1, [checked(a, 2), checked(b)], method), 422, "PAYMENT_METHOD_UNAVAILABLE");
        }
        // Without a beneficiary there is nothing to transfer to: reject before any order, stock or cart change.
        // lotBuyer has an empty cart and spare checkout quota (buyer1 uses all 12 of its limit below).
        expectStatus(await set(lotBuyer, a, 2), 200);
        const untouched = async () => [
            await prisma.retailOrder.count({ where: { buyer: { email: "retail-qa19-" + suffix + "-lots@example.test" } } }),
            await stock(a), expectStatus(await cart(lotBuyer), 200).map(({ quantity }) => quantity),
        ];
        const untouchedBefore = await untouched();
        const unavailable = await checkout(lotBuyer, [checked(a, 2)], "BANK_TRANSFER");
        expectStatus(unavailable, 422, "PAYMENT_METHOD_UNAVAILABLE");
        assert.doesNotMatch(unavailable.json.error.message, /hoặc chuyển khoản/);
        assert.deepEqual(await untouched(), untouchedBefore);
        expectStatus(await set(lotBuyer, a, 0), 200);
        Object.assign(process.env, fakeBank);
        const previousStock = await stock(a);
        await prisma.product.update({ where: { id: a.id }, data: { saleUnit: "BOX" } });
        expectStatus(await checkout(buyer1, [checked(a, 2), checked(b)]), 409, "CART_CHANGED");
        assert.equal(await stock(a), previousStock);
        await prisma.product.update({ where: { id: a.id }, data: { saleUnit: a.saleUnit } });
        const placed = await checkout(buyer1, [checked(a, 2), checked(b)], "BANK_TRANSFER");
        assertPrivate(placed);
        const transfer = expectStatus(placed, 201);
        assert.equal(transfer.paymentMethod, "BANK_TRANSFER");
        assert.equal(transfer.paymentInstructions.accountNumber, fakeBank.BANK_TRANSFER_ACCOUNT_NUMBER);
        assert.equal(transfer.paymentStatus, "UNPAID");
        assert.equal(transfer.status, "PENDING");
        assert.equal(transfer.totalAmount, "404.6");
        assert.equal(transfer.fulfillments.length, 2);
        const list = await call("/retail/orders", { token: buyer1 });
        assertPrivate(list);
        assert.equal(expectStatus(list, 200)[0].id, transfer.id);
        const getOrder = token => call("/retail/orders/" + transfer.id, { token });
        await prisma.product.update({ where: { id: a.id }, data: { name: "Renamed", saleUnit: "BOX" } });
        const detail = await getOrder(buyer1);
        const originalLine = detail.json.data.items.find(line => line.productId === a.id);
        assert.equal(originalLine.product.name, a.name);
        assert.equal(originalLine.saleUnitAtPurchase, a.saleUnit);
        await prisma.product.update({ where: { id: a.id }, data: { name: a.name, saleUnit: a.saleUnit } });
        assertPrivate(detail);
        assert.equal(expectStatus(detail, 200).items.length, 2);
        assert.deepEqual(new Set(detail.json.data.fulfillments.map(part => part.artisanId)), new Set([workshopA.id, workshopB.id]));
        const retailSnapshot = () => Promise.all([
            prisma.retailOrder.findUniqueOrThrow({ where: { id: transfer.id }, select: {
                status: true, paymentStatus: true,
                fulfillments: { orderBy: { artisanId: "asc" }, select: { artisanId: true, status: true, paymentStatus: true } },
            } }),
            stock(a), stock(b), prisma.cartItem.count(), prisma.notification.count(),
        ]);
        const before = await retailSnapshot();
        expectStatus(await getOrder(buyer2), 404, "NOT_FOUND");
        expectStatus(await status(artisanA, transfer, "CONFIRMED", workshopB), 404, "NOT_FOUND");
        const after = await retailSnapshot();
        assert.deepEqual(after, before);
        const review = targetType => call("/reviews", { token: buyer1, body: {
            targetType, ...(targetType === "PRODUCT" && { productId: a.id }), artisanId: workshopA.id,
            retailOrderId: transfer.id, rating: 5, comment: "Đánh giá đã xác minh",
        } });
        expectStatus(await review("PRODUCT"), 409);
        for (const [artisan, workshop] of [[artisanA, workshopA], [artisanB, workshopB]]) {
            const confirmed = await status(artisan, transfer, "CONFIRMED", workshop);
            assertPrivate(confirmed);
            expectStatus(confirmed, 200);
            expectStatus(await review("PRODUCT"), 409);
        }
        // BANK_TRANSFER orders cannot enter SHIPPING before payment is confirmed.
        expectStatus(await status(artisanA, transfer, "SHIPPING", workshopA), 409, "PAYMENT_CONFIRMATION_REQUIRED");
        const paid = async () => Number(expectStatus(await call("/admin/analytics", { token: admin }), 200).retail.paidRevenue);
        const beforePayment = await paid();
        const reconciled = await call(`/payments/bank-transfer/${transfer.id}/reconcile`, {
            token: admin,
            body: { receivedAmount: 405, bankRef: "VCB-TEST-1" },
        });
        assertPrivate(reconciled);
        assert.equal(expectStatus(reconciled, 200).paymentStatus, "PAID");
        assert.equal(Math.round(((await paid()) - beforePayment) * 100), 40460);

        for (const [artisan, workshop] of [[artisanA, workshopA], [artisanB, workshopB]]) {
            const shipped = await status(artisan, transfer, "SHIPPING", workshop);
            assertPrivate(shipped);
            expectStatus(shipped, 200);
            expectStatus(await review("PRODUCT"), 409);
        }
        // Once in SHIPPING, bank transfer reconciliation is closed.
        expectStatus(await call(`/payments/bank-transfer/${transfer.id}/reconcile`, {
            token: admin,
            body: { receivedAmount: 405, bankRef: "VCB-TEST-2" },
        }), 409, "TRANSFER_CLOSED_FOR_SHIPPING");

        const deliveredA = await status(artisanA, transfer, "DELIVERED", workshopA);
        assertPrivate(deliveredA);
        expectStatus(deliveredA, 200);
        // One workshop delivered: the order waits for the other, and the transfer was counted once, at reconciliation.
        const partly = (await getOrder(buyer1)).json.data;
        assert.deepEqual([partly.status, partly.paymentStatus], ["SHIPPING", "PAID"]);
        assert.deepEqual(new Map(partly.fulfillments.map(part => [part.artisanId, part.status])),
            new Map([[workshopA.id, "DELIVERED"], [workshopB.id, "SHIPPING"]]));
        assert.equal(Math.round(((await paid()) - beforePayment) * 100), 40460);
        const deliveredB = await status(admin, transfer, "DELIVERED", workshopB);
        assertPrivate(deliveredB);
        expectStatus(deliveredB, 200);
        const delivered = (await getOrder(buyer1)).json.data;
        assert.equal(delivered.status, "DELIVERED");
        assert.equal(delivered.paymentStatus, "PAID");
        for (const target of ["PRODUCT", "ARTISAN"]) {
            assert.equal(expectStatus(await review(target), 201).isVerifiedPurchase, true);
            expectStatus(await review(target), 409);
        }

        const stockAfterDelivery = [await stock(a), await stock(b)];
        async function newOrder(method = "COD") {
            expectStatus(await set(buyer1, a, 1), 200);
            expectStatus(await set(buyer1, b, 1), 200);
            return expectStatus(await checkout(buyer1, [checked(a), checked(b)], method), 201);
        }
        for (const method of ["COD", "BANK_TRANSFER"]) {
            const pending = await newOrder(method);
            const cancelled = expectStatus(await status(buyer1, pending, "CANCELLED"), 200);
            assert.equal(cancelled.status, "CANCELLED");
            assert.equal(cancelled.totalAmount, "0");
            assert.deepEqual([await stock(a), await stock(b)], stockAfterDelivery);
        }
        const cod = await newOrder();
        expectStatus(await status(artisanA, cod, "CONFIRMED", workshopA), 200);
        expectStatus(await status(buyer1, cod, "CANCELLED"), 409);
        assert.deepEqual([await stock(a), await stock(b)], stockAfterDelivery.map(quantity => quantity - 1));
        expectStatus(await status(artisanA, cod, "SHIPPING", workshopA), 200);
        expectStatus(await status(artisanA, cod, "DELIVERED", workshopA), 409, "PAYMENT_CONFIRMATION_REQUIRED");
        // COD is collected part by part, so revenue follows each workshop's own delivery.
        const beforeCollection = await paid();
        const collected = async () => Math.round(((await paid()) - beforeCollection) * 100);
        const codOrder = async () => expectStatus(await call("/retail/orders/" + cod.id, { token: buyer1 }), 200);
        assert.equal(expectStatus(await status(artisanA, cod, "DELIVERED", workshopA, true), 200).paymentStatus, "PAID");
        assert.equal(await collected(), 10125);
        assert.equal((await codOrder()).paymentStatus, "UNPAID");
        for (const state of ["CONFIRMED", "SHIPPING"]) expectStatus(await status(artisanB, cod, state, workshopB), 200);
        assert.equal(await collected(), 10125);
        expectStatus(await status(artisanB, cod, "DELIVERED", workshopB, true), 200);
        assert.equal(await collected(), 30335);
        assert.equal((await codOrder()).paymentStatus, "PAID");

        for (const token of [buyer1, buyer2]) expectStatus(await set(token, last, 1), 200);
        const race = await Promise.all([buyer1, buyer2].map(token => checkout(token, [checked(last)])));
        assert.deepEqual(race.map(result => result.status).sort(), [201, 409]);
        const loser = race.findIndex(result => result.status === 409);
        expectStatus(race[loser], 409, "CART_CHANGED");
        assert.equal(await stock(last), 0);
        const losingToken = [buyer1, buyer2][loser];
        const remaining = expectStatus(await cart(losingToken), 200);
        assert.equal(remaining[0].product.id, last.id);
        assert.equal(remaining[0].quantity, 1);
        assert.equal(remaining[0].product.unavailableReason, "OUT_OF_STOCK");
        expectStatus(await set(losingToken, last, 0), 200);

        expectStatus(await set(buyer1, a, 1), 200);
        async function blocked(reason) {
            const [{ product: row }] = expectStatus(await cart(buyer1), 200);
            assert.equal(row.isAvailable, false);
            assert.equal(row.unavailableReason, reason);
            assert.deepEqual(row.artisan, { id: workshopA.id, workshopName: workshopA.workshopName });
            expectStatus(await checkout(buyer1, [checked(a)]), 409, "CART_CHANGED");
        }
        await prisma.product.update({ where: { id: a.id }, data: { isPublished: false } });
        await blocked("HIDDEN");
        await prisma.product.update({ where: { id: a.id }, data: { isPublished: true } });
        await prisma.artisanProfile.update({ where: { id: workshopA.id }, data: { isSuspended: true } });
        suspendedWorkshop = workshopA;
        await blocked("WORKSHOP_SUSPENDED");
        await prisma.artisanProfile.update({ where: { id: workshopA.id }, data: { isSuspended: workshopA.isSuspended } });
        suspendedWorkshop = undefined;
        await prisma.product.update({ where: { id: a.id }, data: { price: "101.26" } });
        expectStatus(await checkout(buyer1, [checked(a)]), 409, "CART_CHANGED");
        assert.equal((await cart(buyer1)).json.data[0].product.price, "101.26");
        await prisma.product.update({ where: { id: a.id }, data: { pricingMode: "CONTACT", price: null } });
        await blocked("CONTACT_ONLY");
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        try {
            if (suspendedWorkshop) await prisma.artisanProfile.update({
                where: { id: suspendedWorkshop.id }, data: { isSuspended: suspendedWorkshop.isSuspended },
            });
            const orders = await prisma.retailOrder.findMany({ where: { buyerId: { in: buyers } }, select: { id: true, orderCode: true } });
            for (const { orderCode } of orders) await prisma.notification.deleteMany({ where: { message: { contains: orderCode } } });
            await prisma.review.deleteMany({ where: { buyerId: { in: buyers } } });
            await prisma.retailOrder.deleteMany({ where: { buyerId: { in: buyers } } });
            await prisma.user.deleteMany({ where: { id: { in: buyers } } });
            await prisma.productBatch.deleteMany({ where: { productId: { in: fixtures } } });
            await prisma.product.deleteMany({ where: { id: { in: fixtures } } });
        } finally {
            await prisma.$disconnect();
        }
    }
});
