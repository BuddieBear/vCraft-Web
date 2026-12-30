import { Router } from "express";
import { checkoutLimit } from "../middlewares/rate-limit.js";
import { z } from "zod";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate-request.js";
import { uuid, pageQuery, byId } from "./schemas.js";
import * as actions from "../controllers/retail.controller.js";
import { shippingAddressMin } from "../../../frontend/src/data/input-values.js";

const router = Router();
const fulfillmentStatus = z.enum(["CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"]);
const confirmedItem = z.object({ productId: uuid, saleUnit: z.enum(["METER", "PIECE", "SET", "BOX"]).optional(), quantity: z.number().int().positive().max(2147483647), unitPrice: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/) }).strict();
const salesQuery = pageQuery.extend({
    status: z.enum(["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"]).optional(),
    q: z.string().max(100).refine(value => value.trim().length > 0 && !value.includes("\0"), "Từ khóa tìm kiếm không hợp lệ.").optional(),
    sort: z.enum(["newest", "oldest", "total_desc", "total_asc"]).default("newest"),
});
const buyerOrdersQuery = pageQuery.extend({
    status: z.enum(["ALL", "PENDING", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"]).default("ALL"),
    q: z.string().trim().max(120).refine(value => !value.includes("\0"), "Từ khóa tìm kiếm không hợp lệ.").optional(),
    sort: z.enum(["newest", "oldest", "total_desc", "total_asc"]).default("newest"),
});
router.use(authenticate);
router.get("/admin/orders", authorize("ADMIN"), validate({ query: salesQuery }), actions.adminOrderList);
router.get("/sales", authorize("ARTISAN"), validate({ query: salesQuery }), actions.artisanSales);
router.patch("/orders/:id/workshops/:artisanId/status", authorize("ARTISAN", "ADMIN"), validate({
    params: byId.extend({ artisanId: uuid }),
    body: z.object({ status: fulfillmentStatus, paymentCollected: z.boolean().optional() }).strict(),
}), actions.setWorkshopOrderStatus);
router.patch("/orders/:id/status", authorize("BUYER", "ARTISAN", "ADMIN"), validate({ params: byId, body: z.object({ status: z.enum(["CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"]), paymentCollected: z.boolean().optional() }).strict() }), actions.setOrderStatus);
router.use(authorize("BUYER"));
router.get("/cart", actions.cart);
router.put("/cart/:id", validate({ params: z.object({ id: uuid }), body: z.object({ quantity: z.number().int().min(0).max(2147483647) }).strict() }), actions.putCartItem);
router.post("/checkout", checkoutLimit, validate({ body: z.object({ recipientName: z.string().trim().min(1).max(120), recipientPhone: z.string().trim().min(1).max(32), shippingAddress: z.string().trim().min(shippingAddressMin).max(2000), shippingNote: z.string().trim().max(2000).nullable().optional(), paymentMethod: z.enum(["COD", "BANK_TRANSFER", "VNPAY", "MOMO"]).optional(), confirmedItems: z.array(confirmedItem).min(1).optional(), partialSelection: z.boolean().optional() }).strict() }), actions.placeOrder);
router.get("/orders", validate({ query: buyerOrdersQuery }), actions.orders);
router.get("/orders/:id", validate({ params: byId }), actions.order);
export default router;
