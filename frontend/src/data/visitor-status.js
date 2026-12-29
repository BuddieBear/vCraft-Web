// Workshops only have an accept-visitors flag and free-text hours, so nothing here may say a place is open right now.
export const VISITORS_ACCEPTED = "Có nhận khách";

export function acceptsVisitors(workshop) {
  return workshop?.visitorStatusUnknown !== true && workshop?.isOpenForVisitors === true;
}

export function visitorBadgeState(workshop) {
  if (workshop?.visitorStatusUnknown === true) return { className: "is-unknown", label: "Chưa xác minh lịch đón khách" };
  if (acceptsVisitors(workshop)) return { className: "is-open", label: VISITORS_ACCEPTED };
  return { className: "is-closed", label: "Hiện không nhận khách" };
}

// `openingHours` is what a workshop entered as "Giờ tham quan". Contact hours are never visiting hours.
export function visitSchedule(workshop) {
  if (!acceptsVisitors(workshop)) return "";
  const hours = workshop.openingHours?.trim();
  return hours ? "Giờ tham quan: " + hours : "Chưa công bố lịch tham quan";
}

export function visitorText(workshop) {
  return [visitorBadgeState(workshop).label, visitSchedule(workshop)].filter(Boolean).join(" · ");
}
