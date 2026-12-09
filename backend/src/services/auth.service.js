import { compare, hash } from "bcryptjs";
import { randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { jwtSecret } from "../config/security.js";
import { ApiError } from "../middlewares/api-error.js";
import { passwordResetDelivery } from "./password-reset-mail.js";
import { recipientPhoneError, validRecipientPhone } from "../../../frontend/src/data/input-values.js";
import { createBuyer, createAuthSession, createPasswordResetToken, consumePasswordResetToken, findActiveCredentialsByIdentifier, findActiveSession, findPasswordHashById, findUserById, findValidPasswordResetToken, revokeAllAuthSessions, revokeAuthSession, updatePasswordAndRevokeSessions, updateUserProfile } from "../repositories/users.repository.js";
import { revokeSessionStreams } from "./notification-stream.js";

const dummyHash = "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6Ttx1g0skAUsV/2jU3BZid7jKkDmO";
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function validatePassword(password, field) {
    const length = typeof password === "string" ? Buffer.byteLength(password, "utf8") : 0;
    if (length < 12 || length > 72) {
        const message = "Mật khẩu phải từ 12 đến 72 byte UTF-8.";
        throw new ApiError(400, "INVALID_PASSWORD", message, field ? [{ name: field, message }] : undefined);
    }
}

export function normalizeUsername(username) {
    if (username === undefined || username === null || username === "") return null;
    if (typeof username !== "string") throw new ApiError(400, "INVALID_USERNAME", "Tên đăng nhập không hợp lệ.");
    const trimmed = username.trim().toLowerCase();
    if (!trimmed) return null;
    if (!usernamePattern.test(trimmed)) throw new ApiError(400, "INVALID_USERNAME", "Tên đăng nhập gồm 3–32 ký tự không dấu (chữ, số, ., _, -), bắt đầu bằng chữ cái hoặc chữ số.");
    return trimmed;
}

function issueToken(user) {
    const jti = randomUUID();
    const accessToken = jwt.sign({}, jwtSecret(), { algorithm: "HS256", subject: user.id, jwtid: jti, issuer: "vcraft", audience: "vcraft-api", expiresIn: "1h" });
    return { accessToken, tokenType: "Bearer", expiresIn: 3600, jti };
}

export async function registerBuyer({ email, username, password, fullName }) {
    validatePassword(password);
    return createBuyer({ email: email.toLowerCase(), username: normalizeUsername(username), fullName: fullName.trim(), passwordHash: await hash(password, 12) });
}

export async function login({ identifier, email, username, password }) {
    const lookup = (identifier ?? username ?? email ?? "").trim().toLowerCase();
    if (!lookup) throw new ApiError(400, "INVALID_CREDENTIALS", "Nhập email hoặc tên đăng nhập.");
    const user = await findActiveCredentialsByIdentifier(lookup);
    const valid = await compare(password, user?.passwordHash ?? dummyHash);
    if (!user || !valid) throw new ApiError(401, "INVALID_CREDENTIALS", "Email, tên đăng nhập hoặc mật khẩu không đúng.");
    const issued = issueToken(user);
    const session = await createAuthSession({ userId: user.id, expectedHash: user.passwordHash, jti: issued.jti, expiresAt: new Date(Date.now() + 3600_000) });
    if (!session) throw new ApiError(401, "INVALID_CREDENTIALS", "Email, tên đăng nhập hoặc mật khẩu không đúng.");
    const { jti, ...response } = issued;
    return response;
}

export async function authenticateSession(userId, jti) {
    if (!await findActiveSession(userId, jti)) throw new ApiError(401, "UNAUTHENTICATED", "Phiên đăng nhập đã bị thu hồi hoặc hết hạn.");
}

export async function logout(userId, jti) {
    await revokeAuthSession(userId, jti);
    revokeSessionStreams(userId, jti);
    return { success: true };
}

export async function changePassword(userId, currentPassword, newPassword) {
    validatePassword(newPassword, "newPassword");
    const record = await findPasswordHashById(userId);
    if (!record || !await compare(currentPassword, record.passwordHash)) {
        const message = "Mật khẩu hiện tại không đúng.";
        throw new ApiError(401, "INVALID_PASSWORD", message, [{ name: "currentPassword", message }]);
    }
    if (currentPassword === newPassword) {
        const message = "Mật khẩu mới phải khác mật khẩu hiện tại.";
        throw new ApiError(400, "PASSWORD_UNCHANGED", message, [{ name: "newPassword", message }]);
    }
    if (!await updatePasswordAndRevokeSessions(userId, record.passwordHash, await hash(newPassword, 12))) {
        throw new ApiError(409, "PASSWORD_CHANGED", "Mật khẩu đã thay đổi. Hãy đăng nhập lại.");
    }
    revokeSessionStreams(userId);
    return { success: true };
}

export async function requestPasswordReset(identifier) {
    let deliver;
    try { deliver = passwordResetDelivery(); }
    catch (error) {
        if (error.code !== "RESET_MAIL_UNAVAILABLE") throw error;
        console.error("Password recovery email is not configured.", { code: error.code });
        return { accepted: true };
    }
    const user = await findActiveCredentialsByIdentifier(identifier);
    if (!user) return { accepted: true };
    const token = randomBytes(32).toString("base64url");
    if (!await createPasswordResetToken(user.id, user.passwordHash, token, new Date(Date.now() + 15 * 60_000))) return { accepted: true };
    if (deliver) {
        // Mail delivery may be slow and happens only for an existing account.
        void deliver(user.email, token).catch(error => {
            console.error("Password recovery email delivery failed.", { code: error.code });
        });
        return { accepted: true };
    }
    if (process.env.NODE_ENV === "test") {
        return { accepted: true, resetToken: token };
    }
    if (process.env.NODE_ENV === "development") {
        console.info(`Password reset link for ${user.email}: /dang-nhap#reset=${token}`);
    }
    return { accepted: true };
}

export async function resetPassword(token, newPassword) {
    validatePassword(newPassword, "newPassword");
    const invalidToken = () => new ApiError(400, "INVALID_RESET_TOKEN", "Mã đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được sử dụng.");
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) throw invalidToken();
    const record = await findValidPasswordResetToken(token);
    if (!record || !await consumePasswordResetToken(record.id, record.userId, await hash(newPassword, 12))) throw invalidToken();
    revokeSessionStreams(record.userId);
    return { success: true };
}

export async function getProfile(userId) {
    const profile = await findUserById(userId);
    if (!profile) throw new ApiError(401, "UNAUTHENTICATED", "Tài khoản không hoạt động.");
    return profile;
}

export async function updateProfile(userId, data) {
    const allowed = {};
    if (data.fullName !== undefined) allowed.fullName = data.fullName.trim();
    if (data.username !== undefined) allowed.username = normalizeUsername(data.username);
    if (data.phone !== undefined) {
        if (data.phone !== null && typeof data.phone !== "string") throw new ApiError(400, "INVALID_PHONE", recipientPhoneError);
        const phone = data.phone?.trim() || null;
        if (phone && !validRecipientPhone(phone)) throw new ApiError(400, "INVALID_PHONE", recipientPhoneError);
        allowed.phone = phone;
    }
    if (data.avatarUrl !== undefined) allowed.avatarUrl = data.avatarUrl?.trim() || null;
    if (allowed.fullName !== undefined && !allowed.fullName) throw new ApiError(400, "INVALID_PROFILE", "Họ tên không được để trống.");
    if (!Object.keys(allowed).length) throw new ApiError(400, "INVALID_PROFILE", "Không có thông tin hồ sơ để cập nhật.");
    return updateUserProfile(userId, allowed);
}

export async function revokeAllSessions(userId) {
    await revokeAllAuthSessions(userId);
    revokeSessionStreams(userId);
    return { success: true };
}
