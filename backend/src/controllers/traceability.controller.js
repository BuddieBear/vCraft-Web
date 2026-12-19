import { getPublicProductionProduct } from "../services/traceability.service.js";
import { renderProductProductionPage } from "../presenters/traceability.presenter.js";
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
        return sendTracePage(response, renderProductProductionPage(product, reference, publicOrigin(request.socket.localPort)));
    };
}
