export function affectedWorkshops({ bids, assignments }) {
    const unavailable = new Set(bids.filter(bid => bid.status === "ACCEPTED" && !bid.available)
        .map(bid => bid.artisanId));
    if (!assignments.length) return [...unavailable];
    return assignments.filter(row => unavailable.has(row.artisanId)
        && !["COMPLETED", "CANCELLED"].includes(row.status)).map(row => row.artisanId);
}

export function interventionFor(quote) {
    if (quote.status === "PENDING_DISPATCH") return "CLOSE";
    if (!["BUYER_ACCEPTED", "IN_PRODUCTION"].includes(quote.status)
        || quote.closureProposal || !affectedWorkshops(quote).length) return null;
    if (quote.assignments.length) return "FOLLOW_UP";
    return quote.status === "BUYER_ACCEPTED" ? "PROPOSE" : null;
}
