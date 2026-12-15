CREATE TABLE images(id TEXT PRIMARY KEY,mime TEXT NOT NULL,data TEXT NOT NULL,owner_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX idx_images_owner ON images(owner_id);
ALTER TABLE courier_earnings ADD COLUMN paid_at TEXT;
