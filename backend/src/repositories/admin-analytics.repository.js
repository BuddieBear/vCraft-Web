import { Prisma } from "@prisma/client";
import { prisma } from "../database/prisma.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { tradingWorkshop } from "./artisans.repository.js";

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

export async function getAdminAnalyticsSnapshot({ days = 30 } = {}) {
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
        paidRetailAggregate,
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
    ] = await Promise.all([
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", isSuspended: false } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "PENDING" } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", pendingIdentity: { not: Prisma.DbNull } } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", isSuspended: true } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "REJECTED" } }),
        prisma.artisanProfile.count({ where: { verificationStatus: "APPROVED", isSuspended: false, isOpenForVisitors: true } }),
        prisma.retailOrder.groupBy({
            by: ["status"],
            where: { createdAt: { gte: startUtc } },
            _count: { _all: true },
            _sum: { totalAmount: true },
        }),
        prisma.retailOrder.aggregate({
            where: { paymentStatus: "PAID", status: { not: "CANCELLED" }, createdAt: { gte: startUtc } },
            _sum: { totalAmount: true },
        }),
        prisma.$queryRaw`
            SELECT
                to_char(timezone('Asia/Ho_Chi_Minh', created_at)::date, 'YYYY-MM-DD') AS day,
                COUNT(*) FILTER (WHERE status <> 'CANCELLED')::int AS order_count,
                COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS delivered_count,
                COALESCE(SUM(total_amount) FILTER (WHERE status <> 'CANCELLED'), 0) AS revenue
            FROM retail_orders
            WHERE created_at >= ${startUtc}
            GROUP BY 1
            ORDER BY 1 ASC
        `,
        prisma.quotationRequest.groupBy({
            by: ["status"],
            where: { createdAt: { gte: startUtc } },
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
        prisma.$queryRaw`
            SELECT
                roi.artisan_id AS artisan_id,
                COALESCE(SUM(roi.subtotal), 0) AS retail_revenue,
                COUNT(*)::int AS retail_item_count
            FROM retail_order_items roi
            JOIN retail_orders ro
                ON ro.id = roi.order_id
            JOIN retail_fulfillments rf
                ON rf.order_id = roi.order_id AND rf.artisan_id = roi.artisan_id
            WHERE rf.status <> 'CANCELLED'
                AND ro.created_at >= ${startUtc}
            GROUP BY roi.artisan_id
        `,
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
        prisma.quotationRequest.count({ where: { status: "BUYER_ACCEPTED" } }),
    ]);

    const workshops = {
        approved,
        pending,
        identityReview,
        suspended,
        rejected,
        openForVisitors,
        total: approved + pending + suspended + rejected,
    };

    const retailByStatus = Object.fromEntries(RETAIL_STATUSES.map(status => [status, 0]));
    const retailRevenueByStatus = Object.fromEntries(RETAIL_STATUSES.map(status => [status, "0.00"]));
    let totalOrders = 0;
    let activeOrders = 0;
    let grossRevenueDec = new Prisma.Decimal(0);
    let deliveredRevenueDec = new Prisma.Decimal(0);

    for (const row of retailGroups) {
        const count = Number(row._count?._all ?? 0);
        const amount = new Prisma.Decimal(row._sum?.totalAmount ?? 0);
        retailByStatus[row.status] = count;
        retailRevenueByStatus[row.status] = formatMoney(amount);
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

    const retail = {
        byStatus: retailByStatus,
        revenueByStatus: retailRevenueByStatus,
        totalOrders,
        activeOrders,
        grossRevenue: formatMoney(grossRevenueDec),
        deliveredRevenue: formatMoney(deliveredRevenueDec),
        paidRevenue: formatMoney(paidRetailAggregate._sum?.totalAmount),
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
        activePipeline:
            quoteByStatus.PENDING_DISPATCH
            + quoteByStatus.SENT_TO_ARTISANS
            + quoteByStatus.ARTISANS_BIDDING
            + quoteByStatus.BUYER_ACCEPTED
            + quoteByStatus.IN_PRODUCTION,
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
    const activeWorkshops = candidateIds.length
        ? await prisma.artisanProfile.findMany({
            where: { id: { in: candidateIds }, verificationStatus: "APPROVED", isSuspended: false },
            select: { id: true, workshopName: true, address: true, averageRating: true, totalReviews: true },
        })
        : [];

    const topWorkshops = activeWorkshops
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
                averageRating: new Prisma.Decimal(workshop.averageRating ?? 5).toFixed(2),
                totalReviews: workshop.totalReviews,
                _sortTotal: totalValue,
            };
        })
        .sort((a, b) => {
            const cmp = b._sortTotal.comparedTo(a._sortTotal);
            return cmp !== 0 ? cmp : a.workshopName.localeCompare(b.workshopName, "vi");
        })
        .slice(0, 5)
        .map(({ _sortTotal, ...item }) => item);

    const platform = {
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
        topWorkshops,
        platform,
        periodStart: dates[0],
        periodEnd: dates[dates.length - 1],
    };
}
