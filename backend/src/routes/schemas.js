import { publicMediaUrl, catalogImageUrl, mediaUrlMax } from "../../../frontend/src/data/media-url.js";
import { z } from "zod";
import { validatePasswordBytes } from "../../../frontend/src/data/password-policy.js";

export const newPassword = z.string().superRefine((value, context) => {
    const message = validatePasswordBytes(value);
    if (message) context.addIssue({ code: "custom", message });
});
export const uuid = z.string().uuid().toLowerCase();
export const pageQuery = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(100).default(24) }).strict();
export const pageArgs = ({ page, limit }) => ({ skip: (page - 1) * limit, take: limit });
export async function listPage(query, list) {
    const { page, limit } = query;
    const rows = await list({ ...pageArgs(query), take: limit + 1 });
    return { data: rows.slice(0, limit), pagination: { page, limit, hasNext: page < 10000 && rows.length > limit } };
}
export const byId = z.object({ id: uuid });
export const money = z.union([z.string().min(1).max(20), z.number().finite()]);
export const mediaUrl = z.string().max(mediaUrlMax).refine(value => Boolean(publicMediaUrl(value)));
export const urls = z.array(mediaUrl).max(20);
export const catalogMediaUrl = z.string().max(mediaUrlMax).refine(value => Boolean(catalogImageUrl(value)));
