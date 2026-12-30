# TreeProof Database Documentation

- **Production database**: PostgreSQL 13+ via `pg` (`node-postgres`) `Pool` (`DB_DRIVER=postgres` + `DATABASE_URL`).
- **Local dev / test database**: PGlite (`@electric-sql/pglite`, embedded PostgreSQL compiled to WASM) via `DB_DRIVER=pglite`.
- Canonical DDL: `backend/database/schema.sql` (fully idempotent).
- Incremental migration: `backend/database/migrations/002_offline_idempotency.sql` (fully idempotent).
- CLI runner: `backend/database/migrate.js` (`npm run db:migrate`).
- Seeder: `backend/database/seed.js` (`npm run db:seed`).

> **PostgreSQL 13+ requirement:** UUID primary keys default to `gen_random_uuid()`, which is built into PostgreSQL 13 and later — **no `pgcrypto` extension is required**. All categorical status/role columns use native PostgreSQL `ENUM` types.

---

## 1. Schema Overview

TreeProof defines **7 enum types, 11 tables, 1 sequence, and 20 explicit indexes** (plus automatic primary-key and unique-constraint btree indexes).

PRD Part 5 specifies 9 core tables. Two additional tables are included to satisfy Part 8 session security and Part 9 notifications:

- `notifications` — in-app notifications (Part 9)
- `refresh_tokens` — SHA-256-hashed, revocable refresh-token sessions (Part 8)

### Entity-relationship overview

```text
users ──< projects (organizer_id, ON DELETE RESTRICT)
  │  └──< project_members >── projects (UNIQUE(project_id, user_id), CASCADE)
  │
  └──< trees (planted_by, caretaker_id: ON DELETE SET NULL)
          │
projects ──< sites (CASCADE) ──< trees (site_id, ON DELETE RESTRICT)
  │                                  │  └── trees.replacement_of (self-FK, ON DELETE SET NULL)
  │                                  ├──< inspections (CASCADE) ──< tree_photos (inspection_id SET NULL)
  │                                  └──< care_tasks (tree_id CASCADE)
  ├──< care_tasks (project_id CASCADE, assigned_to/created_by SET NULL)
  └──< sites
users ──< notifications (CASCADE)
users ──< refresh_tokens (CASCADE)
users ──< activity_logs (user_id SET NULL; entity_type + entity_id polymorphic, no FK)
users ──< tree_photos (uploaded_by SET NULL)
trees ──< tree_photos (CASCADE)
inspections.reviewed_by ──> users (ON DELETE SET NULL)
inspections.inspector_id ──> users (ON DELETE RESTRICT)
projects.organizer_id ──> users (ON DELETE RESTRICT)
```

### Enum types

| Type | Allowed values |
|---|---|
| `user_role` | `INDIVIDUAL`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, `ADMIN` |
| `project_visibility` | `PUBLIC`, `PRIVATE` |
| `project_status` | `PLANNED`, `ACTIVE`, `COMPLETED`, `ARCHIVED` |
| `tree_status` | `ALIVE`, `DEAD`, `MISSING`, `NEEDS_ATTENTION`, `NEEDS_INSPECTION`, `UNDER_REVIEW` (also used by `inspections.condition`) |
| `review_status` | `PENDING`, `SUBMITTED`, `APPROVED`, `REJECTED`, `FLAGGED` (application writes `SUBMITTED` or `APPROVED` on creation; `PENDING` exists in the enum) |
| `task_status` | `PENDING`, `IN_PROGRESS`, `COMPLETED`, `OVERDUE`, `CANCELLED` |
| `task_type` | `WATERING`, `WEEDING`, `SOIL_MAINTENANCE`, `MULCHING`, `TREE_PROTECTION`, `TREE_INSPECTION`, `OTHER` |

---

## 2. Table Reference

### 2.1 `users`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `user_id` | `UUID` | PK, `gen_random_uuid()` | |
| `full_name` | `VARCHAR(120)` | NOT NULL | |
| `email` | `VARCHAR(160)` | UNIQUE, NOT NULL | Stored lower-cased by auth routes |
| `phone` | `VARCHAR(40)` | | |
| `password_hash` | `VARCHAR(255)` | NOT NULL | bcrypt cost 12; never serialized to clients |
| `role` | `user_role` | NOT NULL, default `'INDIVIDUAL'` | Self-registration cannot set `ADMIN` |
| `profile_image` | `TEXT` | | Cloudinary secure URL |
| `is_active` | `BOOLEAN` | NOT NULL, default `TRUE` | Checked on every authenticated request |
| `preferences` | `JSONB` | NOT NULL, default `'{}'::jsonb` | Theme, notification flags, `privacy_public_name`, `language`, `offline_cache_enabled` |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |

### 2.2 `projects`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `project_id` | `UUID` | PK, `gen_random_uuid()` | |
| `project_name` | `VARCHAR(160)` | NOT NULL | |
| `description` | `TEXT` | | |
| `organizer_id` | `UUID` | FK → `users` `ON DELETE RESTRICT`, NOT NULL | Primary organizer; cannot be removed via member delete |
| `start_date`, `end_date` | `DATE` | | |
| `target_tree_count` | `INTEGER` | CHECK `IS NULL OR >= 0` | Target cohort size (display/planning only, not survival denominator) |
| `location` | `TEXT` | | |
| `visibility` | `project_visibility` | NOT NULL, default `'PRIVATE'` | |
| `status` | `project_status` | NOT NULL, default `'ACTIVE'` | `DELETE /projects/:id` soft-archives to `'ARCHIVED'` |
| `image_url` | `TEXT` | | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |

### 2.3 `sites`
| Column | Type | Constraints / Default |
|---|---|---|
| `site_id` | `UUID` | PK, `gen_random_uuid()` |
| `project_id` | `UUID` | FK → `projects` `ON DELETE CASCADE`, NOT NULL |
| `site_name` | `VARCHAR(160)` | NOT NULL |
| `address` | `TEXT` | |
| `latitude`, `longitude` | `DECIMAL(9,6)` | Optional GPS coordinates |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` |

A site cannot be deleted while trees reference it (`ON DELETE RESTRICT` plus an application pre-check returning `409`).

### 2.4 `project_members`
| Column | Type | Constraints / Default |
|---|---|---|
| `membership_id` | `UUID` | PK, `gen_random_uuid()` |
| `project_id` | `UUID` | FK → `projects` `ON DELETE CASCADE`, NOT NULL |
| `user_id` | `UUID` | FK → `users` `ON DELETE CASCADE`, NOT NULL |
| `role` | `VARCHAR(40)` | NOT NULL, default `'MEMBER'` (`MEMBER`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, `ADMIN` validated by route) |
| `joined_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` |
| — | — | `UNIQUE(project_id, user_id)` (upsert target when adding members) |

### 2.5 `trees`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `tree_id` | `UUID` | PK, `gen_random_uuid()` | Internal primary key |
| `tree_code` | `VARCHAR(30)` | UNIQUE, NOT NULL | `TP-YYYY-000001` from `tree_code_seq` |
| `site_id` | `UUID` | FK → `sites` `ON DELETE RESTRICT`, NOT NULL | |
| `species_name`, `common_name` | `VARCHAR(120)` | | |
| `planted_date` | `DATE` | NOT NULL | Required on registration and replacement |
| `planted_by` | `UUID` | FK → `users` `ON DELETE SET NULL` | |
| `caretaker_id` | `UUID` | FK → `users` `ON DELETE SET NULL` | Assigned caretaker (grants view + inspection rights on this tree) |
| `current_status` | `tree_status` | NOT NULL, default `'NEEDS_INSPECTION'` | Updated on approved inspection or manual status edit |
| `replacement_of` | `UUID` | FK → `trees` `ON DELETE SET NULL`, CHECK `replacement_of <> tree_id` (`replacement_not_self`) | Non-NULL marks a replacement tree (excluded from original cohort) |
| `latitude`, `longitude` | `DECIMAL(9,6)` | | |
| `remarks` | `TEXT` | | |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |

**Tree ID generation (`src/services/trees.js`):** inside `withTransaction`, the service runs `SELECT nextval('tree_code_seq') AS n` and formats `` `TP-${new Date().getFullYear()}-${String(n).padStart(6, "0")}` ``. Because sequence values are non-transactional in PostgreSQL, rolled-back inserts may leave gaps in numbering, but codes are collision-safe under concurrency. `nextval` works identically on `pg` and PGlite.

**Replacements:** `POST /trees/:id/replacements` creates a new row with its own `tree_id`, new `tree_code`, `replacement_of = original.tree_id`, and its own inspection/photo/task/history lifecycle. Replacements are excluded from the original survival denominator and numerator.

### 2.6 `inspections`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `inspection_id` | `UUID` | PK, `gen_random_uuid()` | |
| `tree_id` | `UUID` | FK → `trees` `ON DELETE CASCADE`, NOT NULL | |
| `inspector_id` | `UUID` | FK → `users` `ON DELETE RESTRICT`, NOT NULL | Submitting user (or original inspector when caretaker submits) |
| `inspection_date` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |
| `condition` | `tree_status` | NOT NULL | `ALIVE`, `DEAD`, etc. |
| `height_cm`, `trunk_girth_cm` | `DECIMAL(8,2)` | CHECK `IS NULL OR >= 0` | Numeric growth measurements |
| `leaf_condition`, `soil_condition`, `watering_condition` | `VARCHAR(60)` | | Qualitative observations |
| `remarks` | `TEXT` | | |
| `review_status` | `review_status` | NOT NULL, default `'SUBMITTED'` | Auto-`APPROVED` for organizer/admin/inspector submissions |
| `reviewed_by` | `UUID` | FK → `users` `ON DELETE SET NULL` | |
| `reviewed_at` | `TIMESTAMPTZ` | | |
| `latitude`, `longitude` | `DECIMAL(9,6)` | | Field GPS capture |
| `idempotency_key` | `VARCHAR(80)` | Nullable | Offline client key; unique per `inspector_id` when non-NULL |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |

### 2.7 `tree_photos`
| Column | Type | Constraints / Default |
|---|---|---|
| `photo_id` | `UUID` | PK, `gen_random_uuid()` |
| `tree_id` | `UUID` | FK → `trees` `ON DELETE CASCADE`, NOT NULL |
| `inspection_id` | `UUID` | FK → `inspections` `ON DELETE SET NULL` |
| `uploaded_by` | `UUID` | FK → `users` `ON DELETE SET NULL` |
| `photo_url` | `TEXT` | NOT NULL (Cloudinary `secure_url`) |
| `public_id` | `TEXT` | Cloudinary public ID used by `DELETE /uploads/:id` |
| `captured_at` | `TIMESTAMPTZ` | |
| `latitude`, `longitude` | `DECIMAL(9,6)` | |
| `review_status` | `review_status` | NOT NULL, default `'APPROVED'` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` |

### 2.8 `care_tasks`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `task_id` | `UUID` | PK, `gen_random_uuid()` | |
| `tree_id` | `UUID` | FK → `trees` `ON DELETE CASCADE` | At least one of `tree_id`/`project_id` required by API |
| `project_id` | `UUID` | FK → `projects` `ON DELETE CASCADE` | Derived from tree's project if omitted and `tree_id` given |
| `assigned_to` | `UUID` | FK → `users` `ON DELETE SET NULL` | |
| `created_by` | `UUID` | FK → `users` `ON DELETE SET NULL` | |
| `task_type` | `task_type` | NOT NULL, default `'OTHER'` | |
| `description` | `TEXT` | | Completion notes appended as `" \| Note: ..."` |
| `due_date` | `DATE` | | |
| `completed_at` | `TIMESTAMPTZ` | | Set when `task_status = 'COMPLETED'`, else `NULL` |
| `task_status` | `task_status` | NOT NULL, default `'PENDING'` | `OVERDUE` set by scheduled job |
| `idempotency_key` | `VARCHAR(80)` | Nullable | Unique per `created_by` when non-NULL |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |

### 2.9 `activity_logs`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `activity_id` | `UUID` | PK, `gen_random_uuid()` | |
| `user_id` | `UUID` | FK → `users` `ON DELETE SET NULL` | Actor |
| `entity_type` | `VARCHAR(60)` | NOT NULL | e.g. `TREE`, `INSPECTION`, `PROJECT`, `USER` |
| `entity_id` | `UUID` | | Polymorphic target (no FK constraint by design) |
| `action` | `VARCHAR(60)` | NOT NULL | `REGISTER`, `STATUS_CHANGE`, `REPLACEMENT_REGISTERED`, `INSPECTION`, `INSPECTION_REVIEW`, `ADMIN_UPDATE`, etc. |
| `description` | `TEXT` | | Human-readable audit detail; **also stores password-reset records** as `token_hash:<sha256>` and `:used` markers |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |

Audit rows are written for security/audit-relevant actions and merged with inspections and completed tasks for the tree history timeline (`GET /trees/:id/history`). Password hashes and plaintext tokens are never logged.

### 2.10 `notifications`
| Column | Type | Constraints / Default |
|---|---|---|
| `notification_id` | `UUID` | PK, `gen_random_uuid()` |
| `user_id` | `UUID` | FK → `users` `ON DELETE CASCADE`, NOT NULL |
| `type` | `VARCHAR(60)` | NOT NULL (`TASK_ASSIGNED`, `MAINTENANCE_DUE`, `TASK_OVERDUE`, `INSPECTION_REMINDER`, `INSPECTION_SUBMITTED`, `INSPECTION_REVIEWED`, `PROJECT_INVITATION`, seed `WELCOME`) |
| `title` | `VARCHAR(160)` | NOT NULL |
| `body` | `TEXT` | |
| `entity_type` | `VARCHAR(60)` | Optional link target type |
| `entity_id` | `UUID` | Optional link target UUID |
| `is_read` | `BOOLEAN` | NOT NULL, default `FALSE` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` |

### 2.11 `refresh_tokens`
| Column | Type | Constraints / Default | Notes |
|---|---|---|---|
| `token_id` | `UUID` | PK, `gen_random_uuid()` | |
| `user_id` | `UUID` | FK → `users` `ON DELETE CASCADE`, NOT NULL | |
| `token_hash` | `VARCHAR(255)` | NOT NULL | SHA-256 hex of JWT (raw JWT only in HttpOnly cookie) |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL | |
| `revoked_at` | `TIMESTAMPTZ` | Nullable | Set on rotation, logout, or password change |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, default `NOW()` | |

---

## 3. Sequence and Indexes

### Sequence
- `tree_code_seq START 1` — consumed via `nextval('tree_code_seq')` inside the tree-creation transaction.

### Explicit indexes (20)

| Index | Table (columns) | Purpose |
|---|---|---|
| `idx_projects_organizer` | `projects(organizer_id)` | Organizer project lists and access checks |
| `idx_sites_project` | `sites(project_id)` | Project site listings and joins |
| `idx_members_project` | `project_members(project_id)` | Member roster per project |
| `idx_members_user` | `project_members(user_id)` | Projects accessible to a user |
| `idx_trees_site` | `trees(site_id)` | Site → trees joins and survival queries |
| `idx_trees_code` | `trees(tree_code)` | Lookup by public Tree ID (also backed by UNIQUE constraint) |
| `idx_trees_status` | `trees(current_status)` | Survival breakdown by status |
| `idx_trees_caretaker` | `trees(caretaker_id)` | Caretaker-scoped tree visibility and tasks |
| `idx_trees_replacement_of` | `trees(replacement_of)` | Original vs replacement cohort separation |
| `idx_inspections_tree` | `inspections(tree_id)` | Tree inspection timeline |
| `idx_inspections_date` | `inspections(inspection_date DESC)` | Recent/date-range inspection sorting |
| `idx_photos_tree` | `tree_photos(tree_id)` | Photo gallery per tree |
| `idx_tasks_assigned` | `care_tasks(assigned_to)` | "My tasks" and caretaker queues |
| `idx_tasks_status` | `care_tasks(task_status)` | Overdue/status filtering and hourly job |
| `idx_tasks_due` | `care_tasks(due_date)` | Due-window scans in scheduled job |
| `uq_tasks_idempotency` (UNIQUE, partial) | `care_tasks(created_by, idempotency_key) WHERE idempotency_key IS NOT NULL` | Prevents duplicate tasks on offline replay per creator |
| `uq_inspections_idempotency` (UNIQUE, partial) | `inspections(inspector_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | Prevents duplicate inspections on offline replay per inspector |
| `idx_activity_entity` | `activity_logs(entity_type, entity_id)` | Per-entity audit/history lookups |
| `idx_notifications_user` | `notifications(user_id, is_read)` | Bell dropdown list and unread count |
| `idx_refresh_user` | `refresh_tokens(user_id)` | Revoking user sessions on password change |

**Migration `002_offline_idempotency.sql`** additionally ensures `users.preferences`, `inspections.idempotency_key`, and `care_tasks.idempotency_key` exist on databases created from an earlier schema revision, drops legacy global single-column unique constraints (`inspections_idempotency_key_key`, `care_tasks_idempotency_key_key`), and recreates the two partial per-user indexes above (global uniqueness would have let one user block another user's idempotency key). Uniqueness is enforced **per submitting user**, and cross-user key collisions are tested.

---

## 4. Survival and Cohort Mathematics

Implemented in `src/services/analytics.js` (`computeSurvivalStats`):

- Original tree: `replacement_of IS NULL`.
- Replacement tree: `replacement_of IS NOT NULL`.
- Living original: `current_status IN ('ALIVE', 'NEEDS_ATTENTION')` and `replacement_of IS NULL`.
- Unconfirmed original: `current_status IN ('NEEDS_INSPECTION', 'UNDER_REVIEW')` and `replacement_of IS NULL` (reported as `unknown_unconfirmed`).

```text
survival_rate = round(100 * living_original / original_planted, 2)
                (0 when original_planted = 0)
```

| Metric returned | Meaning |
|---|---|
| `original_planted` | Count of `replacement_of IS NULL` |
| `living_original` | Originals with status `ALIVE` or `NEEDS_ATTENTION` |
| `dead_original` | Originals with status `DEAD` |
| `missing_original` | Originals with status `MISSING` |
| `needs_attention_original` | Originals with status `NEEDS_ATTENTION` (subset of `living_original`) |
| `unknown_unconfirmed` | Originals with status `NEEDS_INSPECTION` or `UNDER_REVIEW` |
| `replacement_trees` | Count of `replacement_of IS NOT NULL` |
| `living_replacement` | Replacements with status `ALIVE` or `NEEDS_ATTENTION` |
| `survival_rate` | Percentage (0–100, 2 decimal places), never counting replacements |

**Reference acceptance scenario (covered by automated tests):**

| Input | Count | Result metric | Value |
|---|---|---|---|
| Original trees planted | 500 | `original_planted` | 500 |
| Living originals (incl. `NEEDS_ATTENTION`) | 420 | `living_original` | 420 |
| Dead originals | 50 | `dead_original` | 50 |
| Unconfirmed originals (`NEEDS_INSPECTION` / `UNDER_REVIEW`) | 30 | `unknown_unconfirmed` | 30 |
| Replacement trees planted | 40 | `replacement_trees` | 40 |
| Survival calculation | `420 / 500 × 100` | `survival_rate` | **84** |

---

## 5. Migrations and Seeding

### Running migrations

- On first DB initialization under PGlite, `initPgLite()` in `src/config/db.js` automatically executes `schema.sql` via `pglite.exec` (stripping any BOM).
- Server startup (`src/server.js`) additionally runs both `schema.sql` and `002_offline_idempotency.sql` through `execSql` on **either** driver (`pglite.exec` on PGlite; `pgPool.query(clean)` multi-statement string on `pg`) unless `RUN_MIGRATIONS=false`. If database initialization fails at startup, the server logs `[db] initialization warning` and still opens the HTTP listener so static pages/health respond while DB endpoints fail until connectivity is fixed.
- Manual CLI run: `npm run db:migrate` (from root or `backend/` → `backend/database/migrate.js`, which runs `schema.sql` plus `migrations/002_offline_idempotency.sql` via `execSql`). `PGLITE_DATA_DIR` defaults to `./data/pglite` resolved against `backend/` (`memory` for ephemeral in-memory DB).
- Both SQL files are idempotent (`CREATE ... IF NOT EXISTS`, guarded `DO $$ ... EXCEPTION WHEN duplicate_object`, `ADD COLUMN IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS`).
- **Limitation:** there is **no `schema_migrations` history table**. Every migration file must remain re-runnable; future schema changes should be added as new idempotent `002_...`, `003_...` files and appended to `server.js` and `database/migrate.js`. (Note: `server.js` and `migrate.js` currently load `schema.sql` and `002_offline_idempotency.sql` explicitly.)

### Seeding sample data

All seeded names, locations, and remarks carry **"Sample"** labels so demo records are never confused with real field data.

- Accounts (bcrypt cost 12, password **`Password123!`** for all five):
  - `admin@treeproof.local` (`ADMIN`)
  - `organizer@treeproof.local` (`ORGANIZER`)
  - `organizer2@treeproof.local` (`ORGANIZER`)
  - `caretaker@treeproof.local` (`CARETAKER`)
  - `inspector@treeproof.local` (`INSPECTOR`)
- Projects (fresh seed totals: **60 original trees + 3 replacement trees = 63 tree rows** across 4 sites):
  - **Sample Urban Greening Drive** (PUBLIC, ACTIVE, Pune, target 50): 30 originals (22 `ALIVE`, 2 `NEEDS_ATTENTION`, 3 `DEAD`, 1 `MISSING`, 2 `NEEDS_INSPECTION`) + **2 replacement trees** (the loop `i < 2 && i < deadOnes.length` caps at 2 even though an internal code comment says 3). Survival = `24 / 30 = 80%`.
  - **Sample Campus Biodiversity Park** (PUBLIC, ACTIVE, Bengaluru, target 40): 18 originals (14 `ALIVE`, 1 `DEAD`, 2 `NEEDS_INSPECTION`, 1 `UNDER_REVIEW`) + 1 replacement. Survival = `14 / 18 ≈ 77.78%`.
  - **Sample Coastal Shelterbelt Pilot** (PRIVATE, PLANNED, Kochi, target 60): 12 originals (6 `NEEDS_INSPECTION`, 6 `ALIVE`); `organizer` is a `project_members` `MEMBER`.
- Also seeded: 4 sites, 6 species (Neem *Azadirachta indica*, Peepal *Ficus religiosa*, Mango *Mangifera indica*, Teak *Tectona grandis*, Drumstick *Moringa oleifera*, Pongam *Pongamia pinnata*), baseline/follow-up `APPROVED` inspections (for growth and inspection charts), 8 care tasks across statuses assigned to the sample caretaker, sample `WELCOME` and `TASK_ASSIGNED` notifications, and `project_members` rows giving `caretaker` and `inspector` membership on projects 1 and 2.

Two different seed triggers exist — do not confuse them:

1. **Startup auto-seed** (`src/server.js`): runs only if `(SEED_DEMO === "true" || (isPgLite && SEED_DEMO !== "false"))` **and** `SELECT COUNT(*) FROM users` is `0`. Set `SEED_DEMO=false` to guarantee no demo data on startup.
2. **CLI seed** (`npm run db:seed` → `node database/seed.js`): **ignores `SEED_DEMO`** and calls `seedDatabase()` directly. `seedDatabase()` is idempotent per database: it returns `{ already: true }` and makes no changes if `admin@treeproof.local` already exists.

---

## 6. Database Backup, Restore, and Retention Guidance (PRD Part 8, item 15)

> **Important environment status:** `pg_dump` and `pg_restore` procedures below are standard PostgreSQL operational guidance. They were **not executed in this build environment** because no PostgreSQL server installation or Docker daemon is available here. PGlite files were likewise not restored from a backup snapshot during testing.

### 6.1 Production: PostgreSQL server (`pg` driver)

#### Full logical backup with `pg_dump`

Run from a machine that can reach the PostgreSQL server (using matching or newer major-version client tools):

```bash
# Custom-format compressed dump (recommended for pg_restore)
pg_dump --format=custom --no-owner --no-privileges \
  --file="treeproof_$(date +%Y%m%d_%H%M%S).dump" \
  "postgresql://treeproof:<password>@<db-host>:5432/treeproof"

# Or plain SQL (portable, inspectable)
pg_dump --format=plain --no-owner --file="treeproof_backup.sql" \
  "postgresql://treeproof:<password>@<db-host>:5432/treeproof"
```

For managed Postgres with TLS, include SSL parameters required by your provider (for example `?sslmode=require` in the URL, or `PGSSLMODE=require`).

#### Restore with `pg_restore`

Restore into a **new, empty database** first and verify before switching traffic:

```bash
createdb -h <db-host> -U treeproof treeproof_restore_check
pg_restore --no-owner --no-privileges \
  --dbname="postgresql://treeproof:<password>@<db-host>:5432/treeproof_restore_check" \
  treeproof_YYYYMMDD_HHMMSS.dump
```

Because TreeProof uses native `ENUM` types and sequences, restoring into a completely fresh database is cleaner than restoring on top of an existing schema. For an existing target, `pg_restore --clean --if-exists` drops objects first (destructive — take a fresh backup first). After restore, confirm row counts and sequence value:

```sql
SELECT count(*) FROM users;
SELECT count(*) FROM trees;
SELECT last_value FROM tree_code_seq;  -- must exceed max existing numeric suffix
```

If you restore from a plain SQL script where sequence values were not advanced past existing `tree_code` suffixes, run:

```sql
SELECT setval('tree_code_seq', GREATEST((SELECT COALESCE(MAX(CAST(SPLIT_PART(tree_code, '-', 3) AS BIGINT)), 0) FROM trees), 1));
```

#### Backup schedule and 3-2-1 retention

- **3 copies** of production data (live primary + at least 2 backups), on **2 different storage media/systems**, with **1 copy off-site/off-region**.
- Suggested policy for small-to-medium deployments: nightly `pg_dump` (or provider automated snapshots), 7 daily + 4 weekly + 12 monthly retention, and point-in-time recovery (WAL archiving / managed PITR) where supported.
- Automate `pg_dump` via cron/systemd timer (outside the Node app process) with credentials supplied through a restricted `.pgpass` file (`chmod 600`) or secret manager — never hard-code passwords in scripts committed to source control. On Windows Task Scheduler, use `pg_dump.exe` with `PGPASSWORD` set in the task environment.
- **Encrypt backups at rest**, restrict bucket/share access, and **test restores quarterly** into an isolated database. A backup that has never been restored is not a verified backup.
- Docker volume named `pgdata` is **not** a backup by itself: losing the host or Docker volume loses data. Back up from inside the running `db` container to host/external storage:

  ```bash
  docker compose exec -T db pg_dump -U treeproof -d treeproof --format=custom \
    > backups/treeproof_$(date +%Y%m%d_%H%M%S).dump

  # Restore into a fresh database inside the container (stop `app` first to prevent writes)
  docker compose stop app
  docker compose exec -T db createdb -U treeproof treeproof_restore
  cat backups/treeproof_YYYYMMDD_HHMMSS.dump | \
    docker compose exec -T db pg_restore -U treeproof -d treeproof_restore --no-owner
  ```

### 6.2 Local development: PGlite (`DB_DRIVER=pglite`)

PGlite stores its database directory on the local filesystem (default `backend/data/pglite`).

- **Cold file copy (recommended):** stop the Node server cleanly (Ctrl+C, wait for process exit so all WAL/data files flush and close), then copy the entire directory:

  ```powershell
  # Server must be fully stopped before copying
  Copy-Item -Path backend\data\pglite -Destination "backups\pglite_$(Get-Date -Format yyyyMMdd_HHmmss)" -Recurse
  ```

- **Restore:** stop the server, move the current `backend/data/pglite` aside (do not delete until verified), copy the backup folder back to `backend/data/pglite`, and restart `npm start`. Keep `DB_DRIVER` and `PGLITE_DATA_DIR` consistent with the restored folder.
- Do **not** copy PGlite data files while the Node process is actively serving requests — PGlite is a single-process embedded database and has no online `pg_dump` service endpoint of its own.
- PGlite is intended for **local development, demos, and automated tests**. For production, run PostgreSQL (`DB_DRIVER=postgres`) with proper backup tooling.

---

## 7. Database Security Notes

- All SQL uses positional parameters (`$1`, `$2`, …) via `pg`/PGlite. Dynamic sort columns come only from hard-coded allowlist maps (`sortMap`), never raw user strings.
- `users.password_hash` is never selected into API responses (`publicUser` / explicit column lists in `auth.js`, `users.js`, `projects.js`, `trees.js`).
- Database credentials, `DATABASE_URL`, JWT secrets, and Cloudinary secrets are read only from server-side environment variables and never returned by any endpoint. `.env` is excluded by `.gitignore` and `.dockerignore`; `.env.example` files contain placeholders only.
- Delete behavior is explicit: `RESTRICT` protects organizers (`projects.organizer_id`) and sites with trees (`trees.site_id`) from accidental deletion; `CASCADE` removes child records (sites/members/tasks of a hard-deleted project, inspections/photos of a hard-deleted tree); `SET NULL` preserves historical rows (tasks, photos, activity logs) if a referenced user account row is ever removed. Normal project deletion uses soft-archive (`status = 'ARCHIVED'`), not row deletion.
