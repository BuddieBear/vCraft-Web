import { ApiError } from "../middlewares/api-error.js";
import { updateQuoteAttachments, changeQuote } from "../services/wholesale.service.js";
import { listPage } from "../routes/schemas.js";
import { buyerJournals, createQuote, updateQuoteWorkshops, sendQuote, requestDispatch, dispatchQuote, closeExpiredDispatch, submitBid, acceptBids, assignBids, advanceAssignment, findBuyerQuote, findBuyerJournal, getArtisanQuote, buyerQuotePage, adminQuotePage, artisanQuotePage, artisanAssignmentPage } from "../services/wholesale.service.js";

const filters = ({ validatedQuery }) => ({ ...validatedQuery, q: validatedQuery.q?.trim() });

const mutation = operation => async (req, res) => {
    const data = await changeQuote(req.user.id, req.validatedParams.id, operation, req.validatedBody);
    res.json({ data });
};

export const editDraft = mutation("EDIT");
export const cancelQuote = mutation("CANCEL");
export const closureResponse = mutation("RESPOND");
export const intervene = mutation("INTERVENE");
export const allocationResponse = mutation("ALLOCATE");

export async function buyerQuotes(req, res) {
    res.set("Cache-Control", "private, no-store").json(await buyerQuotePage(req.user.id, filters(req)));
}

export async function adminQuotes(req, res) {
    res.set("Cache-Control", "private, no-store").json(await adminQuotePage(filters(req)));
}

export async function draftQuote(req, res) {
    res.status(201).json({ data: await createQuote({ ...req.validatedBody, userId: req.user.id }) });
}

export async function buyerQuote(req, res) {
    const quote = await findBuyerQuote({ userId: req.user.id, quoteId: req.validatedParams.id });
    if (!quote) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy yêu cầu.");
    res.set("Cache-Control", "private, no-store").json({ data: quote });
}

export async function journalList(req, res) {
    const page = await listPage(req.validatedQuery, options => buyerJournals(req.user.id, options));
    res.set("Cache-Control", "private, no-store").json(page);
}

export async function buyerJournal(req, res) {
    const journal = await findBuyerJournal({ userId: req.user.id, quoteId: req.validatedParams.id });
    if (!journal) throw new ApiError(404, "NOT_FOUND", "Nhật ký chưa mở hoặc không thuộc đơn đặt sỉ của bạn.");
    res.set("Cache-Control", "private, no-store").json({ data: journal });
}

export async function updateDraftAttachments(req, res) {
    await updateQuoteAttachments({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id });
    res.sendStatus(204);
}

export async function updateDraftWorkshops(req, res) {
    await updateQuoteWorkshops({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id });
    res.sendStatus(204);
}

export async function sendDraft(req, res) {
    res.json({ data: await sendQuote({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id }) });
}

export async function submitDispatch(req, res) {
    res.json({ data: await requestDispatch({ userId: req.user.id, quoteId: req.validatedParams.id, expectedVersion: req.validatedBody?.expectedVersion }) });
}

export async function dispatch(req, res) {
    res.json({ data: await dispatchQuote({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id }) });
}

export async function bid(req, res) {
    res.status(201).json({ data: await submitBid({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id }) });
}

export async function closeDispatch(req, res) {
    res.json({ data: await closeExpiredDispatch({ userId: req.user.id, quoteId: req.validatedParams.id }) });
}

export async function editBid(req, res) {
    res.json({ data: await submitBid({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id }, "edit") });
}

export async function withdrawBid(req, res) {
    res.json({ data: await submitBid({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id }, "withdraw") });
}

export async function accept(req, res) {
    res.json({ data: await acceptBids({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id }) });
}

export async function allocate(req, res) {
    res.status(201).json({ data: await assignBids({ ...req.validatedBody, userId: req.user.id, quoteId: req.validatedParams.id }) });
}

export async function setAssignmentStatus(req, res) {
    res.json({ data: await advanceAssignment({ ...req.validatedBody, userId: req.user.id, assignmentId: req.validatedParams.id }) });
}

export async function openQuotes(req, res) {
    res.set("Cache-Control", "private, no-store").json(await artisanQuotePage(req.user.id, filters(req)));
}

export async function artisanQuote(req, res) {
    const quote = await getArtisanQuote(req.user.id, req.validatedParams.id);
    if (!quote) throw new ApiError(404, "NOT_FOUND", "Yêu cầu đã đóng hoặc không được gửi đến xưởng của bạn.");
    res.json({ data: quote });
}

export async function artisanAssignments(req, res) {
    res.set("Cache-Control", "private, no-store").json(await artisanAssignmentPage(req.user.id, filters(req)));
}
