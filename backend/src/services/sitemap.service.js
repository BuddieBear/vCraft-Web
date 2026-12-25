import { workshopReferences } from "../data/workshop-references.js";
import { listStorefrontSlugs } from "../repositories/products.repository.js";
import { listPublishedSlugs } from "../repositories/news.repository.js";
import { listStorefrontWorkshopEntries } from "./artisans.service.js";

export async function getSitemapEntries() {
    const [products, news, verifiedWorkshops] = await Promise.all([
        listStorefrontSlugs(), listPublishedSlugs(), listStorefrontWorkshopEntries(),
    ]);
    return { products, news, workshops: workshopReferences, verifiedWorkshops };
}
