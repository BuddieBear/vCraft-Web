import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

test("Task 1.1: batch lookup supports case-insensitive public/private codes and rejects invalid/XSS inputs", async () => {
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
        return {
            status: response.status,
            headers: response.headers,
            json: response.status === 204 ? null : await response.json(),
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

        // 1. Create mixed-case public batch and verify case-insensitive + whitespace lookup
        const publicCode = `NX-Pub-${runId}`;
        const createdPublic = await api("/traceability/batches", {
            method: "POST",
            token: artisan,
            body: { productId: product.id, batchCode: publicCode, totalQuantity: 5 },
        });
        assert.equal(createdPublic.status, 201, createdPublic.json.error?.message);

        for (const variant of [publicCode, publicCode.toLowerCase(), publicCode.toUpperCase(), `  ${publicCode.toLowerCase()}  `]) {
            const res = await api(`/traceability/by-code/${encodeURIComponent(variant)}`);
            assert.equal(res.status, 200, `Expected 200 for ${JSON.stringify(variant)}, got ${res.status}`);
            assert.equal(res.json.data.batchCode, publicCode);
            assert.ok(res.json.data.product?.name);
            assert.ok(res.json.data.product?.artisan?.workshopName);
        }

        // 2. SSR /trace/:code supports lowercase & rejects XSS/malformed codes with 404 HTML
        const ssrLower = await fetch(`${base}/trace/${encodeURIComponent(publicCode.toLowerCase())}`);
        assert.equal(ssrLower.status, 200);
        assert.match(ssrLower.headers.get("content-type") || "", /text\/html/i);
        const ssrHtml = await ssrLower.text();
        assert.ok(ssrHtml.includes(publicCode), "SSR page should render canonical batchCode");

        for (const badCode of ["<script>alert(1)</script>", "bad code!", "NX$001"]) {
            const ssrBad = await fetch(`${base}/trace/${encodeURIComponent(badCode)}`);
            assert.equal(ssrBad.status, 404, `Expected 404 SSR for ${badCode}`);
            assert.match(ssrBad.headers.get("content-type") || "", /text\/html/i);
            const html = await ssrBad.text();
            assert.ok(!html.includes("<script>alert(1)</script>"), "SSR 404 must never reflect XSS payload");
        }

        // 3. API rejects invalid/XSS codes with 400 INVALID_REQUEST and unknown valid code with 404
        for (const invalidCode of ["<script>alert(1)</script>", "abc$123", "has space"]) {
            const res = await api(`/traceability/by-code/${encodeURIComponent(invalidCode)}`);
            assert.equal(res.status, 400, `Expected 400 for ${invalidCode}`);
            assert.equal(res.json.error?.code, "INVALID_REQUEST");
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

        // Non-owning BUYER & ARTISAN receive 404; Guest receives 401
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`, { token: otherBuyer })).status, 404);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`, { token: otherArtisan })).status, 404);
        assert.equal((await api(`/traceability/private/${encodeURIComponent(privateCode.toLowerCase())}/timeline`)).status, 401);
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
});
