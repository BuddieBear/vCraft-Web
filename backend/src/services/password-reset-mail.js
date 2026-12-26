import { ApiError } from "../middlewares/api-error.js";
import { readNodeEnv } from "../config/runtime.js";
import { parseHost, parsePort } from "../config/network.js";
import { isIPv6 } from "node:net";
import { publicOrigin } from "../config/site-pages.js";
import { signInPath } from "../../../frontend/src/site-paths.js";

function resetLink(origin, token) {
    const link = new URL(signInPath, origin);
    link.hash = new URLSearchParams({ reset: token }).toString();
    return link.href;
}

const mailUnavailable = () => new ApiError(503, "RESET_MAIL_UNAVAILABLE", "Dịch vụ gửi email khôi phục đang tạm thời không khả dụng.");

export function passwordResetDelivery() {
    const environment = readNodeEnv();
    const key = process.env.RESEND_API_KEY?.trim();
    const from = process.env.PASSWORD_RESET_FROM?.trim();
    if (!key && !from && environment === "development") {
        const host = parseHost();
        const loopback = isIPv6(host) ? "[::1]" : host === "localhost" ? "localhost" : "127.0.0.1";
        const origin = `http://${loopback}:${parsePort()}`;
        return async (_email, token) => {
            console.info(`Development password reset link: ${resetLink(origin, token)}`);
        };
    }
    if (!key && !from && !process.env.PUBLIC_APP_URL && environment === "test") return null;

    const origin = publicOrigin(undefined, process.env.PUBLIC_APP_URL, environment);
    if (!key || !from || !origin) throw mailUnavailable();

    return async (email, token) => {
        const link = resetLink(origin, token);
        try {
            const response = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
                body: JSON.stringify({
                    from, to: [email], subject: "Đặt lại mật khẩu vCraft",
                    text: `Mở liên kết sau để đặt lại mật khẩu vCraft trong vòng 15 phút:\n${link}\n\nBạn có thể bỏ qua email nếu không yêu cầu đặt lại mật khẩu.`,
                }),
                signal: AbortSignal.timeout(8000),
            });
            if (!response.ok) throw new Error();
        } catch {
            throw mailUnavailable();
        }
    };
}
