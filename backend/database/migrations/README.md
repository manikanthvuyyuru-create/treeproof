# Database Migrations

TreeProof uses **idempotent SQL migrations** so startup and `npm run db:migrate` are safe to run repeatedly on fresh or existing databases.

## How migrations are applied

1. **Canonical full schema:** [`../schema.sql`](../schema.sql) creates all enums, tables, indexes and sequences with `CREATE TYPE ... EXCEPTION WHEN duplicate_object`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS` and `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.
   - `src/server.js` executes `backend/database/schema.sql` automatically on startup unless `RUN_MIGRATIONS=false` (all paths resolve relative to `src/server.js`, independent of shell working directory).
   - `npm run db:migrate` (`database/migrate.js`) runs the same schema file explicitly against `DB_DRIVER=postgres` (or embedded PGlite).
2. **Incremental migration files** in this folder are numbered SQL scripts for upgrading databases created by an earlier version (or for running via `psql` in managed environments where app startup migrations are disabled):

| File | Purpose |
| --- | --- |
| `002_offline_idempotency.sql` | Adds `care_tasks.idempotency_key` and `inspections.idempotency_key` (+ per-user partial unique indexes `uq_tasks_idempotency` on `(created_by, idempotency_key)` and `uq_inspections_idempotency` on `(inspector_id, idempotency_key)`), `users.preferences`, and notification/refresh-token indexes. |

## Running with `psql` (PostgreSQL 13+)

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/migrations/002_offline_idempotency.sql
```

## Conventions

- Always strip any UTF-8 BOM before executing SQL files through PGlite (the server and scripts already do `.replace(/^\uFEFF/, "")`).
- Never add `CREATE EXTENSION pgcrypto` — `gen_random_uuid()` is built into PostgreSQL 13+ and PGlite.
- Back up production databases before applying migrations (see `docs/DEPLOYMENT.md` and `docs/DATABASE.md`).
