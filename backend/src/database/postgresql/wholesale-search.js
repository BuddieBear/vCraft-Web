import { Prisma } from "@prisma/client";
import { weaveTypes } from "../../../../frontend/src/data/weave-types.js";

const accents = "Đđ\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323";
const fold = value => Prisma.sql`lower(translate(normalize(${value}, NFD), ${accents}, 'Dd'))`;
const weaveName = Prisma.sql`CASE qr.preferred_weave_type::text ${Prisma.join(
    Object.entries(weaveTypes).map(([code, label]) => Prisma.sql`WHEN ${code} THEN ${label}::text`),
    " ",
)} END`;

const expired = today => Prisma.sql`(
    qr.status IN ('DRAFT', 'PENDING_DISPATCH', 'SENT_TO_ARTISANS', 'ARTISANS_BIDDING')
    AND CASE WHEN qr.status = 'ARTISANS_BIDDING' THEN qr.deadline ELSE COALESCE(qr.bid_deadline, qr.deadline) END < ${today}::date
)`;

function search(q, weaveType) {
    const term = q ? Prisma.sql`CROSS JOIN (
        SELECT ${fold(Prisma.sql`${q}::text`)} AS needle,
               ltrim(${fold(Prisma.sql`${q}::text`)}, '#') AS id_needle
    ) term` : Prisma.empty;
    const matches = q ? Prisma.sql`AND term.needle <> '' AND (
        (term.id_needle <> '' AND strpos(qr.id::text, term.id_needle) > 0)
        OR strpos(${fold(Prisma.sql`qr.title`)}, term.needle) > 0
        OR strpos(${fold(Prisma.sql`qr.specifications`)}, term.needle) > 0
        OR strpos(lower(qr.preferred_weave_type::text), term.needle) > 0
        OR strpos(${fold(weaveName)}, term.needle) > 0
    )` : Prisma.empty;
    const weave = weaveType ? Prisma.sql`AND qr.preferred_weave_type = ${weaveType}::silk_weave_type` : Prisma.empty;
    return { term, filters: Prisma.sql`${matches} ${weave}` };
}

function artisanAccount(artisanId, requireTrading) {
    const trading = requireTrading ? Prisma.sql`AND NOT a.is_suspended` : Prisma.empty;
    return Prisma.sql`EXISTS (
        SELECT 1 FROM artisan_profiles a JOIN users u ON u.id = a.user_id
        WHERE a.id = ${artisanId}::uuid AND a.verification_status = 'APPROVED'
          AND u.is_active AND u.role = 'ARTISAN' ${trading}
    )`;
}

function artisanScope({ artisanId, view, today }) {
    const uuid = Prisma.sql`${artisanId}::uuid`;
    const visibility = view === "mine" ? Prisma.sql`EXISTS (
        SELECT 1 FROM bids b WHERE b.quotation_request_id = qr.id AND b.artisan_id = ${uuid}
    )` : Prisma.sql`qr.status IN ('SENT_TO_ARTISANS', 'ARTISANS_BIDDING') AND COALESCE(qr.bid_deadline, qr.deadline) >= ${today}::date
        AND (qr.target_artisan_id IS NULL OR qr.target_artisan_id = ${uuid})
        AND (
            NOT EXISTS (SELECT 1 FROM quote_recipients r WHERE r.quotation_request_id = qr.id)
            OR EXISTS (SELECT 1 FROM quote_recipients r WHERE r.quotation_request_id = qr.id AND r.artisan_id = ${uuid})
        )`;
    return Prisma.sql`${artisanAccount(artisanId, view !== "mine")} AND EXISTS (
        SELECT 1 FROM users buyer WHERE buyer.id = qr.buyer_id AND buyer.is_active AND buyer.role = 'BUYER'
    ) AND ${visibility}`;
}

const buyerScope = ({ buyerId }) => Prisma.sql`qr.buyer_id = ${buyerId}::uuid`;
const adminScope = Prisma.sql`qr.status <> 'DRAFT' AND NOT qr.cancelled_from_draft`;

function quotes(scope, { q, weaveType }) {
    const { term, filters } = search(q, weaveType);
    return Prisma.sql`FROM quotation_requests qr ${term} WHERE ${scope} ${filters}`;
}

function assignments({ artisanId, q, weaveType }) {
    const { term, filters } = search(q, weaveType);
    return Prisma.sql`FROM order_assignments oa JOIN quotation_requests qr ON qr.id = oa.quotation_request_id
        ${term} WHERE oa.artisan_id = ${artisanId}::uuid AND ${artisanAccount(artisanId, false)} ${filters}`;
}

function quoteIds(tx, scope, options) {
    const { skip = 0, take, status, today } = options;
    const whereStatus = status === "EXPIRED" ? Prisma.sql`AND ${expired(today)}`
        : status && status !== "ALL" ? Prisma.sql`AND qr.status = ${status}::quote_status` : Prisma.empty;
    return tx.$queryRaw`SELECT qr.id ${quotes(scope, options)} ${whereStatus}
        ORDER BY qr.created_at DESC, qr.id DESC OFFSET ${skip} LIMIT ${take ?? null}`;
}

async function quoteCounts(tx, scope, options) {
    const allocation = scope === adminScope ? Prisma.sql`
        COUNT(*) FILTER (WHERE qr.status = 'BUYER_ACCEPTED' AND qr.allocation_proposal IS NULL AND NOT EXISTS (
            SELECT 1 FROM order_assignments oa WHERE oa.quotation_request_id = qr.id
        ))::int AS "AWAITING_ALLOCATION",` : Prisma.empty;
    const [result] = await tx.$queryRaw`SELECT COUNT(*)::int AS "ALL",
        ${allocation}
        COUNT(*) FILTER (WHERE ${expired(options.today)})::int AS "EXPIRED",
        COUNT(*) FILTER (WHERE qr.status = 'DRAFT')::int AS "DRAFT",
        COUNT(*) FILTER (WHERE qr.status = 'PENDING_DISPATCH')::int AS "PENDING_DISPATCH",
        COUNT(*) FILTER (WHERE qr.status = 'SENT_TO_ARTISANS')::int AS "SENT_TO_ARTISANS",
        COUNT(*) FILTER (WHERE qr.status = 'ARTISANS_BIDDING')::int AS "ARTISANS_BIDDING",
        COUNT(*) FILTER (WHERE qr.status = 'BUYER_ACCEPTED')::int AS "BUYER_ACCEPTED",
        COUNT(*) FILTER (WHERE qr.status = 'IN_PRODUCTION')::int AS "IN_PRODUCTION",
        COUNT(*) FILTER (WHERE qr.status = 'DELIVERED')::int AS "DELIVERED",
        COUNT(*) FILTER (WHERE qr.status = 'CANCELLED')::int AS "CANCELLED"
        ${quotes(scope, options)}`;
    return result;
}

export const findMatchingBuyerQuoteIds = (tx, options) => quoteIds(tx, buyerScope(options), options);
export const countBuyerQuotesByStatus = (tx, options) => quoteCounts(tx, buyerScope(options), options);
export const findMatchingAdminQuoteIds = (tx, options) => quoteIds(tx, adminScope, options);
export const countAdminQuotesByStatus = (tx, options) => quoteCounts(tx, adminScope, options);
export const findMatchingArtisanQuoteIds = (tx, options) => quoteIds(tx, artisanScope(options), options);
export const countArtisanQuotesByStatus = (tx, options) => quoteCounts(tx, artisanScope(options), options);

export function findMatchingArtisanAssignmentIds(tx, options) {
    const { status, skip = 0, take } = options;
    const where = status && status !== "ALL" ? Prisma.sql`AND oa.status = ${status}::assignment_status` : Prisma.empty;
    return tx.$queryRaw`SELECT oa.id ${assignments(options)} ${where}
        ORDER BY oa.created_at DESC, oa.id DESC OFFSET ${skip} LIMIT ${take ?? null}`;
}

export async function countArtisanAssignmentsByStatus(tx, options) {
    const [result] = await tx.$queryRaw`SELECT COUNT(*)::int AS "ALL",
        COUNT(*) FILTER (WHERE oa.status = 'ASSIGNED')::int AS "ASSIGNED",
        COUNT(*) FILTER (WHERE oa.status = 'IN_PRODUCTION')::int AS "IN_PRODUCTION",
        COUNT(*) FILTER (WHERE oa.status = 'READY_FOR_DELIVERY')::int AS "READY_FOR_DELIVERY",
        COUNT(*) FILTER (WHERE oa.status = 'COMPLETED')::int AS "COMPLETED",
        COUNT(*) FILTER (WHERE oa.status = 'CANCELLED')::int AS "CANCELLED"
        ${assignments(options)}`;
    return result;
}
