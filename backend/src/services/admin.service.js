import { hash } from "bcryptjs";
import { createArtisanAccount, listAdminArtisans, listAdminArtisansWithCounts, decideArtisan, setArtisanSuspension } from "../repositories/users.repository.js";
import { getAdminAnalyticsSnapshot } from "../repositories/admin-analytics.repository.js";
import { ApiError } from "../middlewares/api-error.js";
import { findArtisanForReview } from "../repositories/artisans.repository.js";
import { normalizeUsername, validatePassword } from "./auth.service.js";
import { vietnamToday } from "../../../frontend/src/data/input-values.js";
import { retailStatusLabels } from "../../../frontend/src/data/retail-status.js";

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
export const managedArtisans = listAdminArtisans;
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
    return workshop;
}

export async function reviewArtisan(adminId, id, decision) {
    const result = await decideArtisan(adminId, id, decision);
    if (!result.count) {
        throw new ApiError(409, "CONFLICT", "Hồ sơ xưởng đã thay đổi hoặc đã được xử lý ở phiên khác. Vui lòng tải lại trước khi tiếp tục.");
    }
}

export async function changeArtisanSuspension(adminId, id, isSuspended, expectedVersion) {
    const result = await setArtisanSuspension(adminId, id, isSuspended, expectedVersion);
    if (!result.count) throw new ApiError(409, "CONFLICT", "Trạng thái hồ sơ xưởng đã thay đổi ở phiên khác. Vui lòng tải lại danh sách.");
}

const QUOTE_STATUS_LABELS = {
    DRAFT: "Bản nháp riêng",
    PENDING_DISPATCH: "Chờ Ban quản lý điều phối",
    SENT_TO_ARTISANS: "Đã gửi tới xưởng",
    ARTISANS_BIDDING: "Đang nhận báo giá",
    BUYER_ACCEPTED: "Khách đã chốt báo giá",
    IN_PRODUCTION: "Đang sản xuất",
    DELIVERED: "Đã giao",
    CANCELLED: "Đã hủy",
};

const WORKSHOP_STATUS_LABELS = {
    approved: "Đang hoạt động",
    pending: "Chờ duyệt hồ sơ mới",
    identityReview: "Chờ duyệt thay đổi định danh",
    suspended: "Đang đình chỉ",
    rejected: "Đã từ chối",
    openForVisitors: "Đang mở cửa đón khách",
};

function csvCell(value) {
    let text = value == null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
    return text;
}

function csvRow(cells) {
    return cells.map(csvCell).join(",");
}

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
        csvRow(["Chi_so", "Gia_tri"]),
        csvRow(["Tong_xuong", report.workshops.total]),
        csvRow(["Xuong_dang_hoat_dong", report.workshops.approved]),
        csvRow(["Don_ban_le_hop_le", report.retail.activeOrders]),
        csvRow(["Doanh_thu_ban_le_VND", report.retail.grossRevenue]),
        csvRow(["Doanh_thu_da_thu_VND", report.retail.paidRevenue]),
        csvRow(["Yeu_cau_dat_si", report.wholesale.totalRequests]),
        csvRow(["Gia_tri_dat_si_da_chot_VND", report.wholesale.committedValue]),
        csvRow(["Gia_tri_dat_si_hoan_thanh_VND", report.wholesale.completedValue]),
        "",
        csvRow(["Trang_thai_xuong", "So_luong"]),
        ...Object.entries(WORKSHOP_STATUS_LABELS).map(([key, label]) => csvRow([label, report.workshops[key] ?? 0])),
        "",
        csvRow(["Trang_thai_don_le", "So_don", "Tong_tien_VND"]),
        ...Object.entries(report.retail.byStatus).map(([status, count]) => csvRow([
            retailStatusLabels[status] || status,
            count,
            report.retail.revenueByStatus[status] ?? "0.00",
        ])),
        "",
        csvRow(["Giai_doan_dat_si", "So_yeu_cau"]),
        ...Object.entries(report.wholesale.byStatus).map(([status, count]) => csvRow([
            QUOTE_STATUS_LABELS[status] || status,
            count,
        ])),
        "",
        csvRow(["Ngay", "So_don", "Don_da_giao", "Doanh_thu_VND"]),
        ...report.retail.dailySeries.map(day => csvRow([day.date, day.orderCount, day.deliveredCount, day.revenue])),
        "",
        csvRow(["Ten_xuong", "Doanh_thu_ban_le_VND", "Gia_tri_dat_si_VND", "Tong_gia_tri_VND", "Diem_danh_gia"]),
        ...report.topWorkshops.map(workshop => csvRow([
            workshop.workshopName,
            workshop.retailRevenue,
            workshop.wholesaleValue,
            workshop.totalValue,
            workshop.averageRating,
        ])),
    ];

    return {
        contentType: "text/csv; charset=utf-8",
        filename,
        body: "\uFEFF" + lines.join("\r\n"),
    };
}
