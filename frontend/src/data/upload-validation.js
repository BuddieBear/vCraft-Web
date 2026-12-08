export async function validateImageFiles(
  files,
  { maxCount = 4, maxBytes = 5 * 1024 * 1024 } = {},
) {
  const list = Array.from(files || []);

  if (!list.length) {
    throw new Error("Vui lòng chọn ít nhất một ảnh.");
  }

  if (list.length > maxCount) {
    throw new Error(
      maxCount === 1
        ? "Chỉ được chọn 1 ảnh."
        : `Chỉ được chọn tối đa ${maxCount} ảnh mỗi lần.`,
    );
  }

  for (const file of list) {
    if (!file?.name || file.size <= 0) {
      throw new Error("Tệp ảnh rỗng (0 byte). Vui lòng chọn ảnh hợp lệ.");
    }

    if (file.size > maxBytes) {
      throw new Error("Mỗi ảnh không được vượt quá 5 MB.");
    }

    const validExtension = /\.(jpe?g|png|webp)$/i.test(file.name);
    const validType =
      !file.type ||
      ["image/jpeg", "image/png", "image/webp"].includes(file.type);

    if (!validExtension || !validType) {
      throw new Error("Chỉ chấp nhận ảnh định dạng JPEG, PNG hoặc WebP.");
    }

    const bytes = new Uint8Array(
      await file.slice(0, 12).arrayBuffer(),
    );

    const isJpeg =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;

    const isPng =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;

    const isWebp =
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;

    if (!isJpeg && !isPng && !isWebp) {
      throw new Error(
        "Tệp không phải ảnh JPEG, PNG hoặc WebP hợp lệ (có thể bị đổi đuôi hoặc hỏng).",
      );
    }
  }

  return list;
}
