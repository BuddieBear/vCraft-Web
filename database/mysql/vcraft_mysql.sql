-- vCraft • MySQL 8.0.43 / InnoDB. Khởi tạo trong schema TRỐNG do người chạy chọn.
-- Dùng mysql --database=<schema> và dừng ở lỗi đầu tiên. DDL tự commit.
-- Không dùng --force. Nếu import dở, tạo schema trống khác để chạy lại.
-- Đối chiếu cấu trúc với 22 migration đến 20261220000400_retail_payments.
SET NAMES utf8mb4 COLLATE utf8mb4_0900_as_cs;
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';
SET SESSION foreign_key_checks = 1;

CREATE TABLE users (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `email` VARCHAR(255) COLLATE utf8mb4_0900_bin NOT NULL,
    `password_hash` VARCHAR(255) COLLATE utf8mb4_0900_bin NOT NULL,
    `full_name` VARCHAR(120) NOT NULL,
    `phone` VARCHAR(20) NULL,
    `role` ENUM('ADMIN', 'ARTISAN', 'BUYER') NOT NULL DEFAULT 'BUYER',
    `avatar_url` VARCHAR(500) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `username` VARCHAR(32) COLLATE utf8mb4_0900_bin NULL,
    PRIMARY KEY (id),
    UNIQUE KEY users_email_key (email),
    CHECK (is_active IN (0, 1)),
    CONSTRAINT chk_users_username_format CHECK (REGEXP_LIKE(username, '^[a-z0-9][a-z0-9_.-]{2,31}$', 'c') AND NOT REGEXP_LIKE(username, '[^a-z0-9_.-]', 'c')),
    KEY idx_users_created_at (created_at DESC),
    KEY idx_users_role (role),
    UNIQUE KEY users_username_key (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE artisan_profiles (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `workshop_name` VARCHAR(200) NOT NULL,
    `artisan_title` VARCHAR(150) NULL,
    `family_history` LONGTEXT NULL,
    `experience_years` SMALLINT NULL,
    `address` VARCHAR(255) NOT NULL,
    `latitude` DECIMAL(10,7) NOT NULL,
    `longitude` DECIMAL(10,7) NOT NULL,
    `opening_hours` VARCHAR(100) NOT NULL DEFAULT '08:00 - 18:00 (Hàng ngày)',
    `is_open_for_visitors` BOOLEAN NOT NULL DEFAULT true,
    `cover_image_url` VARCHAR(500) NULL,
    `gallery_images` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    `verification_status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
    `verified_at` DATETIME(3) NULL,
    `average_rating` DECIMAL(3,2) NOT NULL DEFAULT 5.00,
    `total_reviews` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `is_suspended` BOOLEAN NOT NULL DEFAULT false,
    `review_version` INTEGER NOT NULL DEFAULT 0,
    `pending_identity` JSON NULL,
    `rejection_reason` VARCHAR(2000) NULL,
    rating_sum BIGINT NOT NULL DEFAULT 0 COMMENT 'Tổng điểm chính xác để cập nhật đồng thời',
    PRIMARY KEY (id),
    UNIQUE KEY artisan_profiles_user_id_key (user_id),
    CHECK (is_open_for_visitors IN (0, 1)),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', gallery_images)),
    CHECK (is_suspended IN (0, 1)),
    CHECK (experience_years >= 0),
    CHECK ((average_rating >= 1.00) AND (average_rating <= 5.00)),
    CHECK (total_reviews >= 0),
    CHECK (rating_sum BETWEEN total_reviews AND 5 * total_reviews),
    CHECK (average_rating = COALESCE(ROUND(CAST(rating_sum AS DECIMAL(32, 14)) / NULLIF(total_reviews, 0), 2), 5.00)),
    CONSTRAINT chk_artisan_suspension_requires_approval CHECK ((NOT is_suspended) OR (verification_status = 'APPROVED')),
    KEY idx_artisan_name_search (workshop_name),
    KEY idx_artisan_profiles_map (is_open_for_visitors, latitude, longitude),
    KEY idx_artisan_profiles_status (verification_status),
    CONSTRAINT artisan_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE artisan_certificates (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `issuing_authority` VARCHAR(200) NOT NULL,
    `issued_year` SMALLINT NOT NULL,
    `certificate_image_url` VARCHAR(500) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_certificates_artisan (artisan_id),
    CONSTRAINT artisan_certificates_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE categories (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `name` VARCHAR(100) NOT NULL,
    `slug` VARCHAR(120) COLLATE utf8mb4_0900_bin NOT NULL,
    `description` LONGTEXT NULL,
    `thumbnail_url` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY categories_name_key (name),
    UNIQUE KEY categories_slug_key (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE products (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `category_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    `name` VARCHAR(255) NOT NULL,
    `slug` VARCHAR(280) COLLATE utf8mb4_0900_bin NOT NULL,
    `weave_type` ENUM('LUA_VAN', 'LUA_GAM', 'LUA_SATIN', 'LUA_TWILL', 'LUA_TO_TAM_THO', 'PHU_KIEN_LUA') NOT NULL DEFAULT 'LUA_VAN',
    `raw_material` VARCHAR(150) NOT NULL DEFAULT 'Tơ tằm',
    `description` LONGTEXT NULL,
    `cultural_story` LONGTEXT NULL,
    `price` DECIMAL(12,2) NULL,
    `stock_quantity` INTEGER NOT NULL DEFAULT 0,
    `media_urls` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    `is_unique_piece` BOOLEAN NOT NULL DEFAULT false,
    `is_published` BOOLEAN NOT NULL DEFAULT true,
    `average_rating` DECIMAL(3,2) NOT NULL DEFAULT 5.00,
    `total_reviews` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `pricing_mode` ENUM('FIXED', 'CONTACT') NOT NULL DEFAULT 'FIXED',
    `sale_unit` ENUM('METER', 'PIECE', 'SET', 'BOX') NOT NULL DEFAULT 'PIECE',
    `production_steps` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    `revision` INTEGER NOT NULL DEFAULT 0,
    rating_sum BIGINT NOT NULL DEFAULT 0 COMMENT 'Tổng điểm chính xác để cập nhật đồng thời',
    PRIMARY KEY (id),
    UNIQUE KEY products_slug_key (slug),
    UNIQUE KEY uq_products_id_artisan (id, artisan_id),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', media_urls)),
    CHECK (is_unique_piece IN (0, 1)),
    CHECK (is_published IN (0, 1)),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', production_steps)),
    CHECK (price >= 0),
    CHECK (stock_quantity >= 0),
    CHECK ((average_rating >= 1.00) AND (average_rating <= 5.00)),
    CHECK (total_reviews >= 0),
    CHECK (rating_sum BETWEEN total_reviews AND 5 * total_reviews),
    CHECK (average_rating = COALESCE(ROUND(CAST(rating_sum AS DECIMAL(32, 14)) / NULLIF(total_reviews, 0), 2), 5.00)),
    CONSTRAINT chk_products_pricing_mode CHECK (((pricing_mode = 'FIXED') AND (price IS NOT NULL)) OR ((pricing_mode = 'CONTACT') AND (price IS NULL))),
    CONSTRAINT chk_product_production_steps CHECK (JSON_LENGTH(production_steps) <= 12),
    CONSTRAINT chk_products_unique_piece_stock CHECK (is_unique_piece = 0 OR stock_quantity <= 1),
    KEY idx_products_artisan (artisan_id),
    KEY idx_products_category (category_id),
    KEY idx_products_name_search (name),
    KEY idx_products_price (price),
    KEY idx_products_published (is_published),
    CONSTRAINT products_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE RESTRICT,
    CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE quotation_requests (
    `cancelled_from_draft` BOOLEAN NOT NULL DEFAULT FALSE,
    `closure_proposal` JSON,
    `closure_reason` VARCHAR(500),
    `follow_up_reason` VARCHAR(500),
    `revision` INTEGER NOT NULL DEFAULT 0,
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `buyer_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `target_artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    `title` VARCHAR(255) NOT NULL,
    `specifications` LONGTEXT NOT NULL,
    `target_quantity` INTEGER NOT NULL,
    `max_budget` DECIMAL(14,2) NULL,
    `preferred_weave_type` ENUM('LUA_VAN', 'LUA_GAM', 'LUA_SATIN', 'LUA_TWILL', 'LUA_TO_TAM_THO', 'PHU_KIEN_LUA') NULL,
    `deadline` DATE NOT NULL,
    `bid_deadline` DATE NULL,
    `allocation_proposal` JSON,
    `attachment_urls` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    `status` ENUM('DRAFT', 'PENDING_DISPATCH', 'SENT_TO_ARTISANS', 'ARTISANS_BIDDING', 'BUYER_ACCEPTED', 'IN_PRODUCTION', 'DELIVERED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_quotes_id_buyer (id, buyer_id),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', attachment_urls)),
    CHECK (target_quantity > 0),
    CHECK ((max_budget IS NULL) OR (max_budget > 0)),
    CHECK ((bid_deadline IS NULL) OR (bid_deadline <= deadline)),
    KEY idx_quotes_buyer (buyer_id),
    KEY idx_quotes_deadline (deadline),
    KEY idx_quotes_status (status),
    KEY idx_quotes_target_artisan (target_artisan_id),
    CONSTRAINT quotation_requests_buyer_id_fkey FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT quotation_requests_target_artisan_id_fkey FOREIGN KEY (target_artisan_id) REFERENCES artisan_profiles(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE bids (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `quotation_request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `proposed_price` DECIMAL(12,2) NOT NULL,
    `proposed_completion_days` INTEGER NOT NULL,
    `max_quantity` INTEGER NULL,
    `earliest_start_date` DATE NULL,
    `note` LONGTEXT NULL,
    `sample_images` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    `status` ENUM('SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN') NOT NULL DEFAULT 'SUBMITTED',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `revision` INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_artisan_bid (quotation_request_id, artisan_id),
    UNIQUE KEY uq_bids_id_quote_artisan (id, quotation_request_id, artisan_id),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', sample_images)),
    CHECK (proposed_price > 0),
    CHECK (proposed_completion_days > 0),
    CHECK ((max_quantity IS NULL) OR (max_quantity > 0)),
    KEY idx_bids_artisan (artisan_id),
    CONSTRAINT bids_quotation_request_id_fkey FOREIGN KEY (quotation_request_id) REFERENCES quotation_requests(id) ON DELETE CASCADE,
    CONSTRAINT bids_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE order_assignments (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `quotation_request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `bid_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `allocated_quantity` INTEGER NOT NULL,
    `agreed_price` DECIMAL(12,2) NOT NULL,
    `expected_delivery_date` DATE NULL,
    `status` ENUM('ASSIGNED', 'IN_PRODUCTION', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'ASSIGNED',
    `started_at` DATETIME(3) NULL,
    `completed_at` DATETIME(3) NULL,
    `notes` LONGTEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY order_assignments_bid_id_key (bid_id),
    UNIQUE KEY uq_assignments_id_artisan (id, artisan_id),
    CHECK (allocated_quantity > 0),
    CHECK (agreed_price > 0),
    KEY idx_assignments_artisan (artisan_id),
    KEY idx_assignments_quote (quotation_request_id),
    CONSTRAINT order_assignments_quotation_request_id_fkey FOREIGN KEY (quotation_request_id) REFERENCES quotation_requests(id) ON DELETE RESTRICT,
    CONSTRAINT order_assignments_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE RESTRICT,
    CONSTRAINT order_assignments_bid_id_fkey FOREIGN KEY (bid_id) REFERENCES bids(id) ON DELETE RESTRICT,
    CONSTRAINT fk_assignment_bid_quote_artisan FOREIGN KEY (bid_id, quotation_request_id, artisan_id) REFERENCES bids(id, quotation_request_id, artisan_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE product_batches (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `product_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `order_assignment_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    `batch_code` VARCHAR(50) COLLATE utf8mb4_0900_bin NOT NULL,
    `qr_code_url` VARCHAR(500) NOT NULL,
    `started_at` DATE NOT NULL DEFAULT (CURRENT_DATE),
    `completed_at` DATE NULL,
    `total_quantity` INTEGER NOT NULL,
    `status` ENUM('PLANNING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'IN_PROGRESS',
    `is_hidden` BOOLEAN NOT NULL DEFAULT false,
    `hidden_reason` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `production_steps` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    PRIMARY KEY (id),
    UNIQUE KEY product_batches_batch_code_key (batch_code),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', production_steps)),
    CHECK (total_quantity > 0),
    CONSTRAINT chk_batch_production_steps CHECK (JSON_LENGTH(production_steps) <= 12),
    CONSTRAINT product_batches_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
    CONSTRAINT product_batches_order_assignment_id_fkey FOREIGN KEY (order_assignment_id) REFERENCES order_assignments(id),
    CONSTRAINT fk_batch_product_artisan FOREIGN KEY (product_id, artisan_id) REFERENCES products(id, artisan_id),
    CONSTRAINT fk_batch_assignment_artisan FOREIGN KEY (order_assignment_id, artisan_id) REFERENCES order_assignments(id, artisan_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE batch_logs (
    `revision` INTEGER NOT NULL DEFAULT 0,
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `batch_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `stage` ENUM('UOM_TO', 'MAC_CUI', 'DET_LUA', 'NHUOM_MAU', 'CAN_LANG', 'CUSTOM') NOT NULL,
    `stage_title` VARCHAR(150) NOT NULL,
    `description` LONGTEXT NOT NULL,
    `evidence_image_urls` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    `logged_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `step_order` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', evidence_image_urls)),
    CONSTRAINT chk_batch_log_step_order CHECK ((step_order >= 1) AND (step_order <= 12)),
    UNIQUE KEY uq_batch_log_step_order (batch_id, step_order),
    CONSTRAINT batch_logs_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES product_batches(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE cart_items (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `product_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_user_product_cart (user_id, product_id),
    CHECK (quantity > 0),
    CONSTRAINT cart_items_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT cart_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE retail_orders (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `order_code` VARCHAR(30) COLLATE utf8mb4_0900_bin NOT NULL,
    `buyer_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `recipient_name` VARCHAR(120) NOT NULL,
    `recipient_phone` VARCHAR(20) NOT NULL,
    `shipping_address` LONGTEXT NOT NULL,
    `shipping_note` LONGTEXT NULL,
    `total_amount` DECIMAL(12,2) NOT NULL,
    `payment_method` ENUM('COD', 'BANK_TRANSFER', 'VNPAY', 'MOMO') NOT NULL DEFAULT 'COD',
    `payment_status` ENUM('UNPAID', 'PAID', 'REFUNDED') NOT NULL DEFAULT 'UNPAID',
    `payment_instructions` JSON NULL,
    `transfer_reconciliation` JSON NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'SHIPPING', 'DELIVERED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY retail_orders_order_code_key (order_code),
    UNIQUE KEY uq_retail_orders_id_buyer (id, buyer_id),
    CHECK (total_amount >= 0),
    KEY idx_retail_orders_buyer (buyer_id),
    KEY idx_retail_orders_created (created_at DESC),
    KEY idx_retail_orders_status (status),
    CONSTRAINT retail_orders_buyer_id_fkey FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE retail_payment_attempts (
    `reference` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `order_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `amount` DECIMAL(12,2) NOT NULL,
    `currency` VARCHAR(3) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'VND',
    `status` VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'PENDING',
    `transaction_id` VARCHAR(64) COLLATE utf8mb4_0900_bin NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    `settled_at` DATETIME(3) NULL,
    pending_order_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(status = 'PENDING', order_id, NULL)) VIRTUAL,
    PRIMARY KEY (reference),
    CHECK (REGEXP_LIKE(reference, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    CHECK (amount > 0 AND amount = FLOOR(amount)),
    CHECK (currency = 'VND'),
    CHECK (status IN ('PENDING', 'PAID', 'CANCELLED', 'FAILED', 'EXPIRED', 'PARTIALLY_REFUNDED', 'REFUNDED')),
    UNIQUE KEY retail_payment_attempts_transaction_id_key (transaction_id),
    UNIQUE KEY uq_retail_payment_attempts_pending (pending_order_id),
    KEY idx_retail_payment_attempts_order (order_id),
    CONSTRAINT retail_payment_attempts_order_id_fkey FOREIGN KEY (order_id) REFERENCES retail_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE retail_payment_refunds (
    `reference` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `attempt_reference` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `amount` DECIMAL(12,2) NOT NULL,
    `transaction_id` VARCHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (reference),
    CHECK (REGEXP_LIKE(reference, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    CHECK (REGEXP_LIKE(artisan_id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    CHECK (amount > 0 AND amount = FLOOR(amount)),
    UNIQUE KEY retail_payment_refunds_transaction_id_key (transaction_id),
    UNIQUE KEY retail_payment_refunds_attempt_reference_artisan_id_key (attempt_reference, artisan_id),
    CONSTRAINT retail_payment_refunds_attempt_reference_fkey FOREIGN KEY (attempt_reference) REFERENCES retail_payment_attempts(reference) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE retail_order_items (
    `product_name_at_purchase` VARCHAR(255) NULL,
    `sale_unit_at_purchase` ENUM('METER','PIECE','SET','BOX') NULL,
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `order_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `product_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `quantity` INTEGER NOT NULL,
    `unit_price` DECIMAL(12,2) NOT NULL,
    `subtotal` DECIMAL(12,2) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    CHECK (quantity > 0),
    CHECK (unit_price >= 0),
    CHECK (subtotal >= 0),
    KEY idx_retail_order_items_artisan (artisan_id),
    KEY idx_retail_order_items_order (order_id),
    CONSTRAINT retail_order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES retail_orders(id) ON DELETE CASCADE,
    CONSTRAINT retail_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
    CONSTRAINT retail_order_items_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE RESTRICT,
    CONSTRAINT fk_order_item_product_artisan FOREIGN KEY (product_id, artisan_id) REFERENCES products(id, artisan_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE retail_item_lots (
    `item_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `batch_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `quantity` INT NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (item_id, batch_id),
    KEY idx_retail_item_lots_batch (batch_id),
    FOREIGN KEY (item_id) REFERENCES retail_order_items(id) ON DELETE CASCADE,
    FOREIGN KEY (batch_id) REFERENCES product_batches(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE reviews (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `buyer_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `target_type` ENUM('PRODUCT', 'ARTISAN') NOT NULL DEFAULT 'PRODUCT',
    `product_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `retail_order_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    `quotation_request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    `rating` SMALLINT NOT NULL,
    `comment` LONGTEXT NOT NULL,
    `media_urls` JSON NOT NULL DEFAULT (JSON_ARRAY()),
    `is_verified_purchase` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    reviewed_artisan_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(target_type = 'ARTISAN', artisan_id, NULL)) VIRTUAL,
    PRIMARY KEY (id),
    CHECK (JSON_SCHEMA_VALID('{"type":"array","items":{"type":"string"}}', media_urls)),
    CHECK (is_verified_purchase IN (0, 1)),
    CHECK ((rating >= 1) AND (rating <= 5)),
    CONSTRAINT chk_review_target CHECK (((target_type = 'PRODUCT') AND (product_id IS NOT NULL)) OR ((target_type = 'ARTISAN') AND (product_id IS NULL))),
    CONSTRAINT chk_review_single_order CHECK ((retail_order_id IS NULL) OR (quotation_request_id IS NULL)),
    CONSTRAINT chk_verified_review_order CHECK ((NOT is_verified_purchase) OR (retail_order_id IS NOT NULL) OR (quotation_request_id IS NOT NULL)),
    KEY idx_reviews_artisan (artisan_id),
    UNIQUE KEY uq_review_quote_artisan (buyer_id, quotation_request_id, reviewed_artisan_id),
    UNIQUE KEY uq_review_quote_product (buyer_id, quotation_request_id, product_id),
    UNIQUE KEY uq_review_retail_artisan (buyer_id, retail_order_id, reviewed_artisan_id),
    UNIQUE KEY uq_review_retail_product (buyer_id, retail_order_id, product_id),
    CONSTRAINT reviews_buyer_id_fkey FOREIGN KEY (buyer_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT reviews_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT reviews_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE CASCADE,
    CONSTRAINT reviews_retail_order_id_fkey FOREIGN KEY (retail_order_id) REFERENCES retail_orders(id),
    CONSTRAINT reviews_quotation_request_id_fkey FOREIGN KEY (quotation_request_id) REFERENCES quotation_requests(id),
    CONSTRAINT fk_review_product_artisan FOREIGN KEY (product_id, artisan_id) REFERENCES products(id, artisan_id) ON DELETE CASCADE,
    CONSTRAINT fk_review_retail_buyer FOREIGN KEY (retail_order_id, buyer_id) REFERENCES retail_orders(id, buyer_id),
    CONSTRAINT fk_review_quote_buyer FOREIGN KEY (quotation_request_id, buyer_id) REFERENCES quotation_requests(id, buyer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE notifications (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `message` LONGTEXT NOT NULL,
    `type` ENUM('SYSTEM', 'QUOTE_REQUEST', 'BID_RECEIVED', 'BID_ACCEPTED', 'ORDER_STATUS', 'COMMUNITY_NEWS') NOT NULL DEFAULT 'SYSTEM',
    `link_url` VARCHAR(500) NULL,
    `is_read` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    CHECK (is_read IN (0, 1)),
    KEY idx_notifications_user_unread (user_id, is_read, created_at DESC),
    CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE community_news (
    `revision` INTEGER NOT NULL DEFAULT 0,
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `author_admin_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `title` VARCHAR(255) NOT NULL,
    `slug` VARCHAR(280) COLLATE utf8mb4_0900_bin NOT NULL,
    `category` ENUM('PRICE_ANNOUNCEMENT', 'POWER_OUTAGE', 'POLICY_SUPPORT', 'FESTIVAL_EVENT') NOT NULL,
    `content` LONGTEXT NOT NULL,
    `thumbnail_url` VARCHAR(500) NULL,
    `is_pinned` BOOLEAN NOT NULL DEFAULT false,
    `published_at` DATETIME(3) NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY community_news_slug_key (slug),
    CHECK (is_pinned IN (0, 1)),
    KEY idx_news_category (category),
    KEY idx_news_pinned (is_pinned, published_at DESC),
    CONSTRAINT community_news_author_admin_id_fkey FOREIGN KEY (author_admin_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE audit_logs (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    `action` VARCHAR(100) NOT NULL,
    `target_table` VARCHAR(100) NOT NULL,
    `target_record_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    CHECK (REGEXP_LIKE(target_record_id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `metadata` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_audit_created (created_at DESC),
    KEY idx_audit_user (user_id),
    CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE quote_recipients (
    `quotation_request_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (quotation_request_id, artisan_id),
    KEY idx_quote_recipients_artisan (artisan_id),
    CONSTRAINT quote_recipients_quotation_request_id_fkey FOREIGN KEY (quotation_request_id) REFERENCES quotation_requests(id) ON DELETE CASCADE,
    CONSTRAINT quote_recipients_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE auth_sessions (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `jti` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    CHECK (REGEXP_LIKE(jti, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY auth_sessions_jti_key (jti),
    KEY idx_auth_sessions_expires (expires_at),
    KEY idx_auth_sessions_user_active (user_id, revoked_at),
    CONSTRAINT auth_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE password_reset_tokens (
    `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()),
    CHECK (REGEXP_LIKE(id, '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', 'c')),
    `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `token_hash` VARCHAR(128) COLLATE utf8mb4_0900_bin NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_password_reset_user_expiry (user_id, expires_at),
    UNIQUE KEY password_reset_tokens_token_hash_key (token_hash),
    CONSTRAINT password_reset_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE retail_fulfillments (
    `order_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `artisan_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    `status` ENUM('PENDING', 'CONFIRMED', 'SHIPPING', 'DELIVERED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `payment_status` ENUM('UNPAID', 'PAID', 'REFUNDED') NOT NULL DEFAULT 'UNPAID',
    PRIMARY KEY (order_id, artisan_id),
    KEY idx_retail_fulfillments_artisan_status (artisan_id, status),
    CONSTRAINT retail_fulfillments_order_id_fkey FOREIGN KEY (order_id) REFERENCES retail_orders(id) ON DELETE CASCADE,
    CONSTRAINT retail_fulfillments_artisan_id_fkey FOREIGN KEY (artisan_id) REFERENCES artisan_profiles(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE private_legacy_images (
    `filename` VARCHAR(41) COLLATE utf8mb4_0900_bin NOT NULL,
    PRIMARY KEY (filename)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

CREATE TABLE product_slug_aliases (
    `slug` VARCHAR(280) COLLATE utf8mb4_0900_bin NOT NULL,
    `product_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (slug),
    KEY product_slug_aliases_product_id_idx (product_id),
    CONSTRAINT product_slug_aliases_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_cs;

-- MySQL không hỗ trợ SET NULL cho riêng một cột trong khóa ngoại ghép.
-- Bỏ liên kết trước khi xóa cha. CHECK trên reviews giữ bằng chứng đã xác minh.
CREATE TRIGGER detach_assignment BEFORE DELETE ON order_assignments FOR EACH ROW
    UPDATE product_batches SET order_assignment_id = NULL WHERE order_assignment_id = OLD.id;

CREATE TRIGGER detach_retail BEFORE DELETE ON retail_orders FOR EACH ROW
    UPDATE reviews SET retail_order_id = NULL WHERE retail_order_id = OLD.id;

CREATE TRIGGER detach_quote BEFORE DELETE ON quotation_requests FOR EACH ROW
    UPDATE reviews SET quotation_request_id = NULL WHERE quotation_request_id = OLD.id;

DELIMITER //
CREATE TRIGGER batch_owner_insert BEFORE INSERT ON product_batches FOR EACH ROW
BEGIN
    SET NEW.artisan_id = (SELECT artisan_id FROM products WHERE id = NEW.product_id);
END//

CREATE TRIGGER batch_owner_update BEFORE UPDATE ON product_batches FOR EACH ROW
BEGIN
    IF NEW.product_id <> OLD.product_id THEN
        SET NEW.artisan_id = (SELECT artisan_id FROM products WHERE id = NEW.product_id);
    END IF;
END//

CREATE TRIGGER reserve_slug_insert AFTER INSERT ON products FOR EACH ROW
BEGIN
    INSERT INTO product_slug_aliases (slug, product_id) VALUES (NEW.slug, NEW.id);
END//

CREATE TRIGGER reserve_slug_update AFTER UPDATE ON products FOR EACH ROW
BEGIN
    IF NEW.slug <> OLD.slug THEN
        INSERT INTO product_slug_aliases (slug, product_id) VALUES (NEW.slug, NEW.id)
        ON DUPLICATE KEY UPDATE product_id = product_id;
        IF NOT EXISTS (SELECT 1 FROM product_slug_aliases WHERE slug = NEW.slug AND product_id = NEW.id FOR SHARE) THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Product slug is reserved';
        END IF;
    END IF;
END//

-- Cộng/trừ trực tiếp trên hàng đích đang khóa. Không suy ra tổng từ trung bình đã làm tròn.
CREATE PROCEDURE adjust_rating(IN workshop CHAR(36) CHARACTER SET ascii, IN item CHAR(36) CHARACTER SET ascii,
                               IN points BIGINT, IN amount INT)
BEGIN
    UPDATE artisan_profiles
    SET average_rating = COALESCE(ROUND(CAST(rating_sum + points AS DECIMAL(32, 14)) / NULLIF(total_reviews + amount, 0), 2), 5.00),
        rating_sum = rating_sum + points, total_reviews = total_reviews + amount
    WHERE id = workshop;
    IF item IS NOT NULL THEN
        UPDATE products
        SET average_rating = COALESCE(ROUND(CAST(rating_sum + points AS DECIMAL(32, 14)) / NULLIF(total_reviews + amount, 0), 2), 5.00),
            rating_sum = rating_sum + points, total_reviews = total_reviews + amount
        WHERE id = item;
    END IF;
END//

CREATE TRIGGER review_added AFTER INSERT ON reviews FOR EACH ROW
    CALL adjust_rating(NEW.artisan_id, NEW.product_id, NEW.rating, 1)//

CREATE TRIGGER review_removed AFTER DELETE ON reviews FOR EACH ROW
    CALL adjust_rating(OLD.artisan_id, OLD.product_id, -OLD.rating, -1)//

CREATE TRIGGER review_changed AFTER UPDATE ON reviews FOR EACH ROW
BEGIN
    IF OLD.artisan_id <> NEW.artisan_id OR NOT (OLD.product_id <=> NEW.product_id) THEN
        CALL adjust_rating(OLD.artisan_id, OLD.product_id, -OLD.rating, -1);
        CALL adjust_rating(NEW.artisan_id, NEW.product_id, NEW.rating, 1);
    ELSEIF OLD.rating <> NEW.rating THEN
        CALL adjust_rating(NEW.artisan_id, NEW.product_id, NEW.rating - OLD.rating, 0);
    END IF;
END//

-- InnoDB không chạy trigger của bảng con khi CASCADE.
CREATE TRIGGER remove_buyer_reviews BEFORE DELETE ON users FOR EACH ROW
    DELETE FROM reviews WHERE buyer_id = OLD.id//

CREATE TRIGGER remove_product_ratings BEFORE DELETE ON products FOR EACH ROW
BEGIN
    IF OLD.total_reviews > 0 THEN
        CALL adjust_rating(OLD.artisan_id, NULL, -OLD.rating_sum, -OLD.total_reviews);
    END IF;
END//
DELIMITER ;

-- Dữ liệu minh họa tổng hợp, tài khoản không có mật khẩu đăng nhập.
START TRANSACTION;
SET @buyer = UUID(), @seller = UUID(), @admin = UUID(), @workshop = UUID(), @category = UUID();
SET @product = UUID(), @batch = UUID(), @quote = UUID(), @bid = UUID(), @retail = UUID();

INSERT INTO users (id, email, username, password_hash, full_name, role) VALUES
    (@buyer, 'buyer@example.invalid', 'demo.buyer', '!', 'Khách mẫu', 'BUYER'),
    (@seller, 'seller@example.invalid', 'demo.seller', '!', 'Nghệ nhân mẫu', 'ARTISAN'),
    (@admin, 'admin@example.invalid', 'demo.admin', '!', 'Quản trị mẫu', 'ADMIN');

INSERT INTO artisan_profiles (id, user_id, workshop_name, address, latitude, longitude, verification_status)
VALUES (@workshop, @seller, 'Xưởng minh họa', 'Nha Xá', 20.631, 105.957, 'APPROVED');
INSERT INTO categories (id, name, slug) VALUES (@category, 'Lụa tơ tằm', 'lua-to-tam');
INSERT INTO products (id, artisan_id, category_id, name, slug, price, stock_quantity, production_steps)
VALUES (@product, @workshop, @category, 'Lụa hồng đất', 'hong-dat', 690000, 8, JSON_ARRAY('Dệt lụa', 'Nhuộm màu'));
INSERT INTO products (artisan_id, category_id, name, slug, pricing_mode)
VALUES (@workshop, @category, 'Hộp nắng', 'hop-nang', 'CONTACT');
INSERT INTO product_batches (id, product_id, artisan_id, batch_code, qr_code_url, total_quantity, production_steps)
VALUES (@batch, @product, @workshop, 'DEMO-93', '/nhat-ky-lo', 10, JSON_ARRAY('Dệt lụa', 'Nhuộm màu'));
INSERT INTO batch_logs (batch_id, stage, stage_title, description, step_order)
VALUES (@batch, 'DET_LUA', 'Dệt lụa', 'Dệt thử trên khung', 1);

INSERT INTO quotation_requests (id, buyer_id, title, specifications, target_quantity, deadline, status, target_artisan_id)
VALUES (@quote, @buyer, 'Đặt lụa', 'Lụa trơn', 20, CURRENT_DATE + INTERVAL 30 DAY, 'ARTISANS_BIDDING', @workshop);
INSERT INTO quote_recipients (quotation_request_id, artisan_id) VALUES (@quote, @workshop);
INSERT INTO bids (id, quotation_request_id, artisan_id, proposed_price, proposed_completion_days)
VALUES (@bid, @quote, @workshop, 12000000, 14);
INSERT INTO retail_orders (id, order_code, buyer_id, recipient_name, recipient_phone, shipping_address, total_amount, status)
VALUES (@retail, 'DEMO-ORDER', @buyer, 'Người nhận mẫu', '0000000000', 'Địa chỉ minh họa', 690000, 'DELIVERED');
INSERT INTO retail_fulfillments (order_id, artisan_id, status) VALUES (@retail, @workshop, 'DELIVERED');
INSERT INTO retail_order_items (order_id, product_id, artisan_id, quantity, unit_price, subtotal)
VALUES (@retail, @product, @workshop, 1, 690000, 690000);
INSERT INTO community_news (author_admin_id, title, slug, category, content, published_at) VALUES
    (@admin, 'Ngày hội lụa', 'ngay-hoi-lua', 'FESTIVAL_EVENT', 'Giới thiệu nghề dệt lụa.', CURRENT_TIMESTAMP),
    (@admin, 'Bản nháp', 'ban-nhap', 'POLICY_SUPPORT', 'Đang biên tập.', NULL),
    (@admin, 'Tin hẹn giờ', 'tin-hen-gio', 'FESTIVAL_EVENT', 'Lịch dự kiến.', CURRENT_TIMESTAMP + INTERVAL 1 DAY);
COMMIT;
