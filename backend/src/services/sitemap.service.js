import { workshopReferences } from "../data/workshop-references.js";
import { listStorefrontSlugs } from "../repositories/products.repository.js";
import { listPublishedSlugs } from "../repositories/news.repository.js";

export async function getSitemapEntries() {
    const [products, news] = await Promise.all([listStorefrontSlugs(), listPublishedSlugs()]);
    return { products, news, workshops: workshopReferences };
}
