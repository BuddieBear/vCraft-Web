// Only catalog images may use bundled assets. Private evidence uses batchImageParts.
const bundled = /^\/public\/images\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:avif|webp|png|jpe?g)$/i;
const upload = /^\/uploads\/[a-f0-9-]+\.webp$/;
const uploadThumbSource = /^\/uploads\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.webp)$/;
export const mediaUrlMax = 500;

export function uploadThumbnailUrl(value) {
  if (typeof value !== "string" || value.length > mediaUrlMax) return null;
  const match = uploadThumbSource.exec(value);
  return match ? `/uploads/thumbs/${match[1]}` : null;
}

export function responsiveImageSrcset(value) {
  const thumb = uploadThumbnailUrl(value);
  if (!thumb) return "";
  return `${thumb} 480w, ${value} 1600w`;
}

export function applyResponsiveImage(img, src, sizes) {
  const srcset = responsiveImageSrcset(src);
  if (srcset) {
    img.srcset = srcset;
    if (sizes) img.sizes = sizes;
    else img.removeAttribute?.("sizes");
  } else {
    img.removeAttribute?.("srcset");
    img.removeAttribute?.("sizes");
  }
  img.src = src;
}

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
