import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";

function localUiDatabase(value) {
    if (!URL.canParse(value)) return null;
    const url = new URL(value);
    return url.protocol === "postgresql:" && ["127.0.0.1", "localhost"].includes(url.hostname) &&
        /^\/vcraft_orm_test_phase0_ui[a-z0-9_]+$/.test(url.pathname) && !url.search && !url.hash ? url : null;
}

const runtime = localUiDatabase(process.env.DATABASE_URL);
const migration = localUiDatabase(process.env.MIGRATION_DATABASE_URL);
assert.ok(process.env.NODE_ENV === "test" && runtime && migration &&
    runtime.hostname === migration.hostname && (runtime.port || "5432") === (migration.port || "5432") &&
    runtime.pathname === migration.pathname,
    "Set NODE_ENV=test. DATABASE_URL and MIGRATION_DATABASE_URL must target the same local Phase 0 UI PostgreSQL database without URL options.");
const db = new PrismaClient({ datasourceUrl: runtime.href });
try {
    await db.$transaction(async tx => {
        const buyerId = (await tx.user.findUniqueOrThrow({ where: { username: "buyer" } })).id;
        const admin = await tx.user.findUniqueOrThrow({ where: { username: "admin" } });
        await tx.communityNews.create({ data: {
            authorAdminId: admin.id, title: "[Minh họa] Tham quan xưởng dệt Nha Xá",
            slug: "qa-tham-quan-xuong", category: "FESTIVAL_EVENT",
            content: "Bản tin minh họa dùng để kiểm tra trang tin cộng đồng trong môi trường thử nghiệm.",
        } });
        const internal = await tx.artisanProfile.findFirstOrThrow({
            where: { verificationStatus: "APPROVED", user: { email: { endsWith: "@nhaxa.example" } } },
            orderBy: { workshopName: "asc" }, include: { user: true },
        });
        const user = await tx.user.create({ data: {
            email: "phase0@example.invalid", username: "phase0qa", role: "ARTISAN",
            fullName: "QA Phase 0", passwordHash: internal.user.passwordHash,
        } });
        const shop = await tx.artisanProfile.create({ data: {
            userId: user.id, workshopName: "QA Phase 0", address: "QA only",
            latitude: 20.64, longitude: 105.97, verificationStatus: "APPROVED",
        } });
        const products = [];
        for (const [i, artisanId] of [shop.id, internal.id].entries()) {
            products.push(await tx.product.create({ data: {
                artisanId, name: "QA Silk " + i, slug: "qa-silk-" + i,
                price: 100000, stockQuantity: 20, saleUnit: "PIECE",
            } }));
        }
        for (const status of ["ARTISANS_BIDDING", "BUYER_ACCEPTED"]) {
            const accepted = status === "BUYER_ACCEPTED";
            const quote = await tx.quotationRequest.create({ data: {
                buyerId, title: "QA " + status, specifications: "QA silk 90 x 90 cm",
                targetQuantity: 10, deadline: new Date(Date.now() + 30 * 86400000), status,
                recipients: { create: { artisanId: shop.id } },
                bids: { create: { artisanId: shop.id, proposedPrice: 1000000,
                    proposedCompletionDays: 7, status: accepted ? "ACCEPTED" : "SUBMITTED" } },
            }, include: { bids: true } });
            if (accepted) await tx.orderAssignment.create({ data: {
                quotationRequestId: quote.id, artisanId: shop.id, bidId: quote.bids[0].id,
                allocatedQuantity: 10, agreedPrice: 1000000,
            } });
        }
        const [{ batchDate }] = await tx.$queryRaw`SELECT CURRENT_DATE AS "batchDate"`;
        for (const batchCode of ["QA-FREE", "QA-LINKED"]) {
            await tx.productBatch.create({ data: {
                productId: products[0].id, batchCode, qrCodeUrl: "/trace/batch/" + batchCode,
                status: "COMPLETED", startedAt: batchDate, completedAt: batchDate, totalQuantity: 20,
            } });
        }
        for (const [orderCode, status, totalAmount] of [
            ["QA-FULL", "CANCELLED", 0], ["QA-PART", "PENDING", 200000], ["QA-DONE", "DELIVERED", 400000],
        ]) {
            const paymentStatus = status === "DELIVERED" ? "PAID" : "UNPAID";
            const order = await tx.retailOrder.create({ data: {
                buyerId, orderCode, status, totalAmount, paymentStatus,
                recipientName: "QA", recipientPhone: "0900000000", shippingAddress: "QA only",
                fulfillments: { create: products.map(({ artisanId }, i) => ({
                    artisanId, paymentStatus, status: i && orderCode === "QA-PART" ? "CANCELLED" : status,
                })) },
                items: { create: products.map(p => ({
                    artisanId: p.artisanId, productId: p.id, productNameAtPurchase: p.name,
                    saleUnitAtPurchase: p.saleUnit, quantity: 2, unitPrice: 100000, subtotal: 200000,
                })) },
            }, include: { items: true } });
            if (orderCode === "QA-DONE") {
                const batch = await tx.productBatch.findUniqueOrThrow({ where: { batchCode: "QA-LINKED" } });
                await tx.retailItemLot.create({ data: {
                    batchId: batch.id, itemId: order.items.find(i => i.productId === batch.productId).id, quantity: 1,
                } });
            }
        }
    });
} finally {
    await db.$disconnect();
}
