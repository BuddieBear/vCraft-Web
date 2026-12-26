import { Router } from "express";
import { authenticate } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate-request.js";
import { byId, listPage, pageQuery } from "./schemas.js";
import { getUnreadNotificationCount, listNotifications, openNotificationStream, readAllNotifications, readNotification } from "../services/notifications.service.js";
const router = Router();
router.use(authenticate);
router.use((_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
});
router.get("/unread-count", async (req, res) => res.json({ data: { unreadCount: await getUnreadNotificationCount(req.user.id) } }));
router.patch("/read-all", async (req, res) => res.json({ data: await readAllNotifications(req.user.id) }));
router.get("/stream", async (req, res) => openNotificationStream({ userId: req.user.id, jti: req.user.jti, request: req, response: res }));
router.get("/", validate({ query: pageQuery }), async (req, res) =>
    res.json(await listPage(req.validatedQuery, options => listNotifications(req.user.id, options))));
router.patch("/:id/read", validate({ params: byId }), async (req, res) => res.json({ data: await readNotification(req.user.id, req.validatedParams.id) }));
export default router;
