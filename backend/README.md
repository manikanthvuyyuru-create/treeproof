# TreeProof Backend

Express 4 REST API (`/api/v1`), PostgreSQL persistence (`pg` Pool or embedded PGlite), JWT-in-HttpOnly-cookie authentication, Zod validation, Multer + Cloudinary uploads, PDFKit/CSV/HTML/JSON reporting, in-app notifications with an hourly scheduled job, and static hosting of the `../frontend` 16-page PWA.

Base URL (local default): **`http://localhost:4000/api/v1`** — frontend pages are served on the same origin from `http://localhost:4000/`.

> **Environment honesty:** tests (45/45) and live HTTP smoke checks (57/57) ran on **PGlite** (PostgreSQL 15+ compiled to WASM, embedded in-process). The `pg` TCP Pool code path to an external PostgreSQL server, Docker builds/`compose up`, and real Cloudinary network calls were **not executed** in the build environment. Cloudinary-unconfigured `503` responses and upload validation/RBAC were verified. See [`../docs/KNOWN_LIMITATIONS.md`](../docs/KNOWN_LIMITATIONS.md).

---

## 1. Commands (run from `backend/`)

Always run backend scripts with `backend/` as the working directory so `dotenv` finds `backend/.env`. Running `npm start` / `npm run ...` from the **repository root** also works — root `package.json` uses `npm --prefix backend run ...`, and npm sets script cwd to `backend/`.

```powershell
# PowerShell (Windows)
Copy-Item .env.example .env
npm install
npm start            # node src/server.js
npm run dev          # nodemon src/server.js
npm test             # vitest run (45 tests, in-memory PGlite, isolated from dev data)
npm run db:migrate   # node database/migrate.js (schema.sql + 002_offline_idempotency.sql, then closeDb)
npm run db:seed      # node database/seed.js (CLI — IGNORES SEED_DEMO; skips if admin@treeproof.local exists)
```

macOS/Linux: `cp .env.example .env` instead of `Copy-Item`.

Do not run `node backend/src/server.js` from the repository root — `dotenv` resolves `.env` relative to `process.cwd()`, so it would read root `.env` instead of `backend/.env`.

### `.env` vs `process.env` precedence

`src/server.js` and `src/config/db.js` start with `import "dotenv/config"` (default `override: false`), so variables already set in the OS/shell/CI environment (or Docker `environment:` block) **win** over values in `.env`. Several modules evaluate env values **at module load time** (e.g. `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL_DAYS`, `cloudinaryConfigured` in `config/cloudinary.js`). **Restart the server after changing any environment variable** (use `npm run dev` with nodemon during development to restart automatically).

---

## 2. Startup Sequence (`src/server.js`)

1. Static ESM imports load `dotenv/config`, `app.js` (which imports routes, DB, middleware), and `jobs/overdue.js`. Module-level driver selection runs in `src/config/db.js` (see §3).
2. `start()` executes inside a `try/catch`:
   - If `RUN_MIGRATIONS !== "false"`: reads `database/schema.sql` and (if present) `database/migrations/002_offline_idempotency.sql` and runs both through `execSql()` (`pglite.exec` on PGlite, `pgPool.query` on `pg`). Logs `[db] schema migration applied (idempotent)`. Both scripts are idempotent (`IF NOT EXISTS`, `DO $$ ... $$` guards, `DROP CONSTRAINT IF EXISTS`).
   - Runs `SELECT 1` and logs `[db] connected (PGlite embedded PostgreSQL)` or `(PostgreSQL)`.
   - **Startup demo seed:** `shouldSeed = SEED_DEMO === "true" || (isPgLite && SEED_DEMO !== "false")`. If `shouldSeed`, queries `SELECT COUNT(*) FROM users` and only if `c === 0` dynamically imports `../database/seed.js` and awaits `seedDatabase()`.
3. On **any** error in step 2, logs `[db] initialization warning: <message>` and continues to start HTTP anyway (so static pages and `/api/v1/health` respond while DB endpoints fail). **Liveness ≠ readiness** — monitor `/api/v1/analytics/survival` or logs in production.
4. Schedules `runScheduledJobs()` via `setInterval(..., 3600000).unref()` and immediately kicks off an initial `runScheduledJobs()` run (non-blocking catch logs `[job] initial scheduled jobs warning` on failure).
5. Calls `app.listen(port)` (`PORT` default `4000`) and logs `TreeProof backend listening on http://localhost:<port>`.

There is no custom `SIGTERM` graceful-drain handler (process exits on SIGTERM; uncommitted Postgres transactions roll back). For cold-copy PGlite backups, stop the Node process cleanly first (`../docs/DATABASE.md` §6.2).

---

## 3. Database Layer (`src/config/db.js`)

### Driver selection

- **PGlite** selected when `process.env.DB_DRIVER === "pglite"` OR `DATABASE_URL` starts with `pglite:`. `@electric-sql/pglite` is dynamically imported only in this mode.
  - `PGLITE_DATA_DIR` relative paths resolve against `backend/` (`path.resolve(__dirname, "../../", dir)` — default `./data/pglite` → `backend/data/pglite`). `"memory"` creates an ephemeral in-memory DB.
  - `initPgLite()` instantiates `new PGlite(dir)` and immediately runs `schema.sql` via `pglite.exec` (BOM stripped) before `pgliteReady` resolves.
- **`pg` `Pool`** otherwise:
  - `new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined })` (default `pg` pool size `max = 10`).
  - `DATABASE_SSL=true` encrypts but disables certificate chain verification — see Known Limitations.

### Exported helpers

- `query(text, params)` — parameterized query returning `{ rows, rowCount, ... }`. On PGlite, results pass through `normalizePgLiteResult` (PGlite numeric/bigint decoding normalized so routes get consistent shapes).
- `execSql(sqlText)` — multi-statement DDL/schema runner (`pglite.exec` strips BOM and runs whole script; `pgPool.query` runs multi-statement string). **Never** interpolate user input into `execSql`.
- `withTransaction(fn)` — runs `fn(clientLike)` with `BEGIN` … `COMMIT` (and `ROLLBACK` on throw).
  - On `pg`: checks out one pool client (`pool.connect()`), runs queries on it, releases in `finally`.
  - On PGlite: wraps the whole unit of work in `enqueuePgLite` so the callback holds the single embedded connection exclusively from `BEGIN` to `COMMIT`/`ROLLBACK` — no unrelated concurrent `query()` can slip into another request's open transaction. **Single-process design**; do not open two Node processes on the same PGlite folder.
- `pool` — pool-compatible wrapper (`{ query, connect, end }` / `closeDb`) used by migrate/seed scripts and tests.
- `closeDb()` — ends `pg` pool or closes PGlite cleanly (used by `database/migrate.js` and test teardown).
- `isPgLite` — boolean flag for driver-specific logging/branches.

### SQL conventions

- PostgreSQL **13+** required (`gen_random_uuid()` built-in primary-key defaults — no `pgcrypto` extension).
- All user values bound with `$1, $2, …`. Dynamic `WHERE` / `SET` builders push values into a `params` array and interpolate only placeholder indices and **hardcoded** column-name allowlists (plus allowlisted `sort` mappings). Never string-concatenate request input into SQL.

---

## 4. HTTP Middleware Pipeline (`src/app.js`) in Exact Order

1. `app.set("trust proxy", 1)` only if `TRUST_PROXY === "true"`.
2. **`helmet`** with explicit CSP:
   - `scriptSrc`: `'self'`, `https://unpkg.com` (Leaflet), `https://cdn.jsdelivr.net` (Chart.js) — **no `'unsafe-inline'` scripts**.
   - `styleSrc`: `'self'`, `'unsafe-inline'`, `https://unpkg.com`, `https://cdn.jsdelivr.net` (inline style attributes + Leaflet).
   - `connectSrc`: `'self'`, `https://cdn.jsdelivr.net`, plus comma-separated `CSP_CONNECT_SRC` entries if set.
   - `imgSrc`: `'self'`, `data:`, `blob:`, `https://res.cloudinary.com`, `https://*.tile.openstreetmap.org`, `https://unpkg.com`.
   - `objectSrc: ['none']`, `frameAncestors: ['self']`; Cross-Origin-Resource-Policy `cross-origin`.
3. **`cors`**: `credentials: true`, `origin` callback allows requests without `Origin` header or origins in `CLIENT_ORIGIN.split(",")` (trimmed); anything else calls `cb(null, false)` (no CORS headers returned). Code fallback when `CLIENT_ORIGIN` unset is `http://localhost:3000` (`.env` templates set `http://localhost:4000`).
4. **`express.json({ limit: "1mb" })`** and **`cookieParser()`**.
5. **`ensureCsrfCookie` (global):** if `tp_csrf` cookie absent, generates 24-byte hex token and sets `tp_csrf` (`httpOnly: false`, 7-day `maxAge`, `secure`/`sameSite` from env, `path: "/"`).
6. **General API rate limiter** on `/api/`: window `RATE_LIMIT_WINDOW_MS` (default `900000` ms = 15 min), max `RATE_LIMIT_MAX` (default `300`).
7. **Auth rate limiter** mounted on `/api/v1/auth/login`, `/register`, `/forgot-password`, `/reset-password`: `max: Number(process.env.AUTH_RATE_LIMIT_MAX || (process.env.NODE_ENV === "production" ? 50 : 1000))` (unset or empty string falls back to `50` in production and `1000` otherwise; `docker-compose.yml` explicitly sets `AUTH_RATE_LIMIT_MAX: ${AUTH_RATE_LIMIT_MAX:-50}`, so Compose runs default to `50` regardless of `NODE_ENV`). Same window default.
8. **`GET /api/v1/health`** (before CSRF guard and routers): returns `200 { success: true, message: "ok", data: { status: "up" } }`. **Does not query the database** (liveness only).
9. **`GET /api/v1/auth/csrf`** (before CSRF guard): returns `{ success: true, data: { csrfToken: req.csrfToken } }` (note: no `message` key on this handler's response).
10. **`requireCsrf` on `/api/v1`:** skips `GET`, `HEAD`, `OPTIONS`; all other methods require `req.cookies.tp_csrf` to be present and strictly equal to `x-csrf-token` header, else `403 fail("Invalid CSRF token")`.
11. **Routers mounted under `/api/v1`:**
    - `/auth` → `routes/auth.js`
    - `/users` → `routes/users.js`
    - `/projects` → `routes/projects.js` (also mounts nested `/projects/:id/sites` and member routes)
    - `/sites` → `routes/sites.js`
    - `/trees` → `routes/trees.js`
    - `/inspections` → `routes/inspections.js`
    - `/tasks` → `routes/tasks.js`
    - `/uploads` → `routes/uploads.js` (Multer image upload, Cloudinary streaming, photo deletion)
    - `/analytics` → `routes/analytics.js`
    - `/reports` → `routes/reports.js` (including `GET /api/v1/reports/print-helper.js` CSP-safe script asset)
    - `/notifications` → `routes/notifications.js`
12. **Static frontend hosting:** `express.static(path.resolve(__dirname, "../../frontend"))` (repo `<root>/frontend`, container `/app/frontend`) and `app.get("/", ...)` sends `index.html`. Multi-page navigation (`projects.html`, etc.) — Express does **not** rewrite unknown non-API routes to `offline.html` (service worker handles offline navigation fallback).
13. **API 404 handler** for unmatched `/api` paths → `404` `{ success: false, message: "Route not found", errors: [] }`.
14. **`errorHandler`** (centralized in `middleware/errors.js`) — maps errors to clean JSON (see §6).

---

## 5. Response Envelope and Error Mapping

`src/utils/response.js`:

- Success (`ok(res, data, message = "OK", status = 200)`):
  ```json
  { "success": true, "message": "Tree registered successfully", "data": { "tree": {} } }
  ```
- Failure (`fail(res, message = "Error", status = 400, errors = [])`):
  ```json
  { "success": false, "message": "Validation failed", "errors": [ { "path": "email", "message": "Invalid email" } ] }
  ```

`middleware/errors.js` `errorHandler` handling (exact `message` strings and `errors` shape):
- `err.name === "ZodError"` → `400` `"Validation failed"`, `errors: [{ path: e.path.join("."), message: e.message }]` (`path` is a dot-joined string such as `"confirm_password"`).
- PostgreSQL error codes → clean messages (never leaking SQL text, parameters, or credentials):
  - `23505` unique violation → `409` `"A record with this value already exists"`
  - `23503` foreign key violation → `400` `"Related record not found"`
  - `23502` not-null violation → `400` `"A required field is missing"`
  - `23514` check violation → `400` `"A value violates a data constraint"`
  - `22P02` / `22007` / `22008` invalid text/date/numeric format → `400` `"Invalid input format (check UUID, date or numeric values)"`
  - `22001` string too long → `400` `"A value is too long for its field"`
  - `22003` numeric out of range → `400` `"A numeric value is out of range"`
- Otherwise `status = err.status || 500`:
  - When `status >= 500`, server logs `[error]` with `err.stack || err.message` to server console.
  - Client `message` is `"Internal server error"` **only** when `status === 500`; non-500 statuses (such as `503` Cloudinary-not-configured and `502` Cloudinary provider failure) keep their descriptive `err.message`. Multer `LIMIT_FILE_SIZE` is caught inside `routes/uploads.js` wrapper middleware before reaching `errorHandler` and returns `400` `"Image exceeds 5MB size limit"`.

Common route-level status codes:
- `201` on create endpoints: register, project, member add, site, tree, replacement, task, inspection, image upload. Idempotent replays return **`200`** with `{ ..., deduplicated: true }`.
- `200` with `data: null` on action/void responses (`"Project archived"`, `"Site deleted"`, `"Photo deleted"`, `"Inspection approved"`, password update, logout, etc.). `POST /tasks/:id/complete` returns `{ task }`.
- `401` missing/invalid/expired access token (`"Authentication required"` or `"Invalid or inactive account"`), wrong login credentials (`"Invalid email or password"`), anonymous request on private project (`"Authentication required"`), or invalid/revoked/expired refresh token; `403` authenticated but insufficient role/permission (`"Forbidden"`), CSRF mismatch (`"Invalid CSRF token"`), or valid login on disabled account (`403` `"Account is disabled"`); `404` missing resource (`"Route not found"` on unmatched `/api` paths, `"Tree not found"`, `"Task not found"`, etc. — private-project non-members get `403` on `loadTreeAccess` trees and `GET /tasks/:id` once a task ID exists); `409` conflict (`"Email is already registered"` pre-check on register, generic `23505` message, or site deletion blocked by existing trees); `400` validation/state errors (`"Validation failed"`, self-demote/deactivate guard, cancelled-task completion, etc. — note `PUT /inspections/:id` on `APPROVED` by non-admin returns `403` `"Approved inspections cannot be edited by submitter"`); `503` Cloudinary not configured; `502` Cloudinary provider upload failure.

---

## 6. Route Modules, Guards, and Cross-Cutting Helpers

| File (under `src/routes/`) | Responsibility & notable rules |
|---|---|
| `auth.js` | Register (`registerSchema`, bcrypt 12, `ADMIN` excluded by enum, case-insensitive lowercased email uniqueness, sets cookies + returns user), login (`loginSchema`, inactive → `403`), logout (revokes refresh row by hash, clears cookies), refresh (validates `tp_refresh` JWT + DB hash row not revoked/expired, rotates `revoked_at`, issues new access/refresh/CSRF), `/me`, forgot-password (always `200`, `devToken` only non-prod & existing user, stores SHA-256 hash in `activity_logs` with 30-min expiry), reset-password (marks token used, updates hash, revokes all user's refresh tokens). Login/register/refresh also rotate `tp_csrf`. |
| `users.js` | `GET /lookup` (any authenticated user; trimmed `q` <2 chars → `{ users: [] }`, else searches `is_active=true` users with `email ILIKE` or `full_name ILIKE` `%q%`, limit 20 → `{ users: [{ user_id, full_name, role }] }` for member/caretaker/assignee pickers), `GET /me` (`{ user }` via `pub()` helper including `preferences`), `PUT /me` (`profileSchema`: `full_name` 2–120, `phone` ≤40, `profile_image` URL or `""`; `full_name`/`phone` via `COALESCE` so `null` keeps old value, `profile_image` cleared to `NULL` only when `""` passed), `PUT /me/password` (`pwSchema` + Zod refinement `new_password === confirm_password`; verifies current → `400` if wrong; revokes all other sessions' refresh tokens, or **all** refresh tokens if caller sent no `tp_refresh` cookie), `PUT /me/preferences` (body must be non-array object else `400`; `JSON.stringify(prefs).slice(0, 5000)` replaces whole JSONB — keep payloads small since hard char-slicing above 5000 could cut JSON mid-token), `GET /` (global `ADMIN` else `403`, `q` ILIKE name/email, limit 200), `GET /:id` (self or global `ADMIN` else `403`), `PUT /:id` (global `ADMIN` else `403`; validates `role` ∈ 5 global roles and `is_active` boolean; blocks self-demotion/self-deactivation `400`; logs `ADMIN_UPDATE` in `activity_logs`). All routes defined **before** `/:id` (`/lookup`, `/me*`) so Express matches them first. |
| `projects.js` | `GET /` (scope: public + member/organizer, or all for global `ADMIN`; `mine=true`, `q`, `status`, `visibility` only for admin/mine, allowlisted `sort`, `page`/`pageSize` default 20/max 100; attaches `my_role`; masks `organizer_name` unless insider or `privacy_public_name` enabled and strips `organizer_public_name_pref`), `POST /` (global `INDIVIDUAL`/`ORGANIZER`/`ADMIN` only; creator inserted into `project_members` as `ORGANIZER`), `GET /:id` (`{ project, role }`), `PUT /:id` (project `ORGANIZER`/`ADMIN`), `DELETE /:id` (soft archive `status='ARCHIVED'`), `GET/POST /:id/members` (`GET` member/organizer/admin project role; `POST` org role, by `user_id` or `email`, roles `MEMBER,ORGANIZER,CARETAKER,INSPECTOR,ADMIN`, upsert on conflict, sends `PROJECT_INVITATION`), `DELETE /:id/members/:userId` (org role; primary `organizer_id` removal blocked `400`), `GET/POST /:id/sites` (`POST` org role, `siteSchema`). |
| `sites.js` | `GET /:id`, `PUT /:id` (org role, `siteSchema.partial()`), `DELETE /:id` (org role; `409` if trees exist on site, else deletes → `200` `"Site deleted"`). |
| `trees.js` | `GET /` (scope filters, `q`/`species`/`status`/`project_id`/`site_id`, allowlist sort, `pageSize` 20/max 100; `my_role` and `caretaker_name` masking), `POST /` (project `MEMBER`/`ORGANIZER`/`ADMIN` role; `nextTreeCode` inside `withTransaction` via `tree_code_seq`; logs `REGISTER`), `GET /:id` (`optionalAuth` + `loadTreeAccess`: project `access.ok` OR assigned tree `caretaker_id === self` can view, including caretakers on PRIVATE projects; non-caretaker failure codes `404` tree missing / `401` anonymous on PRIVATE / `403` logged-in non-member on PRIVATE; returns `{ tree, access_role, latest_inspection, previous_height_cm, growth_cm, inspections, photos, tasks, original_tree, replacements, ... }` — `tasks: []` and filtered non-`APPROVED` inspections for non-privileged callers; `caretaker_name` masked to `"Assigned Caretaker"` for non-privileged), `PUT /:id` (project `ORGANIZER`/`ADMIN` or global `ADMIN` via `ctx.role`; `treeSchema.partial()`; logs `STATUS_CHANGE` when status changes), `GET /:id/inspections`, `GET /:id/photos`, `GET /:id/history` (merged `activity_logs` + inspections + completed tasks; non-privileged see only `APPROVED` inspections and no task entries), `POST /:id/replacements` (`ctx.role` `ADMIN`/`ORGANIZER` only; creates new tree row with `replacement_of` and fresh code/status, logs `REPLACEMENT_REGISTERED`). |
| `inspections.js` | `GET /` (anonymous: public `APPROVED` only; non-admin: accessible/owned/submitted/caretaker scoped; adds per-row `can_review` boolean and masks `inspector_name` to `"Inspector"` for non-insiders; `pageSize` 50/max 200), `POST /` (project `ADMIN`/`ORGANIZER`/`MEMBER` role, assigned tree caretaker, or global `INSPECTOR`; per-user `idempotency_key` check + unique partial index race catch → `200 deduplicated`; project `ADMIN`/`ORGANIZER` role or global `INSPECTOR` → auto-`APPROVED` and applies `current_status`, else `SUBMITTED` + tree `UNDER_REVIEW` + `INSPECTION_SUBMITTED` notification to organizer; logs `INSPECTION`), `GET /:id` (`optionalAuth`; `isInsider` = `inspector_id === self` or tree `caretaker_id === self` or `access.role` non-null or global `INSPECTOR`/`ADMIN` → full `{ inspection, photos }`; non-insiders need `access.ok` AND `review_status === 'APPROVED'` to view `{ inspection: { ...i, inspector_name: "Inspector" }, photos }`, else `401` if `access.reason === "auth"` or `403` otherwise), `PUT /:id` (owner or global `ADMIN` else `403`; `APPROVED` editable only by global `ADMIN` else `403`; validates `condition` and non-negative `height_cm`/`trunk_girth_cm`; does **not** change tree status), `POST /:id/submit` (owner or global `ADMIN`, not `APPROVED`; sets `SUBMITTED` + tree `UNDER_REVIEW` in transaction, notifies organizer, `200` `data: null` `"Inspection submitted for review"`), `POST /:id/review` (global `ADMIN`, global `INSPECTOR`, or project `ORGANIZER`/`ADMIN` role; `decision` `APPROVED`/`REJECTED`/`FLAGGED` or `review_status` alias; on `APPROVED` sets tree `current_status` to latest `APPROVED` inspection `condition` by `inspection_date DESC`; logs `INSPECTION_REVIEW`; notifies inspector when reviewer ≠ inspector; `200` `data: null` `"Inspection approved"` / `"Inspection rejected"` / `"Inspection flagged"`). |
| `tasks.js` | `GET /` (auth required; non-admin scoped to assigned/organizer/project-member tasks; `status`, `assigned_to`, `tree_id`, `project_id`, `overdue=true`, `q` filters; computes `is_overdue`; `pageSize` 50/max 200), `POST /` (project `MEMBER`/`ORGANIZER`/`ADMIN` role; `taskSchema`; per-user `idempotency_key`; sends `TASK_ASSIGNED` to `assigned_to` whenever `assigned_to` is non-null, **including self-assignment**), `GET /:id` (global `ADMIN`, assignee, creator, or any non-null `access.role` on project; `404` `"Task not found"` if ID missing, `403` `"Forbidden"` if task exists but caller not permitted), `PUT /:id` (manager via `canManageTask` — global `ADMIN`, `created_by=self`, or project `ORGANIZER`/`ADMIN` — can edit `task_type`, `description`, `due_date`, `task_status`, `assigned_to`; non-manager assignee only `description`, `task_status`; `CANCELLED` manager-only `403`; cannot complete `CANCELLED` `400`; `completed_at=COALESCE(completed_at, NOW())` when `task_status === "COMPLETED"` and `completed_at=NULL` for any other explicit `task_status` value, left untouched when `task_status` omitted; sends `TASK_ASSIGNED` when `isManager && updated.assigned_to && updated.assigned_to !== task.assigned_to`), `POST /:id/complete` (assignee or manager; `200` `"Task already completed"` if already `COMPLETED`, rejects `CANCELLED` `400`, optional `notes` appended via SQL concatenation after `" \| Note: "`), `POST /:id/cancel` (manager-only → `CANCELLED`). |
| `uploads.js` | `POST /images` (Multer `memoryStorage` 5 MB/1 file `image` → magic-byte JPEG/PNG/WebP → tree target RBAC for non-profile/project purposes → `cloudinaryConfigured` else `503` → `upload_stream` folder `<CLOUDINARY_FOLDER>` [+`/profiles` or `/projects`]; failure `502`; `purpose=profile` updates `users.profile_image`, `purpose=project` returns `image_url` without DB write, default inserts `tree_photos` row; all `201`), `DELETE /:id` (uploader, project org role, or global `ADMIN`; calls `cloudinary.uploader.destroy` when configured then deletes `tree_photos` row). |
| `analytics.js` | `/dashboard` (scoped stats + extra `pending_inspections`, `overdue_tasks`, `charts` `{ species, monthly_planting, inspection_activity, growth_trends }`, `project_comparison` and `recent.projects` for logged-in users, `recent.trees`, `recent.inspections`), `/projects/:id` (`{ stats, species, sites }`), `/survival` (`{ stats }` public-scope or accessible scope), `/species` (`{ species }`), `/maintenance` (`requireAuth` — `total_due`, `completed`, `overdue`, `completion_rate`, `reporting_period` excluding `CANCELLED`). |
| `reports.js` | Exact routes: `GET /print-helper.js` (unauthenticated JS asset for CSP-safe HTML report printing), `GET /projects/:id` (`optionalAuth`), `GET /plantation` (`optionalAuth`), `GET /survival` (`optionalAuth`), `GET /inspections` (`optionalAuth`), `GET /maintenance` (`requireAuth`), `GET /species` (`optionalAuth`), `GET /replacements` (`optionalAuth`) — all under `/api/v1/reports`. `format` = `json` (`{ rows, meta }`), `csv` (`\uFEFF` BOM, `Content-Disposition` attachment), `pdf` (`services/pdf.js` PDFKit stream), `html` (CSP-safe page loading `/api/v1/reports/print-helper.js` script route). Limits: 10,000 plantation, 5,000 inspections/maintenance. Privacy: `organizer_name` / `inspector_name` masking applied consistently to JSON, CSV, PDF, HTML outputs. |
| `notifications.js` | `GET /` (latest 50 for user + `unread_count` count of all unread rows for user), `POST /read-all` (`UPDATE ... WHERE user_id=$1 AND is_read=false` → `200` `data: null` `"All notifications marked as read"`), `POST /:id/read` (`UPDATE ... WHERE notification_id=$1 AND user_id=$2` scoped to owner → always `200` `data: null` `"Marked as read"`, even if already read or not owned — idempotent no-op). |

*(Exact query/body field types, max lengths, and response keys are documented in [`../docs/API.md`](../docs/API.md).)*

### Services, middleware, jobs

- `src/middleware/auth.js`: exports `requireAuth` (reads `tp_access`, `verifyAccessToken`, queries `users` for fresh `role`/`is_active`; missing/invalid/expired token → `401` `"Authentication required"`; missing user row or `is_active=false` → `401` `"Invalid or inactive account"`), `optionalAuth` (if no `tp_access` cookie, calls `next()` immediately without setting `req.user`; if cookie present, delegates to `requireAuth` — so an **invalid/expired cookie still yields `401`** rather than silently degrading to anonymous), and `requireRole(...roles)` (returns `401` if `!req.user`, `403` `"Forbidden"` if `req.user.role` not in `roles`). Admin routes in `users.js` use `requireAuth` plus inline `req.user.role !== "ADMIN"` checks (there is no `requireAdmin` export).
- `src/middleware/access.js`: `getProjectRole(user, projectId)` (null if `!user`; global `ADMIN` → `"ADMIN"`; primary `projects.organizer_id` → `"ORGANIZER"`; else `project_members.role` or `"MEMBER"` if row exists with falsy role), `canAccessProject(user, projectId)` (`{ ok, reason?, project, role }` — missing project `{ ok:false, reason:"not_found" }`; `PUBLIC` project `{ ok:true, role }` with `role:null` for non-members; `PRIVATE` project anonymous `{ ok:false, reason:"auth" }`; `PRIVATE` logged-in non-member `{ ok:false, reason:"forbidden" }`), `requireProjectAccess(paramName = "id", { write = false } = {})` middleware (`404` `not_found` / `401` `auth` / `403` `forbidden`; with `write: true` only `role === "ADMIN" || role === "ORGANIZER"` passes), `getProjectIdForSite(siteId)`, `getProjectIdForTree(treeId)`.
- `src/services/analytics.js`: `computeSurvivalStats` (single parameterized SQL aggregate distinguishing originals `replacement_of IS NULL` vs replacements; returns `original_planted`, `living_original`, `dead_original`, `missing_original`, `unknown_unconfirmed`, `needs_attention_original`, `replacement_trees`, `living_replacement`, and numeric `survival_rate` = `originalTotal > 0 ? Number(((livingOriginal / originalTotal) * 100).toFixed(2)) : 0`).
- `src/services/trees.js`: `nextTreeCode(client)` (`SELECT nextval('tree_code_seq')` → `` `TP-${year}-${String(n).padStart(6,"0")}` `` inside caller's transaction) and `recordActivity(client, ...)` (writes `activity_logs` rows inside transactions).
- `src/services/notifications.js`: `safeNotify({ userId, type, title, body, entityType, entityId })` — never throws (catches/logs errors so caller transactions never fail on notification write).
- `src/services/pdf.js`: PDFKit document builder for reports (tables, headers, page numbers, escaped strings).
- `src/jobs/overdue.js` (`runScheduledJobs`):
  1. Flips `PENDING`/`IN_PROGRESS` tasks with `due_date < CURRENT_DATE` to `OVERDUE` and sends `TASK_OVERDUE` (dedup per user/task/day).
  2. Sends `MAINTENANCE_DUE` for tasks due `CURRENT_DATE` through `CURRENT_DATE + 2 days` to `assigned_to || organizer_id` (dedup per user/task/day).
  3. Sends `INSPECTION_REMINDER` to project organizers once per 7 days for trees planted ≥7 days ago in `ALIVE`/`NEEDS_ATTENTION`/`NEEDS_INSPECTION` with no `APPROVED` inspection within `INSPECTION_REMINDER_DAYS` (default `30`).

---

## 7. Database Directory & Documented Structure Adjustments

- `database/schema.sql` — canonical DDL: **7 enum types**, **11 tables** (`users`, `projects`, `sites`, `project_members`, `trees`, `inspections`, `tree_photos`, `care_tasks`, `activity_logs`, `notifications`, `refresh_tokens`), **`tree_code_seq`**, **20 explicit indexes** (including per-user partial unique indexes `uq_inspections_idempotency` and `uq_tasks_idempotency`).
- `database/migrations/002_offline_idempotency.sql` — idempotent migration dropping legacy global unique constraints (`inspections_idempotency_key_key`, `care_tasks_idempotency_key_key`) and replacing them with per-user partial unique indexes (`(inspector_id, idempotency_key)` and `(created_by, idempotency_key)` `WHERE idempotency_key IS NOT NULL`) so offline sync keys never collide across different users. (`database/migrations/README.md` explains running order.)
- `database/migrate.js` — `npm run db:migrate` entry point; executes `schema.sql` then `002_offline_idempotency.sql` via `execSql`, then closes DB connection. No migration-history table is maintained — all DDL is written idempotently.
- `database/seed.js` — exports `seedDatabase()` and runs it directly when invoked as a CLI script (`npm run db:seed`).
  - **CLI direct run vs startup import:** startup (`server.js`) enforces `SEED_DEMO` policy and `users` count `= 0` before importing it; direct CLI run (`node database/seed.js`) ignores `SEED_DEMO` and calls `seedDatabase()`, which skips if `admin@treeproof.local` already exists (`{ already: true }`).
  - Seeds **sample-labelled** accounts (`Sample Admin` `admin@treeproof.local` `ADMIN`, `Sample Organizer` `organizer@treeproof.local` `ORGANIZER`, `Sample Organizer Two` `organizer2@treeproof.local` `ORGANIZER`, `Sample Caretaker` `caretaker@treeproof.local` `CARETAKER`, `Sample Inspector` `inspector@treeproof.local` `INSPECTOR` — all with phone `9000000000`–`9000000004`, password `Password123!` hashed once at bcrypt cost 12).
  - Seeds 3 Sample projects (60 original + 3 replacement = 63 trees total; p1 `Sample Urban Greening Drive` PUBLIC `80%` survival + 2 replacements; p2 `Sample Campus Biodiversity Park` PUBLIC `77.78%` survival + 1 replacement; p3 `Sample Coastal Shelterbelt Pilot` PRIVATE `PLANNED` `50%` survival, 0 replacements), 4 sites (2 on p1, 1 on p2, 1 on p3 — Pune, Bengaluru, Kochi coordinates), and species names (`species_name` + `common_name` stored directly on `trees` rows — there is **no** separate `species` table) cycling through 6 species (Neem, Peepal, Mango, Teak, Drumstick, Pongam). Every tree code is drawn from `SELECT nextval('tree_code_seq')` inside the seed transaction (`TP-<currentYear>-NNNNNN`), so post-seed registrations never collide with seed codes. Every inserted tree also gets a `'REGISTER'` `activity_logs` row.
  - Membership rows: for **each** of the 3 projects, `mkProject` inserts 3 `project_members` rows — project organizer as `'ORGANIZER'`, sample caretaker as `'CARETAKER'`, sample inspector as `'INSPECTOR'` — and then explicitly adds sample `organizer` (`orgId`) as `'MEMBER'` on p3 (`ON CONFLICT DO NOTHING`; p3's primary `organizer_id` is `organizer2`). Note project-member roles `'CARETAKER'` and `'INSPECTOR'` do not by themselves grant `POST /inspections` (see `KNOWN_LIMITATIONS.md`), but sample caretaker is also assigned to individual trees via `trees.caretaker_id`.
  - Inspections: **62 `APPROVED` sample inspections total** (no `SUBMITTED`/`REJECTED` rows seeded), all `inspector_id` = sample inspector and self-reviewed (`reviewed_by` = inspector): on p1, each of the 24 `ALIVE`/`NEEDS_ATTENTION` originals gets 2 rows — baseline `2026-03-10T09:00:00Z` (`condition` = tree's seed status, `height_cm = 40 + (seq % 15)`, `trunk_girth_cm = 3 + (seq % 3)`) and follow-up `2026-08-15T09:00:00Z` (`height_cm = 75 + (seq % 30)`, `trunk_girth_cm = 6 + (seq % 4)`) = 48 rows; on p2, each of the 14 `ALIVE` originals gets 1 row on `2026-09-05T09:00:00Z` (`condition: 'ALIVE'`, `height_cm = 50 + i*2`) = 14 rows; p3 gets none. (Seeded `trees.current_status` is set at insert time and left unchanged by these direct SQL seed inserts — tree statuses already match.)
  - Tasks: **8** care tasks assigned to sample caretaker and created by sample `organizer` covering all 5 statuses in seed (`4 × PENDING`, `1 × IN_PROGRESS`, `1 × OVERDUE`, `1 × COMPLETED` with `completed_at`, `1 × CANCELLED`); note one `PENDING` task (`TREE_PROTECTION`) is due `CURRENT_DATE - 6 days`, so the first hourly-job run at server startup flips it to `OVERDUE` and sends `TASK_OVERDUE`.
  - Notifications: `WELCOME` + `TASK_ASSIGNED` sample rows for the caretaker and `WELCOME` for the sample organizer (`WELCOME` is a schema enum value seeded for demos; the 7 runtime-emitted types are listed in §6 / `docs/API.md`).
  - `database/seeds/README.md` points here per PRD structure convention.
- `src/controllers/README.md` and `src/models/README.md` — present per PRD Part 13 directory list, documenting why handlers live in `src/routes/` and parameterized SQL lives in routes + `src/services/` + `src/config/db.js` without ORM model classes.

Full schema/seed/backup reference: [`../docs/DATABASE.md`](../docs/DATABASE.md).

---

## 8. Testing (`tests/`)

`vitest.config.js` pins test environment (`DB_DRIVER=pglite`, `PGLITE_DATA_DIR=memory`, `NODE_ENV=test`, dedicated test JWT secrets, `RATE_LIMIT_MAX=100000`, `fileParallelism: false`, `pool: "forks"`, 120s test/hook timeouts). Keep `AUTH_RATE_LIMIT_MAX` blank or ≥1000 in `backend/.env` so `dotenv` doesn't lower the auth limiter below suite traffic.

| Suite | Tests | Main coverage |
|---|---|---|
| `tests/api.test.js` | 18 | Registration/login/HttpOnly cookies/CSRF, invalid password & missing CSRF rejection, project/site setup, concurrent Tree ID uniqueness, tree CRUD, inspections/photos upload validation, PRD survival scenario (84% / 40 replacements / 30 unconfirmed), task lifecycle |
| `tests/features.test.js` | 9 | Role-based project creation rules (`INDIVIDUAL`/`ORGANIZER`/`ADMIN` allowed; `CARETAKER`/`INSPECTOR` `403`), member management & non-removable primary organizer, project-role `ORGANIZER`/`ADMIN` tree & inspection review permissions (and `can_review` flags), private record hiding (`401`/`403`), DB-level duplicate Tree ID constraint, search/filter/pagination, real PDF `%PDF` magic bytes / BOM CSV / HTML without inline JS, admin user management & password reset (`devToken`) & preferences, public personal-name/caretaker/task-list privacy and public `APPROVED` inspection detail |
| `tests/sync-notifications.test.js` | 18 | Offline sync idempotency keys (replay & concurrent duplicates, per-user isolation), maintenance & analytics scoping, 7 notification types & bell endpoints (`read-all`, `:id/read`, unread count), scheduled overdue/due/reminder job behavior & deduplication, refresh-token rotation & replay rejection, password-change session revocation (other sessions revoked, current preserved) |

Verified run on Node `v26.15.0`: **3 files passed, 45/45 tests passed**.

### Manual/live verification helpers

- Live HTTP smoke script (57 checks) runs with `node smoke-http.mjs` against a running server at `http://localhost:4000` on a freshly seeded demo database (uses the 5 sample accounts).
- Without Cloudinary env vars set, `POST /api/v1/uploads/images` with a valid magic-byte PNG/JPEG/WebP returns `503` naming `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` — tested in both Supertest and live HTTP.

---

## 9. Docker Image (`Dockerfile`)

Build from **repository root** (context `.`, file `backend/Dockerfile`):

```bash
docker build -f backend/Dockerfile -t treeproof .
```

- Stage 1 (`deps`, `node:20-bookworm-slim`): installs `python3 make g++` (only needed if `bcrypt` has no prebuilt binary), copies `backend/package.json` and `backend/package-lock.json`, runs `npm ci --omit=dev && npm cache clean --force`.
- Stage 2 (`runtime`, `node:20-bookworm-slim`): sets `NODE_ENV=production`, `PORT=4000`, `WORKDIR /app/backend`; copies `node_modules` and `package*.json` plus `src/` and `database/` (owned by `node`), and `frontend/` to `/app/frontend` (so `path.resolve(__dirname, "../../frontend")` in `app.js` and `../database/...` in `server.js` resolve unchanged). Runs as `USER node`.
- `EXPOSE 4000`, Docker `HEALTHCHECK` hitting `http://127.0.0.1:<PORT>/api/v1/health` (liveness only), `CMD ["node", "src/server.js"]`.
- Because `npm ci --omit=dev` omits devDependencies, **PGlite and Vitest are not in the image** — `DB_DRIVER` must be `postgres` with a valid `DATABASE_URL`. Root `.dockerignore` excludes `.env`, `node_modules`, `backend/data`, logs, and docs from build context.

Docker was not available in the build environment to execute this build — test `docker compose build && docker compose up` in your staging environment.
