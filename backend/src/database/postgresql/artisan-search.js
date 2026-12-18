import { Prisma } from "@prisma/client";

const ACCENTED = "Đđ\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323";

function foldVietnamese(value) {
    return Prisma.sql`lower(translate(normalize(${value}, NFD), ${ACCENTED}, 'Dd'))`;
}

function statusPredicate(status, alias = "a") {
    const profile = Prisma.raw(alias);
    switch (status) {
        case "ALL": return Prisma.empty;
        case "PENDING": return Prisma.sql`AND ${profile}.verification_status = 'PENDING'`;
        case "REJECTED": return Prisma.sql`AND ${profile}.verification_status = 'REJECTED'`;
        case "APPROVED": return Prisma.sql`AND ${profile}.verification_status = 'APPROVED' AND NOT ${profile}.is_suspended`;
        case "SUSPENDED": return Prisma.sql`AND ${profile}.verification_status = 'APPROVED' AND ${profile}.is_suspended`;
        case "IDENTITY_REVIEW": return Prisma.sql`AND ${profile}.verification_status = 'APPROVED' AND ${profile}.pending_identity IS NOT NULL`;
        default: throw new Error(`Unsupported admin artisan status: ${status}`);
    }
}

function searchJoin(q) {
    if (!q) return Prisma.empty;
    return Prisma.sql`CROSS JOIN (
        SELECT ${foldVietnamese(Prisma.sql`${q}::text`)} AS needle,
               ltrim(${foldVietnamese(Prisma.sql`${q}::text`)}, '@') AS username_needle
    ) term`;
}

function searchPredicate(q) {
    if (!q) return Prisma.empty;
    return Prisma.sql`
        AND term.needle <> ''
        AND (
            strpos(${foldVietnamese(Prisma.sql`a.workshop_name`)}, term.needle) > 0
            OR strpos(${foldVietnamese(Prisma.sql`u.full_name`)}, term.needle) > 0
            OR strpos(lower(coalesce(u.email, '')), term.needle) > 0
            OR (term.username_needle <> '' AND strpos(lower(coalesce(u.username, '')), term.username_needle) > 0)
            OR strpos(${foldVietnamese(Prisma.sql`coalesce(a.pending_identity->>'workshopName', '')`)}, term.needle) > 0
        )`;
}

export function findMatchingAdminArtisanIds(tx, { skip, take, status, q }) {
    return tx.$queryRaw`
        SELECT a.id
        FROM artisan_profiles a
        JOIN users u ON u.id = a.user_id
        ${searchJoin(q)}
        WHERE u.role = 'ARTISAN'
            ${statusPredicate(status)}
            ${q ? searchPredicate(q) : Prisma.empty}
        ORDER BY a.created_at ASC, a.id ASC
        OFFSET ${skip} LIMIT ${take}
    `;
}

export async function countAdminArtisansByStatus(tx, { q }) {
    const [result] = await tx.$queryRaw`
        SELECT
            COUNT(*)::int AS "ALL",
            COUNT(*) FILTER (WHERE a.verification_status = 'PENDING')::int AS "PENDING",
            COUNT(*) FILTER (WHERE a.verification_status = 'APPROVED' AND NOT a.is_suspended)::int AS "APPROVED",
            COUNT(*) FILTER (WHERE a.verification_status = 'REJECTED')::int AS "REJECTED",
            COUNT(*) FILTER (WHERE a.verification_status = 'APPROVED' AND a.is_suspended)::int AS "SUSPENDED",
            COUNT(*) FILTER (WHERE a.verification_status = 'APPROVED' AND a.pending_identity IS NOT NULL)::int AS "IDENTITY_REVIEW"
        FROM artisan_profiles a
        JOIN users u ON u.id = a.user_id
        ${searchJoin(q)}
        WHERE u.role = 'ARTISAN'
            ${q ? searchPredicate(q) : Prisma.empty}
    `;
    return {
        ALL: Number(result.ALL),
        PENDING: Number(result.PENDING),
        APPROVED: Number(result.APPROVED),
        REJECTED: Number(result.REJECTED),
        SUSPENDED: Number(result.SUSPENDED),
        IDENTITY_REVIEW: Number(result.IDENTITY_REVIEW),
    };
}
