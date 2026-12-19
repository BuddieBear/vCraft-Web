import { biddingPagePath, pageSegment, quotePagePath, quotePageRoot, sitePaths } from "../site-paths.js";
import { retailOrderLink, retailOrderLinkId } from "./retail-status.js";

const uuidPattern = /^[a-f0-9-]{36}$/i;

export function resolveNotificationLink(item, role) {
  const linkUrl = typeof item?.linkUrl === "string" ? item.linkUrl : "";
  if (!linkUrl) return null;

  if (role === "BUYER") {
    const retailId = retailOrderLinkId(linkUrl);
    if (retailId) return { href: retailOrderLink(retailId), label: "Xem đơn hàng" };
    const quoteId = pageSegment(linkUrl, quotePageRoot);
    if (quoteId && uuidPattern.test(quoteId)) return { href: quotePagePath(quoteId), label: "Xem yêu cầu báo giá" };
    return null;
  }

  if (role === "ARTISAN") {
    const bidQuoteId = pageSegment(linkUrl, sitePaths.bidding);
    if (bidQuoteId && uuidPattern.test(bidQuoteId)) return { href: biddingPagePath(bidQuoteId), label: "Xem yêu cầu báo giá" };
    if (linkUrl === sitePaths.retailOrders) return { href: sitePaths.retailOrders, label: "Xem đơn bán của xưởng" };
    if (linkUrl === sitePaths.workshop) return { href: sitePaths.workshop, label: "Xem hồ sơ xưởng" };
    return null;
  }

  if (role === "ADMIN") {
    if (linkUrl === sitePaths.wholesale) return { href: sitePaths.wholesale, label: "Mở điều phối đặt sỉ" };
    if (linkUrl === sitePaths.administration) return { href: sitePaths.administration, label: "Mở quản lý xưởng" };
    if (linkUrl === sitePaths.retailOrders) return { href: sitePaths.retailOrders, label: "Xem đơn bán lẻ" };
    return null;
  }

  return null;
}
