import { isPersistenceConflict } from "../database/prisma.js";
import { ZodError } from "zod";
import { ApiError } from "./api-error.js";
import multer from "multer";
import { accountPhoneError, bidCapacityError, bidDeadlineError, bidPriceError, bidStartDateError, declineReasonError, productPricingError, quoteBudgetError, quoteDeadlineError, recipientPhoneError, slugError,
    usernameError, vietnamLatitudeError, vietnamLongitudeError } from "../../../frontend/src/data/input-values.js";
import { passwordMaxError, passwordMinError } from "../../../frontend/src/data/password-policy.js";

const invalid = new Set(["Invalid identifier", "Invalid text", "Invalid quantity", "Invalid amount", "Invalid deadline", "Invalid attachments", "Invalid images", "Invalid note", "Invalid bids", "Invalid allocations", "Invalid transition", "Invalid userId", "Invalid cart item", "Invalid review target", "Provide one order", "Invalid review", "Invalid media", "Invalid recipientName", "Invalid recipientPhone", "Invalid shippingAddress", "Invalid shippingNote", "Invalid paymentMethod"]);
const conflict = new Set(["Quote not found or invalid state", "Quote deadline passed", "No eligible artisan", "Artisan cannot bid on quote", "Invalid or unavailable bids", "Too many bids for the requested quantity", "Allocations must cover accepted bids and requested quantity", "Assignment not found", "Assignment not found or invalid state", "Product is unavailable, changed price, or has insufficient stock", "Cart is empty", "Cart changed during checkout", "Artisan is unavailable", "Review target is not in a delivered order", "Invalid production step", "Incomplete production timeline", "Invalid order transition", "Batch exceeds allocated quantity"]);

function validationFields(issues) {
    const fields = new Map();
    for (const issue of issues) {
        const name = issue.path.map(String).join(".");
        if (!name || fields.has(name)) continue;
        let message = "Kiểm tra định dạng hoặc giá trị của mục này.";
        if (issue.code === "invalid_value") message = "Chọn một giá trị hợp lệ trong danh sách.";
        if (issue.format === "email") message = "Nhập địa chỉ email hợp lệ.";
        if (issue.format === "uuid") message = "Mã định danh không hợp lệ.";
        if (issue.code === "too_small" && issue.origin === "string") {
            message = issue.minimum === 1 ? "Vui lòng điền mục này." : `Nhập ít nhất ${issue.minimum} ký tự.`;
        }
        if (issue.code === "too_big" && issue.origin === "string") message = `Nhập tối đa ${issue.maximum} ký tự.`;
        if (name === "maxBudget") message = quoteBudgetError;
        if (name === "price" && issue.code === "custom") message = productPricingError;
        if (name === "stockQuantity" && issue.code === "custom") message = issue.message;
        if (name === "slug" && issue.code === "invalid_format") message = slugError;
        if (name === "rating") message = "Chọn mức đánh giá nguyên từ 1 đến 5 sao.";
        if (name === "comment") message = issue.code === "too_big"
            ? "Nhận xét không được vượt quá 10.000 ký tự."
            : "Nhập nhận xét trước khi gửi.";
        if (name === "mediaUrls" && issue.code === "too_big") message = "Mỗi đánh giá chỉ được đính kèm tối đa 4 ảnh.";
        if (name === "phone") message = accountPhoneError;
        if (name === "recipientPhone") message = recipientPhoneError;
        if (name === "deadline") message = quoteDeadlineError;
        if (name === "bidDeadline") message = bidDeadlineError;
        if (name === "maxQuantity") message = bidCapacityError;
        if (name === "earliestStartDate") message = bidStartDateError;
        if (name === "reason" && issue.code === "custom") message = declineReasonError;
        if (name === "basis") message = "Ghi căn cứ duyệt từ 5 đến 500 ký tự: Ban quản lý đã kiểm tra những gì.";
        if (name === "exceptionReason") message = "Ghi lý do ngoại lệ từ 5 đến 500 ký tự.";
        if (name === "latitude") message = vietnamLatitudeError;
        if (name === "longitude") message = vietnamLongitudeError;
        if (name === "proposedPrice") message = bidPriceError;
        if ((name === "password" || name === "newPassword") && issue.code === "custom") {
            message = [passwordMinError, passwordMaxError].includes(issue.message) ? issue.message : "Mật khẩu phải từ 12 đến 72 byte UTF-8.";
        }
        if (name === "currentPassword" && issue.code === "custom") message = passwordMaxError;
        if (name === "username" && issue.code !== "too_small" && issue.code !== "too_big") message = usernameError;
        if (name === "identifier" && (issue.code === "too_small" || issue.code === "custom")) message = "Nhập email hoặc tên đăng nhập.";
        fields.set(name, { name, message });
    }
    return [...fields.values()];
}

function conflictTargetIncludes(error, field) {
    if (error.code !== "P2002") return false;
    const target = error.meta?.target;
    if (Array.isArray(target)) return target.some((item) => String(item).toLowerCase().includes(field));
    if (typeof target === "string") return target.toLowerCase().includes(field);
    return false;
}

export function errorHandler(error, _request, response, next) {
    if (response.headersSent) return next(error);

    if (error instanceof URIError && error.status === 400) {
        return response.status(400).json({
            error: { code: "INVALID_PATH", message: "Đường dẫn không hợp lệ." },
        });
    }

    if (error instanceof ApiError) {
        const { code, message, fields, details } = error;
        return response.status(error.status).json({ error: { code, message, ...(fields?.length && { fields }), ...(details && { details }) } });
    }
    if (error.message === "Quote buyer is unavailable") return response.status(409).json({ error: { code: "BUYER_UNAVAILABLE", message: "Tài khoản người mua không còn hoạt động." } });
    if (error.message === "Artisan is unavailable") return response.status(409).json({ error: { code: "ARTISAN_UNAVAILABLE", message: "Xưởng hiện không đủ điều kiện tham gia giao dịch." } });
    if (error.message === "Assignment has unfinished batches") return response.status(409).json({ error: { code: "BATCHES_INCOMPLETE", message: "Còn lô sản xuất chưa hoàn thành." } });
    if (error.message === "Assignment batch quantity does not match allocation") return response.status(409).json({ error: { code: "BATCH_QUANTITY_MISMATCH", message: "Số lượng trong các lô hoàn thành chưa khớp với phân công." } });
    if (error.message === "Invalid recipientPhone") return response.status(400).json({ error: { code: "INVALID_PHONE", message: recipientPhoneError, fields: [{ name: "recipientPhone", message: recipientPhoneError }] } });
    if (error.message === "Invalid deadline") {
        return response.status(400).json({ error: {
            code: "VALIDATION_ERROR", message: "Dữ liệu gửi lên không hợp lệ.", fields: [{ name: "deadline", message: quoteDeadlineError }],
        } });
    }
    if (error.message === "Product is unavailable or has insufficient stock") return response.status(409).json({ error: { code: "INSUFFICIENT_STOCK", message: "Số lượng vượt quá tồn kho hoặc sản phẩm không còn được bán." } });
    if (error.message === "Stale product stock") return response.status(409).json({ error: { code: "STALE_STOCK", message: "Tồn kho đã thay đổi. Hãy tải lại sản phẩm trước khi lưu." } });
    if (error.message === "Stale product revision") return response.status(409).json({ error: { code: "STALE_PRODUCT", message: "Sản phẩm đã thay đổi. Hãy tải lại trước khi lưu." } });
    if (error.message === "Stock limit exceeded on cancellation") return response.status(409).json({ error: { code: "STOCK_LIMIT_EXCEEDED", message: "Hoàn tồn sẽ vượt giới hạn tồn kho. Hãy kiểm tra lại tồn kho trước khi hủy đơn." } });
    if (error.message === "Invalid payment confirmation") return response.status(409).json({ error: { code: "PAYMENT_CONFIRMATION_REQUIRED", message: "Kiểm tra và xác nhận đã nhận thanh toán trước khi hoàn tất giao hàng." } });
    if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
            return response.status(413).json({ error: { code: "FILE_TOO_LARGE", message: "Mỗi ảnh không được vượt quá 5 MB." } });
        }
        if (["LIMIT_FILE_COUNT", "LIMIT_UNEXPECTED_FILE", "LIMIT_PART_COUNT"].includes(error.code)) {
            return response.status(400).json({ error: { code: "TOO_MANY_FILES", message: "Chỉ được tải lên tối đa 4 ảnh mỗi lần." } });
        }
        return response.status(400).json({ error: { code: "INVALID_UPLOAD", message: "Tệp tải lên vượt giới hạn hoặc không hợp lệ." } });
    }
    if (error instanceof ZodError || error.type === "entity.parse.failed" || invalid.has(error.message)) {
        const fields = error instanceof ZodError ? validationFields(error.issues) : [];
        return response.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Dữ liệu gửi lên không hợp lệ.", ...(fields.length && { fields }) } });
    }
    if (error.type === "entity.too.large") return response.status(413).json({ error: { code: "BODY_TOO_LARGE", message: "Dữ liệu gửi lên quá lớn." } });
    if (["charset.unsupported", "encoding.unsupported"].includes(error.type)) return response.status(415).json({ error: { code: "UNSUPPORTED_ENCODING", message: "Định dạng mã hóa không được hỗ trợ." } });
    if (conflict.has(error.message)) {
        const message = error.message === "Review target is not in a delivered order"
            ? "Chỉ được đánh giá sản phẩm hoặc xưởng trong đơn hàng đủ điều kiện và đã giao thành công."
            : "Thao tác không phù hợp với trạng thái hiện tại.";
        return response.status(409).json({ error: { code: "CONFLICT", message } });
    }
    if (["Buyer is not active", "Admin is not active", "Artisan is not active"].includes(error.message)) return response.status(403).json({ error: { code: "FORBIDDEN", message: "Không có quyền thực hiện thao tác." } });
    if (isPersistenceConflict(error)) {
        if (error.code === "P2002" && (error.meta?.modelName === "Review" || conflictTargetIncludes(error, "uq_review_"))) {
            return response.status(409).json({ error: { code: "REVIEW_ALREADY_EXISTS", message: "Bạn đã gửi đánh giá cho mục này trong đơn hàng rồi." } });
        }
        if (conflictTargetIncludes(error, "username")) {
            const message = "Tên đăng nhập này đã được sử dụng.";
            return response.status(409).json({ error: { code: "USERNAME_TAKEN", message, fields: [{ name: "username", message }] } });
        }
        if (error.meta?.modelName === "CommunityNews" && conflictTargetIncludes(error, "slug")) {
            const message = "Đường dẫn bài viết này đã được sử dụng.";
            return response.status(409).json({ error: { code: "CONFLICT", message, fields: [{ name: "slug", message }] } });
        }
        if (error.code === "P2002" && (["Product", "ProductSlugAlias"].includes(error.meta?.modelName) ||
            conflictTargetIncludes(error, "product_slug_aliases") || conflictTargetIncludes(error, "products_slug_key"))) {
            const message = "Mã đường dẫn sản phẩm này đã được sử dụng.";
            return response.status(409).json({ error: { code: "CONFLICT", message, fields: [{ name: "slug", message }] } });
        }
        if (conflictTargetIncludes(error, "email")) {
            const message = "Email này đã được đăng ký.";
            return response.status(409).json({ error: { code: "CONFLICT", message, fields: [{ name: "email", message }] } });
        }
        return response.status(409).json({ error: { code: "CONFLICT", message: "Dữ liệu đã thay đổi hoặc bị trùng; vui lòng kiểm tra lại." } });
    }

    console.error("Request failed.", { name: error.name, code: error.code, route: _request.route?.path, method: _request.method });
    return response.status(500).json({
        error: { code: "INTERNAL_ERROR", message: "Không thể xử lý yêu cầu." },
    });
}
