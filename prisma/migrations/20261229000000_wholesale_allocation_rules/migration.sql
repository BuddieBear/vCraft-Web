-- Additive only: NULL keeps the previous meaning for existing rows.
-- bid_deadline NULL: bids close on deadline (the needed-by date).
ALTER TABLE quotation_requests
    ADD COLUMN bid_deadline DATE,
    ADD COLUMN allocation_proposal JSONB,
    ADD CONSTRAINT bid_cutoff_not_after_needed_by CHECK (bid_deadline IS NULL OR bid_deadline <= deadline),
    ADD CONSTRAINT allocation_proposal_before_assignment CHECK (allocation_proposal IS NULL OR status = 'BUYER_ACCEPTED');

ALTER TABLE bids
    ADD COLUMN max_quantity INTEGER,
    ADD COLUMN earliest_start_date DATE,
    ADD CONSTRAINT positive_bid_capacity CHECK (max_quantity IS NULL OR max_quantity > 0);

ALTER TABLE order_assignments
    ADD COLUMN expected_delivery_date DATE;
