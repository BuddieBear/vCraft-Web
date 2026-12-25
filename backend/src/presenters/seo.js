import { escapeHtml } from "../../../frontend/src/data/formatters.js";
import {
    newsArticlePath, privateBatchTraceRoot, productPagePath, quoteJournalRoot,
    referenceWorkshopPath, signInPath, sitePaths, verifiedWorkshopPath,
} from "../../../frontend/src/site-paths.js";

const store = sitePaths.catalog + "?mua=1";
const publicPages = new Map([
    [sitePaths.home, ["vCraft — Sổ tay làng lụa Nha Xá", "Triển lãm số vCraft về làng lụa Nha Xá, nghề dệt và sắc nhuộm tự nhiên bên sông Hồng."]],
    [sitePaths.about, ["Giới thiệu & Hỏi đáp", "Tìm hiểu làng lụa Nha Xá và giải đáp các câu hỏi về làng nghề."]],
    [sitePaths.artisans, ["Hồ sơ xưởng", "Khám phá các xưởng dệt và cơ sở tham khảo ở Nha Xá."]],
    [sitePaths.catalog, ["Danh mục lụa", "Xem mẫu lụa tham khảo từ các cơ sở dệt ở Nha Xá."]],
    [store, ["Sản phẩm đang bán", "Tìm sản phẩm lụa đang bán tại các xưởng Nha Xá."]],
    [sitePaths.map, ["Bản đồ làng nghề", "Tìm vị trí các cơ sở dệt lụa trên bản đồ Nha Xá."]],
    [sitePaths.news, ["Tin cộng đồng", "Đọc tin tức và thông báo từ làng lụa Nha Xá."]],
]);

const checkoutPath = sitePaths.checkout ?? "/thanh-toan";
const restricted = [
    sitePaths.dashboard, sitePaths.administration, sitePaths.workshop, sitePaths.notifications,
    sitePaths.myOrders, sitePaths.retailOrders, checkoutPath, sitePaths.bidding, sitePaths.wholesale, signInPath,
    sitePaths.journal, quoteJournalRoot + "/", privateBatchTraceRoot + "/", "/api/",
];

export function pageInfo(path, query) {
    if (path === sitePaths.myOrders) {
        return { title: "Đơn hàng của tôi", description: "Theo dõi trạng thái, chi tiết thanh toán và lịch sử đơn mua lẻ của bạn trên vCraft." };
    }
    if (path === checkoutPath) {
        return { title: "Thanh toán", description: "Xác nhận thông tin giao hàng và thanh toán đơn mua lẻ trên vCraft.", robots: "noindex, nofollow" };
    }
    if (path === sitePaths.catalog && !query.get("co-so") && (query.get("mua") === "1" || query.has("xuong"))) path = store;
    const info = publicPages.get(path);
    if (!info) return { title: "Khu vực tài khoản", description: "Đăng nhập để xem nội dung trên vCraft." };
    return { path, title: info[0], description: info[1] };
}

export function detailInfo(kind, item) {
    if (kind === "news") {
        return { path: newsArticlePath(item.slug), title: item.title, description: item.content?.trim() || "Tin cộng đồng Nha Xá · " + item.title };
    }
    if (kind === "workshop") {
        return { path: referenceWorkshopPath(item.slug), title: item.name, description: item.description?.trim() || "Hồ sơ cơ sở dệt lụa " + item.name };
    }
    if (kind === "verifiedWorkshop") {
        const parts = [item.artisanTitle?.trim(), item.address?.trim()].filter(Boolean);
        const description = parts.length
            ? `Hồ sơ xưởng ${item.workshopName} — ${parts.join(" · ")}`
            : `Hồ sơ xưởng dệt lụa đã xác minh ${item.workshopName}`;
        return {
            path: verifiedWorkshopPath(typeof item.id === "string" ? item.id.toLowerCase() : item.id),
            title: item.workshopName,
            description,
        };
    }
    const reference = kind === "reference";
    const fallback = reference ? "Mẫu lụa tham khảo tại " + item.workshopName : "Sản phẩm lụa Nha Xá";
    return {
        path: productPagePath(item.slug, reference), title: item.name,
        description: item.description?.trim() || item.culturalStory?.trim() || fallback + " · " + item.name,
    };
}

export function metadata(origin, { title, description, path, robots: robotsDirective }) {
    const text = Array.from(description.trim().replace(/\s+/gu, " "));
    const summary = text.length > 160 ? text.slice(0, 159).join("").trimEnd() + "…" : text.join("");
    const tags = [
        "<title>" + escapeHtml(title) + (path === sitePaths.home ? "" : " · vCraft") + "</title>",
        '<meta name="description" content="' + escapeHtml(summary) + '">',
    ];
    if (!path) tags.push('<meta name="robots" content="' + escapeHtml(robotsDirective || "noindex") + '">');
    else if (origin) tags.push('<link rel="canonical" href="' + escapeHtml(origin + path) + '">');
    return tags.join("\n  ");
}

export function robots(origin) {
    const lines = ["User-agent: *", "Allow: /", ...restricted.map(path => "Disallow: " + path)];
    if (origin) lines.push("Sitemap: " + origin + "/sitemap.xml");
    return lines.join("\n") + "\n";
}

export function sitemap(origin, { products, news, workshops, verifiedWorkshops = [] }) {
    const paths = new Set(publicPages.keys());
    for (const { slug } of products) if (validSlug(slug)) paths.add(productPagePath(slug));
    for (const { slug } of news) if (validSlug(slug)) paths.add(newsArticlePath(slug));
    for (const workshop of workshops) {
        if (validSlug(workshop.slug)) paths.add(referenceWorkshopPath(workshop.slug));
        for (const { slug } of workshop.products) if (validSlug(slug)) paths.add(productPagePath(slug, true));
    }
    for (const { id } of verifiedWorkshops) {
        if (validUuid(id)) paths.add(verifiedWorkshopPath(id.toLowerCase()));
    }
    const rows = [...paths].sort().map(path => "  <url><loc>" + escapeHtml(origin + path) + "</loc></url>");
    return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...rows, "</urlset>"].join("\n");
}

export function validSlug(slug) {
    return typeof slug === "string" && slug.length <= 280 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

export function validUuid(value) {
    return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
