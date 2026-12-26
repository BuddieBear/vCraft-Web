ALTER TABLE quotation_requests
    ADD COLUMN cancelled_from_draft BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN closure_proposal JSONB,
    ADD COLUMN closure_reason VARCHAR(500),
    ADD COLUMN follow_up_reason VARCHAR(500),
    ADD CONSTRAINT private_cancellation CHECK (NOT cancelled_from_draft OR status = 'CANCELLED'),
    ADD CONSTRAINT proposal_before_assignment CHECK (closure_proposal IS NULL OR status = 'BUYER_ACCEPTED');
