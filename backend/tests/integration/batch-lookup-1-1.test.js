import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { app } from "../../src/app.js";
import { privateBatchLandingUrl } from "../../src/config/trace-url.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("Task 1.1: batch lookup supports authorized case-insensitive codes and rejects invalid/XSS inputs", async () => {
    assertIsolatedTestDatabase();
    const runId = randomBytes(5).toString("hex");
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    async function api(path, { method = "GET", body, token } = {}) {
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const response = await fetch(base + "/api" + path, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const contentType = response.headers.get("content-type") || "";
        const bytes = Buffer.from(await response.arrayBuffer());
        return {
            status: response.status,
            headers: response.headers,
            bytes,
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

    try {
        const buyer = await login("buyer@nhaxa.example");
        const artisan = await login("nep-van@nhaxa.example");
        const otherArtisan = await login("soi-moc@nhaxa.example");
        const admin = await login("admin@nhaxa.example");

        const otherBuyerCreds = {
            email: `lookup-1-1-${runId}@example.test`,
            password: "Lookup-1-1-test-password",
            fullName: "Lookup Tester",
        };
        assert.equal((await api("/auth/register", { method: "POST", body: otherBuyerCreds })).status, 201);
        const otherBuyer = await login(otherBuyerCreds.email, otherBuyerCreds.password);

        const artisanUser = await prisma.user.findUniqueOrThrow({ where: { email: "nep-van@nhaxa.example" }, select: { id: true } });
        const workshop = await prisma.artisanProfile.findUniqueOrThrow({ where: { userId: artisanUser.id } });
        const product = await prisma.product.findFirstOrThrow({ where: { artisanId: workshop.id, isPublished: true }, select: { id: true } });

        // 1. Create mixed-case workshop batch and verify case-insensitive + whitespace lookup
        const sameCode = "NX-Simultaneous-" + runId;
        const secondProduct = await prisma.product.findFirstOrThrow({
            where: { artisan: { user: { email: "soi-moc@nhaxa.example" } }, isPublished: true },
            select: { id: true },
        });
        const create = (token, productId, batchCode) => api("/traceability/batches", {
            method: "POST", token, body: { productId, batchCode, totalQuantity: 1 },
        });
        const contenders = await Promise.all([
            create(artisan, product.id, sameCode),
            create(otherArtisan, secondProduct.id, sameCode.toUpperCase()),
        ]);
        assert.deepEqual(contenders.map(response => response.status).sort(), [201, 409]);
        assert.equal(contenders.find(response => response.status === 409).json.error.code, "BATCH_CODE_TAKEN");

        const workshopCode = `NX-Pub-${runId}`;
        const createdWorkshop = await api("/traceability/batches", {
            method: "POST",
            token: artisan,
            body: { productId: product.id, batchCode: workshopCode, totalQuantity: 5 },
        });
        assert.equal(createdWorkshop.status, 201, createdWorkshop.json.error?.message);

        const caseCollision = await api("/traceability/batches", {
            method: "POST",
            token: artisan,
            body: { productId: product.id, batchCode: workshopCode.toLowerCase(), totalQuantity: 5 },
        });
        assert.equal(caseCollision.status, 409);
        assert.equal(caseCollision.json.error?.code, "BATCH_CODE_TAKEN");

        for (const variant of [workshopCode, workshopCode.toLowerCase(), workshopCode.toUpperCase(), `  ${workshopCode.toLowerCase()}  `]) {
            const path = "/traceability/private/" + encodeURIComponent(variant) + "/timeline";
            assert.equal((await api(path)).status, 401);
            assert.equal((await api(path, { token: buyer })).status, 404);
            assert.equal((await api(path, { token: otherArtisan })).status, 404);
            const own = await api(path, { token: artisan });
            assert.equal(own.status, 200);
            assert.equal(own.json.data.batchCode, workshopCode);
        }
        assert.equal((await api("/traceability/" + workshopCode + "/qr")).status, 404);
        const retired = await fetch(base + "/trace/" + workshopCode);
        assert.equal(retired.status, 404);
        assert.ok(!(await retired.text()).includes(workshopCode));

        for (const badCode of ["<script>alert(1)</script>", "bad code!", "NX$001"]) {
            const ssrBad = await fetch(`${base}/trace/${encodeURIComponent(badCode)}`);
            assert.equal(ssrBad.status, 404, `Expected 404 SSR for ${badCode}`);
            assert.match(ssrBad.headers.get("content-type") || "", /text\/html/i);
            const html = await ssrBad.text();
            assert.ok(!html.includes("<script>alert(1)</script>"), "SSR 404 must never reflect XSS payload");
        }

        // 3. API rejects invalid/XSS codes with 400 VALIDATION_ERROR and unknown valid code with 404
        for (const invalidCode of ["<script>alert(1)</script>", "abc$123", "has space"]) {
            const res = await api(`/traceability/private/${encodeURIComponent(invalidCode)}/timeline`, { token: artisan });
            assert.equal(res.status, 400, `Expected 400 for ${invalidCode}`);
            assert.equal(res.json.error?.code, "VALIDATION_ERROR");
        }
        const missing = await api(`/traceability/by-code/${encodeURIComponent(`NX-Missing-${runId}`)}`);
        assert.equal(missing.status, 404);

        // 4. Create private wholesale batch and verify case-insensitive lookup + strict IDOR/guest protection
        const quote = await api("/wholesale/quotes", {
            method: "POST",
            token: buyer,
            body: {
                title: `Lookup private ${runId}`,
                specifications: "Task 1.1 private lookup verification",
                targetQuantity: 4,
                deadline: "2099-01-01",
                targetArtisanId: workshop.id,
                submitMode: "SEND",
            },
        });
        assert.equal(quote.status, 201);
        const quoteId = quote.json.data.id;
        const bid = await api(`/wholesale/quotes/${quoteId}/bids`, {
            method: "POST",
            token: artisan,
            body: { proposedPrice: 250000, proposedCompletionDays: 5 },
        });
        assert.equal(bid.status, 201);
        assert.equal((await api(`/wholesale/quotes/${quoteId}/accept`, { method: "POST", token: buyer, body: { bidIds: [bid.json.data.id] } })).status, 200);
        const assignment = await api(`/wholesale/quotes/${quoteId}/assignments`, {
            method: "POST",
            token: admin,
            body: { allocations: [{ bidId: bid.json.data.id, quantity: 4 }] },
        });
        assert.equal(assignment.status, 201);
        const assignmentId = assignment.json.data[0].id;
        assert.equal((await api(`/wholesale/assignments/${assignmentId}`, { method: "PATCH", token: artisan, body: { status: "IN_PRODUCTION" } })).status, 200);

        const privateCode = `NX-Priv-${runId}`;
        const createdPrivate = await api("/traceability/batches", {
            method: "POST",
            token: artisan,
            body: { productId: product.id, orderAssignmentId: assignmentId, batchCode: privateCode, totalQuantity: 4 },
        });
        assert.equal(createdPrivate.status, 201);

        // Public API must NOT expose the private batch
        assert.equal((await api(`/traceability/by-code/${encodeURIComponent(privateCode.toLowerCase())}`)).status, 404);

        // Owning BUYER & ARTISAN resolve lowercase and uppercase to canonical code with Cache-Control: no-store
        for (const token of [buyer, artisan]) {
            for (const variant of [privateCode.toLowerCase(), privateCode.toUpperCase()]) {
                const res = await api(`/traceability/private/${encodeURIComponent(variant)}/timeline`, { token });
                assert.equal(res.status, 200);
                assert.equal(res.json.data.batchCode, privateCode);
                assert.match(res.headers.get("cache-control") || "", /no-store/i);
            }
        }

        const privateQr = await QRCode.toBuffer(
            privateBatchLandingUrl(privateCode),
            { type: "png", width: 320, margin: 2 },
        );
        for (const token of [buyer, artisan]) {
            const res = await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/qr`, { token });
            assert.equal(res.status, 200);
            assert.match(res.headers.get("content-type") || "", /^image\/png/i);
            assert.match(res.headers.get("cache-control") || "", /no-store/i);
            assert.deepEqual(res.bytes, privateQr);
        }

        // Non-owning BUYER & ARTISAN receive 404; admin receives 403; Guest receives 401
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`, { token: otherBuyer })).status, 404);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`, { token: otherArtisan })).status, 404);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/qr`, { token: otherBuyer })).status, 404);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/qr`, { token: otherArtisan })).status, 404);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`, { token: admin })).status, 403);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/qr`, { token: admin })).status, 403);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`)).status, 401);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/qr`)).status, 401);

        assert.equal(
            (await api(`/traceability/batches/${createdPrivate.json.data.id}/cancel`, {
                method: "POST",
                token: artisan,
            })).status,
            200,
        );

        for (const token of [buyer, artisan]) {
            assert.equal(
                (await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`, { token })).status,
                404,
            );
            assert.equal(
                (await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/qr`, { token })).status,
                404,
            );
        }
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});
