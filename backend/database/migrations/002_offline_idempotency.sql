-- Incremental migration: offline idempotency keys & user preferences
-- Safe to run repeatedly on PostgreSQL 13+ and PGlite.

ALTER TABLE users ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE inspections ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(80);
-- Replace earlier global single-column unique constraints with per-user composite unique indexes
ALTER TABLE inspections DROP CONSTRAINT IF EXISTS inspections_idempotency_key_key;
DROP INDEX IF EXISTS uq_inspections_idempotency;
CREATE UNIQUE INDEX IF NOT EXISTS uq_inspections_idempotency
  ON inspections(inspector_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE care_tasks ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(80);
ALTER TABLE care_tasks DROP CONSTRAINT IF EXISTS care_tasks_idempotency_key_key;
DROP INDEX IF EXISTS uq_tasks_idempotency;
CREATE UNIQUE INDEX IF NOT EXISTS uq_tasks_idempotency
  ON care_tasks(created_by, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);
