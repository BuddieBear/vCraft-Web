import { withPublicRatings } from "./public-ratings.js";
import { ApiError } from "../middlewares/api-error.js";
import { prisma } from "../database/prisma.js";
import { demoWorkshopDomain } from "../data/demo-workshop.js";
import { Prisma } from "@prisma/client";
import { db } from "../database/adapter.js";
import { sitePaths } from "../../../frontend/src/site-paths.js";
import { findActiveAdminUserIds, notificationSelect } from "./notifications.repository.js";
import { publishNotificationsCreated } from "../realtime/notification-stream.js";

export const tradingWorkshop = { verificationStatus: "APPROVED", isSuspended: false, user: { isActive: true, role: "ARTISAN" } };
const publicWorkshop = tradingWorkshop;
const publicStorefront = { ...publicWorkshop, user: { ...publicWorkshop.user, email: { not: { endsWith: demoWorkshopDomain }, mode: "insensitive" } } };
const fields = {
    id: true, workshopName: true, artisanTitle: true, familyHistory: true, experienceYears: true,
    address: true, latitude: true, longitude: true, openingHours: true,
    isOpenForVisitors: true, coverImageUrl: true, galleryImages: true,
};
const certificates = {
    select: { id: true, title: true, issuingAuthority: true, issuedYear: true, certificateImageUrl: true },
    orderBy: [{ issuedYear: "desc" }, { id: "asc" }],
};

export async function storefrontWorkshopIds(client, ids) {
    if (!ids.length) return new Set();
    if (db.dialect === "mysql") {
        const workshops = await client.artisanProfile.findMany({
            where: { id: { in: ids }, ...publicWorkshop },
            select: { id: true, user: { select: { email: true } } },
        });
        return new Set(workshops
            .filter(({ user }) => !user.email.toLowerCase().endsWith(demoWorkshopDomain))
            .map(({ id }) => id));
    }
    const matches = await client.artisanProfile.findMany({
        where: { id: { in: ids }, ...publicStorefront },
        select: { id: true },
    });
    return new Set(matches.map(({ id }) => id));
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listStorefrontArtisanIds() {
    if (db.dialect === "mysql") {
        const workshops = await prisma.artisanProfile.findMany({
            where: publicWorkshop,
            select: { id: true, updatedAt: true, user: { select: { email: true } } },
            orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        });
        return workshops
            .filter(({ user }) => !user.email.toLowerCase().endsWith(demoWorkshopDomain))
            .map(({ id, updatedAt }) => ({ id, updatedAt }));
    }
    return prisma.artisanProfile.findMany({
        where: publicStorefront,
        select: { id: true, updatedAt: true },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    });
}

export async function findStorefrontArtisanMeta(id) {
    if (typeof id !== "string" || !uuidPattern.test(id)) return null;
    const normalizedId = id.toLowerCase();
    if (db.dialect === "mysql") {
        const workshop = await prisma.artisanProfile.findFirst({
            where: { id: normalizedId, ...publicWorkshop },
            select: {
                id: true, workshopName: true, address: true, artisanTitle: true, updatedAt: true,
                user: { select: { email: true } },
            },
        });
        if (!workshop || workshop.user.email.toLowerCase().endsWith(demoWorkshopDomain)) return null;
        const { user: _user, ...meta } = workshop;
        return meta;
    }
    return prisma.artisanProfile.findFirst({
        where: { id: normalizedId, ...publicStorefront },
        select: { id: true, workshopName: true, address: true, artisanTitle: true, updatedAt: true },
    });
}

export async function listPublicArtisans({ skip = 0, take = 24, visitorsOnly = false, storefront = false } = {}) {
    const workshops = await prisma.artisanProfile.findMany({
        where: { ...(storefront ? publicStorefront : publicWorkshop), ...(visitorsOnly ? { isOpenForVisitors: true } : {}) },
        select: { ...fields, products: { where: { isPublished: true }, distinct: ["weaveType"], select: { weaveType: true } } },
        orderBy: [{ workshopName: "asc" }, { id: "asc" }], skip, take,
    });
    // Public already through the catalogue; lets the buyer see specialities while picking workshops.
    return withPublicRatings(workshops.map(({ products = [], ...workshop }) => (
        { ...workshop, weaveTypes: products.map(({ weaveType }) => weaveType).filter(Boolean) })));
}

export async function findPublicArtisan(id, storefront = false) {
    const workshop = await prisma.artisanProfile.findUnique({
        where: { id, ...(storefront ? publicStorefront : publicWorkshop) },
        select: { ...fields, certificates },
    });
    return workshop ? (await withPublicRatings([workshop]))[0] : null;
}

/**
 * Snapshot hồ sơ cho Admin; reviewVersion là phiên bản mà mutation phải đối chiếu
 * với expectedVersion để từ chối thao tác duyệt/đình chỉ trên dữ liệu đã cũ.
 */
export function findArtisanForReview(id) {
    return prisma.artisanProfile.findUnique({
        where: { id, user: { role: "ARTISAN" } },
        select: {
            ...fields, certificates, averageRating: true, totalReviews: true, verificationStatus: true, isSuspended: true, createdAt: true,
            reviewVersion: true, pendingIdentity: true, rejectionReason: true,
            user: { select: { fullName: true, email: true, username: true, phone: true, isActive: true } },
        },
    });
}

/** Quyết định duyệt/từ chối trong audit log; chỉ trả cho Ban quản lý (#74). */
export async function findReviewDecisions(id) {
    const latest = actions => prisma.auditLog.findFirst({
        where: { targetTable: "artisan_profiles", targetRecordId: id, action: { in: actions } },
        select: { action: true, createdAt: true, metadata: true, user: { select: { fullName: true } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const approvals = ["ARTISAN_APPROVED", "ARTISAN_IDENTITY_APPROVED"];
    const [decision, approval] = await Promise.all([
        latest([...approvals, "ARTISAN_REJECTED", "ARTISAN_IDENTITY_REJECTED"]), latest(approvals),
    ]);
    const shape = row => row && {
        action: row.action, decidedAt: row.createdAt, decidedBy: row.user?.fullName ?? null,
        basis: row.metadata?.basis ?? null, exceptionReason: row.metadata?.exceptionReason ?? null, reason: row.metadata?.reason ?? null,
        outsideArea: row.metadata?.outsideArea ?? null, distanceKm: row.metadata?.distanceKm ?? null,
    };
    return { latestDecision: shape(decision), latestApproval: shape(approval) };
}

export function findOwnWorkshop(userId) {
    return prisma.$transaction(async tx => {
        const workshop = await tx.artisanProfile.findFirst({
            where: { userId, user: tradingWorkshop.user },
            include: { certificates: true },
        });
        if (!workshop) return null;
        const visible = await storefrontWorkshopIds(tx, [workshop.id]);
        return { ...workshop, isStorefrontVisible: visible.has(workshop.id) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

/** Cập nhật hồ sơ trong giao dịch có khóa hàng và tăng reviewVersion sau mỗi thay đổi. */
export async function updateOwnWorkshop(userId, { expectedVersion, workshopName, address, latitude, longitude, ...profile }) {
    let createdNotifications = [];
    const updated = await prisma.$transaction(async tx => {
        createdNotifications = [];
        const [row] = await db.locks.lockWorkshopForUser(tx, userId);
        if (!row) return null;
        const workshop = await tx.artisanProfile.findUniqueOrThrow({ where: { id: row.id } });
        if (workshop.reviewVersion !== expectedVersion) throw new ApiError(409, "WORKSHOP_CHANGED", "Hồ sơ xưởng đã đổi. Hãy tải lại để xem đề xuất đang chờ duyệt trước khi lưu.");
        const changes = { workshopName, address, latitude, longitude };
        const data = { ...profile, reviewVersion: { increment: 1 } };
        const normalizeIdentity = identity => identity && identity !== Prisma.DbNull ? {
            workshopName: identity.workshopName,
            address: identity.address,
            latitude: new Prisma.Decimal(identity.latitude).toDecimalPlaces(7).toString(),
            longitude: new Prisma.Decimal(identity.longitude).toDecimalPlaces(7).toString(),
        } : null;
        if (workshop.verificationStatus === "APPROVED") {
            const released = {
                workshopName: workshop.workshopName,
                address: workshop.address,
                latitude: new Prisma.Decimal(workshop.latitude).toDecimalPlaces(7).toString(),
                longitude: new Prisma.Decimal(workshop.longitude).toDecimalPlaces(7).toString(),
            };
            const candidate = { ...released, ...workshop.pendingIdentity };
            for (const [key, value] of Object.entries(changes)) {
                if (value !== undefined) candidate[key] = typeof value === "number" ? new Prisma.Decimal(value).toDecimalPlaces(7).toString() : value;
            }
            data.pendingIdentity = Object.keys(released).some(key => released[key] !== candidate[key]) ? candidate : Prisma.DbNull;
        } else Object.assign(data, changes);
        const saved = await tx.artisanProfile.update({ where: { id: row.id }, data, include: { certificates: true } });
        if (data.pendingIdentity && data.pendingIdentity !== Prisma.DbNull
            && JSON.stringify(normalizeIdentity(data.pendingIdentity)) !== JSON.stringify(normalizeIdentity(workshop.pendingIdentity))) {
            const admins = await findActiveAdminUserIds(tx);
            if (admins.length) {
                createdNotifications = await tx.notification.createManyAndReturn({
                    data: admins.map(({ id: recipient }) => ({
                        userId: recipient,
                        title: "Xưởng đề nghị đổi định danh",
                        message: workshop.workshopName,
                        type: "SYSTEM",
                        linkUrl: sitePaths.administration,
                    })),
                    select: notificationSelect,
                });
            }
        }
        const visible = await storefrontWorkshopIds(tx, [saved.id]);
        return { ...saved, isStorefrontVisible: visible.has(saved.id) };
    });
    publishNotificationsCreated(createdNotifications);
    return updated;
}

export async function resubmitWorkshop(userId, expectedVersion) {
    let createdNotifications = [];
    const result = await prisma.$transaction(async tx => {
        createdNotifications = [];
        const [row] = await db.locks.lockWorkshopForUser(tx, userId);
        if (!row) return { count: 0 };
        const workshop = await tx.artisanProfile.findUnique({ where: { id: row.id }, select: { workshopName: true, reviewVersion: true } });
        if (expectedVersion !== undefined && workshop && workshop.reviewVersion !== expectedVersion) {
            throw new ApiError(409, "WORKSHOP_CHANGED", "Hồ sơ xưởng đã thay đổi ở phiên khác. Hãy tải lại trang trước khi nộp lại hồ sơ.");
        }
        const updated = await tx.artisanProfile.updateMany({
            where: {
                id: row.id,
                userId,
                verificationStatus: "REJECTED",
                user: { isActive: true, role: "ARTISAN" },
                ...(expectedVersion !== undefined ? { reviewVersion: expectedVersion } : {}),
            },
            data: { verificationStatus: "PENDING", reviewVersion: { increment: 1 } },
        });
        if (updated.count === 1 && workshop) {
            const admins = await findActiveAdminUserIds(tx);
            if (admins.length) {
                createdNotifications = await tx.notification.createManyAndReturn({
                    data: admins.map(({ id: recipient }) => ({
                        userId: recipient,
                        title: "Hồ sơ xưởng nộp lại chờ duyệt",
                        message: workshop.workshopName,
                        type: "SYSTEM",
                        linkUrl: sitePaths.administration,
                    })),
                    select: notificationSelect,
                });
            }
        }
        return updated;
    });
    publishNotificationsCreated(createdNotifications);
    return result;
}
export function addOwnCertificate(userId, data) {
    return prisma.$transaction(async (tx) => {
        const [workshop] = await db.locks.lockWorkshopForUser(tx, userId);
        if (!workshop) return null;
        const certificate = await tx.artisanCertificate.create({ data: { ...data, artisanId: workshop.id } });
        await tx.artisanProfile.update({ where: { id: workshop.id }, data: { reviewVersion: { increment: 1 } } });
        return certificate;
    });
}
export function deleteOwnCertificate(userId, id) {
    return prisma.$transaction(async tx => {
        const [workshop] = await db.locks.lockWorkshopForUser(tx, userId);
        if (!workshop) return { count: 0 };
        const result = await tx.artisanCertificate.deleteMany({ where: { id, artisanId: workshop.id } });
        if (result.count) await tx.artisanProfile.update({ where: { id: workshop.id }, data: { reviewVersion: { increment: 1 } } });
        return result;
    });
}
