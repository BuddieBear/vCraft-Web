ALTER TABLE "retail_orders"
    ADD COLUMN "payment_instructions" JSONB,
    ADD COLUMN "transfer_reconciliation" JSONB;
