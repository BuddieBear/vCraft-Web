CREATE TABLE retail_payment_attempts (
    reference UUID PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES retail_orders(id) ON DELETE CASCADE,
    amount DECIMAL(12,2) NOT NULL CHECK (amount > 0 AND amount = FLOOR(amount)),
    currency VARCHAR(3) NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PAID', 'CANCELLED', 'FAILED', 'EXPIRED', 'PARTIALLY_REFUNDED', 'REFUNDED')),
    transaction_id VARCHAR(64) UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    settled_at TIMESTAMPTZ
);

CREATE INDEX idx_retail_payment_attempts_order ON retail_payment_attempts(order_id);
CREATE UNIQUE INDEX uq_retail_payment_attempts_pending
    ON retail_payment_attempts(order_id) WHERE status = 'PENDING';

CREATE TABLE retail_payment_refunds (
    reference UUID PRIMARY KEY,
    attempt_reference UUID NOT NULL REFERENCES retail_payment_attempts(reference) ON DELETE CASCADE,
    artisan_id UUID NOT NULL,
    amount DECIMAL(12,2) NOT NULL CHECK (amount > 0 AND amount = FLOOR(amount)),
    transaction_id VARCHAR(64) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (attempt_reference, artisan_id)
);
