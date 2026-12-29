import { Router } from "express";
import { quoteLimit, wholesaleLimit } from "../middlewares/rate-limit.js";
import { z } from "zod";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate-request.js";
import { byId, uuid, money, mediaUrl, pageQuery } from "./schemas.js";
import { wholesaleImageParts } from "../../../frontend/src/data/wholesale-media.js";
import { bidCapacityError, bidDeadlineError, bidPriceError, bidStartDateError, bidPriceMax, declineReasonError, quoteBudgetMax, quoteDeadlineError, validFutureOrTodayDate, validPositiveAmount } from "../../../frontend/src/data/input-values.js";
import * as actions from "../controllers/wholesale.controller.js";

const router = Router();
const urls = z.array(z.union([mediaUrl, z.string().max(500).refine(value => Boolean(wholesaleImageParts(value)))])).max(20);
const maxBudget = money.refine(value => validPositiveAmount(value, quoteBudgetMax)).nullish();
const workshopIds = z.array(uuid).max(100);
const revision = z.number().int().nonnegative().max(2147483647);
const bid = z.object({ proposedPrice: money.refine(value => validPositiveAmount(value, bidPriceMax), bidPriceError), proposedCompletionDays: z.number().int().positive().max(2147483647),
    maxQuantity: z.number().int().positive(bidCapacityError).max(2147483647, bidCapacityError), earliestStartDate: z.string().refine(validFutureOrTodayDate, bidStartDateError), note: z.string().max(10000).nullable().optional(), sampleImages: urls.optional() }).strict();
const allocations = z.array(z.object({ bidId: uuid, quantity: z.number().int().positive().max(2147483647) }).strict()).min(1).max(100);
// The date the buyer's delivery estimates were counted from; required whenever delivery dates are agreed.
const deliveryEstimateDate = z.iso.date().optional();
const missingEstimateDate = { path: ["deliveryEstimateDate"], message: "Thiếu ngày tính ngày giao dự kiến. Hãy tải lại yêu cầu." };
const searchQ = z.string().max(100).refine(value => value.trim().length > 0 && !value.includes("\0"), "Từ khóa tìm kiếm không hợp lệ.").optional();
const weaveType = z.enum(["LUA_VAN", "LUA_GAM", "LUA_SATIN", "LUA_TWILL", "LUA_TO_TAM_THO", "PHU_KIEN_LUA"]);
const searchPage = pageQuery.extend({ q: searchQ, weaveType: weaveType.optional() });
const artisanQuoteStates = ["SENT_TO_ARTISANS", "ARTISANS_BIDDING", "BUYER_ACCEPTED", "IN_PRODUCTION", "DELIVERED", "CANCELLED", "EXPIRED"];
const quoteStatus = z.enum(["ALL", "DRAFT", "PENDING_DISPATCH", ...artisanQuoteStates]);
const artisanQuoteQuery = searchPage.extend({
    view: z.enum(["open", "mine"]).default("open"),
    status: z.enum(["ALL", ...artisanQuoteStates]).default("ALL"),
});
const assignmentQuery = searchPage.extend({
    status: z.enum(["ALL", "ASSIGNED", "IN_PRODUCTION", "READY_FOR_DELIVERY", "COMPLETED", "CANCELLED"]).default("ALL"),
});
router.use(authenticate);
router.get("/quotes", authorize("BUYER"), validate({ query: searchPage.extend({ status: quoteStatus.default("ALL") }) }), actions.buyerQuotes);
router.get("/admin/quotes", authorize("ADMIN"), validate({ query: searchPage.extend({ status: quoteStatus.default("BUYER_ACCEPTED") }) }), actions.adminQuotes);
const quoteFields = { title: z.string().trim().min(1).max(255), specifications: z.string().trim().min(1).max(10000), targetQuantity: z.number().int().positive().max(2147483647), deadline: z.string().refine(validFutureOrTodayDate, quoteDeadlineError), maxBudget,
    bidDeadline: z.string().refine(validFutureOrTodayDate, bidDeadlineError).nullable().optional() };
router.patch("/quotes/:id", authorize("BUYER"), wholesaleLimit, validate({ params: byId, body: z.object({
    ...quoteFields, maxBudget: maxBudget.unwrap(), preferredWeaveType: weaveType.nullable(), expectedVersion: revision,
}).strict() }), actions.editDraft);
router.post("/quotes/:id/cancel", authorize("BUYER"), wholesaleLimit, validate({ params: byId,
    body: z.object({ expectedVersion: revision }).strict() }), actions.cancelQuote);
router.post("/quotes/:id/closure-response", authorize("BUYER"), wholesaleLimit, validate({ params: byId,
    body: z.object({ expectedVersion: revision, approve: z.boolean() }).strict() }), actions.closureResponse);
router.post("/quotes/:id/allocation-response", authorize("BUYER"), wholesaleLimit, validate({ params: byId,
    body: z.object({ expectedVersion: revision, approve: z.boolean(), reason: z.string().trim().max(500).optional(), acknowledgeLateDelivery: z.boolean().optional(), deliveryEstimateDate }).strict()
        .refine(body => body.approve || body.reason, { path: ["reason"], message: declineReasonError })
        .refine(body => !body.approve || body.deliveryEstimateDate, missingEstimateDate) }), actions.allocationResponse);
router.post("/admin/quotes/:id/intervention", authorize("ADMIN"), wholesaleLimit, validate({ params: byId,
    body: z.object({ expectedVersion: revision, action: z.enum(["CLOSE", "PROPOSE", "FOLLOW_UP"]),
        reason: z.string().trim().min(1).max(500) }).strict() }), actions.intervene);
router.post("/quotes", authorize("BUYER"), quoteLimit, validate({ body: z.object({ ...quoteFields, targetArtisanId: uuid.nullable().optional(), artisanIds: workshopIds.optional(), preferredWeaveType: weaveType.optional(), attachmentUrls: urls.optional(), submitMode: z.enum(["DRAFT", "SEND", "DISPATCH"]).optional() }).strict() }), actions.draftQuote);
router.get("/journals", authorize("BUYER"), validate({ query: pageQuery }), actions.journalList);
router.get("/quotes/:id/journal", authorize("BUYER"), validate({ params: byId }), actions.buyerJournal);
router.get("/quotes/:id", authorize("BUYER"), validate({ params: byId }), actions.buyerQuote);
router.patch("/quotes/:id/attachments", authorize("BUYER"), wholesaleLimit, validate({ params: byId, body: z.object({ attachmentUrls: urls, expectedVersion: revision }).strict() }), actions.updateDraftAttachments);
router.patch("/quotes/:id/workshops", authorize("BUYER"), wholesaleLimit, validate({ params: byId, body: z.object({ artisanIds: workshopIds, expectedVersion: revision }).strict() }), actions.updateDraftWorkshops);
router.post("/quotes/:id/send", authorize("BUYER"), wholesaleLimit, validate({ params: byId, body: z.object({ expectedVersion: revision }).strict() }), actions.sendDraft);
router.post("/quotes/:id/request-dispatch", authorize("BUYER"), wholesaleLimit, validate({ params: byId, body: z.object({ expectedVersion: revision }).strict().optional() }), actions.submitDispatch);
router.post("/quotes/:id/dispatch", authorize("ADMIN"), wholesaleLimit, validate({ params: byId, body: z.object({ artisanIds: workshopIds.min(1) }).strict() }), actions.dispatch);
router.post("/quotes/:id/close-dispatch", authorize("ADMIN"), wholesaleLimit, validate({ params: byId }), actions.closeDispatch);
router.post("/quotes/:id/bids", authorize("ARTISAN"), wholesaleLimit, validate({ params: byId, body: bid }), actions.bid);
router.patch("/quotes/:id/bids", authorize("ARTISAN"), wholesaleLimit, validate({ params: byId, body: bid.extend({ expectedRevision: revision }) }), actions.editBid);
router.post("/quotes/:id/bids/withdraw", authorize("ARTISAN"), wholesaleLimit, validate({ params: byId, body: z.object({ expectedRevision: revision }).strict() }), actions.withdrawBid);
router.post("/quotes/:id/accept", authorize("BUYER"), wholesaleLimit, validate({ params: byId, body: z.object({ bidIds: z.array(uuid).min(1).max(100), allocations: allocations.optional(), bidVersions: z.record(uuid, revision).optional(), acknowledgeLateDelivery: z.boolean().optional(), deliveryEstimateDate }).strict()
    .refine(body => !body.allocations || body.deliveryEstimateDate, missingEstimateDate) }), actions.accept);
router.post("/quotes/:id/assignments", authorize("ADMIN"), wholesaleLimit, validate({ params: byId, body: z.object({ allocations }).strict() }), actions.allocate);
router.patch("/assignments/:id", authorize("ARTISAN"), wholesaleLimit, validate({ params: byId, body: z.object({ status: z.enum(["IN_PRODUCTION", "READY_FOR_DELIVERY", "COMPLETED"]) }).strict() }), actions.setAssignmentStatus);
router.get("/open-quotes", authorize("ARTISAN"), validate({ query: artisanQuoteQuery }), actions.openQuotes);
router.get("/open-quotes/:id", authorize("ARTISAN"), validate({ params: byId }), actions.artisanQuote);
router.get("/assignments", authorize("ARTISAN"), validate({ query: assignmentQuery }), actions.artisanAssignments);
export default router;
