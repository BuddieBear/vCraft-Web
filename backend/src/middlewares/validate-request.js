import { ApiError } from "./api-error.js";

// Passwords are hashed rather than stored as text.
const credentialFields = new Set(["password", "currentPassword", "newPassword"]);

function checkText(value, path = []) {
    if (typeof value === "string" && (value.includes("\0") || !value.isWellFormed())) {
        const message = "Nội dung chứa ký tự không hợp lệ.";
        throw new ApiError(400, "VALIDATION_ERROR", message, path.length ? [{ name: path.join("."), message }] : undefined);
    }
    if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
            if (path.length || !credentialFields.has(key)) checkText(child, [...path, key]);
        }
    }
}

export function validate({ body, params, query } = {}) {
    return (request, _response, next) => {
        if (body) {
            request.validatedBody = body.parse(request.body);
            checkText(request.validatedBody);
        }
        if (params) request.validatedParams = params.parse(request.params);
        if (query) request.validatedQuery = query.parse(request.query);
        next();
    };
}
