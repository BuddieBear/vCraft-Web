// Only catalog images may use bundled assets. Private evidence uses batchImageParts.
const bundled = /^\/public\/images\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:avif|webp|png|jpe?g)$/i;
const upload = /^\/uploads\/[a-f0-9-]+\.webp$/;
export const mediaUrlMax = 500;

export function publicMediaUrl(value) {
  if (typeof value !== "string" || value.length > mediaUrlMax || /[\\\x00-\x1f\x7f]/.test(value)) return null;
  if (upload.test(value)) return value;
  if (!/^https?:\/\/[^/\s]/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

export function catalogImageUrl(value) {
  if (typeof value === "string" && value.length <= mediaUrlMax && bundled.test(value)) return value;
  return publicMediaUrl(value);
}

export function normalizeGallery(urls, mapper = catalogImageUrl) {
  if (!Array.isArray(urls)) return [];
  return urls.map(mapper).filter(Boolean);
}
