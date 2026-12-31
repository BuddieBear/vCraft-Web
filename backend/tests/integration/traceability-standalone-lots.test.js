import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { defaultStageCodes, productionStepTitles, usesDefaultProductionSteps } from "../../../frontend/src/data/production-steps.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { assertIsolatedTestDatabase } from "../test-env.js";
import { evidenceImage } from "../lot-fixtures.js";

test("standalone lot edit, cancel, allocation guards, audit logs, and public recent lots", async () => {
    assertIsolatedTestDatabase();
    const runId = randomBytes(6).toString("hex");
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    async function api(path, { method = "GET", body, token } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(`${base}/api${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const contentType = response.headers.get("content-type") || "";
        const bytes = Buffer.from(await response.arrayBuffer());
        return {
            status: response.status,
            headers: response.headers,
            json: response.status === 204 || /image\/png/i.test(contentType)
                ? null
                : JSON.parse(bytes.toString("utf8")),
        };
    }

    const login = async (email, password = process.env.SEED_DEMO_PASSWORD) => {
        const result = await api("/auth/login", { method: "POST", body: { email, password } });
        assert.equal(result.status, 200, result.json.error?.code);
        return result.json.data.accessToken;
    };

    const createdBatchIds = [];
    const createdOrderIds = [];

    async function completeBatch(token, batch) {
        const steps = productionStepTitles(batch.productionSteps);
        const isDefault = usesDefaultProductionSteps(batch.productionSteps);
        const today = vietnamToday();
        for (let index = 0; index < steps.length; index++) {
            const logBody = {
                stageTitle: steps[index],
                description: `Nhật ký công đoạn ${index + 1} (${runId})`,
                loggedOn: today,
                stepOrder: index + 1,
                ...(isDefault && { stage: defaultStageCodes[index] }),
                ...(index === 0 && { evidenceImageUrls: [await evidenceImage(batch.id)] }),
            };
            const createdLog = await api(`/traceability/batches/${batch.id}/logs`, {
                method: "POST",
                token,
                body: logBody,
            });
            assert.equal(createdLog.status, 201, createdLog.json?.error?.message);
        }
        const finished = await api(`/traceability/batches/${batch.id}/complete`, { method: "POST", token });
        assert.equal(finished.status, 200, finished.json?.error?.message);
        return finished.json.data;
    }

    try {
        const artisan = await login("nep-van@nhaxa.example");
        const otherArtisan = await login("soi-moc@nhaxa.example");
        const artisanUser = await prisma.user.findUniqueOrThrow({ where: { email: "nep-van@nhaxa.example" }, select: { id: true } });
        const buyerUser = await prisma.user.findUniqueOrThrow({ where: { email: "buyer@nhaxa.example" }, select: { id: true } });
        const workshop = await prisma.artisanProfile.findUniqueOrThrow({ where: { userId: artisanUser.id }, select: { id: true } });
        const product = await prisma.product.findFirstOrThrow({
            where: { artisanId: workshop.id, isPublished: true },
            select: { id: true, name: true },
        });

        // 1. Create IN_PROGRESS standalone lot and edit quantity without reason
        const inProgressCode = `SL-IP-${runId}`;
        const createdIp = await api("/traceability/batches", {
            method: "POST",
            token: artisan,
            body: { productId: product.id, batchCode: inProgressCode, totalQuantity: 10 },
        });
        assert.equal(createdIp.status, 201, createdIp.json?.error?.message);
        const ipBatch = createdIp.json.data;
        createdBatchIds.push(ipBatch.id);

        // Other artisan cannot edit or cancel
        assert.equal((await api(`/traceability/batches/${ipBatch.id}`, {
            method: "PATCH",
            token: otherArtisan,
            body: { totalQuantity: 12 },
        })).status, 404);
        assert.equal((await api(`/traceability/batches/${ipBatch.id}/cancel`, {
            method: "POST",
            token: otherArtisan,
        })).status, 404);

        const editedIp = await api(`/traceability/batches/${ipBatch.id}`, {
            method: "PATCH",
            token: artisan,
            body: { totalQuantity: 15 },
        });
        assert.equal(editedIp.status, 200, editedIp.json?.error?.message);
        assert.equal(editedIp.json.data.totalQuantity, 15);
        assert.equal(editedIp.json.data.allocatedQuantity, 0);

        // Cancel unallocated IN_PROGRESS standalone lot (no reason required)
        const cancelledIp = await api(`/traceability/batches/${ipBatch.id}/cancel`, {
            method: "POST",
            token: artisan,
        });
        assert.equal(cancelledIp.status, 200, cancelledIp.json?.error?.message);
        assert.equal(cancelledIp.json.data.status, "CANCELLED");
        assert.equal((await api(`/traceability/batches/${inProgressCode}/timeline`)).status, 404);
        assert.equal((await api(`/traceability/batches/${inProgressCode}/qr`)).status, 404);

        // Re-cancelling already cancelled standalone lot returns 409
        const recancelIp = await api(`/traceability/batches/${ipBatch.id}/cancel`, {
            method: "POST",
            token: artisan,
        });
        assert.equal(recancelIp.status, 409);
        assert.equal(recancelIp.json.error?.code, "BATCH_CANNOT_CANCEL");

        // 2. Completed unallocated standalone lot: edit & cancel require reason + auditLog
        const completedCode = `SL-CP-${runId}`;
        const createdCp = await api("/traceability/batches", {
            method: "POST",
            token: artisan,
            body: { productId: product.id, batchCode: completedCode, totalQuantity: 20 },
        });
        assert.equal(createdCp.status, 201);
        const cpBatch = createdCp.json.data;
        createdBatchIds.push(cpBatch.id);
        await completeBatch(artisan, cpBatch);

        const editNoReason = await api(`/traceability/batches/${cpBatch.id}`, {
            method: "PATCH",
            token: artisan,
            body: { totalQuantity: 18 },
        });
        assert.equal(editNoReason.status, 400);
        assert.equal(editNoReason.json.error?.code, "VALIDATION_ERROR");
        assert.equal(editNoReason.json.error?.fields?.[0]?.name, "reason");

        const editReason = "Cập nhật kiểm kê thực tế sau hoàn thành";
        // A finished lot cannot grow: the extra units would have no journal behind them (#69).
        const raised = await api(`/traceability/batches/${cpBatch.id}`, {
            method: "PATCH",
            token: artisan,
            body: { totalQuantity: 25, reason: editReason },
        });
        assert.equal(raised.status, 409);
        assert.equal(raised.json.error?.code, "BATCH_COMPLETED_NO_INCREASE");
        assert.equal(raised.json.error?.fields?.[0]?.name, "totalQuantity");
        assert.equal((await prisma.productBatch.findUniqueOrThrow({ where: { id: cpBatch.id } })).totalQuantity, 20);

        const editedCp = await api(`/traceability/batches/${cpBatch.id}`, {
            method: "PATCH",
            token: artisan,
            body: { totalQuantity: 18, reason: editReason },
        });
        assert.equal(editedCp.status, 200, editedCp.json?.error?.message);
        assert.equal(editedCp.json.data.totalQuantity, 18);
        assert.equal(editedCp.json.data.allocatedQuantity, 0);

        const editAudit = await prisma.auditLog.findFirst({
            where: { action: "BATCH_CORRECTED", targetTable: "product_batches", targetRecordId: cpBatch.id },
            orderBy: { createdAt: "desc" },
        });
        assert.ok(editAudit, "Expected BATCH_CORRECTED auditLog entry");
        assert.equal(editAudit.userId, artisanUser.id);
        assert.equal(editAudit.metadata.batchCode, completedCode);
        assert.equal(editAudit.metadata.previousQuantity, 20);
        assert.equal(editAudit.metadata.newQuantity, 18);
        assert.equal(editAudit.metadata.allocatedQuantity, 0);
        assert.equal(editAudit.metadata.reason, editReason);

        const cancelNoReason = await api(`/traceability/batches/${cpBatch.id}/cancel`, {
            method: "POST",
            token: artisan,
        });
        assert.equal(cancelNoReason.status, 400);
        assert.equal(cancelNoReason.json.error?.code, "VALIDATION_ERROR");
        assert.equal(cancelNoReason.json.error?.fields?.[0]?.name, "reason");

        const cancelReason = "Hủy lô ghi nhầm mã sản phẩm";
        const cancelledCp = await api(`/traceability/batches/${cpBatch.id}/cancel`, {
            method: "POST",
            token: artisan,
            body: { reason: cancelReason },
        });
        assert.equal(cancelledCp.status, 200, cancelledCp.json?.error?.message);
        assert.equal(cancelledCp.json.data.status, "CANCELLED");

        const cancelAudit = await prisma.auditLog.findFirst({
            where: { action: "BATCH_CANCELLED", targetTable: "product_batches", targetRecordId: cpBatch.id },
            orderBy: { createdAt: "desc" },
        });
        assert.ok(cancelAudit, "Expected BATCH_CANCELLED auditLog entry");
        assert.equal(cancelAudit.userId, artisanUser.id);
        assert.equal(cancelAudit.metadata.batchCode, completedCode);
        assert.equal(cancelAudit.metadata.previousStatus, "COMPLETED");
        assert.equal(cancelAudit.metadata.reason, cancelReason);
        assert.equal((await api(`/traceability/batches/${completedCode}/timeline`)).status, 404);
        assert.equal((await api(`/traceability/batches/${completedCode}/qr`)).status, 404);

        // 3. Allocated standalone lot: mine exposes allocatedQuantity, blocks reduce below allocated & blocks cancel
        const allocCode = `SL-AL-${runId}`;
        const createdAlloc = await api("/traceability/batches", {
            method: "POST",
            token: artisan,
            body: { productId: product.id, batchCode: allocCode, totalQuantity: 10 },
        });
        assert.equal(createdAlloc.status, 201);
        const allocBatch = createdAlloc.json.data;
        createdBatchIds.push(allocBatch.id);
        await completeBatch(artisan, allocBatch);

        const order = await prisma.retailOrder.create({
            data: {
                orderCode: `ORD-${runId}`,
                buyerId: buyerUser.id,
                recipientName: "Test Buyer",
                recipientPhone: "0900000000",
                shippingAddress: "Van Phuc, Ha Dong, Ha Noi",
                totalAmount: 100000,
                items: {
                    create: {
                        productId: product.id,
                        artisanId: workshop.id,
                        quantity: 4,
                        unitPrice: 25000,
                        subtotal: 100000,
                        lots: { create: { batchId: allocBatch.id, quantity: 4 } },
                    },
                },
            },
        });
        createdOrderIds.push(order.id);

        const mine = await api(`/traceability/mine?productId=${product.id}&limit=100`, { token: artisan });
        assert.equal(mine.status, 200);
        const mineAlloc = mine.json.data.find(row => row.id === allocBatch.id);
        assert.ok(mineAlloc, "Expected allocated batch in /mine");
        assert.equal(mineAlloc.allocatedQuantity, 4);

        const belowAllocated = await api(`/traceability/batches/${allocBatch.id}`, {
            method: "PATCH",
            token: artisan,
            body: { totalQuantity: 3, reason: "Giảm dưới mức phân bổ" },
        });
        assert.equal(belowAllocated.status, 409);
        assert.equal(belowAllocated.json.error?.code, "BATCH_QUANTITY_BELOW_ALLOCATED");

        const cancelAllocated = await api(`/traceability/batches/${allocBatch.id}/cancel`, {
            method: "POST",
            token: artisan,
            body: { reason: "Thử hủy lô đã phân bổ" },
        });
        assert.equal(cancelAllocated.status, 409);
        assert.equal(cancelAllocated.json.error?.code, "BATCH_ALLOCATED_TO_ORDERS");

        const matchAllocated = await api(`/traceability/batches/${allocBatch.id}`, {
            method: "PATCH",
            token: artisan,
            body: { totalQuantity: 4, reason: "Điều chỉnh đúng bằng số đã phân bổ" },
        });
        assert.equal(matchAllocated.status, 200, matchAllocated.json?.error?.message);
        assert.equal(matchAllocated.json.data.totalQuantity, 4);
        assert.equal(matchAllocated.json.data.allocatedQuantity, 4);

        // 4. Public recent lots endpoint returns eligible lots with zero private fields
        const recent = await api("/traceability/public/recent");
        assert.equal(recent.status, 200, recent.json?.error?.message);
        assert.ok(Array.isArray(recent.json.data));
        // The public lot tree lists up to 24 lots with the facts the public lot page already shows.
        assert.ok(recent.json.data.length >= 1 && recent.json.data.length <= 24);
        assert.ok(recent.json.data.some(item => item.batchCode === allocCode), "Expected active logged batch in recent list");
        assert.ok(!recent.json.data.some(item => item.batchCode === inProgressCode || item.batchCode === completedCode), "Cancelled batches must not appear in public recent lots");
        for (const item of recent.json.data) {
            assert.deepEqual(Object.keys(item).sort(), ["batchCode", "createdAt", "logCount", "logs", "product", "productionSteps", "startedAt", "status", "totalQuantity"]);
            assert.deepEqual(Object.keys(item.product).sort(), ["artisan", "id", "name", "saleUnit", "slug"]);
            assert.deepEqual(Object.keys(item.product.artisan).sort(), ["id", "workshopName"]);
            for (const log of item.logs) assert.deepEqual(Object.keys(log).sort(), ["loggedAt", "stageTitle", "stepOrder"]);
            assert.ok(["COMPLETED", "IN_PROGRESS"].includes(item.status));
            assert.ok(item.logCount > 0);
        }
    } finally {
        if (createdOrderIds.length) {
            await prisma.retailOrder.deleteMany({ where: { id: { in: createdOrderIds } } });
        }
        if (createdBatchIds.length) {
            await prisma.auditLog.deleteMany({
                where: { targetTable: "product_batches", targetRecordId: { in: createdBatchIds } },
            });
            await prisma.productBatch.deleteMany({ where: { id: { in: createdBatchIds } } });
        }
        await new Promise(resolve => server.close(resolve));
    }
});
