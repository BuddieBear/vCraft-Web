import { prisma } from "../database/prisma.js";
import { db } from "../database/adapter.js";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { ApiError } from "../middlewares/api-error.js";
import { checkVillageArea, OUTSIDE_AREA_WARNING } from "../data/village-area.js";
import { sitePaths } from "../../../frontend/src/site-paths.js";
import { notificationSelect } from "./notifications.repository.js";
import { publishNotificationsCreated } from "../realtime/notification-stream.js";

export function createBuyer({ email, username = null, fullName, passwordHash }) {
    return prisma.user.create({ data: { email, username, fullName, passwordHash, role: "BUYER" }, select: { id: true, email: true, username: true, fullName: true, role: true } });
}
export function createArtisanAccount(userId, account, profile) {
    return prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { ...account, username: account.username ?? null, role: "ARTISAN", artisanProfile: { create: profile } }, select: { id: true, email: true, username: true, fullName: true, role: true, artisanProfile: true } });
        await tx.auditLog.create({ data: { userId, action: "ARTISAN_CREATED", targetTable: "users", targetRecordId: user.id } });
        return user;
    });
}
const adminArtisanSelect = {
    id: true,
    userId: true,
    workshopName: true,
    address: true,
    createdAt: true,
    rejectionReason: true,
    reviewVersion: true,
    verificationStatus: true,
    isSuspended: true,
    pendingIdentity: true,
    user: { select: { email: true, username: true, fullName: true, isActive: true } },
};

function adminArtisanWhere(status) {
    const identity = status === "IDENTITY_REVIEW";
    const approved = identity || status === "APPROVED" || status === "SUSPENDED";
    return {
        user: { role: "ARTISAN" },
        ...(status !== "ALL" && {
            verificationStatus: approved ? "APPROVED" : status,
            ...(identity ? { pendingIdentity: { not: Prisma.DbNull } } : approved ? { isSuspended: status === "SUSPENDED" } : {}),
        }),
    };
}

export function listAdminArtisans({ skip, take, status = "PENDING", q }) {
    if (q) return listAdminArtisansWithCounts({ skip, take, status, q }).then(({ rows }) => rows);
    return prisma.artisanProfile.findMany({
        where: adminArtisanWhere(status),
        select: adminArtisanSelect,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip, take,
    });
}

export async function listAdminArtisansWithCounts({ skip, take, status = "PENDING", q }) {
    return prisma.$transaction(async (tx) => {
        const counts = await db.artisanSearch.countAdminArtisansByStatus(tx, { q });
        let rows;
        if (q) {
            const matches = await db.artisanSearch.findMatchingAdminArtisanIds(tx, { skip, take, status, q });
            const byId = new Map((matches.length ? await tx.artisanProfile.findMany({
                where: { id: { in: matches.map(({ id }) => id) } },
                select: adminArtisanSelect,
            }) : []).map((row) => [row.id, row]));
            rows = matches.map(({ id }) => byId.get(id)).filter(Boolean);
        } else {
            rows = await tx.artisanProfile.findMany({
                where: adminArtisanWhere(status),
                select: adminArtisanSelect,
                orderBy: [{ createdAt: "asc" }, { id: "asc" }], skip, take,
            });
        }
        return { rows, counts };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
export async function decideArtisan(adminId, id, { status, expectedVersion, reason, basis, exceptionReason }) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        const workshop = await tx.artisanProfile.findFirst({ where: { id, user: { isActive: true, role: "ARTISAN" } } });
        const identity = workshop?.verificationStatus === "APPROVED" && workshop.pendingIdentity;
        if (!identity && workshop?.verificationStatus !== "PENDING") return { count: 0 };
        const accepted = status === "APPROVED";
        const data = {
            reviewVersion: { increment: 1 }, rejectionReason: accepted ? null : reason,
            ...(identity ? { pendingIdentity: Prisma.DbNull, ...(accepted && workshop.pendingIdentity) } : { verificationStatus: status }),
            ...(accepted ? { verifiedAt: new Date() } : identity ? {} : { verifiedAt: null }),
        };
        const result = await tx.artisanProfile.updateMany({ where: { id, reviewVersion: expectedVersion, verificationStatus: workshop.verificationStatus, user: { isActive: true, role: "ARTISAN" } }, data });
        if (!result.count) throw new ApiError(409, "STALE_WORKSHOP_REVIEW", "Hồ sơ vừa thay đổi. Mở lại minh chứng trước khi xét duyệt.");
        // Checked on the coordinates this approval would publish, after the version guard so a stale review still gets 409.
        const area = accepted ? checkVillageArea(identity ? { ...workshop, ...workshop.pendingIdentity } : workshop) : null;
        if (area?.outsideArea && !exceptionReason) {
            const message = `${OUTSIDE_AREA_WARNING}. Ghi lý do ngoại lệ trước khi duyệt.`;
            throw new ApiError(400, "OUTSIDE_AREA_EXCEPTION_REQUIRED", message, [{ name: "exceptionReason", message }]);
        }
        await tx.auditLog.create({ data: {
            userId: adminId, action: `ARTISAN_${identity ? "IDENTITY_" : ""}${status}`, targetTable: "artisan_profiles", targetRecordId: id,
            metadata: { expectedVersion, ...(reason && { reason }), ...(area && { basis, ...area, ...(area.outsideArea && { exceptionReason }) }), ...(identity && { proposedIdentity: workshop.pendingIdentity }) },
        } });
        createdNotifications.push(await tx.notification.create({
            data: {
                userId: workshop.userId,
                title: accepted
                    ? (identity ? "Thay đổi định danh xưởng đã được duyệt" : "Hồ sơ xưởng đã được duyệt")
                    : (identity ? "Thay đổi định danh xưởng bị từ chối" : "Hồ sơ xưởng cần bổ sung"),
                message: accepted ? workshop.workshopName : `${workshop.workshopName} · ${reason}`,
                type: "SYSTEM",
                linkUrl: sitePaths.workshop,
            },
            select: notificationSelect,
        }));
        return result;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

export async function setArtisanSuspension(adminId, id, isSuspended, expectedVersion, reason) {
    let createdNotifications = [];
    const cleanReason = typeof reason === "string" && reason.trim() ? reason.trim() : undefined;
    const result = await prisma.$transaction(async (tx) => {
        createdNotifications = [];
        const updated = await tx.artisanProfile.updateMany({
            where: {
                id,
                verificationStatus: "APPROVED",
                isSuspended: !isSuspended,
                ...(expectedVersion !== undefined ? { reviewVersion: expectedVersion } : {}),
                user: { isActive: true, role: "ARTISAN" },
            },
            data: { isSuspended, reviewVersion: { increment: 1 } },
        });
        if (updated.count) {
            const workshop = await tx.artisanProfile.findUnique({
                where: { id },
                select: { userId: true, workshopName: true },
            });
            await tx.auditLog.create({
                data: {
                    userId: adminId,
                    action: isSuspended ? "ARTISAN_SUSPENDED" : "ARTISAN_REOPENED",
                    targetTable: "artisan_profiles",
                    targetRecordId: id,
                    metadata: { isSuspended, ...(cleanReason ? { reason: cleanReason } : {}) },
                },
            });
            if (workshop) {
                const title = isSuspended
                    ? "Xưởng đã bị Ban quản lý tạm đình chỉ"
                    : "Xưởng đã được mở lại hoạt động";
                const baseMessage = isSuspended
                    ? `Xưởng ${workshop.workshopName} đã bị Ban quản lý tạm đình chỉ.`
                    : `Xưởng ${workshop.workshopName} đã được Ban quản lý mở lại hoạt động.`;
                createdNotifications.push(await tx.notification.create({
                    data: {
                        userId: workshop.userId,
                        title,
                        message: cleanReason ? `${baseMessage} Lý do: ${cleanReason}` : baseMessage,
                        type: "SYSTEM",
                        linkUrl: sitePaths.workshop,
                    },
                    select: notificationSelect,
                }));
            }
        }
        return updated;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}

export function findActiveCredentialsByEmail(email) {
    return prisma.user.findUnique({
        where: { email, isActive: true },
        select: { id: true, email: true, username: true, role: true, passwordHash: true },
    });
}

export function findActiveCredentialsByIdentifier(identifier) {
    const normalized = identifier.trim().toLowerCase();
    if (normalized.includes("@")) return findActiveCredentialsByEmail(normalized);
    return prisma.user.findUnique({
        where: { username: normalized, isActive: true },
        select: { id: true, email: true, username: true, role: true, passwordHash: true },
    });
}

const profileFields = {
    id: true, fullName: true, email: true, username: true, phone: true, avatarUrl: true, role: true,
    artisanProfile: { select: { isSuspended: true, verificationStatus: true, rejectionReason: true } },
};
const hashToken = (token) => createHash("sha256").update(token).digest("hex");
export function findUserById(id) { return prisma.user.findUnique({ where: { id, isActive: true }, select: profileFields }); }
export function updateUserProfile(id, data) {
    return prisma.$transaction(async tx => {
        const [workshop] = data.fullName !== undefined || data.phone !== undefined ? await db.locks.lockWorkshopForUser(tx, id) : [];
        const profile = await tx.user.update({ where: { id, isActive: true }, data, select: profileFields });
        if (workshop) await tx.artisanProfile.update({ where: { id: workshop.id }, data: { reviewVersion: { increment: 1 } } });
        return profile;
    });
}
export function findPasswordHashById(id) { return prisma.user.findUnique({ where: { id, isActive: true }, select: { passwordHash: true } }); }
async function lockActiveUser(tx, id) {
    const [user] = await db.locks.lockActiveUserPassword(tx, id);
    return user;
}

async function invalidateCredentials(tx, userId, now) {
    await tx.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
    await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: now } });
}

export function updatePasswordAndRevokeSessions(id, expectedHash, passwordHash) {
    return prisma.$transaction(async (tx) => {
        const updated = await tx.user.updateMany({ where: { id, isActive: true, passwordHash: expectedHash }, data: { passwordHash } });
        if (!updated.count) return false;
        await invalidateCredentials(tx, id, new Date());
        return true;
    });
}

export function createAuthSession({ userId, expectedHash, jti, expiresAt }) {
    return prisma.$transaction(async (tx) => {
        const user = await lockActiveUser(tx, userId);
        if (!user || user.password_hash !== expectedHash) return null;
        return tx.authSession.create({ data: { userId, jti, expiresAt }, select: { id: true } });
    });
}
export function findActiveSession(userId, jti) { return prisma.authSession.findFirst({ where: { userId, jti, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } }); }
export function listActiveSessionsForUser(userId, now = new Date()) {
    return prisma.authSession.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: now } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, jti: true, createdAt: true, expiresAt: true },
    });
}
export function revokeOtherSessionForUser({ userId, sessionId, currentJti, now = new Date() }) {
    return prisma.$transaction(async (tx) => {
        const session = await tx.authSession.findFirst({
            where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now } },
            select: { id: true, jti: true },
        });
        if (!session) return null;
        if (session.jti === currentJti) {
            throw new ApiError(400, "CANNOT_REVOKE_CURRENT_SESSION", "Hãy dùng nút Đăng xuất để thoát phiên hiện tại.");
        }
        const updated = await tx.authSession.updateMany({
            where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now } },
            data: { revokedAt: now },
        });
        if (!updated.count) return null;
        return { id: session.id, jti: session.jti };
    });
}
export function revokeAuthSession(userId, jti) { return prisma.authSession.updateMany({ where: { userId, jti, revokedAt: null }, data: { revokedAt: new Date() } }); }
export function revokeAllAuthSessions(userId) { return prisma.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }); }
export function createPasswordResetToken(userId, expectedHash, token, expiresAt) {
    return prisma.$transaction(async tx => {
        const user = await lockActiveUser(tx, userId);
        if (!user || user.password_hash !== expectedHash) return null;
        await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
        return tx.passwordResetToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt }, select: { id: true } });
    });
}
export function findValidPasswordResetToken(token) { return prisma.passwordResetToken.findFirst({ where: { tokenHash: hashToken(token), usedAt: null, expiresAt: { gt: new Date() }, user: { isActive: true } }, select: { id: true, userId: true } }); }
export function consumePasswordResetToken(id, userId, passwordHash) {
    return prisma.$transaction(async (tx) => {
        if (!await lockActiveUser(tx, userId)) return false;
        const now = new Date();
        const result = await tx.passwordResetToken.updateMany({
            where: { id, userId, usedAt: null, expiresAt: { gt: now } },
            data: { usedAt: now },
        });
        if (!result.count) return false;
        await tx.user.update({ where: { id: userId, isActive: true }, data: { passwordHash } });
        await invalidateCredentials(tx, userId, now);
        return true;
    });
}

export function findActiveUserProfile(userId) {
    return prisma.user.findUnique({
        where: { id: userId, isActive: true },
        select: { id: true, fullName: true, email: true, username: true, phone: true, avatarUrl: true, role: true },
    });
}
export function findActiveUserById(id) { return prisma.user.findUnique({ where: { id, isActive: true }, select: { id: true, role: true } }); }
