import { toCatalogJson, toProductDetailJson } from "../presenters/product.presenter.js";
import { getCatalogProduct, listCatalogProducts } from "../services/products.service.js";

function parsePositiveInteger(value, fallback, maximum) {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;

    const number = Number(value);
    return number <= maximum ? number : null;
}

export function parseNonNegativePrice(value) {
    if (value === undefined) return undefined;
    if (typeof value !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(value)) return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= 9_999_999_999.99 ? value : null;
}

export async function listProducts(request, response) {
    const { category, artisanId, q, sort, storefront, minPrice: rawMinPrice, maxPrice: rawMaxPrice, inStock } = request.query;
    const page = parsePositiveInteger(request.query.page, 1, 10_000);
    const limit = parsePositiveInteger(request.query.limit, 24, 100);
    const minPrice = parseNonNegativePrice(rawMinPrice);
    const maxPrice = parseNonNegativePrice(rawMaxPrice);
    const validCategory = category === undefined
        || (typeof category === "string" && category.trim().length > 0 && category.length <= 120);
    const validArtisan = artisanId === undefined || (typeof artisanId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(artisanId));

    const validSearch = q === undefined || (typeof q === "string" && q.trim().length > 0 && q.length <= 100);
    const validInStock = inStock === undefined || inStock === "true";
    const validPrices = minPrice !== null && maxPrice !== null;
    if (!page || !limit || !validCategory || !validArtisan || !validSearch || !validPrices || !validInStock
        || (storefront !== undefined && storefront !== "true")
        || (sort !== undefined && !["asc", "desc", "newest"].includes(sort))) {
        return response.status(400).json({
            error: { code: "INVALID_QUERY", message: "Tham số bộ lọc sản phẩm không hợp lệ." },
        });
    }
    if (minPrice !== undefined && maxPrice !== undefined && Number(minPrice) > Number(maxPrice)) {
        return response.status(400).json({
            error: { code: "INVALID_QUERY", message: "Giá tối thiểu không được lớn hơn giá tối đa." },
        });
    }

    const catalog = await listCatalogProducts({
        page,
        limit,
        category: category?.trim(),
        artisanId,
        q: q?.trim(),
        sort,
        minPrice,
        maxPrice,
        inStock: inStock === "true",
        storefront: storefront === "true",
    });
    return response.json(toCatalogJson(catalog));
}

export async function getProduct(request, response) {
    const { storefront } = request.query;
    if (storefront !== undefined && storefront !== "true") {
        return response.status(400).json({
            error: { code: "INVALID_QUERY", message: "Tham số danh mục không hợp lệ." },
        });
    }
    const product = await getCatalogProduct(request.params.slug, { storefront: storefront === "true" });
    if (!product) {
        return response.status(404).json({
            error: { code: "PRODUCT_NOT_FOUND", message: "Không tìm thấy sản phẩm." },
        });
    }

    return response.json(toProductDetailJson(product));
}
