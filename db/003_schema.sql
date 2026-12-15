ALTER TABLE orders ADD COLUMN customer_id TEXT;
ALTER TABLE orders ADD COLUMN offer_discount REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN coupon_discount REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN coupon_code TEXT;
ALTER TABLE merchant_settlements ADD COLUMN idem TEXT;
CREATE UNIQUE INDEX idx_settle_idem ON merchant_settlements(idem);
CREATE INDEX idx_orders_customer ON orders(customer_id);
