import { setCartItem, listCart, checkout, listOrdersWithCounts, getOrder, listSalesWithCounts, listAdminSalesWithCounts, changeOrderStatus, changeWorkshopOrderStatus } from "../services/retail.service.js";
import { ApiError } from "../middlewares/api-error.js";

export async function adminOrderList(req, res) {
    const query = req.validatedQuery;
    res.set("Cache-Control", "private, no-store").json(await listAdminSalesWithCounts({ ...query, q: query.q?.trim() }));
}

export async function artisanSales(req, res) {
    const query = req.validatedQuery;
    res.set("Cache-Control", "private, no-store").json(await listSalesWithCounts(req.user.id, { ...query, q: query.q?.trim() }));
}

export async function setOrderStatus(req, res) {
    res.set("Cache-Control", "private, no-store").json({ data: await changeOrderStatus(req.user, req.validatedParams.id, req.validatedBody.status, req.validatedBody.paymentCollected) });
}

export async function setWorkshopOrderStatus(req, res) {
    const { id, artisanId } = req.validatedParams;
    const { status, paymentCollected } = req.validatedBody;
    res.set("Cache-Control", "private, no-store").json({ data: await changeWorkshopOrderStatus(req.user, id, artisanId, status, paymentCollected) });
}

export async function cart(req, res) {
    res.set("Cache-Control", "private, no-store").json({ data: await listCart(req.user.id) });
}

export async function putCartItem(req, res) {
    res.set("Cache-Control", "private, no-store").json({ data: await setCartItem({ userId: req.user.id, productId: req.validatedParams.id, quantity: req.validatedBody.quantity }) });
}

function extractClientIp(req) {
    const raw = req.ip || req.socket?.remoteAddress || "127.0.0.1";
    const cleaned = typeof raw === "string" ? raw.trim().replace(/^::ffff:/i, "") : "";
    if (!cleaned || cleaned === "::1") return "127.0.0.1";
    return cleaned;
}

export async function placeOrder(req, res) {
    res.set("Cache-Control", "private, no-store").status(201).json({
        data: await checkout({
            ...req.validatedBody,
            userId: req.user.id,
            requireConfirmation: true,
            clientIp: extractClientIp(req),
        }),
    });
}

export async function orders(req, res) {
    const query = req.validatedQuery;
    const q = query.q?.trim() || undefined;
    res.set("Cache-Control", "private, no-store").json(await listOrdersWithCounts(req.user.id, { ...query, q }));
}

export async function order(req, res) {
    res.set("Cache-Control", "private, no-store");
    const order = await getOrder(req.user.id, req.validatedParams.id);
    if (!order) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy đơn hàng.");
    res.json({ data: order });
}
