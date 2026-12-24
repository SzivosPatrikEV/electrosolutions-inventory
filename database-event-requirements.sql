USE defaultdb;

CREATE TABLE IF NOT EXISTS event_requirements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  required_quantity INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_er_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT fk_er_product FOREIGN KEY (product_id) REFERENCES products(id),
  UNIQUE KEY uq_event_required_product (event_id, product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE event_products
  ADD COLUMN consumed_quantity INT UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE stock_movements
  MODIFY movement_type ENUM('dispatch','return','consume','stock_adjustment') NOT NULL;
