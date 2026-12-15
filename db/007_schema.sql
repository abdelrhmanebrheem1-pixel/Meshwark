-- إدارة الصلاحيات وسجل التدقيق
ALTER TABLE users ADD COLUMN permissions TEXT;
CREATE TABLE IF NOT EXISTS audit_logs(
 id TEXT PRIMARY KEY, actor_id TEXT, actor_name TEXT, action TEXT NOT NULL,
 entity_type TEXT, entity_id TEXT, details TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_id);
