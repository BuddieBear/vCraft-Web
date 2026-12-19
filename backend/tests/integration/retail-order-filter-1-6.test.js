import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../../src/app.js";
import { prisma } from "../../src/database/prisma.js";
import { assertIsolatedTestDatabase } from "../test-env.js";

const adminOrders = "/retail/admin/orders";
const artisanSales = "/retail/sales";
const states = ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"];

test("retail order search, filters and counters respect each workshop's fulfillment", async () => {
    assertIsolatedTestDatabase();
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/api';
    const scope = "QA16" + randomBytes(4).toString("hex");
    const fixtureIds = [];

    async function request(path, { token, query, method = "GET", body } = {}) {
        const url = new URL(base + path);
        for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
        const response = await fetch(url, {
            method,
            headers: {
                ...(token && { Authorization: 'Bearer ' + token }),
                ...(body && { "Content-Type": "application/json" }),
            },
            body: JSON.stringify(body),
        });
        return { status: response.status, headers: response.headers, json: await response.json() };
    }

    async function login(identifier) {
        const result = await request("/auth/login", {
            method: "POST", body: { identifier, password: process.env.SEED_DEMO_PASSWORD },
        });
        assert.equal(result.status, 200, JSON.stringify(result.json));
        return result.json.data.accessToken;
    }

    try {
        const [admin, buyer, artisan, otherArtisan] = await Promise.all([
            login("admin@nhaxa.example"), login("buyer@nhaxa.example"),
            login("luom-to@nhaxa.example"), login("moc-sac@nhaxa.example"),
        ]);
        const [buyerUser, productA, productB] = await Promise.all([
            prisma.user.findUniqueOrThrow({ where: { email: "buyer@nhaxa.example" } }),
            ...["may-lam", "hop-trang-nga"].map(slug => prisma.product.findUniqueOrThrow({
                where: { slug }, include: { artisan: { select: { workshopName: true } } },
            })),
        ]);
        assert.notEqual(productA.artisanId, productB.artisanId);

        async function makeOrder(index, status, name, phone, parts) {
            const paymentStatus = status === "DELIVERED" ? "PAID" : "UNPAID";
            const order = await prisma.retailOrder.create({
                data: {
                    orderCode: scope.toUpperCase() + "-" + index, buyerId: buyerUser.id,
                    recipientName: name + " " + scope, recipientPhone: phone,
                    shippingAddress: "Nha Xá, Hà Nam", status, paymentStatus,
                    totalAmount: status === "CANCELLED" ? 0 : parts.reduce((sum, [, price]) => sum + price, 0),
                    createdAt: new Date(Date.UTC(2026, 0, index)),
                    items: { create: parts.map(([product, price]) => ({
                        productId: product.id, artisanId: product.artisanId,
                        quantity: 1, unitPrice: price, subtotal: price,
                    })) },
                    fulfillments: { create: parts.map(([product]) => ({ artisanId: product.artisanId, status, paymentStatus })) },
                },
            });
            fixtureIds.push(order.id);
            return order;
        }

        const mixed = await makeOrder(1, "PENDING", "Trần Thị Minh Thư", "0912345678", [[productA, 100000], [productB, 2000000]]);
        const delivered = await makeOrder(2, "DELIVERED", "Lê Hoa", "0988777666", [[productA, 800000]]);
        const cancelled = await makeOrder(3, "CANCELLED", "Đặng Lan", "0988777667", [[productA, 500000]]);
        const confirmed = await makeOrder(4, "CONFIRMED", "An", "0988777668", [[productB, 200000]]);
        const shipping = await makeOrder(5, "SHIPPING", "Minh", "0988777669", [[productB, 300000]]);
        const pending = await makeOrder(6, "PENDING", "Mai", "0988777670", [[productB, 400000]]);

        for (const [path, token, status] of [
            [adminOrders, undefined, 401], [artisanSales, undefined, 401],
            [adminOrders, buyer, 403], [artisanSales, buyer, 403],
            [adminOrders, artisan, 403], [artisanSales, admin, 403],
        ]) {
            assert.equal((await request(path, { token })).status, status);
        }
        const counts = { ALL: 6, PENDING: 2, CONFIRMED: 1, SHIPPING: 1, DELIVERED: 1, CANCELLED: 1 };
        const noMatches = { ALL: 0, PENDING: 0, CONFIRMED: 0, SHIPPING: 0, DELIVERED: 0, CANCELLED: 0 };
        const ids = result => result.data.map(({ id }) => id);
        async function list(path, token, query = { q: scope }) {
            const result = await request(path, { token, query });
            assert.equal(result.status, 200, JSON.stringify(result.json));
            assert.equal(result.headers.get("cache-control"), "private, no-store");
            return result.json;
        }
        const adminList = query => list(adminOrders, admin, query);
        const artisanList = query => list(artisanSales, artisan, query);
        for (const [path, token] of [[adminOrders, admin], [artisanSales, artisan]]) {
            for (const query of [{ status: "HACK" }, { sort: "hack" }, { q: "  " }, { q: "\0" }, { q: "a".repeat(101) }, { foo: "1" }]) {
                assert.equal((await request(path, { token, query })).status, 400, JSON.stringify(query));
            }
        }
        for (const q of [
            mixed.orderCode.toLowerCase(), mixed.orderCode.toUpperCase(),
            "tran thi minh thu " + scope, "TRẦN THỊ MINH THƯ ".normalize("NFD") + scope,
            "0912345678", "0912 345 678", "+84912345678", "+849123", "+84 912 3",
            productA.artisan.workshopName, productB.artisan.workshopName,
        ]) {
            const match = await adminList({ q, limit: 100 });
            assert.ok(ids(match).includes(mixed.id), q);
            assert.equal(Number(match.data.find(order => order.id === mixed.id).totalAmount), 2100000);
        }
        const filtered = [[pending, mixed], [confirmed], [shipping], [delivered], [cancelled]];
        for (const [index, status] of states.entries()) {
            const result = await adminList({ q: scope, status });
            assert.deepEqual(ids(result), filtered[index].map(order => order.id));
            assert.deepEqual(result.counts, counts);
        }
        for (const [sort, expected] of [
            ["newest", [pending, shipping, confirmed, cancelled, delivered, mixed]],
            ["oldest", [mixed, delivered, cancelled, confirmed, shipping, pending]],
            ["total_desc", [mixed, delivered, pending, shipping, confirmed, cancelled]],
            ["total_asc", [cancelled, confirmed, shipping, pending, delivered, mixed]],
        ]) {
            assert.deepEqual(ids(await adminList({ q: scope, sort })), expected.map(order => order.id));
        }
        const pendingPage = { q: scope, status: "PENDING", sort: "total_desc", limit: 1 };
        for (const [page, expected] of [[1, mixed], [2, pending]]) {
            const result = await adminList({ ...pendingPage, page });
            assert.deepEqual(ids(result), [expected.id]);
            assert.deepEqual(result.pagination, { page, limit: 1, hasNext: page === 1 });
            assert.deepEqual(result.counts, counts);
        }

        const mixedArtisan = (await artisanList({ q: mixed.orderCode })).data[0];
        assert.equal(mixedArtisan.id, mixed.id);
        assert.deepEqual(mixedArtisan.items.map(item => item.productId), [productA.id]);
        assert.equal(mixedArtisan.artisanId, productA.artisanId);
        assert.equal(Number(mixedArtisan.totalAmount), 100000);
        assert.equal(Object.hasOwn(mixedArtisan, "fulfillments"), false);
        assert.equal(JSON.stringify(mixedArtisan).includes(productB.artisan.workshopName), false);
        const otherSide = (await list(artisanSales, otherArtisan, { q: mixed.orderCode })).data[0];
        assert.deepEqual(otherSide.items.map(item => item.productId), [productB.id]);
        assert.equal(Number(otherSide.totalAmount), 2000000);
        const outside = await artisanList({ q: productB.artisan.workshopName });
        assert.deepEqual(outside.data, []);
        assert.deepEqual(outside.counts, noMatches);
        const within = await artisanList({ q: productA.artisan.workshopName, limit: 100 });
        assert.deepEqual(ids(within).filter(id => fixtureIds.includes(id)), [cancelled.id, delivered.id, mixed.id]);
        for (const [sort, expected] of [
            ["total_desc", [delivered, mixed, cancelled]], ["total_asc", [cancelled, mixed, delivered]],
        ]) {
            const result = await artisanList({ q: scope, sort });
            assert.deepEqual(ids(result), expected.map(order => order.id));
            assert.equal(Number(result.data.find(order => order.id === cancelled.id).totalAmount), 0);
        }

        const before = await artisanList();
        const changed = await request('/retail/orders/' + mixed.id + '/workshops/' + productA.artisanId + '/status', {
            token: artisan, method: "PATCH", body: { status: "CONFIRMED" },
        });
        assert.equal(changed.status, 200, JSON.stringify(changed.json));
        const after = await artisanList();
        assert.deepEqual(after.counts, { ...before.counts, CONFIRMED: 1, PENDING: 0 });
        assert.deepEqual(ids(await artisanList({ q: scope, status: "CONFIRMED" })), [mixed.id]);
        const aggregate = await adminList({ q: mixed.orderCode, status: "PENDING" });
        assert.equal(aggregate.data[0].status, "PENDING");
        assert.deepEqual(Object.fromEntries(aggregate.data[0].fulfillments.map(part => [part.artisanId, part.status])), {
            [productA.artisanId]: "CONFIRMED", [productB.artisanId]: "PENDING",
        });
        assert.equal((await list(artisanSales, otherArtisan, { q: mixed.orderCode })).counts.PENDING, 1);

        for (const q of ["%", "_", "'", '"', "<script>alert(1)</script>", "\u0301"]) {
            const result = await adminList({ q });
            assert.deepEqual(ids(result).filter(id => fixtureIds.includes(id)), []);
            if (q === "\u0301" || q.startsWith("<")) assert.deepEqual(result.counts, noMatches);
        }
    } finally {
        try {
            if (fixtureIds.length) await prisma.retailOrder.deleteMany({ where: { id: { in: fixtureIds } } });
        } finally {
            await new Promise(resolve => server.close(resolve));
            await prisma.$disconnect();
        }
    }
});
