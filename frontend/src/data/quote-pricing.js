export function moneyCents(amount) {
  const [whole, fraction = ""] = String(amount).split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

export function allocatedPriceCents(fullPrice, quantity, requestedQuantity) {
  const divisor = BigInt(requestedQuantity);
  const numerator = moneyCents(fullPrice) * BigInt(quantity);
  return (numerator * 2n + divisor) / (2n * divisor);
}

export function decimalFromCents(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

const dayMs = 86_400_000;
const isoDay = value => new Date(value).toISOString().slice(0, 10);

/** Bids close on the cutoff; quotes without one close on the needed-by date. */
export const bidCutoff = quote => quote.bidDeadline ?? quote.deadline;

/** Work starts on the later of the acceptance date and the date the workshop can start. */
export function expectedDeliveryDate(acceptedOn, { proposedCompletionDays, earliestStartDate }) {
  const start = Math.max(Date.parse(acceptedOn), earliestStartDate ? Date.parse(isoDay(earliestStartDate)) : 0);
  const time = start + proposedCompletionDays * dayMs;
  return isoDay(Math.min(time, Date.parse("9999-12-31")));
}

export function daysLate(deliveryDate, neededBy) {
  return Math.max(0, Math.round((Date.parse(isoDay(deliveryDate)) - Date.parse(isoDay(neededBy))) / dayMs));
}
