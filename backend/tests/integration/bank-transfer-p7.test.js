import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { prisma } from "../../src/database/prisma.js";
import { reconcileBankTransferTransaction } from "../../src/repositories/bank-transfer.repository.js";
import { transitionWorkshopOrder } from "../../src/repositories/retail.repository.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("reconcileBankTransferTransaction handles validation, history, underpaid/exact/overpaid and audit logs", async () => {
    assertIsolatedTestDatabase();
    const suffix = randomUUID().slice(0, 8);
    const createdUsers = [];
    const createdArtisans = [];
    const createdOrders = [];

    async function makeUser(role, label) {
        const user = await prisma.user.create({
            data: {
                email: `bt-p7-${suffix}-${label}@example.test`,
                passwordHash: "!",
                fullName: `Test ${label}`,
                role,
            },
        });
        createdUsers.push(user.id);
        return user;
    }

    async function makeWorkshop(userId, label) {
        const workshop = await prisma.artisanProfile.create({
            data: {
                userId,
                workshopName: `Workshop ${label} ${suffix}`,
                address: "Nha Xá",
                latitude: 20.631,
                longitude: 105.957,
                verificationStatus: "APPROVED",
            },
        });
        createdArtisans.push(workshop.id);
        return workshop;
    }

    async function makeOrder({ buyerId, paymentMethod = "BANK_TRANSFER", status = "PENDING", totalAmount = 500000, fulfillments = [] }) {
        const order = await prisma.retailOrder.create({
            data: {
                orderCode: `BTP7-${suffix}-${createdOrders.length + 1}`,
                buyerId,
                recipientName: "Người nhận",
                recipientPhone: "0912345678",
                shippingAddress: "Làng lụa Nha Xá",
                totalAmount,
                paymentMethod,
                paymentStatus: "UNPAID",
                status,
                paymentInstructions: paymentMethod === "BANK_TRANSFER" ? {
                    collectionScope: "ORDER",
                    bankBin: "970436",
                    bankCode: "VCB",
                    bankName: "Vietcombank",
                    accountNumber: "001100111222",
                    accountName: "VCRAFT TEST",
                    transferContent: `VCRAFT BTP7-${suffix}-${createdOrders.length + 1}`,
                    originalAmount: totalAmount,
                    qrPayload: "000201",
                    qrDataUrl: "data:image/png;base64,AA==",
                    capturedAt: new Date().toISOString(),
                } : null,
                fulfillments: {
                    create: fulfillments.map((item) => ({
                        artisanId: item.artisanId,
                        status: item.status ?? "PENDING",
                        paymentStatus: item.paymentStatus ?? "UNPAID",
                    })),
                },
            },
        });
        createdOrders.push(order.id);
        return order;
    }

    try {
        const admin = await makeUser("ADMIN", "admin");
        const buyer = await makeUser("BUYER", "buyer");
        const sellerA = await makeUser("ARTISAN", "seller-a");
        const sellerB = await makeUser("ARTISAN", "seller-b");
        const workshopA = await makeWorkshop(sellerA.id, "A");
        const workshopB = await makeWorkshop(sellerB.id, "B");

        const codOrder = await makeOrder({ buyerId: buyer.id, paymentMethod: "COD" });
        const cancelledOrder = await makeOrder({ buyerId: buyer.id, status: "CANCELLED" });
        const transferOrder = await makeOrder({
            buyerId: buyer.id,
            totalAmount: 500000,
            fulfillments: [
                { artisanId: workshopA.id, status: "PENDING" },
                { artisanId: workshopB.id, status: "CANCELLED" },
            ],
        });
        const overpaidOrder = await makeOrder({
            buyerId: buyer.id,
            totalAmount: 300000,
            fulfillments: [{ artisanId: workshopA.id, status: "CONFIRMED" }],
        });

        await assert.rejects(
            () => reconcileBankTransferTransaction({ orderId: transferOrder.id, actorId: admin.id, receivedAmount: 0 }),
            (error) => error.status === 400 && error.code === "VALIDATION_ERROR",
        );
        await assert.rejects(
            () => reconcileBankTransferTransaction({ orderId: transferOrder.id, actorId: admin.id, receivedAmount: "abc" }),
            (error) => error.status === 400 && error.code === "VALIDATION_ERROR",
        );
        await assert.rejects(
            () => reconcileBankTransferTransaction({ orderId: randomUUID(), actorId: admin.id, receivedAmount: 500000 }),
            (error) => error.status === 404 && error.code === "ORDER_NOT_FOUND",
        );
        await assert.rejects(
            () => reconcileBankTransferTransaction({ orderId: codOrder.id, actorId: admin.id, receivedAmount: 500000 }),
            (error) => error.status === 400 && error.code === "INVALID_PAYMENT_METHOD",
        );
        await assert.rejects(
            () => reconcileBankTransferTransaction({ orderId: cancelledOrder.id, actorId: admin.id, receivedAmount: 500000 }),
            (error) => error.status === 409 && error.code === "ORDER_CANCELLED",
        );
        for (const closedStatus of ["SHIPPING", "DELIVERED"]) {
            const closedOrder = await makeOrder({ buyerId: buyer.id, status: closedStatus });
            await assert.rejects(
                () => reconcileBankTransferTransaction({ orderId: closedOrder.id, actorId: admin.id, receivedAmount: 500000 }),
                (error) => error.status === 409 && error.code === "TRANSFER_CLOSED_FOR_SHIPPING",
            );
        }

        const underpaid = await reconcileBankTransferTransaction({
            orderId: transferOrder.id,
            actorId: admin.id,
            receivedAmount: 450000,
            bankRef: "FT-1",
            note: "Thiếu 50k",
        });
        assert.equal(underpaid.paymentStatus, "UNPAID");
        assert.equal(underpaid.transferReconciliation.matchStatus, "UNDERPAID");
        assert.equal(underpaid.transferReconciliation.deltaAmount, -50000);
        assert.equal(underpaid.transferReconciliation.history.length, 1);

        const exact = await reconcileBankTransferTransaction({
            orderId: transferOrder.id,
            actorId: admin.id,
            receivedAmount: 500000,
            bankRef: "FT-2",
            note: "Đủ tiền",
        });
        assert.equal(exact.paymentStatus, "PAID");
        assert.equal(exact.transferReconciliation.matchStatus, "EXACT");
        assert.equal(exact.transferReconciliation.deltaAmount, 0);
        assert.equal(exact.transferReconciliation.history.length, 2);
        assert.equal(exact.transferReconciliation.history[0].matchStatus, "UNDERPAID");
        assert.equal(exact.transferReconciliation.history[1].matchStatus, "EXACT");

        const transferFulfillments = await prisma.retailFulfillment.findMany({
            where: { orderId: transferOrder.id },
        });
        const partA = transferFulfillments.find((row) => row.artisanId === workshopA.id);
        const partB = transferFulfillments.find((row) => row.artisanId === workshopB.id);
        assert.equal(partA.paymentStatus, "PAID");
        assert.equal(partB.paymentStatus, "UNPAID");

        const overpaid = await reconcileBankTransferTransaction({
            orderId: overpaidOrder.id,
            actorId: admin.id,
            receivedAmount: 320000.5,
            bankRef: "FT-3",
        });
        assert.equal(overpaid.paymentStatus, "PAID");
        assert.equal(overpaid.transferReconciliation.matchStatus, "OVERPAID");
        assert.equal(overpaid.transferReconciliation.deltaAmount, 20000.5);

        const logs = await prisma.auditLog.findMany({
            where: { action: "BANK_TRANSFER_RECONCILED", targetRecordId: { in: [transferOrder.id, overpaidOrder.id] } },
            orderBy: { createdAt: "asc" },
        });
        assert.equal(logs.length, 3);
        assert.equal(logs[0].metadata.matchStatus, "UNDERPAID");
        assert.equal(logs[1].metadata.matchStatus, "EXACT");
        assert.equal(logs[2].metadata.matchStatus, "OVERPAID");

        // A synthetic row as main left it: one workshop already shipping, nothing paid yet.
        const legacy = await makeOrder({
            buyerId: buyer.id,
            status: "CONFIRMED",
            fulfillments: [
                { artisanId: workshopA.id, status: "SHIPPING" },
                { artisanId: workshopB.id, status: "CONFIRMED" },
            ],
        });
        const move = (workshop, status) => transitionWorkshopOrder({ id: admin.id, role: "ADMIN" }, legacy.id, workshop.id, status, false);
        const reconcile = receivedAmount => reconcileBankTransferTransaction({ orderId: legacy.id, actorId: admin.id, receivedAmount });
        await assert.rejects(() => move(workshopA, "DELIVERED"), { code: "PAYMENT_CONFIRMATION_REQUIRED" });
        await assert.rejects(() => move(workshopB, "SHIPPING"), { code: "PAYMENT_CONFIRMATION_REQUIRED" });
        assert.equal((await reconcile(450000)).paymentStatus, "UNPAID");
        await assert.rejects(() => move(workshopA, "DELIVERED"), { code: "PAYMENT_CONFIRMATION_REQUIRED" });
        assert.equal((await reconcile(500000)).paymentStatus, "PAID");
        await assert.rejects(() => reconcile(500000), { code: "TRANSFER_CLOSED_FOR_SHIPPING" });
        await move(workshopA, "DELIVERED");
        await move(workshopB, "SHIPPING");
        await move(workshopB, "DELIVERED");
        const delivered = await prisma.retailOrder.findUniqueOrThrow({ where: { id: legacy.id }, include: { fulfillments: true } });
        assert.deepEqual([delivered.status, delivered.paymentStatus], ["DELIVERED", "PAID"]);
        assert.ok(delivered.fulfillments.every(part => part.status === "DELIVERED" && part.paymentStatus === "PAID"));
    } finally {
        if (createdOrders.length) {
            await prisma.auditLog.deleteMany({ where: { targetRecordId: { in: createdOrders } } });
            await prisma.retailOrder.deleteMany({ where: { id: { in: createdOrders } } });
        }
        if (createdArtisans.length) {
            await prisma.artisanProfile.deleteMany({ where: { id: { in: createdArtisans } } });
        }
        if (createdUsers.length) {
            await prisma.user.deleteMany({ where: { id: { in: createdUsers } } });
        }
        await prisma.$disconnect();
    }
});
