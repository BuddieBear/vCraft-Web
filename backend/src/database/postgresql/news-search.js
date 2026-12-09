import { Prisma } from "@prisma/client";

const accented = "Đđ\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323";

function foldVietnamese(value) {
    return Prisma.sql`lower(translate(normalize(${value}, NFD), ${accented}, 'Dd'))`;
}

function searchNews(tx, { skip, take, category, q }, visibility, order) {
    return tx.$queryRaw`
        SELECT cn.id
        FROM community_news cn
        CROSS JOIN (SELECT ${foldVietnamese(Prisma.sql`${q}::text`)} AS needle) term
        WHERE term.needle <> ''
          AND strpos(${foldVietnamese(Prisma.sql`cn.title`)}, term.needle) > 0
          ${category ? Prisma.sql`AND cn.category = ${category}::news_category` : Prisma.empty}
          ${visibility}
        ORDER BY cn.is_pinned DESC, ${order} DESC, cn.id DESC
        OFFSET ${skip} LIMIT ${take}
    `;
}

function publishedBefore(now) {
    return Prisma.sql`AND cn.published_at IS NOT NULL AND cn.published_at <= ${now}`;
}

export function findMatchingPublicNewsIds(tx, { now, ...filters }) {
    return searchNews(tx, filters, publishedBefore(now), Prisma.sql`cn.published_at`);
}

export function findMatchingAdminNewsIds(tx, { status, now, ...filters }) {
    const visibility = {
        PUBLISHED: publishedBefore(now),
        DRAFT: Prisma.sql`AND cn.published_at IS NULL`,
        SCHEDULED: Prisma.sql`AND cn.published_at IS NOT NULL AND cn.published_at > ${now}`,
    };
    return searchNews(tx, filters, visibility[status] ?? Prisma.empty, Prisma.sql`cn.created_at`);
}
