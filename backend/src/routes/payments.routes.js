import { Router } from "express";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate-request.js";
import { byId } from "./schemas.js";
import { readPayment, readPendingPayment, receiveMockPayment } from "../services/payment.service.js";

const router = Router();
router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
});
router.post("/mock/ipn", async (req, res) => {
    res.json({ data: await receiveMockPayment(req.body, req.get("x-mock-signature")) });
});
router.use(authenticate, authorize("BUYER"));
router.get("/order/:id", validate({ params: byId }), async (req, res) => {
    res.json({ data: await readPendingPayment(req.user.id, req.validatedParams.id) });
});
router.get("/:id", validate({ params: byId }), async (req, res) => {
    res.json({ data: await readPayment(req.user.id, req.validatedParams.id) });
});
export default router;
