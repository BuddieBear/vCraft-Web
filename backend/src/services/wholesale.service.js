import {
    changeQuoteRecord, canReadWholesaleImage, replaceDraftAttachments,
    findApprovedArtisan, findArtisanQuote,
    listArtisanAssignmentsWithCounts, listOpenQuotesWithCounts, listBuyerQuotesWithCounts, listAdminQuotesWithCounts,
    findBuyerQuote as findBuyerQuoteRow, findBuyerJournal as findBuyerJournalRow, listBuyerJournals, createQuote as createQuoteRecord,
    replaceDraftWorkshops, sendQuote as sendQuoteRecord, submitForDispatch, dispatchQuote as dispatchQuoteRecord,
    closeExpiredDispatch as closeExpiredDispatchRecord, submitBid as submitBidRecord, acceptBids as acceptBidsRecord,
    assignBids as assignBidsRecord, advanceAssignment as advanceAssignmentRecord, invalidCutoff,
} from "../repositories/wholesale.repository.js";
import { bidPriceMax, quoteBudgetMax, validFutureOrTodayDate, validPositiveAmount, vietnamToday } from "../../../frontend/src/data/input-values.js";
import { biddingPagePath, quotePagePath } from "../../../frontend/src/site-paths.js";

export function canViewAttachment(user, filename, legacy) {
    return canReadWholesaleImage(user, filename, legacy, new Date(vietnamToday() + "T00:00:00.000Z"));
}

export function updateQuoteAttachments({ userId, quoteId, attachmentUrls, expectedVersion }) {
    return replaceDraftAttachments(userId, quoteId, attachmentUrls, expectedVersion);
}

function id(value) {
    if (typeof value !== "string" || !value.trim()) throw new Error("Invalid identifier");
    return value;
}

function text(value, max) {
    if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error("Invalid text");
    return value.trim();
}

function positive(value) {
    if (!Number.isInteger(value) || value <= 0 || value > 2147483647) throw new Error("Invalid quantity");
    return value;
}

function money(value, max) {
    const stringValue = String(value ?? "").trim();
    if (!validPositiveAmount(stringValue, max)) throw new Error("Invalid amount");
    return stringValue;
}

function deadlineDate(value) {
    if (!validFutureOrTodayDate(value)) throw new Error("Invalid deadline");
    return new Date(`${value}T00:00:00.000Z`);
}

function deadlinePassed(date) {
    return date.toISOString().slice(0, 10) < vietnamToday();
}

/** undefined keeps the saved cutoff; null removes it. */
function cutoffDate(value) {
    if (value == null) return value;
    if (!validFutureOrTodayDate(value)) throw invalidCutoff();
    return new Date(`${value}T00:00:00.000Z`);
}

export async function getArtisanQuote(userId, quoteId) {
    const artisan = await findApprovedArtisan(userId);
    if (!artisan) throw new Error("Artisan is not active");
    return findArtisanQuote(artisan.id, quoteId, new Date(`${vietnamToday()}T00:00:00.000Z`), artisan.isSuspended);
}

const zeroQuoteCounts = {
    ALL: 0, DRAFT: 0, PENDING_DISPATCH: 0, SENT_TO_ARTISANS: 0, ARTISANS_BIDDING: 0,
    BUYER_ACCEPTED: 0, IN_PRODUCTION: 0, DELIVERED: 0, CANCELLED: 0, EXPIRED: 0,
};

async function listFilteredPage({ page, limit, ...filters }, list) {
    const { rows, counts } = await list({ ...filters, skip: (page - 1) * limit, take: limit + 1 });
    return { data: rows.slice(0, limit), pagination: { page, limit, hasNext: page < 10000 && rows.length > limit }, counts };
}

export function buyerQuotePage(userId, query) {
    return listFilteredPage({ ...query, today: vietnamToday() }, options => listBuyerQuotesWithCounts(id(userId), options));
}

export function adminQuotePage(query) {
    return listFilteredPage({ ...query, today: vietnamToday() }, listAdminQuotesWithCounts);
}

export async function artisanQuotePage(userId, query) {
    const artisan = await findApprovedArtisan(id(userId));
    if (!artisan) throw new Error("Artisan is not active");
    return listFilteredPage({ ...query, today: vietnamToday() }, options => (
        artisan.isSuspended && options.view !== "mine"
            ? { rows: [], counts: zeroQuoteCounts }
            : listOpenQuotesWithCounts(artisan.id, options)
    ));
}

export async function artisanAssignmentPage(userId, query) {
    const artisan = await findApprovedArtisan(id(userId));
    if (!artisan) throw new Error("Artisan is not active");
    return listFilteredPage(query, options => listArtisanAssignmentsWithCounts(artisan.id, options));
}

export async function findBuyerQuote({ userId, quoteId }) {
    id(userId);
    id(quoteId);
    return findBuyerQuoteRow(quoteId, userId);
}

export function buyerJournals(userId, options) {
    return listBuyerJournals(id(userId), options);
}

export function findBuyerJournal({ userId, quoteId }) {
    return findBuyerJournalRow(id(quoteId), id(userId));
}

function validateWorkshops(artisanIds, minimum = 1) {
    if (!Array.isArray(artisanIds) || artisanIds.length < minimum || artisanIds.length > 100 || new Set(artisanIds).size !== artisanIds.length) throw new Error("Invalid allocations");
    artisanIds.forEach(id);
}

/**
 * Khởi tạo yêu cầu đặt sỉ theo state machine: DRAFT → PENDING_DISPATCH → SENT_TO_ARTISANS
 * → ARTISANS_BIDDING → BUYER_ACCEPTED → IN_PRODUCTION → DELIVERED (CANCELLED và EXPIRED là nhánh kết thúc).
 * @param {object} params
 * @returns {Promise<object>} Yêu cầu báo giá vừa tạo.
 */
export function createQuote({ userId, title, specifications, targetQuantity, deadline, targetArtisanId = null, artisanIds = [], maxBudget = null, preferredWeaveType = null, attachmentUrls = [], submitMode = "DRAFT", bidDeadline = null }) {
    id(userId);
    if (!["DRAFT", "SEND", "DISPATCH"].includes(submitMode)) throw new Error("Invalid transition");
    const data = { userId, title: text(title, 255), specifications: text(specifications, 10000), targetQuantity: positive(targetQuantity), deadline: deadlineDate(deadline), targetArtisanId, maxBudget: maxBudget === null ? null : money(maxBudget, quoteBudgetMax), preferredWeaveType, attachmentUrls };
    data.bidDeadline = cutoffDate(bidDeadline);
    if (data.bidDeadline > data.deadline) throw invalidCutoff();
    if (targetArtisanId !== null) id(targetArtisanId);
    validateWorkshops(artisanIds, 0);
    if (targetArtisanId && artisanIds.length) throw new Error("Invalid allocations");
    if (submitMode === "DISPATCH" && (artisanIds.length || targetArtisanId)) throw new Error("Invalid allocations");
    if (!Array.isArray(attachmentUrls) || attachmentUrls.some((url) => typeof url !== "string" || url.length > 500)) throw new Error("Invalid attachments");
    return createQuoteRecord({ ...data, artisanIds, submitMode, linkForQuote: biddingPagePath });
}

export function changeQuote(userId, quoteId, operation, body) {
    const { expectedVersion, ...input } = body;
    if (operation === "EDIT") {
        input.deadline = deadlineDate(input.deadline);
        input.bidDeadline = cutoffDate(input.bidDeadline);
        input.targetQuantity = positive(input.targetQuantity);
        if (input.maxBudget !== null) input.maxBudget = money(input.maxBudget, quoteBudgetMax);
    }
    return changeQuoteRecord(id(userId), id(quoteId), operation, expectedVersion, input);
}

export function updateQuoteWorkshops({ userId, quoteId, artisanIds, expectedVersion }) {
    validateWorkshops(artisanIds, 0);
    return replaceDraftWorkshops(id(userId), id(quoteId), artisanIds, expectedVersion);
}

export function sendQuote({ userId, quoteId, expectedVersion }) {
    id(userId); id(quoteId);
    return sendQuoteRecord(userId, quoteId, deadlinePassed, biddingPagePath(quoteId), expectedVersion);
}

export function requestDispatch({ userId, quoteId, expectedVersion = 0 }) {
    id(userId); id(quoteId);
    return submitForDispatch(userId, quoteId, deadlinePassed, expectedVersion);
}

export function dispatchQuote({ userId, quoteId, artisanIds }) {
    id(userId); id(quoteId);
    validateWorkshops(artisanIds);
    return dispatchQuoteRecord(userId, quoteId, artisanIds, deadlinePassed, biddingPagePath(quoteId));
}

export function closeExpiredDispatch({ userId, quoteId }) {
    return closeExpiredDispatchRecord(id(userId), id(quoteId), deadlinePassed, quotePagePath(quoteId));
}

export function submitBid({ userId, quoteId, proposedPrice, proposedCompletionDays, maxQuantity, earliestStartDate, note = null, sampleImages, expectedRevision }, action = "create") {
    if (action === "withdraw") return submitBidRecord({ userId: id(userId), quoteId: id(quoteId), expectedRevision }, deadlinePassed, quotePagePath(quoteId), action);
    id(userId); id(quoteId); positive(proposedCompletionDays); positive(maxQuantity);
    if (!validFutureOrTodayDate(earliestStartDate)) throw new Error("Invalid start date");
    const price = money(proposedPrice, bidPriceMax);
    if (sampleImages !== undefined && (!Array.isArray(sampleImages) || sampleImages.some((sample) => typeof sample !== "string" || sample.length > 500))) throw new Error("Invalid images");
    if (note != null && (typeof note !== "string" || note.length > 10000)) throw new Error("Invalid note");
    return submitBidRecord({ userId, quoteId, price, proposedCompletionDays, maxQuantity, earliestStartDate: new Date(`${earliestStartDate}T00:00:00.000Z`), note, sampleImages, expectedRevision }, deadlinePassed, quotePagePath(quoteId), action);
}

/**
 * Chấp nhận báo giá và chuyển trạng thái sang BUYER_ACCEPTED (hoặc phân bổ nhiều xưởng theo tỷ lệ).
 * @param {object} params
 * @returns {Promise<object>} Yêu cầu báo giá và các phân công đã tạo.
 */
export function acceptBids({ userId, quoteId, bidIds, allocations, bidVersions, acknowledgeLateDelivery, deliveryEstimateDate }) {
    id(userId); id(quoteId);
    if (!Array.isArray(bidIds) || !bidIds.length || new Set(bidIds).size !== bidIds.length) throw new Error("Invalid bids");
    bidIds.forEach(id);
    if (allocations !== undefined) validateAllocations(allocations);
    return acceptBidsRecord(userId, quoteId, bidIds, deadlinePassed, biddingPagePath(quoteId), allocations, bidVersions, { acknowledgeLateDelivery, deliveryEstimateDate });
}

function validateAllocations(allocations) {
    if (!Array.isArray(allocations) || !allocations.length || new Set(allocations.map((item) => item.bidId)).size !== allocations.length) throw new Error("Invalid allocations");
    allocations.forEach((item) => { id(item.bidId); positive(item.quantity); });
}

/**
 * Giao phần sản xuất cho nhiều xưởng với quantity riêng và phân bổ giá trị theo tỷ lệ.
 * @param {object} params
 * @returns {Promise<object>} Danh sách phân công sau cập nhật.
 */
export function assignBids({ userId, quoteId, allocations }) {
    id(userId); id(quoteId);
    validateAllocations(allocations);
    return assignBidsRecord(userId, quoteId, allocations);
}

/**
 * Chuyển tiến độ phân công xưởng theo chuỗi IN_PRODUCTION → READY_FOR_DELIVERY → COMPLETED (đồng bộ DELIVERED ở cấp đơn sỉ).
 * @param {object} params
 * @returns {Promise<object>} Phân công sau khi chuyển trạng thái.
 */
export function advanceAssignment({ userId, assignmentId, status }) {
    id(userId); id(assignmentId);
    if (!["IN_PRODUCTION", "READY_FOR_DELIVERY", "COMPLETED"].includes(status)) throw new Error("Invalid transition");
    return advanceAssignmentRecord(userId, assignmentId, status, quotePagePath);
}
