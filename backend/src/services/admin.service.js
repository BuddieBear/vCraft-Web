import { hash } from "bcryptjs";
import { csvRow } from "./csv.js";
import { createArtisanAccount, listAdminArtisans, listAdminArtisansWithCounts, decideArtisan, setArtisanSuspension } from "../repositories/users.repository.js";
import { getAdminAnalyticsSnapshot } from "../repositories/admin-analytics.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { findArtisanForReview, findReviewDecisions } from "../repositories/artisans.repository.js";
import { checkVillageArea, NHA_XA_AREA_RADIUS_KM, OUTSIDE_AREA_WARNING } from "../data/village-area.js";
import { normalizeUsername, validatePassword } from "./auth.service.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { retailStatusLabel } from "../../../frontend/src/data/retail-status.js";
import { wholesaleStatusLabel } from "../../../frontend/src/data/display-labels.js";
import { VISITORS_ACCEPTED } from "../../../frontend/src/data/visitor-status.js";

export async function issueArtisan(adminId, { email, username, password, fullName, ...profile }) {
    validatePassword(password);
    const normalizedUsername = normalizeUsername(username);
    const passwordHash = await hash(password, 12);
    return createArtisanAccount(adminId, { email: email.toLowerCase(), username: normalizedUsername, passwordHash, fullName }, {
        ...profile, isOpenForVisitors: false, openingHours: "",
    });
}

export function pendingArtisans(options) {
    return listAdminArtisans({ ...options, status: "PENDING" });
}
export async function managedArtisansWithCounts({ page, limit, status = "PENDING", q }) {
    const { rows, counts } = await listAdminArtisansWithCounts({ skip: (page - 1) * limit, take: limit + 1, status, q });
    return {
        data: rows.slice(0, limit),
        pagination: { page, limit, hasNext: page < 10000 && rows.length > limit },
        counts,
    };
}

export async function artisanReviewDetails(id) {
    const workshop = await findArtisanForReview(id);
    if (!workshop) throw new ApiError(404, "NOT_FOUND", "Không tìm thấy hồ sơ xưởng.");
    const area = checkVillageArea(workshop.verificationStatus === "APPROVED" ? { ...workshop, ...workshop.pendingIdentity } : workshop);
    return {
        ...workshop,
        areaCheck: { ...area, radiusKm: NHA_XA_AREA_RADIUS_KM, warning: area.outsideArea ? OUTSIDE_AREA_WARNING : null },
        ...await findReviewDecisions(id),
    };
}

export async function reviewArtisan(adminId, id, decision) {
    const result = await decideArtisan(adminId, id, decision);
    if (!result.count) {
        throw new ApiError(409, "CONFLICT", "Hồ sơ xưởng đã thay đổi hoặc đã được xử lý ở phiên khác. Vui lòng tải lại trước khi tiếp tục.");
    }
}

export async function changeArtisanSuspension(adminId, id, isSuspended, expectedVersion, reason) {
    const cleanReason = typeof reason === "string" && reason.trim() ? reason.trim() : undefined;
    const result = await setArtisanSuspension(adminId, id, isSuspended, expectedVersion, cleanReason);
    if (!result.count) throw new ApiError(409, "CONFLICT", "Trạng thái hồ sơ xưởng đã thay đổi ở phiên khác. Vui lòng tải lại danh sách.");
}

const WORKSHOP_STATUS_LABELS = {
    approved: "Đang hoạt động",
    pending: "Chờ duyệt hồ sơ mới",
    identityReview: "Chờ duyệt thay đổi định danh",
    suspended: "Đang đình chỉ",
    rejected: "Đã từ chối",
    openForVisitors: VISITORS_ACCEPTED,
};

export async function getAnalyticsDashboard({ days = 30 } = {}) {
    const snapshot = await getAdminAnalyticsSnapshot({ days });
    return {
        generatedAt: new Date().toISOString(),
        rangeDays: days,
        ...snapshot,
    };
}

export async function exportAnalyticsReport({ days = 30, format = "csv" } = {}) {
    const report = await getAnalyticsDashboard({ days });
    const filename = `vcraft-bao-cao-${vietnamToday()}.${format}`;
    if (format === "json") {
        return {
            contentType: "application/json; charset=utf-8",
            filename,
            body: JSON.stringify(report, null, 2),
        };
    }

    const lines = [
        csvRow(["Bao_cao_Ban_quan_ly_vCraft", report.generatedAt]),
        csvRow(["Khoang_thoi_gian_ngay", report.rangeDays]),
        "",
        csvRow(["Chỉ số", "Giá trị"]),
        csvRow(["Tổng số xưởng", report.workshops.total]),
        csvRow(["Xưởng đang hoạt động", report.workshops.approved]),
        csvRow(["Đơn bán lẻ hợp lệ", report.retail.activeOrders]),
        csvRow(["Doanh thu bán lẻ (VND)", report.retail.grossRevenue]),
        csvRow(["Doanh thu đã thu (VND)", report.retail.paidRevenue]),
        csvRow(["Yêu cầu đặt sỉ", report.wholesale.totalRequests]),
        csvRow(["Giá trị đặt sỉ đã chốt (VND)", report.wholesale.committedValue]),
        csvRow(["Giá trị đặt sỉ hoàn thành (VND)", report.wholesale.completedValue]),
        "",
        csvRow(["Trạng thái xưởng", "Số lượng"]),
        ...Object.entries(WORKSHOP_STATUS_LABELS).map(([key, label]) => csvRow([label, report.workshops[key] ?? 0])),
        "",
        csvRow(["Trạng thái đơn bán lẻ", "Số đơn", "Tổng tiền (VND)"]),
        ...Object.entries(report.retail.byStatus).map(([status, count]) => csvRow([
            retailStatusLabel(status),
            count,
            report.retail.revenueByStatus[status] ?? "0.00",
        ])),
        "",
        csvRow(["Giai đoạn đặt sỉ", "Số yêu cầu"]),
        ...Object.entries(report.wholesale.byStatus).map(([status, count]) => csvRow([
            wholesaleStatusLabel(status),
            count,
        ])),
        "",
        csvRow(["Ngày", "Số đơn", "Đơn đã giao", "Doanh thu (VND)"]),
        ...report.retail.dailySeries.map(day => csvRow([day.date, day.orderCount, day.deliveredCount, day.revenue])),
        "",
        csvRow(["Tên xưởng", "Doanh thu bán lẻ (VND)", "Giá trị đặt sỉ (VND)", "Tổng giá trị (VND)", "Điểm đánh giá"]),
        ...report.topWorkshops.map(workshop => csvRow([
            workshop.workshopName,
            workshop.retailRevenue,
            workshop.wholesaleValue,
            workshop.totalValue,
            workshop.totalReviews ? workshop.averageRating : "Chưa có đánh giá",
        ])),
    ];

    return {
        contentType: "text/csv; charset=utf-8",
        filename,
        body: "\uFEFF" + lines.join("\r\n"),
    };
}
