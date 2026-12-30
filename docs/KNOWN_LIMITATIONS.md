# TreeProof Known Limitations

This document lists **honest, verified boundaries** of the current TreeProof implementation: what is fully implemented and tested, what is implemented but depends on external services or infrastructure that could not be exercised in the build environment, and known minor behavioral quirks.

Nothing in this file is a promise that an unverified integration works — items explicitly marked **not executed here** must be validated in your target environment before relying on them.

Related docs: [`COMPLETION_REPORT.md`](../COMPLETION_REPORT.md) · [`INSTALLATION.md`](./INSTALLATION.md) · [`DEPLOYMENT.md`](./DEPLOYMENT.md) · [`USER_GUIDE.md`](./USER_GUIDE.md) · [`API.md`](./API.md).

---

## 1. External Integrations Not Executed End-to-End

### 1.1 Cloudinary real cloud upload & deletion — **NOT executed in this environment** (partial acceptance coverage)

- Cloudinary credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) were **not configured** in the build environment, and no real Cloudinary account was called.
- **What IS implemented and verified locally:**
  - Upload endpoint order: Multer `memoryStorage` (field `image`, 1 file, 5 MB cap → `400` `"Image exceeds 5MB size limit"`) → real **magic-byte** check for JPEG (`FF D8 FF`), PNG (`89 50 4E 47`), WebP (`RIFF…WEBP`) (`400` for fake/mismatched extensions) → target authorization for tree photos (`403`/`404`/`400`) → Cloudinary-config check.
  - When Cloudinary env vars are blank, `POST /api/v1/uploads/images` returns **HTTP `503`** with a message naming the three missing variables. Verified both via Supertest and live HTTP (`check-upload503.mjs`).
  - Cloudinary SDK errors during `upload_stream` map to **HTTP `502`** (`"Cloudinary storage upload failed: ..."`).
  - Form UX handles upload failures honestly without losing already-saved records: registering a tree still saves the tree and warns *"Tree registered, but photo was not uploaded"*; creating a project warns and continues without the banner; inspection submission saves the inspection and warns that its photo wasn't uploaded.
- **What was NOT verified:** a real `cloudinary.uploader.upload_stream` round-trip returning a live `secure_url`/`public_id` on `res.cloudinary.com`, browser rendering of that hosted URL from Cloudinary, and real `cloudinary.uploader.destroy(public_id)` asset deletion (`DELETE /api/v1/uploads/:id` deletes the DB row regardless, and calls `destroy` only when Cloudinary is configured — if Cloudinary is unconfigured, `tree_photos` rows have no real Cloudinary `public_id` anyway since uploads never succeeded).
- **Impact on PRD Part 15 Final Acceptance Criteria:** item 9 (*"Upload a photograph"*) is **not verified end-to-end against cloud storage** in this environment. The UI, API, validation, RBAC, database persistence for photos, and honest 503 fallback are implemented; final proof of criterion 9 requires configuring valid `CLOUDINARY_*` credentials and running one real upload/delete.

### 1.2 Email and SMS delivery — **Not implemented (by design, never faked)**

- Part 9 requires in-app notifications and forbids pretending an email or SMS was sent unless a provider is configured and confirms delivery. TreeProof therefore implements **in-app bell notifications only** (plus scheduled jobs).
- There is **no SMTP / SendGrid / SES / SMS provider integration** anywhere in the codebase.
  - Password reset (`POST /auth/forgot-password`) always returns HTTP `200` for anti-enumeration. It states plainly that email delivery is not configured. Only when `NODE_ENV !== "production"` and the email exists does it include `data.devToken` (also pre-filled into the reset modal on `login.html`) so local development can complete a password reset. In production (`NODE_ENV=production`), **self-service password reset cannot complete without administrator/database intervention** because no email or token-delivery channel is provided — an administrator must reset the bcrypt hash or use a direct database update.
  - Settings → "Request weekly email digest" (`notify_email_digest`) is saved to `users.preferences` only and **never sends a digest**.

### 1.3 Live PostgreSQL server (`pg` `Pool`) — code written, **not executed against a running PostgreSQL server here**

- No system PostgreSQL server is installed on the build machine.
- The `pg` `Pool` code path (`src/config/db.js`, `DB_DRIVER=postgres` or non-`pglite:` `DATABASE_URL`) and SQL dialect are standard PostgreSQL (and PGlite itself is real PostgreSQL compiled to WASM running the exact same `schema.sql` and queries). All **45 Vitest tests** and the **57-check HTTP smoke suite** passed on PGlite.
- However, driver-specific behaviors of a remote `pg` server — real TCP/TLS handshakes, `pgPool.query` multi-statement execution of `schema.sql` + `002_offline_idempotency.sql`, connection-pool saturation/reconnect behavior, `pg_dump`/`pg_restore` — were **not run against a separate PostgreSQL daemon** in this workspace. Test against your target Postgres 13+ instance in staging before production.

### 1.4 Docker image and Docker Compose — **authored, statically reviewed, NOT built or started here**

- Docker is not installed on the build machine. `docker compose build`, `docker compose up`, the `Dockerfile` `HEALTHCHECK`, named volume `pgdata` persistence, and container-to-container networking were **not executed**.
- The files follow standard patterns (`node:20-bookworm-slim` multi-stage build, `npm ci --omit=dev`, non-root `node` user, `postgres:16-alpine`, `pg_isready` healthcheck with `service_healthy` dependency, build context = repo root). Validate with `docker compose build` and a staging smoke pass before deployment (see [`DEPLOYMENT.md`](./DEPLOYMENT.md) §3).

### 1.5 External CDNs and map tiles (Leaflet, Chart.js, OpenStreetMap)

- Leaflet 1.9.4 (`unpkg.com`), Chart.js (`cdn.jsdelivr.net`), and OpenStreetMap tiles (`*.tile.openstreetmap.org`) load from public third-party servers over the internet. The service worker deliberately does **not** cache cross-origin CDN scripts or map tiles (only same-origin static shell files).
- Consequences:
  - Without internet (or if an ad-blocker / corporate firewall blocks `unpkg.com`, `cdn.jsdelivr.net`, or `tile.openstreetmap.org`), **interactive maps and Chart.js charts cannot render** on a cold load. Map page detects missing `window.L` after ~6s and shows a clear message with a **Retry Loading Map** button; charts simply don't draw (no fake placeholder data is drawn).
  - Rendering the map sends standard tile HTTP requests (with `Referer`/IP, and tile x/y/z coordinates indicating the viewed area) to OpenStreetMap servers — inherent to client-side OSM raster maps. "Show my location on map" itself never POSTs your GPS to TreeProof.
  - OSM public tile servers have usage policies — fine for demos and moderate use, not high-volume production tile serving without your own tile provider.

### 1.6 Git repository / GitHub / pgAdmin / Postman (PRD Part 12 software list)

- Part 12 lists development software (VS Code, Git, GitHub account, PostgreSQL, pgAdmin, Postman, etc.) — these are local developer tooling choices, not runtime dependencies of TreeProof. TreeProof runs with Node + npm and any SQL/HTTP client.
- The build workspace is **not initialized as a Git repository** (`git` commits were not made), and `pgAdmin`/`Postman` were not used — API testing was done with Supertest, live HTTP Node scripts, and an automated browser.

---

## 2. Database, Migrations, and Scaling Boundaries

1. **PGlite is single-process and serialized:**
   - `@electric-sql/pglite` (WASM PostgreSQL) runs in-process and persists to `backend/data/pglite` (or memory when `PGLITE_DATA_DIR=memory`).
   - Every `query`/`execSql` operation is serialized onto a single JS promise queue (`enqueuePgLite`), and `withTransaction` holds one queue slot for its whole callback. This guarantees isolation (no cross-request transaction bleed), but throughput is bounded by one connection — fine for single-user dev, demos, and small pilots, **not** for concurrent production loads or horizontal scaling.
   - Never open the same `PGLITE_DATA_DIR` from two Node processes simultaneously (second process can fail on directory lock or corrupt files). Stop the server cleanly before copying a PGlite data folder for backup.
   - PGlite is a `devDependency` and is **not** present in the Docker image (`npm ci --omit=dev`). `docker-compose.yml` always sets `DB_DRIVER=postgres`.
2. **No migration history table:**
   - `schema.sql` and `migrations/002_offline_idempotency.sql` are idempotent and run at every startup when `RUN_MIGRATIONS=true` (default), and `initPgLite()` also runs `schema.sql` on PGlite init.
   - Future schema changes must be written idempotently (or tracked with a tool like `node-pg-migrate`/`knex` added later). With multiple app replicas on `DB_DRIVER=postgres`, concurrent startup DDL can race — prefer `npm run db:migrate` once per deploy and `RUN_MIGRATIONS=false` on replicas.
3. **`DATABASE_SSL=true` disables CA chain verification:**
   - `pg` `Pool` is constructed with `ssl: { rejectUnauthorized: false }` when `DATABASE_SSL=true`. Traffic is encrypted with TLS, but the server certificate is **not** verified against a trusted CA (weaker MITM protection than strict verification). Code is a one-line change if strict CA verification is needed (`src/config/db.js`).
4. **`tree_code_seq` is global, not per-year:**
   - Tree IDs use format `TP-YYYY-NNNNNN` where `YYYY` is the **current year at registration time** (`new Date().getFullYear()`) and `NNNNNN` comes from one global PostgreSQL sequence `tree_code_seq` (`START 1`, 6-digit zero-pad). After New Year, numbering continues from the sequence (e.g., if sequence is at 100 in January, first 2027 tree is `TP-2027-000101`, not `TP-2027-000001`). Uniqueness is guaranteed by `UNIQUE(tree_code)` and sequence transactions (verified for simultaneous registrations), but codes are not contiguous per year and rolled-back inserts can leave sequence gaps (normal PostgreSQL sequence semantics).
5. **Soft-archive and hard-delete mix:**
   - `DELETE /api/v1/projects/:id` is a soft archive (`status='ARCHIVED'`, returns `"Project archived"`). Sites (`DELETE /sites/:id`) and tree photos (`DELETE /uploads/:id`) are hard-deleted (`409` for a site that still has trees; no tree hard-delete endpoint is exposed via REST — trees are marked `DEAD`/`MISSING` or archived via project archival). Members are removed from `project_members` (audit rows in `activity_logs` referencing that user are retained).
6. **`activity_logs` is append-only in normal flows, but password-reset tokens share the table:**
   - Password-reset tokens are stored as SHA-256 hashes in `activity_logs` rows with special action/type markers (`token_hash:<sha256>` then `:used`). This avoids a separate table, but mixes security tokens with the audit trail and requires a DB query to clean up expired reset rows (they are simply ignored after their 30-minute expiry window).
7. **`review_status` enum includes unused `PENDING`:**
   - The PostgreSQL enum `review_status` contains `PENDING` alongside `SUBMITTED`, `APPROVED`, `REJECTED`, `FLAGGED` (schema compatibility), but **no write path creates `PENDING`** inspections. The `inspections.html` status filter dropdown includes `PENDING` — selecting it returns an empty list. Real workflow states are `SUBMITTED` → `APPROVED`/`REJECTED`/`FLAGGED` (plus direct `APPROVED` auto-approval on create).

---

## 3. Authentication, Sessions, and Security Boundaries

1. **Access-cookie `Max-Age` is fixed at 15 minutes even if `JWT_ACCESS_TTL` changes:**
   - `src/utils/auth.js` signs JWTs with `expiresIn: process.env.JWT_ACCESS_TTL || "15m"` (embedded `exp` claim), but exports `accessMaxAgeMs = 15 * 60 * 1000` hardcoded for the `tp_access` cookie. Setting `JWT_ACCESS_TTL=1h` makes the JWT valid for 1h inside a cookie the browser drops after 15m; setting `JWT_ACCESS_TTL=5m` makes the cookie outlive the JWT (API returns 401 after 5m and `api.js` silently calls `/auth/refresh`). Leave `JWT_ACCESS_TTL` at `15m` or adjust `accessMaxAgeMs` in code to match.
2. **Refresh-token replay does not revoke an entire token family:**
   - Refresh tokens are stored as SHA-256 hashes in `refresh_tokens` and rotated on `POST /auth/refresh` (old row gets `revoked_at`). Presenting an already-revoked/expired refresh token returns `401` (and clears cookies where applicable), but does **not** implement reuse-detection cascading revocation of all descendant tokens in that token chain. Changing a password via `PUT /users/me/password` revokes all other refresh tokens (except the caller's current one); `POST /auth/reset-password` revokes **all** of that user's refresh tokens.
3. **CSRF token rotates on login, register, and refresh:**
   - All non-`GET` `/api/v1/*` requests (including `/auth/login`, `/auth/logout`, `/auth/refresh`) require `x-csrf-token` header matching the `tp_csrf` cookie. After `/auth/refresh` rotates `tp_csrf`, `api.js` updates its token handling for subsequent calls. Raw `curl`/script clients must fetch `/api/v1/auth/csrf`, read cookies, and re-read `tp_csrf` after login/refresh (see [`API.md`](./API.md) examples). Double-submit CSRF is cookie-based, so browser `SameSite` settings (`lax` default, `none` only when `COOKIE_SECURE=true` for cross-site) also matter.
4. **Logout is a server call — network failure leaves cookies until browser/session expiry:**
   - Clicking **Logout** calls `POST /auth/logout` (revokes the refresh token row in `refresh_tokens` and clears cookies), removes `tp_offline_profile`, and clears IndexedDB. If the server cannot be reached when logging out, local client state (`tp_offline_profile`, IndexedDB) is still cleared (with confirmation if unsynced queue items exist), but the HttpOnly auth cookies on that browser can only be removed by the browser/server response or manual site-data clearing until they expire (`tp_access` ≤15m, `tp_refresh` up to `JWT_REFRESH_TTL_DAYS` default 7 days).
5. **In-memory per-process rate limits:**
   - `express-rate-limit` uses the default `MemoryStore`: counters reset on server restart and are not shared across multiple Node replicas/containers (with N replicas, effective limits are roughly N×). If behind a reverse proxy, set `TRUST_PROXY=true` (`trust proxy = 1`) or limits apply per proxy IP rather than end-user IP; only enable `TRUST_PROXY=true` when clients cannot bypass the proxy and spoof `X-Forwarded-For`.
6. **No account lockout or CAPTCHA; JWT secrets length not enforced at startup:**
   - Brute-force protection on `/login` and `/register` relies solely on `authLimiter` (default 50 requests per 15 min per IP in `production`, 1000 in non-production; note `AUTH_RATE_LIMIT_MAX` env var if explicitly set overrides both). There is no per-account progressive lockout or CAPTCHA. `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are required to be non-empty (code throws if missing), but code does not refuse weak/short strings at startup — operators must supply strong random secrets.
7. **No `helmet` CSP `upgrade-insecure-requests` enforcement issue on HTTP localhost, but HTTPS is mandatory for `COOKIE_SECURE=true`:**
   - On plain `http://` (local dev), set `COOKIE_SECURE=false`. Browsers silently drop `Secure` cookies over HTTP, causing login to appear to succeed and the very next request to return `401`.

---

## 4. Notifications and Automation Limits

1. **Preference flags do not suppress in-app notifications:**
   - Settings checkboxes `notify_task_assigned`, `notify_inspection_review`, and `notify_project_updates` are persisted in `users.preferences` (via `PUT /users/me/preferences`) but are **not consulted** by `safeNotify` / notification creation code. In-app bell notifications for all 7 runtime types are always created regardless of these toggles. `settings.html` states this explicitly next to the checkboxes.
2. **Scheduled job timing and deduplication:**
   - `src/jobs/overdue.js` runs once at server startup and then every **1 hour** (`setInterval(..., 60*60*1000).unref()`). It is **not** a cron-daemon with distributed locking:
     - Overdue transition: `PENDING`/`IN_PROGRESS` tasks with `due_date < CURRENT_DATE` → `OVERDUE` + `TASK_OVERDUE` notification (dedup per recipient/task/calendar day).
     - Due-soon: `MAINTENANCE_DUE` for tasks due today through +2 days, sent to `assigned_to || organizer_id` (dedup per recipient/task/day).
     - Inspection reminder: `INSPECTION_REMINDER` to project organizer once per 7 days for trees planted ≥7 days ago in `ALIVE`/`NEEDS_ATTENTION`/`NEEDS_INSPECTION` with no `APPROVED` inspection in `INSPECTION_REMINDER_DAYS` (default 30) days.
     - On multi-replica `postgres` deployments, every replica runs the job simultaneously. DB existence checks deduplicate most repeats, but concurrent check-then-insert races across replicas are theoretically possible. Run single-instance or move the job to a single scheduled worker for strict exactly-once delivery.
   - `OVERDUE` tasks do **not** automatically revert to `PENDING`/`IN_PROGRESS` if someone extends `due_date` forward — `PUT /tasks/:id` only changes `task_status` when `task_status` is explicitly included in the request body, so extending a due date leaves `task_status` as `OVERDUE` until status is also updated (or the task is completed/cancelled). Also note `PUT /tasks/:id` allowed fields differ by role: **managers** (`canManageTask`) may change `task_type`, `description`, `due_date`, `task_status`, `assigned_to`, while **non-manager assignees** may change only `description` and `task_status` (and only managers may set `CANCELLED` — otherwise `403`).
   - `safeNotify` catches and logs notification errors so a notification failure never rolls back a business transaction — conversely, a failed notification insert is not retried.

---

## 5. Offline, PWA, and Frontend Limits

1. **Offline photo uploads are NOT queued:**
   - IndexedDB `queue` syncs three operation kinds: `INSPECTION` (`POST /inspections`), `TASK_CREATE` (`POST /tasks`), and `TASK_UPDATE` (`PUT /tasks/:id`). `File`/`Blob` photo attachments are **not** stored in IndexedDB or the queue.
   - Photos selected alongside an inspection are uploaded in a **second request** after the inspection row exists. If offline (or Cloudinary unconfigured/failing), the inspection itself still saves or queues, and you must re-upload photos later from `tree-details.html` once online with Cloudinary configured.
2. **Offline sync conflict policy is "server wins on rejection; keep queue on network/5xx failure":**
   - `4xx` responses during `syncQueue()` remove the item from the local retry queue and record it in `conflictDetails` (shown in the sync status banner and on `inspections.html` / `settings.html`). TreeProof does **not** auto-merge or offer a field-by-field three-way merge editor — the user must re-enter corrected data after resolving the server-side cause (e.g. deleted tree, permission removed, failed validation).
   - Last-write-wins at field level for `TASK_UPDATE` (`PUT` patch on reconnect). Two caretakers updating the same task offline do not get a version-vector merge; the later sync overwrites the patched fields.
   - Task status updates queued offline via `TASK_UPDATE` go through `PUT /tasks/:id` (which sets `completed_at=COALESCE(completed_at,NOW())` when `task_status` is `COMPLETED`, else `NULL` — note: editing any other field of an already-`COMPLETED` task keeps `completed_at`, whereas moving out of `COMPLETED` clears it). Optional completion notes via `/tasks/:id/complete` are **not** the path used by offline `TASK_UPDATE` queue items.
3. **Offline shell needs a prior online login on that browser:**
   - `ui.js` only renders the signed-in app shell offline if `localStorage.tp_offline_profile` exists (written after a successful online `/auth/me`). A brand-new user opening the app offline gets a clear offline notice with Login/Home links (and `offline.html` for uncached URLs).
   - Even with `offline_cache_enabled` unchecked in Settings, the **static app shell** (HTML/CSS/JS) is still cached by the service worker (needed for PWA offline pages); the toggle disables caching of **record data** (`cacheRecords` in IndexedDB `cache` store). Already-cached record snapshots remain in IndexedDB until manually cleared via Settings → Offline Data or Logout.
4. **No frontend UI for admin user management or global audit-log browsing:**
   - Backend endpoints exist and are tested: `GET /api/v1/users` (admin list/search), `GET /users/lookup?q=` (authenticated picker search by name/email), `GET /users/:id` (self or admin), `PUT /users/:id` (admin `{ role, is_active }`), `PUT /users/me`, `PUT /users/me/password`, `PUT /users/me/preferences`.
   - There is **no `admin-users.html` page** (and the PRD fixed 16-page list does not include one). Administrators must call `PUT /api/v1/users/:id` with an API client (e.g., browser fetch / curl with CSRF header, or Postman) to promote someone to `ADMIN` or deactivate a user. Similarly, `activity_logs` are viewable per-tree via the Tree Details timeline (`GET /trees/:id/history`), with no site-wide admin audit-log viewer screen.
5. **Language preference is saved but UI strings are English-only:**
   - `settings.html` offers English, हिन्दी (Hindi), मराठी (Marathi), and Español (Spanish) and saves `preferences.language` via `PUT /users/me/preferences`, but **no i18n string dictionary / translation pass is applied** — labels, buttons, validation messages, and notifications remain in English.
6. **Password reset & registration UX nuances:**
   - `terms` is optional in the server `registerSchema` (`z.boolean().optional()`), but `register.html` / `auth.js` requires checking the terms box client-side. Direct API callers can omit `terms`.
   - `login.html` supports `?next=` redirect after login (verify your own link building when using `next`; `initAppShell` on protected pages redirects to `login.html?next=<page>`). Opening `login.html` directly while already signed in does not auto-redirect.
7. **Small cross-screen data freshness points (no optimistic cache invalidation across tabs):**
   - Browser tabs do not subscribe to a realtime WebSocket/SSE channel. If a reviewer approves an inspection in one tab, another open tab's `dashboard.html` or `trees.html` shows its previously loaded numbers until refreshed (manual reload, page navigation, or next focus/load fetch — no push updates). Notifications bell updates on page load and when the dropdown is opened (no polling timer guarantee for instant badge push).
   - Map loads at most **500 trees** (5 pages × 100) per filter selection and fetches site markers for the selected project (or first 15 accessible projects when no project filter is chosen). Large projects with >500 trees matching a filter need narrower filtering (`status`/`project_id`) to see every marker, though the status text reports how many trees matched vs. were plotted from that batch.

---

## 6. Business Logic & API Behavioral Nuances

1. **`PUT /inspections/:id` does not recompute tree `current_status`:**
   - Editing an inspection's `condition` via `PUT /api/v1/inspections/:id` updates only the `inspections` row. Tree `current_status` is recomputed only when:
     - a new inspection is created (`POST /inspections` — auto-approved sets tree to `condition`; otherwise sets tree to `UNDER_REVIEW`), or
     - an inspection is submitted for review (`POST /inspections/:id/submit` → tree `UNDER_REVIEW`), or
     - an inspection is **approved** in review (`POST /inspections/:id/review` with `APPROVED` → tree set to latest `APPROVED` inspection's `condition` ordered by `inspection_date DESC LIMIT 1`).
   - So editing an already-`APPROVED` inspection's condition (possible for global `ADMIN`) or editing a `SUBMITTED` inspection before approval leaves the tree's cached `current_status` unchanged until the next status-applying event. Also, tree `current_status` and manual status edits via `PUT /trees/:id` can diverge until a new approval runs — there is no DB trigger deriving `trees.current_status` from `inspections`; it is application-maintained.
   - Related edge case: creating an **auto-approved** inspection (`POST /inspections`) with an **older** backdated `inspection_date` sets `trees.current_status` directly to that submission's condition, whereas approving via `/review` picks the inspection with the latest `inspection_date`. Avoid backdated auto-approved entries if you rely on `current_status` always reflecting the most recent inspection date.
2. **Survival rate scope and definition:**
   - Formula: `(ALIVE + NEEDS_ATTENTION among original trees where replacement_of IS NULL) / (original_trees count) × 100`, rounded to 2 decimals (`0` when original count is `0`).
   - `NEEDS_INSPECTION` and `UNDER_REVIEW` are counted as `unknown_unconfirmed`, **not** dead and **not** living; `DEAD` and `MISSING` are not counted as living (`missing_original` reported separately as well). Replacements (`replacement_of IS NOT NULL`) are excluded from numerator and denominator and reported as `replacement_trees` (with `living_replacement`).
   - This is **original-cohort** survival — by design it never increases when replacements are planted. If stakeholders expect "canopy coverage including replacements" as a second KPI, that metric is not currently computed as a separate API field (replacement counts are exposed so a frontend can show both side by side).
3. **Visibility filtering quirks on `GET /projects`:**
   - `visibility` query parameter is honored only when caller is global `ADMIN` or passes `mine=true` (`mine=true` filters `organizer_id = self`). Ordinary public/non-admin callers browsing `GET /projects` always get `PUBLIC` projects plus projects they belong to/organize (never arbitrary `PRIVATE` ones via query tricks). `sort` is restricted to an allowlist (`newest`, `oldest`, `name_asc`, `name_desc`, `start_asc`, `start_desc`); unknown sort values fall back to default ordering.
4. **Pagination defaults differ across resources:**
   - `GET /projects` and `GET /trees`: `pageSize` default `20`, max `100`.
   - `GET /inspections` and `GET /tasks`: `pageSize` default `50`, max `200`.
   - Export endpoints (`/reports/*`) cap row counts server-side (plantation 10,000; inspections/maintenance 5,000) and do not paginate exports. Frontend report preview renders only the first **200** rows in HTML (full row set is in CSV/PDF/JSON export up to those caps).
5. **Health endpoint is liveness-only, and startup continues after DB init failure:**
   - `GET /api/v1/health` returns `200 { data: { status: "up" } }` without touching the DB. `src/server.js` catches DB initialization errors, logs `[db] initialization warning`, and **still starts HTTP listening** (so static frontend pages load while API data endpoints fail). Configure external uptime monitors to also hit a real DB-reading public endpoint such as `GET /api/v1/analytics/survival`.
6. **Printable HTML report script path is root-relative:**
   - HTML reports reference `<script src="/api/v1/reports/print-helper.js">` so Helmet CSP (`script-src 'self' …`, no `unsafe-inline`) is respected. This works whenever reports are opened from the API origin with `/api/v1` base (standard setup, and what `reports.html` export links do via `getApiBase()`). Saving an HTML report to disk and opening via `file://` breaks the script — use browser `Ctrl+P` instead.
7. **Profile / project banner Cloudinary orphans:**
   - `purpose=profile` uploads update `users.profile_image` directly and return `{ profile_image, public_id }` without creating a `tree_photos` row; `purpose=project` uploads return `{ image_url, public_id }` without storing `public_id` on `projects` (caller then saves `image_url` on project create/update). Because `public_id` is not persisted in those two tables, `DELETE /uploads/:id` cannot manage them later and replacing a profile photo or project banner **leaves the old image in Cloudinary storage** (manual cleanup in Cloudinary console if needed). Also any authenticated user can upload `purpose=profile`/`project` images to Cloudinary storage — applying a project banner to a project still requires project `ORGANIZER`/`ADMIN` role on `POST/PUT /projects`.
8. **Sample data totals on a fresh seed vs. a used dev database:**
   - A fresh seed creates 3 projects on 4 sites with **60 original trees + 3 replacement trees = 63 tree rows**:
     - **Sample Urban Greening Drive** (PUBLIC, target 50): 30 originals = 22 `ALIVE`, 2 `NEEDS_ATTENTION`, 3 `DEAD`, 1 `MISSING`, 2 `NEEDS_INSPECTION` → survival `24/30` = **80%**, unconfirmed `2`, **2 replacements** (loop `i < 2 && i < deadOnes.length` creates 2 replacements even though an internal seed comment says "3 replacements").
     - **Sample Campus Biodiversity Park** (PUBLIC, target 40): 18 originals = 14 `ALIVE`, 1 `DEAD`, 2 `NEEDS_INSPECTION`, 1 `UNDER_REVIEW` → survival `14/18` = **77.78%**, unconfirmed `3`, **1 replacement**.
     - **Sample Coastal Shelterbelt Pilot** (PRIVATE, PLANNED, target 60): 12 originals = 6 `ALIVE`, 6 `NEEDS_INSPECTION` → survival `6/12` = **50%**, unconfirmed `6`, 0 replacements.
     - Combined public-project totals (anonymous `/analytics/survival` on `PUBLIC` projects after fresh seed): 48 originals, 38 living originals → **79.17%** survival, 5 unconfirmed, 3 replacements.
   - Startup seeding runs **only** when `users` is empty; it never re-seeds or resets an existing database. Local manual/browser testing adds records to `backend/data/pglite`, so local dev counts will exceed fresh-seed totals until you stop the server and delete `backend/data/pglite`. All demo rows are labelled `"Sample"` and must be disabled (`SEED_DEMO=false`) and excluded from production databases.
