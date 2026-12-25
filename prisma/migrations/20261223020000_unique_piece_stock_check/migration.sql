ALTER TABLE "products" ADD CONSTRAINT "chk_products_unique_piece_stock" CHECK (NOT "is_unique_piece" OR "stock_quantity" <= 1);
