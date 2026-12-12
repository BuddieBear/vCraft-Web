import { Prisma } from "@prisma/client";
import { demoWorkshopDomain } from "../../data/demo-workshop.js";

// Match JavaScript whitespace even with PostgreSQL's C locale.
const spaces = "[[:space:]\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+";

function foldVietnamese(value) {
    const accented = "Đđ\u0300\u0301\u0302\u0303\u0306\u0309\u031b\u0323";
    return Prisma.sql`regexp_replace(lower(translate(normalize(${value}, NFD), ${accented}, 'Dd')), ${spaces}, ' ', 'g')`;
}

export function findMatchingProductIds(tx, { skip, take, category, artisanId, q, sort, minPrice, maxPrice, inStock, storefront }) {
    const orderClause = sort === "asc" ? Prisma.sql`p.price ASC NULLS LAST,`
        : sort === "desc" ? Prisma.sql`p.price DESC NULLS LAST,`
            : sort === "newest" ? Prisma.sql`p.created_at DESC,` : Prisma.empty;
    // Apply public visibility and filters before pagination.
    return tx.$queryRaw`
        SELECT p.id
        FROM products p
        JOIN artisan_profiles a ON a.id = p.artisan_id
        JOIN users u ON u.id = a.user_id
        LEFT JOIN categories c ON c.id = p.category_id
        CROSS JOIN (SELECT ${foldVietnamese(Prisma.sql`${q}::text`)} AS needle) term
        WHERE p.is_published AND a.verification_status = 'APPROVED' AND NOT a.is_suspended AND u.is_active AND u.role = 'ARTISAN'
            ${category ? Prisma.sql`AND c.slug = ${category}` : Prisma.empty}
            ${artisanId ? Prisma.sql`AND p.artisan_id = ${artisanId}::uuid` : Prisma.empty}
            ${storefront ? Prisma.sql`AND right(lower(u.email), length(${demoWorkshopDomain}::text)) <> ${demoWorkshopDomain}` : Prisma.empty}
            ${minPrice !== undefined ? Prisma.sql`AND p.price IS NOT NULL AND p.price >= ${minPrice}::numeric` : Prisma.empty}
            ${maxPrice !== undefined ? Prisma.sql`AND p.price IS NOT NULL AND p.price <= ${maxPrice}::numeric` : Prisma.empty}
            ${inStock ? Prisma.sql`AND p.pricing_mode = 'FIXED' AND p.price IS NOT NULL AND p.stock_quantity > 0` : Prisma.empty}
            AND term.needle <> ''
            AND (
                strpos(${foldVietnamese(Prisma.sql`p.name`)}, term.needle) > 0
                OR strpos(${foldVietnamese(Prisma.sql`p.raw_material`)}, term.needle) > 0
                OR strpos(${foldVietnamese(Prisma.sql`c.name`)}, term.needle) > 0
                OR strpos(${foldVietnamese(Prisma.sql`a.workshop_name`)}, term.needle) > 0
            )
        ORDER BY ${orderClause} p.slug ASC
        OFFSET ${skip} LIMIT ${take}
    `;
}
