import { Prisma } from "@prisma/client";

const accents = "Đđ\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323";
const fold = value => Prisma.sql`lower(translate(normalize(${value}, NFD), ${accents}, 'Dd'))`;
const digits = value => Prisma.sql`regexp_replace(${value}, '[^0-9]', '', 'g')`;
const phone = value => Prisma.sql`CASE
    WHEN ltrim(${value}) ~ '^\\+84[[:space:].()-]*[0-9]' THEN regexp_replace(${digits(value)}, '^84', '0')
    ELSE regexp_replace(${digits(value)}, '^84(?=[0-9]{8,}$)', '0')
END`;

const adminWorkshop = Prisma.sql`EXISTS (
    SELECT 1 FROM retail_fulfillments f
    JOIN artisan_profiles a ON a.id = f.artisan_id
    WHERE f.order_id = o.id AND strpos(${fold(Prisma.sql`a.workshop_name`)}, term.needle) > 0
)`;
const ownWorkshop = Prisma.sql`strpos(${fold(Prisma.sql`a.workshop_name`)}, term.needle) > 0`;

function search(q, workshop) {
    if (!q) return { term: Prisma.empty, predicate: Prisma.empty };
    const value = Prisma.sql`${q}::text`;
    return {
        term: Prisma.sql`CROSS JOIN (
            SELECT ${fold(value)} AS needle,
                   CASE WHEN ${value} ~ '^[0-9+().[:space:]-]+$' THEN ${phone(value)} ELSE '' END AS phone_needle
        ) term`,
        predicate: Prisma.sql`AND term.needle <> '' AND (
            strpos(lower(o.order_code), term.needle) > 0
            OR strpos(${fold(Prisma.sql`o.recipient_name`)}, term.needle) > 0
            OR strpos(o.recipient_phone, term.needle) > 0
            OR (term.phone_needle <> '' AND strpos(${phone(Prisma.sql`o.recipient_phone`)}, term.phone_needle) > 0)
            OR ${workshop}
        )`,
    };
}

function orders(userId, q) {
    const { term, predicate } = search(q, userId ? ownWorkshop : adminWorkshop);
    const ownership = userId ? Prisma.sql`
        JOIN retail_fulfillments f ON f.order_id = o.id
        JOIN artisan_profiles a ON a.id = f.artisan_id
        JOIN users u ON u.id = a.user_id` : Prisma.empty;
    const scope = userId ? Prisma.sql`a.user_id = ${userId}::uuid
        AND a.verification_status = 'APPROVED' AND u.is_active AND u.role = 'ARTISAN'` : Prisma.sql`TRUE`;
    return Prisma.sql`FROM retail_orders o ${ownership} ${term} WHERE ${scope} ${predicate}`;
}

const partTotal = Prisma.sql`CASE WHEN f.status = 'CANCELLED' THEN 0 ELSE COALESCE((
    SELECT sum(i.subtotal) FROM retail_order_items i WHERE i.order_id = o.id AND i.artisan_id = f.artisan_id
), 0) END`;

function orderBy(sort, total) {
    const newest = Prisma.sql`o.created_at DESC, o.id DESC`;
    if (sort === "oldest") return Prisma.sql`o.created_at ASC, o.id ASC`;
    if (sort === "total_desc") return Prisma.sql`${total} DESC, ${newest}`;
    if (sort === "total_asc") return Prisma.sql`${total} ASC, ${newest}`;
    return newest;
}

function findIds(tx, { userId, skip = 0, take, status, q, sort }) {
    const state = userId ? Prisma.sql`f.status` : Prisma.sql`o.status`;
    const total = userId ? partTotal : Prisma.sql`o.total_amount`;
    const filter = status ? Prisma.sql`AND ${state} = ${status}::retail_order_status` : Prisma.empty;
    return tx.$queryRaw`SELECT o.id ${orders(userId, q)} ${filter}
        ORDER BY ${orderBy(sort, total)} OFFSET ${skip} LIMIT ${take ?? null}`;
}

async function countsByStatus(tx, userId, q) {
    const state = userId ? Prisma.sql`f.status` : Prisma.sql`o.status`;
    const [counts] = await tx.$queryRaw`SELECT COUNT(*)::int AS "ALL",
        COUNT(*) FILTER (WHERE ${state} = 'PENDING')::int AS "PENDING",
        COUNT(*) FILTER (WHERE ${state} = 'CONFIRMED')::int AS "CONFIRMED",
        COUNT(*) FILTER (WHERE ${state} = 'SHIPPING')::int AS "SHIPPING",
        COUNT(*) FILTER (WHERE ${state} = 'DELIVERED')::int AS "DELIVERED",
        COUNT(*) FILTER (WHERE ${state} = 'CANCELLED')::int AS "CANCELLED"
        ${orders(userId, q)}`;
    return counts;
}

export const findMatchingAdminOrderIds = (tx, options) => findIds(tx, options);
export const findMatchingArtisanOrderIds = (tx, options) => findIds(tx, options);
export const countAdminOrdersByStatus = (tx, { q }) => countsByStatus(tx, null, q);
export const countArtisanOrdersByStatus = (tx, { userId, q }) => countsByStatus(tx, userId, q);
