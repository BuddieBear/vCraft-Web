import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate-request.js";
import { byId } from "./schemas.js";
import {
    buildVnpayPaymentSession,
    getPaymentCapabilities,
    handleVnpayReturn,
    readPayment,
    readPendingPayment,
    receiveMockPayment,
    receiveVnpayIpn,
    reconcileBankTransfer,
} from "../services/payment.service.js";

const bankTransferReconcileSchema = z.strictObject({
    receivedAmount: z.union([
        z.string().trim().regex(/^[1-9][0-9]{0,11}$/),
        z.number().int().positive().max(999_999_999_999).transform(String),
    ]),
    bankRef: z.string().trim().min(1).max(100).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
});

const router = Router();
router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
});

router.get("/capabilities", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ data: getPaymentCapabilities() });
});

router.get("/vnpay/return", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.json({ data: await handleVnpayReturn(req.query, req.originalUrl) });
});

router.get("/vnpay/ipn", async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.status(200).json(await receiveVnpayIpn(req.query, req.originalUrl));
});

router.post("/mock/ipn", async (req, res) => {
    res.json({ data: await receiveMockPayment(req.body, req.get("x-mock-signature")) });
});

router.post("/vnpay/url/:id", authenticate, authorize("BUYER"), validate({ params: byId }), async (req, res) => {
    res.json({
        data: await buildVnpayPaymentSession({
            orderId: req.validatedParams.id,
            userId: req.user.id,
            clientIp: req.ip,
        }),
    });
});

router.post(
    "/bank-transfer/:id/reconcile",
    authenticate,
    authorize("ADMIN"),
    validate({ params: byId, body: bankTransferReconcileSchema }),
    async (req, res) => {
        res.set("Cache-Control", "private, no-store");
        res.json({
            data: await reconcileBankTransfer({
                orderId: req.validatedParams.id,
                actorId: req.user.id,
                receivedAmount: req.validatedBody.receivedAmount,
                bankRef: req.validatedBody.bankRef ?? undefined,
                note: req.validatedBody.note ?? undefined,
            }),
        });
    },
);

router.get("/order/:id", authenticate, authorize("BUYER"), validate({ params: byId }), async (req, res) => {
    res.json({ data: await readPendingPayment(req.user.id, req.validatedParams.id) });
});

router.get("/:id", authenticate, authorize("BUYER"), validate({ params: byId }), async (req, res) => {
    res.json({ data: await readPayment(req.user.id, req.validatedParams.id) });
});

export default router;
