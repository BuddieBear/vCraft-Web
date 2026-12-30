export function labelFor(labels, code, fallback = "Trạng thái khác") {
  return typeof code === "string" && Object.hasOwn(labels, code) ? labels[code] : fallback;
}

export const roleLabels = Object.freeze({
  GUEST: "Khách vãng lai", BUYER: "Người mua", ARTISAN: "Nghệ nhân", ADMIN: "Ban quản lý",
});
export const roleLabel = code => labelFor(roleLabels, code, "Vai trò chưa xác định");

export const saleUnits = Object.freeze({ METER: "mét", PIECE: "sản phẩm", SET: "bộ", BOX: "hộp" });
export const saleUnitLabel = code => labelFor(saleUnits, code, "đơn vị chưa xác định");

export const pricingModeLabels = Object.freeze({ FIXED: "Có giá bán", CONTACT: "Liên hệ báo giá" });

export const workshopStatusLabels = Object.freeze({
  ALL: "Tất cả", PENDING: "Chờ duyệt", IDENTITY_REVIEW: "Chờ duyệt đổi định danh",
  APPROVED: "Đang hoạt động", REJECTED: "Bị từ chối", SUSPENDED: "Đang đình chỉ",
});
export const workshopStatusLabel = code => labelFor(workshopStatusLabels, code);

export const newsCategories = Object.freeze({
  FESTIVAL_EVENT: "Khuyến mãi & Sự kiện",
  PRICE_ANNOUNCEMENT: "Giá nguyên vật liệu",
  POWER_OUTAGE: "Lịch cúp điện",
  POLICY_SUPPORT: "Chính sách hỗ trợ",
});
export const newsCategoryLabel = code => labelFor(newsCategories, code, "Khác");
export const newsStates = Object.freeze({
  ALL: "Tất cả trạng thái", PUBLISHED: "Đã đăng", DRAFT: "Bản nháp", SCHEDULED: "Hẹn đăng",
});
export const newsStateLabel = code => labelFor(newsStates, code, "Khác");

export const wholesaleStatusLabels = Object.freeze({
  DRAFT: "Bản nháp riêng", PENDING_DISPATCH: "Chờ Ban quản lý điều phối", SENT_TO_ARTISANS: "Đã gửi tới xưởng",
  ARTISANS_BIDDING: "Đang nhận báo giá", BUYER_ACCEPTED: "Người mua đã chốt báo giá",
  ASSIGNED: "Đã phân công", IN_PRODUCTION: "Đang sản xuất", READY_FOR_DELIVERY: "Sẵn sàng giao",
  COMPLETED: "Hoàn thành", DELIVERED: "Đã giao", CANCELLED: "Đã hủy",
  SUBMITTED: "Đã gửi", ACCEPTED: "Đã chọn", REJECTED: "Không được chọn", WITHDRAWN: "Đã rút",
  ALL: "Tất cả", EXPIRED: "Đã quá hạn",
});
export const wholesaleStatusLabel = code => labelFor(wholesaleStatusLabels, code);

export const batchStatusLabels = Object.freeze({
  PLANNING: "Chờ sản xuất", IN_PROGRESS: "Đang sản xuất", COMPLETED: "Đã hoàn thành", CANCELLED: "Đã hủy",
});
export const batchStatusLabel = code => labelFor(batchStatusLabels, code);
