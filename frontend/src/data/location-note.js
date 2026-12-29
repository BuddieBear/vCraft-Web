import { formatUtcDateVN } from "./formatters.js";

const AREA_NOTE = "Độ chính xác: khu vực. Vị trí chung của làng Nha Xá, không phải vị trí xưởng. Liên hệ trước khi đến.";

/** What a visitor may be told about a workshop's pin, or how to ask when there is none. */
export function locationNote(workshop, hasPoint) {
  if (!hasPoint) {
    const links = [
      workshop.phone && { href: "tel:" + workshop.phone, label: "Gọi " + workshop.phone },
      workshop.email && { href: "mailto:" + workshop.email, label: "Gửi email hỏi đường" },
    ].filter(Boolean);
    if (!links.length && workshop.source) links.push({ href: workshop.source, label: "Xem trang nguồn của cơ sở" });
    return { text: "Chưa có tọa độ công khai." + (links.length ? " Liên hệ cơ sở để hỏi đường:" : ""), links };
  }
  // Registered workshops enter their own pin; vCraft has not checked it.
  if (!workshop.coordinateSource) return { text: "Vị trí do xưởng khai.", links: [] };
  const precision = workshop.coordinatePrecision === "area" ? AREA_NOTE
    : ["Độ chính xác: địa chỉ.", workshop.coordinateNote].filter(Boolean).join(" ");
  return {
    text: `${precision} Kiểm tra ngày ${formatUtcDateVN(workshop.coordinateCheckedAt)}.`,
    links: [{ href: workshop.coordinateSource, label: "Nguồn tọa độ: " + workshop.coordinateSourceName }],
  };
}
