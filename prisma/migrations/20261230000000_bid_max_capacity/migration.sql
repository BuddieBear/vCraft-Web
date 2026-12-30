ALTER TABLE "bids"
  ADD COLUMN "max_capacity" INTEGER;

ALTER TABLE "bids"
  ADD CONSTRAINT "chk_bids_max_capacity_positive"
  CHECK ("max_capacity" IS NULL OR "max_capacity" >= 1);
