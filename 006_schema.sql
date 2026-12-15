-- مخزون ذرّي: أي خصم يهبط تحت الصفر يُجهض عملية الطلب كلها (D1 batch = معاملة واحدة)
CREATE TRIGGER trg_products_stock_nonneg BEFORE UPDATE OF stock ON products WHEN NEW.stock IS NOT NULL AND NEW.stock<0 BEGIN SELECT RAISE(ABORT,'out_of_stock'); END;
CREATE TRIGGER trg_products_stock_nonneg_ins BEFORE INSERT ON products WHEN NEW.stock IS NOT NULL AND NEW.stock<0 BEGIN SELECT RAISE(ABORT,'out_of_stock'); END;
-- حد استخدام الكوبون ذرّي أيضاً
CREATE TRIGGER trg_coupons_max_uses BEFORE UPDATE OF used ON coupons WHEN NEW.max_uses IS NOT NULL AND NEW.used>NEW.max_uses BEGIN SELECT RAISE(ABORT,'coupon_exhausted'); END;
-- إرجاع المخزون مرة واحدة فقط لكل طلب
ALTER TABLE orders ADD COLUMN stock_restored INTEGER NOT NULL DEFAULT 0;
-- رد المندوب على المهمة: pending | accepted | NULL
ALTER TABLE orders ADD COLUMN courier_response TEXT;
CREATE TABLE courier_rejections(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,courier_id TEXT NOT NULL,reason TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE payout_requests(id TEXT PRIMARY KEY,courier_id TEXT NOT NULL REFERENCES users(id),amount REAL NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','approved','rejected')),note TEXT,paid_amount REAL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,handled_at TEXT);
CREATE UNIQUE INDEX idx_payout_one_pending ON payout_requests(courier_id) WHERE status='pending';
