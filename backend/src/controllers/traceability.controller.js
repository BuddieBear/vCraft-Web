import { getPublicProductionProduct, getProductLots, getPublicBatch } from "../services/traceability.service.js";
import { getCatalogProduct } from "../services/products.service.js";
import { renderProductProductionPage, renderBatchPage } from "../presenters/traceability.presenter.js";
import { publicOrigin, sendNotFound, traceSecurityHeaders } from "../config/site-pages.js";

function sendTracePage(response, html) {
    return response.set(traceSecurityHeaders).type("html").send(html);
}

const traceNotFound = response => sendNotFound(response, traceSecurityHeaders);

export function productionPage(reference) {
    return async (request, response) => {
        const { slug } = request.params;
        const product = slug.length <= 280 ? await getPublicProductionProduct(slug, reference) : null;
        if (!product) return traceNotFound(response);
        const [lots, storefrontProduct] = reference ? [[], null] : await Promise.all([
            getProductLots(product.id),
            getCatalogProduct(product.slug, { storefront: true }),
        ]);
        const latest = lots.find(lot => lot._count.logs);
        const timeline = latest && await getPublicBatch(latest.batchCode);
        return sendTracePage(response, renderProductProductionPage(product, reference, publicOrigin(request.socket.localPort), {
            hasProductDetail: reference || Boolean(storefrontProduct), lots, timeline,
        }));
    };
}

export async function batchPage(request, response) {
    const code = request.params.code;
    if (!/^[a-zA-Z0-9_-]{1,50}$/.test(code)) return traceNotFound(response);
    const batch = await getPublicBatch(code);
    if (!batch) return traceNotFound(response);
    response.set("Cache-Control", "no-store");
    return sendTracePage(response, renderBatchPage(batch, publicOrigin(request.socket.localPort)));
}
