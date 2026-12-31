import { randomUUID } from "node:crypto";
import { restoreStock } from "./retail-stock.js";
import { buyableUnits, notCovered, openLots, withBuyableQuantity } from "./lot-coverage.js";
import { openPaymentAttempt, invalidatePaymentAttempt } from "./payment.repository.js";
import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { tradingWorkshop } from "./artisans.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { retailStatusLabel, retailOrderLink } from "../../../frontend/src/data/retail-status.js";
import { retailPaymentMethods } from "../../../frontend/src/data/payment-labels.js";
import { sitePaths } from "../../../frontend/src/site-paths.js";
import { notificationSelect } from "./notifications.repository.js";
import { publishNotificationsCreated, publishRetailChange } from "../realtime/notification-stream.js";
import { paymentHoldMinutes } from "../config/payment.js";

function findCheckoutBuyer(tx, userId) {
        return tx.user.findFirst({ where: { id: userId, isActive: true, role: "BUYER" }, select: { id: true } });
}

function findCheckoutItems(tx, userId) {
        return tx.cartItem.findMany({
                where: { userId }, orderBy: { productId: "asc" },
                select: { id: true, quantity: true, product: { select: { id: true, artisanId: true, name: true, saleUnit: true, price: true, pricingMode: true } } },
        });
}

function reserveStock(tx, product, quantity) {
        return tx.product.updateMany({
                where: {
                        id: product.id, artisanId: product.artisanId, isPublished: true,
                        pricingMode: "FIXED", price: product.price, saleUnit: product.saleUnit, name: product.name, stockQuantity: { gte: quantity },
                        artisan: tradingWorkshop,
                },
                data: { stockQuantity: { decrement: quantity } },
        });
}

// A lot hidden after the sale stays on the order; isHidden stops the screen linking to its 404 page.
const lotDetails = { select: { quantity: true, batch: { select: { batchCode: true, isHidden: true } } }, orderBy: { batch: { batchCode: "asc" } } };

// Called after reserving product stock in the same serializable transaction, so two checkouts
// cannot take the same lot quantity. Every unit must come from a lot, or nothing is sold.
async function allocateRetailLots(tx, product, quantity) {
    const open = (await openLots(tx, [product.id])).get(product.id);
    // The quantity is already off the shelf: add it back to judge it by the shared rule.
    const { stockQuantity } = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stockQuantity: true } });
    const buyable = buyableUnits(stockQuantity + quantity, open);
    if (quantity > buyable) throw notCovered(product.name, buyable, product.saleUnit);
    const lots = [];
    let missing = quantity;
    for (const { batchId, remaining } of open.lots) {
        const take = Math.min(missing, remaining);
        lots.push({ batchId, quantity: take });
        missing -= take;
        if (!missing) break;
    }
    return lots;
}

function createRetailOrder(tx, data) { return tx.retailOrder.create({ data, include: { items: { include: { lots: lotDetails } }, fulfillments: fulfillmentWithWorkshop } }); }
function removePurchasedItem(tx, userId, item) {
        return tx.cartItem.deleteMany({ where: { id: item.id, userId, quantity: item.quantity } });
}

export function setCartItem(userId, productId, quantity) {
    return prisma.$transaction(async (tx) => {
        if (!await findCheckoutBuyer(tx, userId)) throw new Error("Buyer is not active");
        if (quantity === 0) return tx.cartItem.deleteMany({ where: { userId, productId } });
        const reduced = await tx.cartItem.updateMany({ where: { userId, productId, quantity: { gt: quantity } }, data: { quantity } });
        if (reduced.count) return tx.cartItem.findUniqueOrThrow({ where: { userId_productId: { userId, productId } } });
        const product = await tx.product.findFirst({ where: { id: productId, isPublished: true, pricingMode: "FIXED", stockQuantity: { gte: quantity }, artisan: tradingWorkshop }, select: { id: true, name: true, saleUnit: true, stockQuantity: true } });
        if (!product) throw new Error("Product is unavailable or has insufficient stock");
        const [{ buyableQuantity }] = await withBuyableQuantity(tx, [product]);
        if (buyableQuantity < quantity) throw notCovered(product.name, buyableQuantity, product.saleUnit);
        return tx.cartItem.upsert({ where: { userId_productId: { userId, productId } }, create: { userId, productId, quantity }, update: { quantity } });
    });
}

async function createOrderNotifications(tx, { data, select }) {
    if (db.dialect === "mysql") {
        const records = [];
        for (const row of data) records.push(await tx.notification.create({ data: row, select }));
        return records;
    }
    return tx.notification.createManyAndReturn({ data, select });
}

export async function checkoutOrder(userId, details, confirmedItems, { buildTransferSnapshot, partialSelection = false } = {}) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        if (!await findCheckoutBuyer(tx, userId)) throw new Error("Buyer is not active");
        const allItems = await findCheckoutItems(tx, userId);
        if (!allItems.length) throw new Error("Cart is empty");
        let items = allItems;
        if (confirmedItems !== undefined) {
            const confirmed = new Map(confirmedItems.map(item => [item.productId, item]));
            items = partialSelection ? allItems.filter(item => confirmed.has(item.product.id)) : allItems;
            if (confirmed.size !== items.length || confirmedItems.length !== items.length || !items.length || items.some(({ product, quantity }) => {
                const previous = confirmed.get(product.id);
                return !previous || previous.saleUnit !== product.saleUnit || previous.quantity !== quantity || !product.price?.equals(previous.unitPrice);
            })) throw new ApiError(409, "CART_CHANGED", "Giỏ hàng, đơn vị bán hoặc giá đã đổi. Hãy kiểm tra lại trước khi đặt hàng.");
        }
        let total = new Prisma.Decimal(0);
        const lines = [];
        for (const item of items) {
            const product = item.product;
            if (product.pricingMode !== "FIXED" || product.price === null || (await reserveStock(tx, product, item.quantity)).count !== 1) throw new Error("Product is unavailable, changed price, or has insufficient stock");
            const subtotal = product.price.mul(item.quantity);
            total = total.add(subtotal);
            if (total.gt("9999999999.99")) throw new Error("ORDER_TOTAL_TOO_LARGE");
            const lots = await allocateRetailLots(tx, product, item.quantity);
            lines.push({ lots: { create: lots }, productNameAtPurchase: product.name, saleUnitAtPurchase: product.saleUnit, productId: product.id, artisanId: product.artisanId, quantity: item.quantity, unitPrice: product.price, subtotal });
        }
        const artisanIds = new Set(lines.map(({ artisanId }) => artisanId));
        const orderCode = `ORD-${randomUUID().replaceAll("-", "").slice(0, 24)}`;
        const paymentInstructions = details.paymentMethod === "BANK_TRANSFER" && typeof buildTransferSnapshot === "function"
            ? await buildTransferSnapshot({ orderCode, amount: total.toString() })
            : undefined;
        const order = await createRetailOrder(tx, {
            orderCode, buyerId: userId,
            ...details,
            ...(paymentInstructions ? { paymentInstructions } : {}),
            totalAmount: total,
            items: { create: lines },
            fulfillments: { create: [...artisanIds].map(artisanId => ({ artisanId })) },
        });
        if (order.paymentMethod === "VNPAY") {
            order.paymentAttempt = await openPaymentAttempt(tx, order, new Date(Date.now() + paymentHoldMinutes() * 60_000));
        }
        const artisanUsers = await tx.artisanProfile.findMany({
            where: { id: { in: [...artisanIds] } },
            select: { userId: true },
        });
        if (artisanUsers.length) {
            createdNotifications = await createOrderNotifications(tx, {
                data: artisanUsers.map(({ userId: recipient }) => ({
                    userId: recipient,
                    title: "Đơn bán lẻ mới",
                    message: `${order.orderCode} · ${order.recipientName}`,
                    type: "ORDER_STATUS",
                    linkUrl: sitePaths.retailOrders,
                })),
                select: notificationSelect,
            });
        }
        for (const item of items) {
            if ((await removePurchasedItem(tx, userId, item)).count !== 1) throw new Error("Cart changed during checkout");
        }
        return order;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    publishNotificationsCreated(createdNotifications);
    if (result) publishRetailChange();
    return result;
}

function cartUnavailableReason(product, artisan) {
    if (!product.isPublished) return "HIDDEN";
    if (artisan.isSuspended || artisan.verificationStatus !== "APPROVED" || !artisan.user.isActive || artisan.user.role !== "ARTISAN") return "WORKSHOP_SUSPENDED";
    if (product.pricingMode !== "FIXED" || product.price === null) return "CONTACT_ONLY";
    if (product.stockQuantity <= 0) return "OUT_OF_STOCK";
    if (product.buyableQuantity <= 0) return "NO_JOURNAL";
    return null;
}

export async function listBuyerCart(userId) {
    const items = await prisma.cartItem.findMany({
        where: { userId, user: { isActive: true, role: "BUYER" } },
        select: { id: true, quantity: true, product: { select: {
            id: true, name: true, slug: true, price: true, pricingMode: true, saleUnit: true, stockQuantity: true, isPublished: true,
            artisan: { select: { id: true, workshopName: true, verificationStatus: true, isSuspended: true, user: { select: { isActive: true, role: true } } } },
        } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const covered = await withBuyableQuantity(prisma, items.map(item => item.product));
    return items.map(({ product: _, ...item }, index) => {
        const { artisan, ...product } = covered[index];
        const unavailableReason = cartUnavailableReason(product, artisan);
        return {
            ...item,
            product: { ...product, artisan: { id: artisan.id, workshopName: artisan.workshopName }, isAvailable: unavailableReason === null, unavailableReason },
        };
    });
}

const fulfillmentWithWorkshop = { include: { artisan: { select: { workshopName: true } } }, orderBy: { artisanId: "asc" } };
const lineWithName = { lots: lotDetails, product: { select: { name: true, slug: true } }, artisan: { select: { workshopName: true } } };
const paymentRefundSelect = {
    orderBy: [{ createdAt: "desc" }, { reference: "desc" }],
    select: {
        reference: true,
        amount: true,
        currency: true,
        status: true,
        expiresAt: true,
        settledAt: true,
        createdAt: true,
        refunds: { select: { artisanId: true, amount: true } },
    },
};

function latestPaymentAttempt(paymentAttempts = []) {
    const latest = paymentAttempts[0];
    if (!latest) return null;
    return {
        reference: latest.reference,
        amount: latest.amount,
        currency: latest.currency,
        status: latest.status,
        expiresAt: latest.expiresAt,
        settledAt: latest.settledAt,
        createdAt: latest.createdAt,
    };
}
const buyerOrderInclude = {
    items: { include: lineWithName },
    fulfillments: fulfillmentWithWorkshop,
    reviews: { select: { targetType: true, productId: true, artisanId: true } },
    paymentAttempts: paymentRefundSelect,
};
const assignedArtisan = userId => ({ userId, verificationStatus: "APPROVED", user: { isActive: true, role: "ARTISAN" } });

const zeroDecimal = () => new Prisma.Decimal(0);
const sumDecimals = values => values.reduce((total, value) => total.add(value), zeroDecimal());

function refundsByArtisan(paymentAttempts = []) {
    const map = new Map();
    for (const attempt of paymentAttempts) {
        for (const refund of attempt.refunds ?? []) {
            map.set(refund.artisanId, (map.get(refund.artisanId) ?? zeroDecimal()).add(refund.amount));
        }
    }
    return map;
}

function orderHistory(order) {
    if (!order) return order;
    for (const line of order.items) {
        if (line.productNameAtPurchase) line.product.name = line.productNameAtPurchase;
    }
    return order;
}

function attachOrderBreakdown(order) {
    if (!order) return order;
    const { paymentAttempts, ...rest } = orderHistory(order);
    const items = rest.items ?? [];
    const itemsByArtisan = new Map();
    for (const item of items) {
        itemsByArtisan.set(item.artisanId, (itemsByArtisan.get(item.artisanId) ?? zeroDecimal()).add(item.subtotal));
    }
    const refunds = refundsByArtisan(paymentAttempts);
    const totalRefunded = sumDecimals([...refunds.values()]);
    const originalTotal = items.length ? sumDecimals(items.map(item => item.subtotal)) : (rest.totalAmount ?? zeroDecimal());
    let cancelledTotal = zeroDecimal();
    const fulfillments = (rest.fulfillments ?? []).map(part => {
        const original = itemsByArtisan.get(part.artisanId) ?? zeroDecimal();
        const isCancelled = part.status === "CANCELLED";
        if (isCancelled) cancelledTotal = cancelledTotal.add(original);
        const active = isCancelled ? zeroDecimal() : original;
        const refunded = refunds.get(part.artisanId) ?? zeroDecimal();
        return {
            ...part,
            originalAmount: original.toString(),
            activeAmount: active.toString(),
            refundedAmount: refunded.toString(),
        };
    });
    return {
        ...rest,
        fulfillments,
        paymentAttempt: latestPaymentAttempt(paymentAttempts),
        originalTotalAmount: originalTotal.toString(),
        cancelledAmount: cancelledTotal.toString(),
        refundedAmount: totalRefunded.toString(),
    };
}

function buyerSearchWhere(userId, q) {
    const base = { buyerId: userId, buyer: { isActive: true, role: "BUYER" } };
    if (!q) return base;
    const contains = { contains: q, mode: "insensitive" };
    return {
        ...base,
        OR: [
            { orderCode: contains },
            { recipientName: contains },
            { items: { some: { productNameAtPurchase: contains } } },
        ],
    };
}

function buyerOrderBy(sort) {
    if (sort === "oldest") return [{ createdAt: "asc" }, { id: "asc" }];
    if (sort === "total_desc") return [{ totalAmount: "desc" }, ...recentOrders];
    if (sort === "total_asc") return [{ totalAmount: "asc" }, ...recentOrders];
    return recentOrders;
}

export async function listBuyerOrders(userId, { skip = 0, take = 24 } = {}) {
        const orders = await prisma.retailOrder.findMany({
            where: { buyerId: userId, buyer: { isActive: true, role: "BUYER" } },
            include: buyerOrderInclude,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take,
        });
        return orders.map(attachOrderBreakdown);
}

export function listBuyerOrdersWithCounts(userId, { skip = 0, take = 24, status = "ALL", q, sort = "newest" } = {}) {
    const baseWhere = buyerSearchWhere(userId, q);
    const listWhere = status && status !== "ALL" ? { ...baseWhere, status } : baseWhere;
    return prisma.$transaction(async tx => {
        const orders = await tx.retailOrder.findMany({
            where: listWhere,
            include: buyerOrderInclude,
            orderBy: buyerOrderBy(sort),
            skip,
            take,
        });
        const grouped = await tx.retailOrder.groupBy({
            by: ["status"],
            where: baseWhere,
            _count: { _all: true },
        });
        const counts = { ALL: 0, PENDING: 0, CONFIRMED: 0, SHIPPING: 0, DELIVERED: 0, CANCELLED: 0 };
        for (const row of grouped) {
            if (row.status in counts) {
                counts[row.status] = row._count._all;
                counts.ALL += row._count._all;
            }
        }
        return { rows: orders.map(attachOrderBreakdown), counts };
    }, repeatableRead);
}

export async function findBuyerOrder(userId, id) {
        return attachOrderBreakdown(await prisma.retailOrder.findFirst({ where: { id, buyerId: userId, buyer: { isActive: true, role: "BUYER" } }, include: buyerOrderInclude }));
}
const recentOrders = [{ createdAt: "desc" }, { id: "desc" }];
const orderRelations = { fulfillments: fulfillmentWithWorkshop, items: { include: lineWithName }, paymentAttempts: paymentRefundSelect };
const repeatableRead = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };

function preserveOrder(ids, rows) {
    const byId = new Map(rows.map(row => [row.id, row]));
    return ids.flatMap(({ id }) => byId.has(id) ? [byId.get(id)] : []);
}

async function artisanOrders(tx, userId, { skip, take, status, q, sort = "newest" }) {
    const own = { artisan: assignedArtisan(userId) };
    const ids = q || sort !== "newest" ? await db.retailOrderSearch.findMatchingArtisanOrderIds(tx, { userId, skip, take, status, q, sort }) : null;
    if (ids && !ids.length) return [];
    const rows = await tx.retailOrder.findMany({
        where: { ...(ids && { id: { in: ids.map(({ id }) => id) } }), fulfillments: { some: { ...own, ...(status && { status }) } } },
        select: {
            id: true, orderCode: true, recipientName: true, recipientPhone: true, shippingAddress: true,
            shippingNote: true, totalAmount: true, paymentMethod: true, paymentInstructions: true, transferReconciliation: true, createdAt: true,
            fulfillments: { where: own, select: { artisanId: true, status: true, paymentStatus: true } },
            items: { where: own, select: { id: true, productId: true, productNameAtPurchase: true, saleUnitAtPurchase: true, quantity: true, unitPrice: true, subtotal: true, lots: lotDetails, product: lineWithName.product } },
            paymentAttempts: paymentRefundSelect,
        },
        ...(!ids && { orderBy: recentOrders, skip, take }),
    });
    const orders = ids ? preserveOrder(ids, rows) : rows;
    return orders.flatMap(({ fulfillments: [part], paymentAttempts, ...order }) => {
        if (!part) return [];
        const original = sumDecimals(order.items.map(item => item.subtotal));
        const isCancelled = part.status === "CANCELLED";
        const active = isCancelled ? zeroDecimal() : original;
        const cancelled = isCancelled ? original : zeroDecimal();
        const refunded = refundsByArtisan(paymentAttempts).get(part.artisanId) ?? zeroDecimal();
        return [{
            ...order,
            ...part,
            paymentAttempt: latestPaymentAttempt(paymentAttempts),
            orderTotalAmount: order.totalAmount,
            totalAmount: active,
            originalTotalAmount: original.toString(),
            cancelledAmount: cancelled.toString(),
            refundedAmount: refunded.toString(),
        }];
    });
}

async function adminOrders(tx, { skip, take, status, q, sort = "newest" }) {
    if (!q && sort === "newest") {
        return tx.retailOrder.findMany({ where: status ? { status } : {}, include: orderRelations, orderBy: recentOrders, skip, take });
    }
    const ids = await db.retailOrderSearch.findMatchingAdminOrderIds(tx, { skip, take, status, q, sort });
    if (!ids.length) return [];
    const rows = await tx.retailOrder.findMany({ where: { id: { in: ids.map(({ id }) => id) } }, include: orderRelations });
    return preserveOrder(ids, rows);
}

export function listArtisanOrdersWithCounts(userId, options) {
    return prisma.$transaction(async tx => ({
        rows: (await artisanOrders(tx, userId, options)).map(orderHistory),
        counts: await db.retailOrderSearch.countArtisanOrdersByStatus(tx, { userId, q: options.q }),
    }), repeatableRead);
}

export function listAdminOrdersWithCounts(options) {
    return prisma.$transaction(async tx => ({
        rows: (await adminOrders(tx, options)).map(attachOrderBreakdown),
        counts: await db.retailOrderSearch.countAdminOrdersByStatus(tx, { q: options.q }),
    }), repeatableRead);
}
const progress = ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED"];
const cancellable = part => ["PENDING", "CONFIRMED"].includes(part.status) && part.paymentStatus === "UNPAID";

function notifyBuyer(tx, order, status, workshopName) {
    return tx.notification.create({
        data: {
            userId: order.buyerId, title: "Tiến độ đơn bán lẻ",
            message: `${order.orderCode}${workshopName ? ` · ${workshopName}` : ""}: ${retailStatusLabel(status)}`,
            type: "ORDER_STATUS", linkUrl: retailOrderLink(order.id),
        },
        select: notificationSelect,
    });
}

function nextPayment(order, part, status, paymentCollected) {
    if (order.paymentMethod === "VNPAY" && part.paymentStatus !== "PAID") throw new Error("Invalid order transition");
    if (order.paymentMethod === "BANK_TRANSFER" && ["SHIPPING", "DELIVERED"].includes(status) && part.paymentStatus !== "PAID") {
        throw new ApiError(409, "PAYMENT_CONFIRMATION_REQUIRED", "Chỉ bắt đầu giao hàng sau khi đơn chuyển khoản đã được xác nhận thanh toán.");
    }
    if (progress.indexOf(status) !== progress.indexOf(part.status) + 1 || part.status === "CANCELLED") {
        throw new Error("Invalid order transition");
    }
    const collectingOnDelivery = status === "DELIVERED" && order.paymentMethod === "COD" && part.paymentStatus === "UNPAID";
    if (collectingOnDelivery !== paymentCollected || (status === "DELIVERED" && !collectingOnDelivery && part.paymentStatus !== "PAID")) {
        throw new Error("Invalid payment confirmation");
    }
    return collectingOnDelivery ? "PAID" : part.paymentStatus;
}

export async function transitionWorkshopOrder(actor, orderId, artisanId, status, paymentCollected) {
    let createdNotifications = [];
    let workshopUser;
    const result = await prisma.$transaction(async tx => {
        createdNotifications = [];
        await db.locks.lockRetailOrder(tx, orderId);
        if (actor.role !== "ARTISAN" && actor.role !== "ADMIN") return null;
        const part = await tx.retailFulfillment.findFirst({
            where: { orderId, artisanId, ...(actor.role === "ARTISAN" && { artisan: assignedArtisan(actor.id) }) },
            include: { artisan: { select: { userId: true } }, order: { include: { fulfillments: true, items: { orderBy: { productId: "asc" } } } } },
        });
        if (!part) return null;
        workshopUser = part.artisan.userId;
        const { order } = part;
        if (status === "CANCELLED") {
            if (paymentCollected || !cancellable(part)) throw new Error("Invalid order transition");
            await restoreStock(tx, order.items.filter(item => item.artisanId === part.artisanId));
        }
        const paymentStatus = status === "CANCELLED" ? part.paymentStatus : nextPayment(order, part, status, paymentCollected);
        const updated = await tx.retailFulfillment.update({
            where: { orderId_artisanId: { orderId, artisanId } },
            data: { status, paymentStatus },
            include: { artisan: { select: { workshopName: true } } },
        });
        const parts = order.fulfillments.map(entry => entry.artisanId === updated.artisanId ? updated : entry).filter(part => part.status !== "CANCELLED");
        const activeArtisans = new Set(parts.map(part => part.artisanId));
        const orderStatus = progress.find(status => parts.some(part => part.status === status)) || "CANCELLED";
        const savedOrder = await tx.retailOrder.update({ where: { id: orderId }, data: {
            status: orderStatus,
            paymentStatus: parts.length && parts.every(part => part.paymentStatus === "PAID") ? "PAID" : "UNPAID",
            ...(status === "CANCELLED" && { totalAmount: order.items.reduce((total, item) => activeArtisans.has(item.artisanId) ? total.add(item.subtotal) : total, new Prisma.Decimal(0)) }),
        } });
        if (status === "CANCELLED" && order.paymentMethod === "VNPAY") await invalidatePaymentAttempt(tx, savedOrder);
        createdNotifications.push(await notifyBuyer(tx, order, status, updated.artisan.workshopName));
        return updated;
    });
    publishNotificationsCreated(createdNotifications);
    if (result) publishRetailChange([workshopUser], actor.jti);
    return result;
}

export async function transitionOrder(actor, orderId, status, paymentCollected) {
    let createdNotifications = [];
    let workshopUsers;
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        await db.locks.lockRetailOrder(tx, orderId);
        const order = await tx.retailOrder.findUnique({ where: { id: orderId }, include: {
            fulfillments: { include: { artisan: { select: { userId: true } } } },
            items: { orderBy: { productId: "asc" }, select: { id: true, productId: true, quantity: true, artisanId: true } },
        } });
        if (!order) return null;
        workshopUsers = order.fulfillments.map(part => part.artisan.userId);
        if (actor.role === "BUYER") {
            if (actor.id !== order.buyerId || status !== "CANCELLED") return null;
            if (order.status !== "PENDING") throw new Error("Invalid order transition");
        } else if (actor.role === "ARTISAN") {
            const workshop = await tx.artisanProfile.findFirst({ where: assignedArtisan(actor.id), select: { id: true } });
            if (!workshop || order.fulfillments.length !== 1 || order.fulfillments[0].artisanId !== workshop.id) return null;
        } else if (actor.role !== "ADMIN") return null;
        let paymentStatus = order.paymentStatus;
        let cancelledArtisanIds = [];
        if (status === "CANCELLED") {
            const parts = order.fulfillments.filter(part => part.status !== "CANCELLED");
            if (paymentCollected) throw new Error("Invalid payment confirmation");
            if (!["PENDING", "CONFIRMED"].includes(order.status) || order.paymentStatus !== "UNPAID" ||
                parts.some(part => !cancellable(part)) ||
                (actor.role === "BUYER" && parts.some(part => part.status !== "PENDING"))) {
                throw new Error("Invalid order transition");
            }
            const activeArtisans = new Set(parts.map(part => part.artisanId));
            cancelledArtisanIds = [...activeArtisans];
            await restoreStock(tx, order.items.filter(item => activeArtisans.has(item.artisanId)));
        } else {
            paymentStatus = nextPayment(order, order, status, paymentCollected);
            if (order.fulfillments.some(part => part.status !== order.status || part.paymentStatus !== order.paymentStatus)) {
                throw new Error("Invalid order transition");
            }
        }
        await tx.retailFulfillment.updateMany({ where: { orderId }, data: { status, paymentStatus } });
        const updated = await tx.retailOrder.update({ where: { id: orderId }, data: { status, paymentStatus, ...(status === "CANCELLED" && { totalAmount: new Prisma.Decimal(0) }) } });
        if (status === "CANCELLED" && order.paymentMethod === "VNPAY") await invalidatePaymentAttempt(tx, updated);
        createdNotifications.push(await notifyBuyer(tx, order, status));
        if (actor.role === "BUYER" && status === "CANCELLED" && cancelledArtisanIds.length) {
            const artisanUsers = await tx.artisanProfile.findMany({
                where: { id: { in: cancelledArtisanIds } },
                select: { userId: true },
            });
            if (artisanUsers.length) {
                const artisanNotes = await createOrderNotifications(tx, {
                    data: artisanUsers.map(({ userId: recipient }) => ({
                        userId: recipient,
                        title: "Đơn bán lẻ đã bị hủy",
                        message: order.orderCode,
                        type: "ORDER_STATUS",
                        linkUrl: sitePaths.retailOrders,
                    })),
                    select: notificationSelect,
                });
                createdNotifications.push(...artisanNotes);
            }
        }
        return updated;
    });
    publishNotificationsCreated(createdNotifications);
    if (result) publishRetailChange(actor.role === "BUYER" ? [] : workshopUsers, actor.jti);
    return result;
}
