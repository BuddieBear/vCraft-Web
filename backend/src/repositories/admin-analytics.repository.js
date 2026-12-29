import { withPublicRatings } from "./public-ratings.js";
import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { storefrontWorkshopIds, tradingWorkshop } from "./artisans.repository.js";
import { workshopReferences } from "../data/workshop-references.js";

const RETAIL_STATUSES = ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"];
const QUOTE_STATUSES = [
    "DRAFT",
    "PENDING_DISPATCH",
    "SENT_TO_ARTISANS",
    "ARTISANS_BIDDING",
    "BUYER_ACCEPTED",
    "IN_PRODUCTION",
    "DELIVERED",
    "CANCELLED",
];

function formatMoney(value) {
    return new Prisma.Decimal(value ?? 0).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}

function vietnamDateRange(days) {
    const todayStr = vietnamToday();
    const endMidnightUtc = new Date(`${todayStr}T00:00:00.000Z`);
    const dates = [];
    for (let offset = days - 1; offset >= 0; offset--) {
        dates.push(new Date(endMidnightUtc.getTime() - offset * 86_400_000).toISOString().slice(0, 10));
    }
    return {
        dates,
        startUtc: new Date(`${dates[0]}T00:00:00.000+07:00`),
    };
}

export async function getAdminAnalyticsSnapshot({ days = 30 } = {}, client = prisma) {
    // Totals, workshop eligibility and ratings must describe the same instant.
    return client.$transaction(tx => readSnapshot(tx, days), {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
}

async function readSnapshot(prisma, days) {
    const { dates, startUtc } = vietnamDateRange(days);
    const now = new Date();

    const [
        approved,
        pending,
        identityReview,
        suspended,
        rejected,
        openForVisitors,
        retailGroups,
        dailyRows,
        quoteGroups,
        totalBids,
        activeAssignmentAgg,
        completedAssignmentAgg,
        retailByWorkshopRows,
        wholesaleByWorkshopGroups,
        totalBuyers,
        publishedProducts,
        completedBatches,
        publishedNews,
        livePendingDispatch,
        liveAwaitingAllocation,
        liveDraftCount,
        activePipeline,
    ] = await Promise.all([
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", isSuspended: false } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "PENDING" } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", pendingIdentity: { not: Prisma.DbNull } } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", isSuspended: true } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "REJECTED" } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", isSuspended: false, isOpenForVisitors: true } }),
        prisma.retailOrder.groupBy({
            by: ["status", "paymentMethod", "paymentStatus"],
            where: { createdAt: { gte: startUtc } },
            _count: { _all: true },
            _sum: { totalAmount: true },
        }),
        db.analytics.listDailyRetailTotals(prisma, startUtc),
        prisma.quotationRequest.groupBy({
            by: ["status"],
            where: { cancelledFromDraft: false, createdAt: { gte: startUtc } },
            _count: { _all: true },
        }),
        prisma.bid.count({ where: { status: { not: "WITHDRAWN" }, createdAt: { gte: startUtc } } }),
        prisma.orderAssignment.aggregate({
            where: { status: { not: "CANCELLED" }, createdAt: { gte: startUtc } },
            _count: { _all: true },
            _sum: { agreedPrice: true },
        }),
        prisma.orderAssignment.aggregate({
            where: { status: "COMPLETED", createdAt: { gte: startUtc } },
            _sum: { agreedPrice: true },
        }),
        db.analytics.listRetailTotalsByWorkshop(prisma, startUtc),
        prisma.orderAssignment.groupBy({
            by: ["artisanId"],
            where: { status: { not: "CANCELLED" }, createdAt: { gte: startUtc } },
            _count: { _all: true },
            _sum: { agreedPrice: true },
        }),
        prisma.user.count({ where: { role: "BUYER", isActive: true } }),
        prisma.product.count({ where: { isPublished: true, artisan: tradingWorkshop } }),
        prisma.productBatch.count({ where: { status: "COMPLETED" } }),
        prisma.communityNews.count({ where: { publishedAt: { lte: now } } }),
        prisma.quotationRequest.count({ where: { status: "PENDING_DISPATCH" } }),
        prisma.quotationRequest.count({ where: { status: "BUYER_ACCEPTED", allocationProposal: { equals: Prisma.DbNull }, assignments: { none: {} } } }),
        prisma.quotationRequest.count({ where: { status: "DRAFT" } }),
        prisma.quotationRequest.count({ where: {
            createdAt: { gte: startUtc },
            OR: [
                { status: { in: ["BUYER_ACCEPTED", "IN_PRODUCTION"] } },
                // With bids in, the needed-by date still matters; before that, the bid cutoff does.
                { status: "ARTISANS_BIDDING", deadline: { gte: new Date(dates.at(-1) + "T00:00:00Z") } },
                { status: { in: ["PENDING_DISPATCH", "SENT_TO_ARTISANS"] }, OR: [
                    { bidDeadline: null, deadline: { gte: new Date(dates.at(-1) + "T00:00:00Z") } },
                    { bidDeadline: { gte: new Date(dates.at(-1) + "T00:00:00Z") } },
                ] },
            ],
        } }),
    ]);

    const retailByStatus = Object.fromEntries(RETAIL_STATUSES.map(status => [status, 0]));
    const retailRevenueByStatus = Object.fromEntries(RETAIL_STATUSES.map(status => [status, "0.00"]));
    let totalOrders = 0;
    let activeOrders = 0;
    let grossRevenueDec = new Prisma.Decimal(0);
    let deliveredRevenueDec = new Prisma.Decimal(0);

    for (const row of retailGroups) {
        const count = Number(row._count?._all ?? 0);
        const unpaidGateway = row.paymentMethod === "VNPAY" && row.paymentStatus !== "PAID";
        const amount = new Prisma.Decimal(unpaidGateway ? 0 : row._sum?.totalAmount ?? 0);
        retailByStatus[row.status] += count;
        retailRevenueByStatus[row.status] = formatMoney(amount.add(retailRevenueByStatus[row.status]));
        totalOrders += count;
        if (row.status !== "CANCELLED") {
            activeOrders += count;
            grossRevenueDec = grossRevenueDec.add(amount);
        }
        if (row.status === "DELIVERED") {
            deliveredRevenueDec = deliveredRevenueDec.add(amount);
        }
    }

    const dailyMap = new Map(
        dailyRows.map(row => [
            row.day,
            {
                date: row.day,
                orderCount: Number(row.order_count ?? 0),
                deliveredCount: Number(row.delivered_count ?? 0),
                revenue: formatMoney(row.revenue),
            },
        ]),
    );
    const dailySeries = dates.map(date => dailyMap.get(date) ?? {
        date,
        orderCount: 0,
        deliveredCount: 0,
        revenue: "0.00",
    });

    const paidRevenue = retailByWorkshopRows.reduce(
        (sum, row) => sum.add(row.paid_revenue), new Prisma.Decimal(0),
    );
    const retail = {
        byStatus: retailByStatus,
        revenueByStatus: retailRevenueByStatus,
        totalOrders,
        activeOrders,
        grossRevenue: formatMoney(grossRevenueDec),
        deliveredRevenue: formatMoney(deliveredRevenueDec),
        paidRevenue: formatMoney(paidRevenue),
        dailySeries,
    };

    const quoteByStatus = Object.fromEntries(QUOTE_STATUSES.map(status => [status, 0]));
    for (const row of quoteGroups) {
        quoteByStatus[row.status] = Number(row._count?._all ?? 0);
    }
    const wholesale = {
        byStatus: quoteByStatus,
        draftCount: quoteByStatus.DRAFT,
        totalRequests: QUOTE_STATUSES
            .filter(status => status !== "DRAFT")
            .reduce((sum, status) => sum + quoteByStatus[status], 0),
        activePipeline,
        totalBids,
        totalAssignments: Number(activeAssignmentAgg._count?._all ?? 0),
        committedValue: formatMoney(activeAssignmentAgg._sum?.agreedPrice),
        completedValue: formatMoney(completedAssignmentAgg._sum?.agreedPrice),
    };

    const workshopTotals = new Map();
    const ensureWorkshopEntry = (artisanId) => {
        if (!workshopTotals.has(artisanId)) {
            workshopTotals.set(artisanId, {
                retailRevenue: new Prisma.Decimal(0),
                wholesaleValue: new Prisma.Decimal(0),
                retailItemCount: 0,
                wholesaleAssignmentCount: 0,
            });
        }
        return workshopTotals.get(artisanId);
    };

    for (const row of retailByWorkshopRows) {
        const entry = ensureWorkshopEntry(row.artisan_id);
        entry.retailRevenue = new Prisma.Decimal(row.retail_revenue ?? 0);
        entry.retailItemCount = Number(row.retail_item_count ?? 0);
    }
    for (const row of wholesaleByWorkshopGroups) {
        const entry = ensureWorkshopEntry(row.artisanId);
        entry.wholesaleValue = new Prisma.Decimal(row._sum?.agreedPrice ?? 0);
        entry.wholesaleAssignmentCount = Number(row._count?._all ?? 0);
    }

    const candidateIds = [...workshopTotals.keys()];
    const [activeWorkshops, approvedWorkshopRows] = await Promise.all([
        candidateIds.length
            ? prisma.artisanProfile.findMany({
                where: { id: { in: candidateIds }, verificationStatus: "APPROVED", isSuspended: false },
                select: { id: true, workshopName: true, address: true },
            })
            : [],
        prisma.artisanProfile.findMany({
            where: { verificationStatus: "APPROVED", isSuspended: false },
            select: { id: true },
        }),
    ]);

    const visible = await storefrontWorkshopIds(prisma, approvedWorkshopRows.map(workshop => workshop.id));
    const workshops = {
        approved,
        pending,
        identityReview,
        suspended,
        rejected,
        openForVisitors,
        storefrontVisible: visible.size,
        referenceCount: workshopReferences.length,
        total: approved + pending + suspended + rejected,
    };

    const rankedWorkshops = activeWorkshops
        .map(workshop => {
            const agg = workshopTotals.get(workshop.id);
            const totalValue = agg.retailRevenue.add(agg.wholesaleValue);
            return {
                id: workshop.id,
                workshopName: workshop.workshopName,
                address: workshop.address,
                retailRevenue: formatMoney(agg.retailRevenue),
                wholesaleValue: formatMoney(agg.wholesaleValue),
                totalValue: formatMoney(totalValue),
                retailItemCount: agg.retailItemCount,
                wholesaleAssignmentCount: agg.wholesaleAssignmentCount,
                _sortTotal: totalValue,
            };
        })
        .sort((a, b) => {
            const cmp = b._sortTotal.comparedTo(a._sortTotal);
            return cmp !== 0 ? cmp : a.workshopName.localeCompare(b.workshopName, "vi");
        })
        .slice(0, 5);
    const topWorkshops = rankedWorkshops.map(({ _sortTotal, ...item }) => ({
        ...item, isStorefrontVisible: visible.has(item.id),
    }));

    const platform = {
        draftCount: liveDraftCount,
        totalBuyers,
        publishedProducts,
        completedBatches,
        publishedNews,
        actionRequired: {
            pendingWorkshops: workshops.pending,
            identityReviews: workshops.identityReview,
            pendingDispatch: livePendingDispatch,
            awaitingAllocation: liveAwaitingAllocation,
        },
    };

    return {
        workshops,
        retail,
        wholesale,
        topWorkshops: await withPublicRatings(topWorkshops, prisma),
        platform,
        periodStart: dates[0],
        periodEnd: dates[dates.length - 1],
    };
}
