import { Router } from "express";
import { z } from "zod";
import { registerBuyer, login, logout, changePassword, requestPasswordReset, resetPassword, getProfile, updateProfile, revokeAllSessions, listMySessions, revokeMyOtherSession } from "../services/auth.service.js";
import { authenticate } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate-request.js";
import { authLimit, passwordLimit } from "../middlewares/rate-limit.js";
import { byId, mediaUrl, newPassword } from "./schemas.js";
import { normalizeVietnamesePhone, validRecipientPhone } from "../../../frontend/src/data/input-values.js";
import { PASSWORD_MAX_BYTES, passwordMaxError, utf8ByteLength } from "../../../frontend/src/data/password-policy.js";
const router = Router();
const email = z.string().trim().email().max(255);
const username = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/);
const optionalUsername = z.string().trim().pipe(z.union([username, z.literal("")])).nullable().optional();
const optionalPhone = z.string().trim().max(32).refine((v) => !v || (validRecipientPhone(v) && normalizeVietnamesePhone(v).length <= 20)).nullable().optional();
const optionalAvatarUrl = z.string().trim().pipe(z.union([mediaUrl, z.literal("")])).nullable().optional();
const identifier = z.string().trim().min(1).max(255);
const enteredPassword = z.string().min(1).refine(value => utf8ByteLength(value) <= PASSWORD_MAX_BYTES, passwordMaxError);
const loginBody = z.object({
    email: identifier.optional(),
    username: identifier.optional(),
    identifier: identifier.optional(),
    password: enteredPassword,
}).strict().refine((v) => Boolean(v.identifier || v.username || v.email), { path: ["identifier"], message: "Nhập email hoặc tên đăng nhập." });
const resetRequestBody = z.object({
    email: identifier.optional(),
    username: identifier.optional(),
    identifier: identifier.optional(),
}).strict().refine((v) => Boolean(v.identifier || v.username || v.email), { path: ["identifier"], message: "Nhập email hoặc tên đăng nhập." });
function privateResponse(_req, res, next) {
    res.set("Cache-Control", "private, no-store");
    next();
}
router.post("/register", privateResponse, authLimit, validate({ body: z.object({ email, username: optionalUsername, password: newPassword, fullName: z.string().trim().min(1).max(120) }).strict() }), async (req, res) => res.status(201).json({ data: await registerBuyer(req.validatedBody) }));
router.post("/login", authLimit, validate({ body: loginBody }), async (req, res) => res.set("Cache-Control", "no-store").json({ data: await login(req.validatedBody) }));
router.post("/logout", authenticate, privateResponse, async (req, res) => res.json({ data: await logout(req.user.id, req.user.jti) }));
router.post("/logout-all", authenticate, privateResponse, async (req, res) => res.json({ data: await revokeAllSessions(req.user.id) }));
router.get("/sessions", authenticate, privateResponse, async (req, res) => res.json({ data: await listMySessions(req.user.id, req.user.jti) }));
router.delete("/sessions/:id", authenticate, privateResponse, validate({ params: byId }), async (req, res) => {
    await revokeMyOtherSession(req.user.id, req.validatedParams.id, req.user.jti);
    res.status(204).end();
});
router.get("/me", authenticate, privateResponse, async (req, res) => res.json({ data: await getProfile(req.user.id) }));
router.patch("/me", authenticate, privateResponse, validate({ body: z.object({ fullName: z.string().trim().min(1).max(120).optional(), username: optionalUsername, phone: optionalPhone, avatarUrl: optionalAvatarUrl }).strict() }), async (req, res) => res.json({ data: await updateProfile(req.user.id, req.validatedBody) }));
router.post("/password/change", authenticate, privateResponse, passwordLimit, validate({ body: z.object({ currentPassword: enteredPassword, newPassword: z.string() }).strict() }), async (req, res) => res.json({ data: await changePassword(req.user.id, req.validatedBody.currentPassword, req.validatedBody.newPassword) }));
router.post("/password/reset/request", authLimit, validate({ body: resetRequestBody }), async (req, res) => res.set("Cache-Control", "no-store").json({ data: await requestPasswordReset(req.validatedBody.identifier ?? req.validatedBody.username ?? req.validatedBody.email) }));
router.post("/password/reset/confirm", privateResponse, authLimit, validate({ body: z.object({ token: z.string(), newPassword: z.string() }).strict() }), async (req, res) => res.json({ data: await resetPassword(req.validatedBody.token, req.validatedBody.newPassword) }));
export default router;
