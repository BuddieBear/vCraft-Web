import { imageFilename } from "./batch-media.js";

const prefix = "/api/media/wholesale/";

export function wholesaleImageParts(path) {
  if (typeof path !== "string" || !path.startsWith(prefix)) return null;
  const legacy = path.startsWith(prefix + "legacy/");
  const filename = path.slice(prefix.length + (legacy ? 7 : 0));
  return imageFilename.test(filename) ? { filename, legacy } : null;
}

export const wholesaleImagePath = filename => prefix + filename;
