-- Names and units on pre-migration orders cannot be reconstructed reliably.
ALTER TABLE retail_order_items
    ADD COLUMN product_name_at_purchase VARCHAR(255),
    ADD COLUMN sale_unit_at_purchase sale_unit;
