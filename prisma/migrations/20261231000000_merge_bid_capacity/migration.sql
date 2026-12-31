-- 20261230000000 added bids.max_capacity; max_quantity (20261229000000) is the one capacity field.
UPDATE bids SET max_quantity = max_capacity WHERE max_quantity IS NULL AND max_capacity IS NOT NULL;

ALTER TABLE bids
    DROP CONSTRAINT chk_bids_max_capacity_positive,
    DROP COLUMN max_capacity;
