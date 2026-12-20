-- Historical orders have no reliable lot assignment.
CREATE TABLE retail_item_lots (
    item_id UUID NOT NULL REFERENCES retail_order_items(id) ON DELETE CASCADE,
    batch_id UUID NOT NULL REFERENCES product_batches(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (item_id, batch_id)
);
CREATE INDEX idx_retail_item_lots_batch ON retail_item_lots(batch_id);
