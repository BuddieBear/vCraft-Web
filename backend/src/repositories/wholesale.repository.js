import { affectedWorkshops, interventionFor } from "./wholesale-intervention.js";
import { databaseNull, prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { checkWholesaleImages, ownsWholesaleImage } from "../config/media-storage.js";
import { wholesaleImagePath } from "../../../frontend/src/data/wholesale-media.js";
import { tradingWorkshop } from "./artisans.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { allocatedPriceCents, bidCutoff, daysLate, decimalFromCents, expectedDeliveryDate, moneyCents } from "../../../frontend/src/data/quote-pricing.js";
import { bidCapacityError, bidDeadlineError, vietnamToday } from "../../../frontend/src/data/input-values.js";
import { weaveMatchReason } from "../../../frontend/src/data/weave-types.js";
import { wholesaleStatusLabel } from "../../../frontend/src/data/display-labels.js";
import { biddingPagePath, quotePagePath, sitePaths } from "../../../frontend/src/site-paths.js";
import { findActiveAdminUserIds, notificationSelect } from "./notifications.repository.js";
import { publishNotificationsCreated } from "../realtime/notification-stream.js";

const biddingStates = ["SENT_TO_ARTISANS", "ARTISANS_BIDDING"];
const repeatableRead = { isolationLevel: "RepeatableRead" };
const expiredQuote = () => new ApiError(409, "QUOTE_EXPIRED", "Yêu cầu báo giá đã hết hạn.");
const noMatchingWorkshops = () => new ApiError(409, "NO_MATCHING_WORKSHOPS", "Không tìm thấy xưởng phù hợp có sản phẩm đã công bố cùng loại lụa. Hãy chọn xưởng cụ thể hoặc gửi Ban quản lý điều phối.");
const bidWorkshop = { select: {
    workshopName: true, verificationStatus: true, isSuspended: true,
    user: { select: { isActive: true, role: true } },
} };
const acceptedBidWorkshop = { artisan: { select: { userId: true, workshopName: true } } };
// Split lines, late-delivery lists and assignments follow this order.
const bidOrder = [{ createdAt: "asc" }, { id: "asc" }];
const invalidField = (name, message) => new ApiError(400, "VALIDATION_ERROR", "Dữ liệu gửi lên không hợp lệ.", [{ name, message }]);
export const invalidCutoff = () => invalidField("bidDeadline", bidDeadlineError);
const staleBid = () => new ApiError(409, "BID_STATE_CHANGED", "Có báo giá vừa thay đổi. Hãy tải lại và kiểm tra giá trước khi chốt.");

/** Plain, public-data reason shown next to each workshop. Stock never excludes a workshop. */
async function matchReasons(client, weaveType, artisanIds) {
    if (!weaveType) return () => weaveMatchReason(false, null);
    const rows = artisanIds.length ? await client.product.findMany({
        where: { artisanId: { in: artisanIds }, weaveType, isPublished: true },
        distinct: ["artisanId"], select: { artisanId: true },
    }) : [];
    const matching = new Set(rows.map(row => row.artisanId));
    return artisanId => weaveMatchReason(matching.has(artisanId), weaveType);
}

/** A pending proposal is dated as if the buyer confirmed it today. */
function withCurrentDeliveryDates(quote, today) {
    const proposal = quote.allocationProposal;
    if (!proposal) return quote;
    const bids = new Map(quote.bids.map(bid => [bid.id, bid]));
    quote.allocationProposal = { ...proposal, items: proposal.items.map(item => bids.has(item.bidId)
        ? { ...item, expectedDeliveryDate: expectedDeliveryDate(today, bids.get(item.bidId)) } : item) };
    return quote;
}

function withBidAvailability(quote) {
    if (!quote) return quote;
    quote.bids = quote.bids.map(({ artisan, ...bid }) => ({
        ...bid, artisan: { workshopName: artisan.workshopName },
        available: artisan.verificationStatus === "APPROVED" && !artisan.isSuspended
            && artisan.user.isActive && artisan.user.role === "ARTISAN",
    }));
    return quote;
}

export async function findBuyerQuote(quoteId, buyerId) {
    const quote = withBidAvailability(await prisma.quotationRequest.findFirst({
        where: { id: quoteId, buyerId, buyer: { isActive: true, role: "BUYER" } },
        include: {
            bids: { include: { artisan: bidWorkshop } },
            targetArtisan: { select: { id: true, workshopName: true } },
            recipients: { select: { artisanId: true, artisan: { select: { workshopName: true } } } },
            assignments: { include: {
                artisan: { select: { workshopName: true } },
                batches: { select: { id: true, batchCode: true, status: true, productId: true, product: { select: { name: true } } } },
            } },
            reviews: { select: { targetType: true, productId: true, artisanId: true } },
        },
    }));
    if (!quote) return quote;
    const rows = [...quote.recipients, ...quote.bids];
    if (quote.targetArtisan) rows.push(Object.assign(quote.targetArtisan, { artisanId: quote.targetArtisan.id }));
    const reason = await matchReasons(prisma, quote.preferredWeaveType, [...new Set(rows.map(row => row.artisanId))]);
    for (const row of rows) row.matchReason = reason(row.artisanId);
    // The buyer's screen counts delivery estimates from this date and sends it back when agreeing to them.
    quote.deliveryEstimateDate = vietnamToday();
    return withCurrentDeliveryDates(quote, quote.deliveryEstimateDate);
}

const journalScope = buyerId => ({
    buyerId,
    buyer: { isActive: true, role: "BUYER" },
    status: { in: ["BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED"] },
});

const journalBatches = {
    where: { status: { in: ["IN_PROGRESS", "COMPLETED"] } },
    orderBy: [{ startedAt: "asc" }, { batchCode: "asc" }],
    select: { id: true, batchCode: true, status: true, totalQuantity: true },
};

export function listBuyerJournals(buyerId, { skip, take }) {
    return prisma.quotationRequest.findMany({
        where: journalScope(buyerId),
        orderBy: [{ status: "asc" }, { deadline: "asc" }, { id: "asc" }],
        skip, take,
        select: {
            id: true, title: true, status: true, targetQuantity: true, deadline: true,
            assignments: {
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                select: {
                    artisan: { select: { workshopName: true } },
                    batches: {
                        ...journalBatches,
                        select: {
                            ...journalBatches.select, productionSteps: true,
                            _count: { select: { logs: true } },
                            logs: { orderBy: { stepOrder: "desc" }, take: 1, select: { stageTitle: true, loggedAt: true } },
                        },
                    },
                },
            },
        },
    });
}

export function findBuyerJournal(quoteId, buyerId) {
    return prisma.quotationRequest.findFirst({
        where: { id: quoteId, ...journalScope(buyerId) },
        select: {
            id: true, title: true, status: true, targetQuantity: true, deadline: true,
            assignments: {
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                select: {
                    id: true, status: true, allocatedQuantity: true, agreedPrice: true, expectedDeliveryDate: true,
                    artisan: { select: { workshopName: true } },
                    batches: journalBatches,
                },
            },
        },
    });
}

async function lockQuote(tx, id) {
        const rows = await db.locks.lockQuotation(tx, id);
        return rows.length ? tx.quotationRequest.findUnique({ where: { id } }) : null;
}

function activeUser(tx, id, role) {
        return tx.user.findFirst({ where: { id, role, isActive: true }, select: { id: true } });
}

function approvedArtisan(tx, userId) {
        return tx.artisanProfile.findFirst({ where: { userId, verificationStatus: "APPROVED", user: { isActive: true, role: "ARTISAN" } }, select: { id: true, userId: true, isSuspended: true } });
}
export function findApprovedArtisan(userId) { return approvedArtisan(prisma, userId); }
function openToArtisan(artisanId, today) {
    return {
        status: { in: ["SENT_TO_ARTISANS", "ARTISANS_BIDDING"] },
        AND: [
            { OR: [{ bidDeadline: null, deadline: { gte: today } }, { bidDeadline: { gte: today } }] },
            { OR: [{ targetArtisanId: null }, { targetArtisanId: artisanId }] },
            { OR: [{ recipients: { none: {} } }, { recipients: { some: { artisanId } } }] },
        ],
    };
}
function artisanQuoteFields(artisanId) {
    return {
        id: true, title: true, specifications: true, targetQuantity: true, deadline: true, bidDeadline: true, maxBudget: true,
        preferredWeaveType: true, attachmentUrls: true, status: true,
        assignments: { where: { artisanId }, select: { id: true } },
        bids: { where: { artisanId }, select: { id: true, proposedPrice: true, proposedCompletionDays: true, maxQuantity: true, earliestStartDate: true, status: true, note: true, sampleImages: true, revision: true } },
    };
}

export async function canReadWholesaleImage({ id, role }, filename, legacy, today) {
    if (legacy && !await prisma.privateLegacyImage.findUnique({ where: { filename } })) return false;
    const owner = !legacy && await ownsWholesaleImage(id, filename);
    if (owner && role === "BUYER") return true;
    const path = wholesaleImagePath((legacy ? "legacy/" : "") + filename);
    const attachmentUrls = { has: path };
    const sampleImages = { has: path };
    if (role === "ADMIN") {
        return Boolean(await prisma.quotationRequest.findFirst({
            where: { attachmentUrls, cancelledFromDraft: false, status: { not: "DRAFT" } }, select: { id: true },
        }));
    }
    if (role === "BUYER") {
        return Boolean(await prisma.quotationRequest.findFirst({
            where: { buyerId: id, OR: [{ attachmentUrls }, { bids: { some: { sampleImages, status: { not: "WITHDRAWN" } } } }] },
            select: { id: true },
        }));
    }
    if (role !== "ARTISAN") return false;
    if (owner && !await prisma.bid.findFirst({ where: { sampleImages }, select: { id: true } })) return true;
    const artisan = await approvedArtisan(prisma, id);
    if (!artisan) return false;
    const artisanId = artisan.id;
    if ((legacy || owner) && await prisma.bid.findFirst({
        where: { artisanId, sampleImages, quotationRequest: { buyer: { isActive: true, role: "BUYER" } } },
        select: { id: true },
    })) return true;
    const ownBid = { bids: { some: { artisanId } } };
    return Boolean(await prisma.quotationRequest.findFirst({
        where: {
            attachmentUrls, buyer: { isActive: true, role: "BUYER" },
            status: { notIn: ["DRAFT", "PENDING_DISPATCH"] },
            ...(artisan.isSuspended ? ownBid : { OR: [openToArtisan(artisanId, today), ownBid] }),
        },
        select: { id: true },
    }));
}
export function findArtisanQuote(artisanId, quoteId, today, isSuspended) {
    const ownBid = { bids: { some: { artisanId } } };
    return prisma.quotationRequest.findFirst({
        where: { id: quoteId, buyer: { isActive: true, role: "BUYER" }, ...(isSuspended ? ownBid : { OR: [openToArtisan(artisanId, today), ownBid] }) },
        select: artisanQuoteFields(artisanId),
    });
}
async function withBatchProgress(tx, assignments) {
    if (!assignments.length) return assignments;
    const totals = await tx.productBatch.groupBy({
        by: ["orderAssignmentId", "status"],
        where: { orderAssignmentId: { in: assignments.map(({ id }) => id) }, status: { not: "CANCELLED" } },
        _sum: { totalQuantity: true },
    });
    const progress = new Map(assignments.map(({ id }) => [id, { batchedQuantity: 0, completedQuantity: 0 }]));
    for (const row of totals) {
        const quantity = row._sum.totalQuantity ?? 0;
        const entry = progress.get(row.orderAssignmentId);
        entry.batchedQuantity += quantity;
        if (row.status === "COMPLETED") entry.completedQuantity += quantity;
    }
    return assignments.map(assignment => ({ ...assignment, ...progress.get(assignment.id) }));
}
const workshopName = { select: { workshopName: true } };
const adminQuoteRelations = {
    buyer: { select: { fullName: true } },
    targetArtisan: { select: { workshopName: true, verificationStatus: true, isSuspended: true, user: { select: { isActive: true, role: true } } } },
    bids: { select: { id: true, artisanId: true, proposedPrice: true, proposedCompletionDays: true, maxQuantity: true, earliestStartDate: true, status: true, note: true, revision: true, artisan: bidWorkshop } },
    recipients: { select: { artisanId: true, artisan: workshopName } },
    assignments: { select: { id: true, bidId: true, artisanId: true, allocatedQuantity: true, agreedPrice: true, expectedDeliveryDate: true, status: true, artisan: workshopName,
        batches: { select: { id: true, batchCode: true, status: true, totalQuantity: true,
            startedAt: true, completedAt: true, _count: { select: { logs: true } },
            // The earliest stage date decides whether the start date may be shown.
            logs: { orderBy: { loggedAt: "asc" }, take: 1, select: { loggedAt: true } } } },
    } },
};

function pageWithCounts(options, findIds, count, load) {
    return prisma.$transaction(async tx => {
        const ids = (await findIds(tx, options)).map(({ id }) => id);
        const records = ids.length ? await load(tx, { in: ids }) : [];
        const byId = new Map(records.map(record => [record.id, record]));
        return { rows: ids.map(id => byId.get(id)), counts: await count(tx, options) };
    }, repeatableRead);
}

export function listBuyerQuotesWithCounts(buyerId, options) {
    return pageWithCounts({ ...options, buyerId }, db.wholesaleSearch.findMatchingBuyerQuoteIds, db.wholesaleSearch.countBuyerQuotesByStatus,
        (tx, id) => tx.quotationRequest.findMany({ where: { id, buyerId } }));
}

// Broadcast recipients are delivery history, not a restriction on future bidders.
// Read all invitations for the page together and never return account identifiers.
async function adminPageRows(tx, id) {
    const rows = await tx.quotationRequest.findMany({
        where: { id, cancelledFromDraft: false, status: { not: "DRAFT" } }, include: adminQuoteRelations,
    });
    const broadcasts = new Map(rows.filter(row => !row.targetArtisanId && !row.recipients.length
        && row.status !== "PENDING_DISPATCH").map(row => [biddingPagePath(row.id), row]));
    if (broadcasts.size) {
        const delivered = await tx.notification.findMany({
            where: { type: "QUOTE_REQUEST", linkUrl: { in: [...broadcasts.keys()] } },
            select: { linkUrl: true, user: { select: { artisanProfile: { select: { id: true, workshopName: true } } } } },
        });
        for (const { linkUrl, user } of delivered) {
            const profile = user.artisanProfile;
            if (profile) broadcasts.get(linkUrl).recipients.push({
                artisanId: profile.id, artisan: { workshopName: profile.workshopName },
            });
        }
    }
    const today = vietnamToday();
    return rows.map(withBidAvailability).map(quote => withCurrentDeliveryDates(quote, today))
        .map(quote => ({ ...quote, intervention: interventionFor(quote) }));
}

export function listAdminQuotesWithCounts(options) {
    return pageWithCounts(options, db.wholesaleSearch.findMatchingAdminQuoteIds, db.wholesaleSearch.countAdminQuotesByStatus,
        adminPageRows);
}

export function listOpenQuotesWithCounts(artisanId, options) {
    return pageWithCounts({ ...options, artisanId }, db.wholesaleSearch.findMatchingArtisanQuoteIds, db.wholesaleSearch.countArtisanQuotesByStatus,
        (tx, id) => tx.quotationRequest.findMany({ where: { id }, select: artisanQuoteFields(artisanId) }));
}

export function listArtisanAssignmentsWithCounts(artisanId, options) {
    return pageWithCounts({ ...options, artisanId }, db.wholesaleSearch.findMatchingArtisanAssignmentIds, db.wholesaleSearch.countArtisanAssignmentsByStatus,
        async (tx, id) => withBatchProgress(tx, await tx.orderAssignment.findMany({
            where: { id, artisanId },
            include: { quotationRequest: { select: { title: true, deadline: true, preferredWeaveType: true } } },
        })));
}

async function requireAvailableWorkshops(tx, artisanIds) {
    if (artisanIds.length && await tx.artisanProfile.count({ where: { id: { in: artisanIds }, ...tradingWorkshop } }) !== artisanIds.length) throw new Error("Artisan is unavailable");
}

async function quoteWorkshops(tx, { targetArtisanId, artisanIds, preferredWeaveType }) {
    const selected = targetArtisanId ? [targetArtisanId] : artisanIds;
    const automatic = !selected.length && Boolean(preferredWeaveType);
    const artisans = await tx.artisanProfile.findMany({
        where: {
            ...(selected.length && { id: { in: selected } }),
            ...tradingWorkshop,
            ...(automatic && { products: { some: { weaveType: preferredWeaveType, isPublished: true } } }),
        },
        select: { id: true, userId: true },
    });
    if (selected.length && artisans.length !== selected.length) throw new Error("Artisan is unavailable");
    if (!artisans.length) throw automatic ? noMatchingWorkshops() : new Error("No eligible artisan");
    await lockEligibleWorkshops(tx, artisans.map(row => row.id));
    return {
        artisans,
        automatic,
        recipientIds: targetArtisanId ? [] : selected.length ? artisanIds : automatic ? artisans.map(({ id }) => id) : [],
    };
}

export async function createQuote(data) {
    let createdNotifications = [];
    const quote = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        if (!await activeUser(tx, data.userId, "BUYER")) throw new Error("Buyer is not active");
        const selected = data.targetArtisanId ? [data.targetArtisanId] : data.artisanIds;
        let artisans = [];
        let recipientIds = data.artisanIds;
        if (data.submitMode === "SEND") {
            const routed = await quoteWorkshops(tx, data);
            artisans = routed.artisans;
            recipientIds = routed.recipientIds;
        } else {
            await requireAvailableWorkshops(tx, selected);
        }
        const status = data.submitMode === "SEND" ? "SENT_TO_ARTISANS" : data.submitMode === "DISPATCH" ? "PENDING_DISPATCH" : "DRAFT";
        await checkWholesaleImages(data.userId, data.attachmentUrls);
        const quote = await tx.quotationRequest.create({ data: {
            buyerId: data.userId, title: data.title, specifications: data.specifications, targetQuantity: data.targetQuantity,
            deadline: data.deadline, bidDeadline: data.bidDeadline, targetArtisanId: data.targetArtisanId, maxBudget: data.maxBudget,
            preferredWeaveType: data.preferredWeaveType, attachmentUrls: data.attachmentUrls, status,
            ...(recipientIds.length && { recipients: { create: recipientIds.map(artisanId => ({ artisanId })) } }),
        } });
        if (data.submitMode === "SEND" && artisans.length) {
            const linkUrl = data.linkForQuote ? data.linkForQuote(quote.id) : null;
            createdNotifications = await tx.notification.createManyAndReturn({
                data: artisans.map(({ userId: recipient }) => ({ userId: recipient, title: "Yêu cầu báo giá mới", message: quote.title, type: "QUOTE_REQUEST", linkUrl })),
                select: notificationSelect,
            });
        } else if (data.submitMode === "DISPATCH") {
            const admins = await findActiveAdminUserIds(tx);
            if (admins.length) {
                createdNotifications = await tx.notification.createManyAndReturn({
                    data: admins.map(({ id: recipient }) => ({
                        userId: recipient,
                        title: "Yêu cầu điều phối đặt sỉ mới",
                        message: quote.title,
                        type: "QUOTE_REQUEST",
                        linkUrl: sitePaths.wholesale,
                    })),
                    select: notificationSelect,
                });
            }
        }
        return quote;
    });
    publishNotificationsCreated(createdNotifications);
    return quote;
}

const changedQuote = () => new ApiError(409, "QUOTE_CHANGED", "Yêu cầu đã thay đổi. Hãy tải lại để kiểm tra trước khi tiếp tục.");

async function cancellationAudience(tx, quote) {
    if (quote.status === "DRAFT") return [];
    if (quote.status === "PENDING_DISPATCH") return (await findActiveAdminUserIds(tx)).map(row => row.id);
    // Broadcast invitations have no QuoteRecipient rows. Use the original delivery list.
    const invitations = await tx.notification.findMany({
        where: { type: "QUOTE_REQUEST", linkUrl: biddingPagePath(quote.id) }, select: { userId: true },
    });
    const bids = await tx.bid.findMany({ where: { quotationRequestId: quote.id }, select: { artisanId: true } });
    const recipients = await tx.quoteRecipient.findMany({ where: { quotationRequestId: quote.id }, select: { artisanId: true } });
    const ids = [...bids, ...recipients].map(row => row.artisanId);
    if (quote.targetArtisanId) ids.push(quote.targetArtisanId);
    return [...invitations.map(row => row.userId), ...await workshopUsers(tx, ids)];
}

async function workshopUsers(tx, ids) {
    const rows = await tx.artisanProfile.findMany({ where: { id: { in: ids } }, select: { userId: true } });
    return rows.map(row => row.userId);
}

async function interventionState(tx, quote) {
    const where = { quotationRequestId: quote.id };
    const winners = await tx.bid.findMany({ where: { ...where, status: "ACCEPTED" }, select: { artisanId: true } });
    if (winners.length) await db.locks.lockWorkshopStates(tx, winners.map(row => row.artisanId));
    return withBidAvailability({
        ...quote,
        bids: await tx.bid.findMany({ where: { ...where, status: "ACCEPTED" },
            select: { artisanId: true, status: true, artisan: bidWorkshop } }),
        assignments: await tx.orderAssignment.findMany({ where, select: { status: true, artisanId: true } }),
    });
}

async function quoteTransition(tx, quote, operation, input) {
    if (operation === "EDIT") {
        if (quote.status !== "DRAFT") throw changedQuote();
        const { title, specifications, targetQuantity, deadline, bidDeadline, maxBudget, preferredWeaveType } = input;
        if ((bidDeadline === undefined ? quote.bidDeadline : bidDeadline) > deadline) throw invalidCutoff();
        return { data: { title, specifications, targetQuantity, deadline, bidDeadline, maxBudget, preferredWeaveType },
            action: "QUOTE_DRAFT_EDITED", audience: [] };
    }
    if (operation === "CANCEL") {
        const where = { quotationRequestId: quote.id };
        // Until workshops are assigned, the buyer may still walk away from the ones they chose.
        const unassigned = quote.status === "BUYER_ACCEPTED" && !await tx.orderAssignment.count({ where });
        if (!unassigned && !["DRAFT", "PENDING_DISPATCH", ...biddingStates].includes(quote.status)) throw changedQuote();
        // Once workshops are chosen, tell the same people as an approved closure: BQL and those workshops.
        const audience = unassigned ? [
            ...(await findActiveAdminUserIds(tx)).map(row => row.id),
            ...await workshopUsers(tx, (await tx.bid.findMany({ where: { ...where, status: "ACCEPTED" },
                select: { artisanId: true } })).map(row => row.artisanId)),
        ] : await cancellationAudience(tx, quote);
        await tx.bid.updateMany({ where: { ...where, status: { in: ["SUBMITTED", "ACCEPTED"] } },
            data: { status: "REJECTED", revision: { increment: 1 } } });
        return { data: { status: "CANCELLED", cancelledFromDraft: quote.status === "DRAFT",
            allocationProposal: databaseNull, closureProposal: databaseNull },
        audience, action: "QUOTE_CANCELLED", title: "Người mua đã hủy yêu cầu đặt sỉ" };
    }
    if (operation === "ALLOCATE") return allocationResponse(tx, quote, input);
    const current = await interventionState(tx, quote);
    if (operation === "RESPOND") {
        if (!quote.closureProposal || quote.status !== "BUYER_ACCEPTED" || current.assignments.length) throw changedQuote();
        const audience = (await findActiveAdminUserIds(tx)).map(row => row.id);
        const data = { closureProposal: databaseNull };
        if (input.approve) {
            data.status = "CANCELLED";
            data.closureReason = quote.closureProposal.reason;
            audience.push(...await workshopUsers(tx, current.bids.map(row => row.artisanId)));
        }
        return { data, audience, action: input.approve ? "QUOTE_CLOSURE_APPROVED" : "QUOTE_CLOSURE_DECLINED",
            title: input.approve ? "Người mua đồng ý đóng yêu cầu" : "Người mua từ chối đóng yêu cầu" };
    }
    const { action, reason } = input;
    if (operation !== "INTERVENE" || !action || action !== interventionFor(current)) throw changedQuote();
    const audience = [quote.buyerId];
    if (action === "CLOSE") return { data: { status: "CANCELLED", closureReason: reason },
        audience, action: "QUOTE_CLOSED", title: "Ban quản lý đã đóng yêu cầu điều phối" };
    // A closure proposal replaces any split still waiting for the buyer.
    if (action === "PROPOSE") return { data: { closureProposal: { reason }, allocationProposal: databaseNull },
        audience, action: "QUOTE_CLOSURE_PROPOSED", title: "Ban quản lý đề nghị đóng yêu cầu" };
    audience.push(...await workshopUsers(tx, affectedWorkshops(current)));
    return { data: { followUpReason: reason }, audience, action: "QUOTE_FOLLOW_UP", title: "Ban quản lý theo dõi tiến độ giao hàng" };
}

/** The buyer's answer to a proposed split; runs under the quote lock after the version check. */
async function allocationResponse(tx, quote, input) {
    const { approve } = input;
    const where = { quotationRequestId: quote.id };
    if (!quote.allocationProposal || quote.status !== "BUYER_ACCEPTED" || await tx.orderAssignment.count({ where })) throw changedQuote();
    const audience = (await findActiveAdminUserIds(tx)).map(row => row.id);
    const data = { allocationProposal: databaseNull };
    if (!approve) return { data, audience, action: "ALLOCATION_DECLINED", title: "Người mua từ chối đề xuất chia số lượng" };
    const { items, total } = quote.allocationProposal;
    const bids = await tx.bid.findMany({ where: { ...where, status: "ACCEPTED" }, orderBy: bidOrder, include: acceptedBidWorkshop });
    await lockEligibleWorkshops(tx, bids.map(bid => bid.artisanId));
    const terms = new Map(items.map(item => [item.bidId, item]));
    if (bids.length !== items.length || bids.some(bid => bid.revision !== terms.get(bid.id)?.bidRevision)) throw staleBid();
    const assignments = await createAssignments(tx, quote, bids, items, input);
    if (assignments.some(row => moneyCents(row.agreedPrice) !== moneyCents(terms.get(row.bidId).price))
        || assignments.reduce((sum, row) => sum + moneyCents(row.agreedPrice), 0n) !== moneyCents(total)) throw staleBid();
    audience.push(...bids.map(bid => bid.artisan.userId));
    return { data, audience, action: "ALLOCATION_CONFIRMED", title: "Người mua đã xác nhận phân công" };
}

export async function changeQuoteRecord(userId, quoteId, operation, expectedVersion, input) {
    const { updated, notifications } = await prisma.$transaction(async tx => {
        const admin = operation === "INTERVENE";
        const quote = await lockQuote(tx, quoteId);
        if (!quote || (admin ? quote.status === "DRAFT" || quote.cancelledFromDraft : quote.buyerId !== userId)
            || !await activeUser(tx, userId, admin ? "ADMIN" : "BUYER")) {
            throw new ApiError(404, "NOT_FOUND", "Không tìm thấy yêu cầu.");
        }
        if (quote.revision !== expectedVersion) throw changedQuote();
        const { data, audience, title, action } = await quoteTransition(tx, quote, operation, input);
        const updated = await tx.quotationRequest.update({ where: { id: quoteId }, data: { ...data, revision: { increment: 1 } } });
        await tx.auditLog.create({ data: { userId, action, targetTable: "quotation_requests", targetRecordId: quoteId,
            metadata: { from: quote.status, to: updated.status, revision: updated.revision, reason: input.reason ?? null } } });
        const notifications = audience.length ? await tx.notification.createManyAndReturn({
            data: [...new Set(audience)].map(recipient => ({
                userId: recipient, title, type: "ORDER_STATUS", message: [quote.title, input.reason].filter(Boolean).join(" — "),
                linkUrl: recipient === quote.buyerId ? quotePagePath(quoteId) : null,
            })),
            select: notificationSelect,
        }) : [];
        return { updated, notifications };
    });
    publishNotificationsCreated(notifications);
    return updated;
}

export function replaceDraftAttachments(userId, quoteId, attachmentUrls, expectedVersion) {
    return prisma.$transaction(async tx => {
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.buyerId !== userId || quote.status !== "DRAFT") {
            throw new ApiError(404, "NOT_FOUND", "Không tìm thấy bản nháp.");
        }
        checkDraftVersion(quote, expectedVersion);
        await checkWholesaleImages(userId, attachmentUrls, quote.attachmentUrls);
        await tx.quotationRequest.update({ where: { id: quoteId }, data: { attachmentUrls, revision: { increment: 1 } } });
    });
}

export function replaceDraftWorkshops(userId, quoteId, artisanIds, expectedVersion) {
    return prisma.$transaction(async (tx) => {
        if (!await activeUser(tx, userId, "BUYER")) throw new Error("Buyer is not active");
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.buyerId !== userId || quote.status !== "DRAFT") throw new Error("Quote not found or invalid state");
        checkDraftVersion(quote, expectedVersion);
        await requireAvailableWorkshops(tx, artisanIds);
        await tx.quoteRecipient.deleteMany({ where: { quotationRequestId: quoteId } });
        if (artisanIds.length) await tx.quoteRecipient.createMany({ data: artisanIds.map(artisanId => ({ quotationRequestId: quoteId, artisanId })) });
        return tx.quotationRequest.update({ where: { id: quoteId }, data: { targetArtisanId: null, revision: { increment: 1 } } });
    });
}

export async function submitForDispatch(userId, quoteId, deadlinePassed, expectedVersion) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        if (!await activeUser(tx, userId, "BUYER")) throw new Error("Buyer is not active");
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.buyerId !== userId || quote.status !== "DRAFT") throw new Error("Quote not found or invalid state");
        if (deadlinePassed(bidCutoff(quote))) throw expiredQuote();
        checkDraftVersion(quote, expectedVersion);
        if (quote.targetArtisanId || await tx.quoteRecipient.count({ where: { quotationRequestId: quoteId } })) throw new Error("Quote not found or invalid state");
        const updated = await tx.quotationRequest.update({ where: { id: quoteId }, data: { revision: { increment: 1 }, status: "PENDING_DISPATCH" } });
        const admins = await findActiveAdminUserIds(tx);
        if (admins.length) {
            createdNotifications = await tx.notification.createManyAndReturn({
                data: admins.map(({ id: recipient }) => ({
                    userId: recipient,
                    title: "Yêu cầu điều phối đặt sỉ mới",
                    message: quote.title,
                    type: "QUOTE_REQUEST",
                    linkUrl: sitePaths.wholesale,
                })),
                select: notificationSelect,
            });
        }
        return updated;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

function checkDraftVersion(quote, expectedVersion) {
    if (quote.revision !== expectedVersion) throw new ApiError(409, "DRAFT_CHANGED", "Bản nháp đã đổi. Hãy tải lại và kiểm tra ảnh cùng nơi nhận trước khi gửi.");
}

export async function sendQuote(userId, quoteId, deadlinePassed, linkUrl, expectedVersion) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        if (!await activeUser(tx, userId, "BUYER")) throw new Error("Buyer is not active");
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.buyerId !== userId || quote.status !== "DRAFT") throw new Error("Quote not found or invalid state");
        if (deadlinePassed(bidCutoff(quote))) throw expiredQuote();
        checkDraftVersion(quote, expectedVersion);
        const recipients = await tx.quoteRecipient.findMany({ where: { quotationRequestId: quoteId }, select: { artisanId: true } });
        const routed = await quoteWorkshops(tx, {
            targetArtisanId: quote.targetArtisanId,
            artisanIds: recipients.map(({ artisanId }) => artisanId),
            preferredWeaveType: quote.preferredWeaveType,
        });
        const { artisans } = routed;
        if (routed.automatic) await tx.quoteRecipient.createMany({
            data: routed.recipientIds.map(artisanId => ({ quotationRequestId: quoteId, artisanId })),
        });
        const result = await tx.quotationRequest.update({ where: { id: quoteId }, data: { revision: { increment: 1 }, status: "SENT_TO_ARTISANS" } });
        createdNotifications = await tx.notification.createManyAndReturn({
            data: artisans.map(({ userId: recipient }) => ({ userId: recipient, title: "Yêu cầu báo giá mới", message: quote.title, type: "QUOTE_REQUEST", linkUrl })),
            select: notificationSelect,
        });
        return result;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

export async function dispatchQuote(userId, quoteId, artisanIds, deadlinePassed, linkUrl) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        if (!await activeUser(tx, userId, "ADMIN")) throw new Error("Admin is not active");
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.status !== "PENDING_DISPATCH") throw new Error("Quote not found or invalid state");
        if (!await activeUser(tx, quote.buyerId, "BUYER")) throw new Error("Quote buyer is unavailable");
        if (deadlinePassed(bidCutoff(quote))) throw expiredQuote();
        if (quote.targetArtisanId && (artisanIds.length !== 1 || artisanIds[0] !== quote.targetArtisanId)) throw new Error("Invalid allocations");
        const artisans = await tx.artisanProfile.findMany({ where: { id: { in: artisanIds }, ...tradingWorkshop }, select: { id: true, userId: true } });
        if (artisans.length !== artisanIds.length) throw new Error("Artisan is unavailable");
        await lockEligibleWorkshops(tx, artisans.map(row => row.id));
        await tx.quoteRecipient.createMany({ data: artisans.map((artisan) => ({ quotationRequestId: quoteId, artisanId: artisan.id })) });
        const result = await tx.quotationRequest.update({ where: { id: quoteId }, data: { revision: { increment: 1 }, status: "SENT_TO_ARTISANS" } });
        createdNotifications = await tx.notification.createManyAndReturn({
            data: artisans.map((artisan) => ({ userId: artisan.userId, title: "Yêu cầu báo giá mới", message: quote.title, type: "QUOTE_REQUEST", linkUrl })),
            select: notificationSelect,
        });
        await tx.auditLog.create({ data: { userId, action: "QUOTE_DISPATCHED", targetTable: "quotation_requests", targetRecordId: quoteId, metadata: { artisanIds } } });
        return result;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

export async function closeExpiredDispatch(userId, quoteId, deadlinePassed, linkUrl) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async tx => {
        createdNotifications = [];
        if (!await activeUser(tx, userId, "ADMIN")) throw new Error("Admin is not active");
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.status !== "PENDING_DISPATCH" || !deadlinePassed(bidCutoff(quote))) throw new Error("Quote not found or invalid state");
        const result = await tx.quotationRequest.update({ where: { id: quoteId }, data: { revision: { increment: 1 }, status: "CANCELLED" } });
        await tx.auditLog.create({ data: { userId, action: "QUOTE_EXPIRED_CLOSED", targetTable: "quotation_requests", targetRecordId: quoteId } });
        createdNotifications.push(await tx.notification.create({
            data: { userId: quote.buyerId, title: "Yêu cầu điều phối đã hết hạn", message: quote.title, type: "ORDER_STATUS", linkUrl },
            select: notificationSelect,
        }));
        return result;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

export async function submitBid(data, deadlinePassed, linkUrl, action = "create") {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        const quote = await lockQuote(tx, data.quoteId);
        if (!quote || !biddingStates.includes(quote.status)) throw new Error("Quote not found or invalid state");
        if (deadlinePassed(bidCutoff(quote))) throw expiredQuote();
        if (!await activeUser(tx, quote.buyerId, "BUYER")) throw new Error("Quote buyer is unavailable");
        const [artisan] = await db.locks.lockTradingArtisan(tx, data.userId);
        if (!artisan || (quote.targetArtisanId && quote.targetArtisanId !== artisan.id)) throw new Error("Artisan cannot bid on quote");
        const recipients = await tx.quoteRecipient.count({ where: { quotationRequestId: data.quoteId } });
        if (recipients && !await tx.quoteRecipient.findUnique({ where: { quotationRequestId_artisanId: { quotationRequestId: data.quoteId, artisanId: artisan.id } } })) throw new Error("Artisan cannot bid on quote");
        const key = { quotationRequestId_artisanId: { quotationRequestId: data.quoteId, artisanId: artisan.id } };
        const existing = await tx.bid.findUnique({ where: key });
        const withdrawing = action === "withdraw";
        const allowed = action === "create" ? !existing || existing.status === "WITHDRAWN" : existing?.status === "SUBMITTED";
        if (!allowed) throw new ApiError(409, "BID_STATE_CHANGED", "Báo giá đã thay đổi. Vui lòng tải lại yêu cầu.");
        if (action !== "create" && existing.revision !== data.expectedRevision) throw new ApiError(409, "BID_STATE_CHANGED", "Báo giá đã thay đổi. Vui lòng tải lại yêu cầu.");
        if (!withdrawing && data.maxQuantity > quote.targetQuantity) throw invalidField("maxQuantity", bidCapacityError);
        if (!withdrawing) await checkWholesaleImages(data.userId, data.sampleImages, existing?.sampleImages);
        const values = withdrawing ? { status: "WITHDRAWN" } : {
            status: "SUBMITTED", proposedPrice: data.price, proposedCompletionDays: data.proposedCompletionDays, note: data.note,
            maxQuantity: data.maxQuantity, earliestStartDate: data.earliestStartDate,
            sampleImages: action === "create" ? (data.sampleImages ?? []) : data.sampleImages,
        };
        const bid = existing ? await tx.bid.update({ where: key, data: { ...values, revision: { increment: 1 } } }) : await tx.bid.create({ data: { quotationRequestId: data.quoteId, artisanId: artisan.id, ...values } });
        const hasBids = !withdrawing || await tx.bid.count({ where: { quotationRequestId: data.quoteId, status: "SUBMITTED" } });
        await tx.quotationRequest.update({ where: { id: data.quoteId }, data: { revision: { increment: 1 }, status: hasBids ? "ARTISANS_BIDDING" : "SENT_TO_ARTISANS" } });
        const title = { create: "Có báo giá mới", edit: "Báo giá đã được cập nhật", withdraw: "Xưởng đã rút báo giá" }[action];
        createdNotifications.push(await tx.notification.create({
            data: { userId: quote.buyerId, title, message: quote.title, type: "BID_RECEIVED", linkUrl },
            select: notificationSelect,
        }));
        return bid;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

export async function acceptBids(userId, quoteId, bidIds, deadlinePassed, linkUrl, allocations, bidVersions, agreed) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        if (!await activeUser(tx, userId, "BUYER")) throw new Error("Buyer is not active");
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.buyerId !== userId || quote.status !== "ARTISANS_BIDDING") throw new Error("Quote not found or invalid state");
        if (deadlinePassed(quote.deadline)) throw expiredQuote();
        if (bidIds.length > quote.targetQuantity) throw new Error("Too many bids for the requested quantity");
        const bids = await tx.bid.findMany({ where: { id: { in: bidIds }, quotationRequestId: quoteId, status: "SUBMITTED" }, orderBy: bidOrder, include: acceptedBidWorkshop });
        if (bids.length !== bidIds.length) throw new Error("Invalid or unavailable bids");
        await lockEligibleWorkshops(tx, bids.map(row => row.artisanId));
        if (bids.some(bid => bid.revision !== (bidVersions ? bidVersions[bid.id] : 0))) {
            throw new ApiError(409, "BID_STATE_CHANGED", "Có báo giá vừa thay đổi. Hãy tải lại và kiểm tra giá trước khi chốt.");
        }
        if (allocations) await createAssignments(tx, quote, bids, allocations, agreed);
        else checkSplittable(quote, bids);
        await tx.bid.updateMany({ where: { quotationRequestId: quoteId, status: "SUBMITTED", id: { notIn: bidIds } }, data: { status: "REJECTED" } });
        await tx.bid.updateMany({ where: { id: { in: bidIds }, quotationRequestId: quoteId, status: "SUBMITTED" }, data: { status: "ACCEPTED" } });
        const result = await tx.quotationRequest.update({ where: { id: quoteId }, data: { revision: { increment: 1 }, status: "BUYER_ACCEPTED" } });
        createdNotifications = await tx.notification.createManyAndReturn({
            data: bids.map((bid) => ({ userId: bid.artisan.userId, title: "Báo giá được chấp nhận", message: quote.title, type: "BID_ACCEPTED", linkUrl })),
            select: notificationSelect,
        });
        return result;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

async function lockEligibleWorkshops(tx, workshopIds) {
    const ids = [...new Set(workshopIds)];
    const active = await db.locks.lockBidWorkshops(tx, ids);
    if (active.length !== ids.length) throw new ApiError(409, "ARTISAN_UNAVAILABLE", "Xưởng không còn nhận đơn mới. Hãy kiểm tra lại báo giá.");
}

function allocationTerms(quote, bids, allocations) {
    const quantities = new Map(allocations.map(({ bidId, quantity }) => [bidId, quantity]));
    if (bids.length !== quantities.size || allocations.reduce((sum, item) => sum + item.quantity, 0) !== quote.targetQuantity || bids.some(({ id }) => !quantities.has(id))) throw new Error("Allocations must cover accepted bids and requested quantity");
    const terms = bids.map(bid => ({ bid, quantity: quantities.get(bid.id), price: allocatedPriceCents(bid.proposedPrice, quantities.get(bid.id), quote.targetQuantity) }));
    const over = terms.find(term => term.bid.maxQuantity !== null && term.quantity > term.bid.maxQuantity);
    if (over) throw capacityExceeded(`Xưởng “${over.bid.artisan.workshopName}” chỉ nhận tối đa ${over.bid.maxQuantity} sản phẩm.`);
    if (terms.some(term => term.price === 0n)) throw new ApiError(409, "INVALID_ALLOCATION_PRICE", "Giá phần hàng phải ít nhất 0,01 ₫. Hãy điều chỉnh số lượng chia cho từng xưởng.");
    checkBudget(quote, terms.reduce((sum, term) => sum + term.price, 0n));
    return terms;
}

const capacityExceeded = message => new ApiError(409, "CAPACITY_EXCEEDED", message);

/** Accept only bids that at least one split can cover within capacity and budget. */
function checkSplittable(quote, bids) {
    let rest = quote.targetQuantity - bids.length;
    const cheapest = [...bids].sort((a, b) => Number(moneyCents(a.proposedPrice) - moneyCents(b.proposedPrice))).map(bid => {
        const extra = Math.min(rest, (bid.maxQuantity ?? quote.targetQuantity) - 1);
        rest -= extra;
        return { bidId: bid.id, quantity: 1 + extra };
    });
    if (rest > 0) throw capacityExceeded("Số lượng các xưởng đã khai không đủ cho yêu cầu này. Hãy chọn thêm báo giá.");
    const terms = allocationTerms({ ...quote, maxBudget: null }, bids, cheapest);
    // Parts are rounded one by one, so another split can total less than this cheapest one. Reject only
    // when none can fit: a rounded total is more than the exact total minus half a cent per bid.
    // ponytail: within that margin this accepts without proof of a fitting split; propose/confirm stay strict.
    const exactTimesQuantity = terms.reduce((sum, term) => sum + moneyCents(term.bid.proposedPrice) * BigInt(term.quantity), 0n);
    if (quote.maxBudget !== null && 2n * exactTimesQuantity >= (2n * moneyCents(quote.maxBudget) + BigInt(bids.length)) * BigInt(quote.targetQuantity)) throw overBudget();
}

async function createAssignments(tx, quote, bids, allocations, { deliveryEstimateDate, acknowledgeLateDelivery }) {
    const today = vietnamToday();
    // The buyer agrees to the dates they saw; those were counted from an earlier day.
    if (deliveryEstimateDate !== today) {
        throw new ApiError(409, "QUOTE_CHANGED", "Ngày giao dự kiến đã thay đổi. Hãy kiểm tra ngày giao mới rồi xác nhận lại.");
    }
    const terms = allocationTerms(quote, bids, allocations)
        .map(term => ({ ...term, delivery: expectedDeliveryDate(today, term.bid) }));
    const late = terms.filter(term => daysLate(term.delivery, quote.deadline));
    if (late.length && !acknowledgeLateDelivery) {
        throw new ApiError(409, "LATE_DELIVERY_CONFIRMATION_REQUIRED",
            "Có phần hàng dự kiến giao sau ngày cần hàng. Hãy xem ngày giao và xác nhận nếu vẫn đồng ý.", undefined, {
                neededBy: quote.deadline.toISOString().slice(0, 10),
                parts: late.map(term => ({ bidId: term.bid.id, workshopName: term.bid.artisan.workshopName,
                    expectedDeliveryDate: term.delivery, daysLate: daysLate(term.delivery, quote.deadline) })),
            });
    }
    const assignments = [];
    for (const { bid, quantity, price, delivery } of terms) {
        assignments.push(await tx.orderAssignment.create({ data: { quotationRequestId: quote.id, artisanId: bid.artisanId, bidId: bid.id, allocatedQuantity: quantity, agreedPrice: decimalFromCents(price), expectedDeliveryDate: new Date(delivery) } }));
    }
    return assignments;
}

const overBudget = () => new ApiError(409, "QUOTE_BUDGET_EXCEEDED", "Tổng tiền phân công vượt ngân sách tối đa của yêu cầu.");

function checkBudget(quote, total) {
    if (quote.maxBudget !== null && total > moneyCents(quote.maxBudget)) throw overBudget();
}

/** The admin's split is only a proposal; the buyer's confirmation creates the assignments. */
export async function assignBids(userId, quoteId, allocations) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        if (!await activeUser(tx, userId, "ADMIN")) throw new Error("Admin is not active");
        const quote = await lockQuote(tx, quoteId);
        if (!quote || quote.status !== "BUYER_ACCEPTED") throw new Error("Quote not found or invalid state");
        if (quote.closureProposal) throw changedQuote();
        const existingCount = await tx.orderAssignment.count({ where: { quotationRequestId: quoteId } });
        if (existingCount > 0) throw new ApiError(409, "ALREADY_ASSIGNED", "Yêu cầu này đã được phân công cho các xưởng.");
        if (quote.allocationProposal) throw changedQuote();
        const bids = await tx.bid.findMany({ where: { quotationRequestId: quoteId, status: "ACCEPTED" }, orderBy: bidOrder, include: acceptedBidWorkshop });
        if (!bids.length) throw new Error("Quote not found or invalid state");
        await lockEligibleWorkshops(tx, bids.map(row => row.artisanId));
        const terms = allocationTerms(quote, bids, allocations);
        const today = vietnamToday();
        const proposal = {
            items: terms.map(({ bid, quantity, price }) => ({ bidId: bid.id, bidRevision: bid.revision, workshopName: bid.artisan.workshopName,
                quantity, price: decimalFromCents(price), expectedDeliveryDate: expectedDeliveryDate(today, bid) })),
            total: decimalFromCents(terms.reduce((sum, term) => sum + term.price, 0n)),
        };
        const updated = await tx.quotationRequest.update({ where: { id: quoteId }, data: { allocationProposal: proposal, revision: { increment: 1 } } });
        await tx.auditLog.create({ data: { userId, action: "ALLOCATION_PROPOSED", targetTable: "quotation_requests", targetRecordId: quoteId,
            metadata: { from: quote.status, to: updated.status, revision: updated.revision, total: proposal.total } } });
        createdNotifications.push(await tx.notification.create({
            data: { userId: quote.buyerId, title: "Ban quản lý đề xuất chia số lượng", message: quote.title, type: "ORDER_STATUS", linkUrl: quotePagePath(quoteId) },
            select: notificationSelect,
        }));
        return proposal;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

export async function advanceAssignment(userId, assignmentId, status, linkForQuote) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        const initial = await tx.orderAssignment.findUnique({ where: { id: assignmentId }, select: { quotationRequestId: true, artisan: workshopName } });
        if (!initial) throw new Error("Assignment not found");
        const quote = await lockQuote(tx, initial.quotationRequestId);
        if (!quote || !["BUYER_ACCEPTED", "IN_PRODUCTION"].includes(quote.status)) throw new Error("Quote not found or invalid state");
        const artisan = await approvedArtisan(tx, userId);
        if (!artisan) throw new Error("Artisan is not active");
        const previous = { IN_PRODUCTION: "ASSIGNED", READY_FOR_DELIVERY: "IN_PRODUCTION", COMPLETED: "READY_FOR_DELIVERY" }[status];
        if (status === "READY_FOR_DELIVERY") {
            const [assignment] = await db.locks.lockArtisanAssignment(tx, assignmentId, artisan.id);
            if (!assignment) throw new Error("Assignment not found or invalid state");
            const unfinished = await tx.productBatch.findFirst({ where: { orderAssignmentId: assignmentId, orderAssignment: { artisanId: artisan.id }, status: { in: ["PLANNING", "IN_PROGRESS"] } }, select: { id: true } });
            if (unfinished) throw new Error("Assignment has unfinished batches");
            const completed = await tx.productBatch.aggregate({
                where: { orderAssignmentId: assignmentId, status: "COMPLETED" },
                _sum: { totalQuantity: true },
            });
            if ((completed._sum.totalQuantity ?? 0) !== assignment.allocated_quantity) {
                throw new Error("Assignment batch quantity does not match allocation");
            }
        }
        const updated = await tx.orderAssignment.updateMany({ where: { id: assignmentId, artisanId: artisan.id, status: previous }, data: { status, ...(status === "IN_PRODUCTION" ? { startedAt: new Date() } : {}), ...(status === "COMPLETED" ? { completedAt: new Date() } : {}) } });
        if (updated.count !== 1) throw new Error("Assignment not found or invalid state");
        const remaining = await tx.orderAssignment.count({ where: { quotationRequestId: quote.id, status: { not: "COMPLETED" } } });
        await tx.quotationRequest.update({ where: { id: quote.id }, data: { revision: { increment: 1 }, status: remaining === 0 ? "DELIVERED" : "IN_PRODUCTION" } });
        // One workshop's step is not the whole order's: only the last completion speaks for the order.
        const [scope, state] = remaining === 0 ? ["toàn bộ đơn", "DELIVERED"] : [`phần việc của xưởng “${initial.artisan.workshopName}”`, status];
        const message = `Yêu cầu “${quote.title}”: ${scope} chuyển sang “${wholesaleStatusLabel(state)}”.`;
        createdNotifications.push(await tx.notification.create({
            data: { userId: quote.buyerId, title: "Tiến độ đơn hàng", message, type: "ORDER_STATUS", linkUrl: linkForQuote(quote.id) },
            select: notificationSelect,
        }));
        return tx.orderAssignment.findUnique({ where: { id: assignmentId } });
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}
