# TreeProof - Completion Report

**Project:** TreeProof - Tree Plantation & Survival Monitoring System ("Track Your Trees. Prove Their Growth.")
**Format:** PRD Part 16 (`docs/PRD.md` lines 1681-1699), all 13 required headings in exact order.
**Verification platform:** Windows, Node.js `v26.15.0`, Vitest `2.1.9` + Supertest `7.3.2` on PGlite `0.2.17` (embedded PostgreSQL WASM), Chromium browser verification (desktop + 375px responsive emulation), live HTTP smoke via Node `fetch`.
**Rule applied (PRD line 1699):** *"Never mark an incomplete or untested feature as completed."* Items that were implemented but could not be exercised against real external services or physical devices are explicitly separated below and **not** claimed as verified end-to-end.

---

## Completed modules

The following application modules are implemented in source code **and verified locally** by passing automated tests and/or live HTTP / browser checks:

- **PRD Phase 1 - Project setup & configuration:** `backend/` Express 4 package (`"type": "module"`), environment-based config via `dotenv` (OS env overrides `.env`), `.env.example` and root `.env.example` (placeholders only), root `package.json` delegating scripts, `nodemon` dev script, `.gitignore`, `.dockerignore`, multi-stage `backend/Dockerfile`, root `docker-compose.yml` (`postgres:16-alpine` + app). Same-origin static serving of `frontend/` by Express on port `4000`.
- **PRD Phase 2 - Authentication & user profile:** registration (`INDIVIDUAL`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`; self-registering `ADMIN` rejected by Zod enum with `400`), login, logout (refresh-token revocation + cookie clear), refresh rotation, `/auth/me`, forgot/reset password (in-app non-configured notice, non-production `devToken` flow), bcrypt cost-12 hashing, profile update, password change with other-session revocation, preferences persistence, admin user role/status management REST API.
- **PRD Phase 3 - Project management:** project CRUD (delete = soft archive `ARCHIVED`), `PUBLIC`/`PRIVATE` visibility, member add/remove by `user_id` or email with project roles (`MEMBER`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, `ADMIN`) and non-removable primary organizer, authenticated user picker lookup (`GET /users/lookup`), plantation site CRUD with `409` guard when deleting a site that still has trees, `?id=` edit mode on `create-project.html`.
- **PRD Phase 4 - Tree management:** tree registration (`POST /trees` for project `MEMBER`/`ORGANIZER`/`ADMIN` roles), collision-safe `TP-YYYY-NNNNNN` IDs from PostgreSQL sequence `tree_code_seq` inside transactions (`UNIQUE(tree_code)`; concurrent registration tested), optional editing (`?edit=`) for project `ORGANIZER`/`ADMIN`, search/filter/sort/pagination, tree details page with 6 tabs (`overview`, `inspections`, `photos`, `growth`, `maintenance`, `replacements`) plus merged activity history timeline (`GET /trees/:id/history`).
- **PRD Phase 5 - Inspection management & survival cohort logic:** inspection create/edit/submit/review workflow (`SUBMITTED`/`APPROVED`/`REJECTED`/`FLAGGED`), auto-approval for global `ADMIN`/`INSPECTOR` and project `ORGANIZER`/`ADMIN` roles, aligned review permissions (`POST /inspections/:id/review` + per-row `can_review` in `GET /inspections` + `inspections.html` Review buttons), measurements (`height_cm`, `trunk_girth_cm`, leaf/soil/watering condition), growth deltas and Chart.js growth trend chart, replacement trees via `replacement_of` with independent codes/history and original-tree survival exclusion. PRD scenario verified: **500 originals, 420 living, 50 dead, 30 unconfirmed, 40 replacements -> 84% survival, 40 replacements, 30 unconfirmed**.
- **PRD Phase 6 - Maintenance & caretaking:** maintenance tasks across 7 types and 5 statuses (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `OVERDUE`, `CANCELLED`), manager vs non-manager assignee field permissions, manager-only cancel, idempotent completion with optional notes, tree-caretaker assignment (`trees.caretaker_id`) and caretaker access to assigned trees/tasks/inspections (including viewing assigned trees on private projects).
- **PRD Phase 7 - Analytics & reports:** survival/cohort service (`computeSurvivalStats`), role/project-scoped dashboards, species/monthly-planting/inspection-activity/growth-trend chart series, project comparison, maintenance completion rate, **7 report endpoints** (`projects/:id`, `plantation`, `survival`, `inspections`, `maintenance`, `species`, `replacements`) in **4 formats each**: JSON, CSV (real UTF-8 BOM bytes `EF BB BF` + attachment header), PDF (PDFKit `%PDF` binary verified), and CSP-safe printable HTML using external `/api/v1/reports/print-helper.js`.
- **PRD Phase 8 - Maps, PWA, offline & notifications (implemented & locally verified parts):**
  - Leaflet 1.9.4 + OpenStreetMap map page (`map.html` / `map-page.js`): tree status color markers, square site badges, project/status filters, `?project_id=` and `?focus=` deep links, explicit-consent-only device geolocation (never sent to backend), Leaflet load-failure retry UI.
  - PWA: `manifest.json` (standalone, `theme_color` `#176B3A`, 192px/512px PNG + SVG icons), `service-worker.js` (`treeproof-static-v4` caching **only** same-origin static shell files, never `/api/` or auth data), `offline.html` navigation fallback, install/offline shell behavior.
  - IndexedDB (`treeproof-offline`) offline queue for `INSPECTION`, `TASK_CREATE`, `TASK_UPDATE` with per-user idempotency keys (partial unique indexes + replay/concurrent dedup tested), drafts, record snapshots, conflict reporting, auto/manual sync, logout cleanup with unsynced-queue confirmation.
  - In-app notifications: all **7 runtime types** (`TASK_ASSIGNED`, `MAINTENANCE_DUE`, `TASK_OVERDUE`, `INSPECTION_REMINDER`, `INSPECTION_SUBMITTED`, `INSPECTION_REVIEWED`, `PROJECT_INVITATION`), bell badge/dropdown, per-item and mark-all-read endpoints, plus startup + hourly overdue/due-soon/inspection-reminder job with deduplication. Email/SMS are **never** claimed to be sent.
- **Privacy & multi-page UI shell:** dark-green desktop sidebar, collapsible mobile navigation, `data-label` responsive card tables, dark/light/system theme, required palette tokens in `styles.css`; public masking of personal names (`Organizer`, `Assigned Caretaker`, `Inspector` unless organizer opted into public-name visibility), non-public inspection/task hiding, and public `APPROVED` inspection details on `PUBLIC` projects.
- **Documentation & deliverables (PRD Part 13 / Part 15):** all 17 required deliverables exist on disk — source, 16 PRD HTML pages (+ PWA `offline.html`), backend, schema/migrations, seed script, REST API, auth, responsive UI, automated tests, `.env.example`, root `README.md`, `backend/README.md`, `backend/.env.example`, `.gitignore`, `docker-compose.yml`, `package.json`, `docs/PRD.md` (SHA256-identical to source PRD), `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `INSTALLATION.md`, `USER_GUIDE.md`, `DEPLOYMENT.md`, `KNOWN_LIMITATIONS.md`, and this `COMPLETION_REPORT.md`. Documented Part 13 structure adjustments are listed in root `README.md` §7 and `backend/README.md` §7 (`src/routes/` acts as controllers, no ORM models, `database/seed.js` with `seeds/README.md` pointer, `controllers/README.md` and `models/README.md` pointers). `docs/ABSTRACT.md` left untouched.

---

## Pending modules

No planned application module from PRD Parts 1-11 is completely unwritten in code. However, the following items are **incomplete, unbuilt, or not fully verified** and are **not** counted as complete:

1. **Live cloud photograph upload/delete (PRD Part 15 Final Acceptance item 9 "Upload a photograph" - NOT verified end-to-end):**
   - Pipeline code is written (Multer memory upload, 5 MB limit, JPEG/PNG/WebP magic-byte verification, RBAC, Cloudinary `upload_stream` / `destroy`, `tree_photos` persistence, honest form toasts on failure).
   - Cloudinary credentials were unset in this environment. Real cloud upload returning a live `res.cloudinary.com` URL, rendering that hosted image in a browser, and real Cloudinary asset deletion are **untested and pending external configuration**. Only the unconfigured `503` response, `502` error mapping code path review, file-size/magic-byte validation, and RBAC checks are locally verified. Acceptance criterion 9 is therefore **partially verified, not fully satisfied**.
2. **Live PostgreSQL server driver execution (`pg` `Pool` over TCP) - unverified against an external server:**
   - All automated and smoke verification ran on PGlite (PostgreSQL compiled to WASM). No standalone PostgreSQL daemon is installed on this machine, so `pg` TCP/TLS pooling against a separate Postgres server and `pg_dump`/`pg_restore` execution remain **pending staging verification**.
3. **Docker build and container deployment - pending execution in a Docker environment:**
   - `Dockerfile` and `docker-compose.yml` are authored and statically reviewed only; `docker build` / `docker compose build` / `docker compose up` were **never executed** because Docker is not installed here.
4. **Transactional email, SMS, and push notification delivery - NOT implemented (no provider configured):**
   - Only in-app bell notifications exist. `notify_email_digest` preference saves a flag but sends no email. Because no email provider exists, self-service password reset **cannot deliver a token to a user's inbox in `NODE_ENV=production`** (where `devToken` is withheld by design). Implementing an email/SMS provider requires new backend integration code, not just env vars.
5. **Non-functional / partial sub-features saved-but-not-applied or intentionally API-only:**
   - Notification preference checkboxes (`notify_task_assigned`, `notify_inspection_review`, `notify_project_updates`) persist to `users.preferences` but **do not suppress in-app notifications** (settings UI states this explicitly).
   - Language selector (English, Hindi, Marathi, Spanish) saves `preferences.language` but **UI strings are English-only** (no i18n translation catalog implemented).
   - Admin user management (`PUT /users/:id` role/deactivation) and site-wide audit-log browsing are **API-only**; no admin users HTML screen exists (consistent with the fixed 16-page PRD structure, not counted as a built UI module).
   - `project_members` membership with role `CARETAKER` or `INSPECTOR` does **not** by itself authorize `POST /inspections`; submission requires project `MEMBER`/`ORGANIZER`/`ADMIN` role, assigned tree `caretaker_id`, or global `INSPECTOR` (documented limitation).

---

## Frontend implementation status

- **Status: Implemented and locally verified (16/16 PRD pages present and served HTTP 200), with external CDN and physical-device caveats below.**
- **Page inventory (exact count):** 16 PRD HTML files in `frontend/` (`index`, `login`, `register`, `dashboard`, `projects`, `create-project`, `trees`, `add-tree`, `tree-details`, `inspections`, `tasks`, `map`, `analytics`, `reports`, `profile`, `settings` — all `.html`), plus PWA `offline.html` (17 `.html` files on disk total), `manifest.json`, `service-worker.js`, and icons (`icon-192.png`, `icon-512.png`, `icon.svg`).
- **Architecture:** no-build native ES modules (`<script type="module" src="assets/js/...">`, 19 shared/page modules in `frontend/assets/js/`). `api.js` uses `/api/v1` on same origin, unwraps/returns `{success, message, data}` envelopes, attaches `x-csrf-token` from `tp_csrf` cookie, and silently refreshes via `/auth/refresh` on `401` before retrying. JWTs are never stored in `localStorage` or IndexedDB (verified in browser).
- **Shell & design:** shared `ui.js` shell with dark-green sidebar on desktop, collapsible nav drawer on mobile, `data-label` card tables, dark/light/system theme, offline banner for cached offline profiles, and redirect of unauthenticated workspace visitors to `login.html?next=...`.
- **Interactive features verified in Chromium browser (before the final review-permission alignment; that alignment touched only `inspections.js` `userCanReview` and backend review/list endpoints, subsequently re-verified by Vitest and HTTP smoke):**
  - **0 console errors** across exercised pages.
  - Leaflet map rendered with tree markers/popups; 5 Chart.js canvases rendered on `dashboard.html` and `analytics.html` (plus growth chart support on `tree-details.html`).
  - Dark theme switching, notification bell dropdown and mark-all-read.
  - 375px mobile viewport: collapsible menu works and pages tested had **no horizontal overflow** (`data-label` card layout). *Caveat:* tested via browser responsive viewport emulation, **not on physical Android/iOS handsets**.
  - Caretaker role UI gating (menus/actions hidden where unauthorized, server also enforces `403`).
  - Full offline inspection lifecycle: offline draft/queue in IndexedDB -> reconnect auto-sync with idempotency -> reviewer approve/reject -> server status update. Service worker verified active with `apiCount: 0` (no `/api/` entries in Cache Storage) and clean IndexedDB state after logout.
- **External runtime dependencies on client:** Leaflet (`unpkg.com`), Chart.js `4.4.3` (`cdn.jsdelivr.net`), and OpenStreetMap raster tiles require internet on cold load (service worker intentionally does not cache cross-origin CDN scripts or map tiles). Without internet, charts/maps cannot render and map shows a retry message.

---

## Backend implementation status

- **Status: Implemented and verified on PGlite (embedded PostgreSQL); `pg` TCP Pool code path written but not run against a separate PostgreSQL daemon.**
- **Entry points:** `src/server.js` loads `dotenv`, applies idempotent `schema.sql` + `migrations/002_offline_idempotency.sql` via `execSql` when `RUN_MIGRATIONS !== "false"`, seeds only when allowed by `SEED_DEMO` policy and `users` is empty, schedules startup + hourly `runScheduledJobs()`, and starts `app.listen(PORT)`. `src/app.js` exports the configured Express app for Supertest without listening.
- **Middleware pipeline (verified in code and tests):** optional `trust proxy` (`TRUST_PROXY=true`), Helmet CSP (no `script-src 'unsafe-inline'`), credentialed CORS allowlist (`CLIENT_ORIGIN`), JSON parser (1 MB limit), `cookieParser`, `ensureCsrfCookie`, general `/api/` limiter (`RATE_LIMIT_MAX` default 300 / 15 min), stricter auth limiter on login/register/forgot/reset (`AUTH_RATE_LIMIT_MAX` default 50 prod / 1000 non-prod; Compose default 50), liveness `/api/v1/health`, `/auth/csrf`, global double-submit CSRF guard on `/api/v1` (`403` without matching `tp_csrf` cookie + `x-csrf-token` header), 11 resource routers, static `frontend/` hosting + `/` -> `index.html`, `/api` JSON 404, centralized `errorHandler`.
- **Database abstraction (`src/config/db.js`):** `query` (parameterized), `execSql` (multi-statement DDL, BOM-stripped), `withTransaction` (dedicated `pg` client on Pool; serialized single-slot queue lock on PGlite so concurrent requests never share an open transaction), `pool` wrapper, `closeDb`, `isPgLite`. PGlite selected only when `DB_DRIVER=pglite` or `DATABASE_URL` starts with `pglite:`; otherwise `pg` `Pool`.
- **Business logic verified:** review-permission alignment (global `ADMIN`/`INSPECTOR`, project `ORGANIZER`/`ADMIN` role can review; `GET /inspections` returns matching `can_review` boolean), auto-approval rules, survival cohort math excluding replacements from numerator/denominator and counting `NEEDS_INSPECTION`+`UNDER_REVIEW` as unconfirmed, privacy masking on reads and reports, per-user idempotency deduplication returning `200 { deduplicated: true }`, upload magic-byte/size/RBAC guards before Cloudinary calls (`503` if unconfigured, `502` on provider error), CSV BOM / PDFKit PDF / HTML report generation.
- **Startup resilience trade-off:** DB init errors are caught and logged as `[db] initialization warning` and HTTP still listens; `/api/v1/health` does not touch the DB (documented liveness-vs-readiness caveat).

---

## Database implementation status

- **Status: Schema and migrations implemented and verified on PGlite PostgreSQL (fresh auto-migrate + seed executed in 7s during final live smoke); external PostgreSQL daemon not tested.**
- **Schema objects (`backend/database/schema.sql`):** **7 enum types**, **11 tables** (`users`, `projects`, `sites`, `project_members`, `trees`, `inspections`, `tree_photos`, `care_tasks`, `activity_logs`, `notifications`, `refresh_tokens`), **20 explicit indexes** (including per-user partial unique idempotency indexes in `002_offline_idempotency.sql`: `uq_inspections_idempotency` on `(inspector_id, idempotency_key)` and `uq_tasks_idempotency` on `(created_by, idempotency_key)` where `idempotency_key IS NOT NULL`), sequence **`tree_code_seq`**. UUID primary keys use PostgreSQL 13+ built-in `gen_random_uuid()`.
- **Migration & seed verification:**
  - Fresh PGlite startup applied `schema.sql` and `002_offline_idempotency.sql` idempotently and ran `seedDatabase()` because `users` was empty; log confirmed `[db] schema migration applied (idempotent)` and `Sample data seed complete`.
  - Fresh seed content verified: 5 `Sample ...` accounts (`Password123!`, bcrypt 12), 3 Sample projects (2 PUBLIC + 1 PRIVATE `PLANNED`), 4 sites, 60 original trees + 3 replacements = 63 trees all drawing codes from `nextval('tree_code_seq')` (no sequence drift collision), 62 `APPROVED` sample inspections in 2026, 8 care tasks covering all 5 statuses (one due-6-days-ago `PENDING` task is flipped to `OVERDUE` by the first startup job run), sample `WELCOME`/`TASK_ASSIGNED` notifications, and `project_members` rows.
  - CLI `npm run db:seed` intentionally ignores `SEED_DEMO` and skips when `admin@treeproof.local` exists (documented in README/INSTALLATION).
- **Cleanup after verification:** live smoke database folder (`backend/data/pglite`) was removed after stopping the server, so the next user `npm start` performs a clean first-run migration and seed. Test suites use `PGLITE_DATA_DIR=memory` and never touch disk data.
- **Not executed here:** `pg_dump` / `pg_restore` against a running Postgres server (backup/restore commands and PGlite cold-copy instructions are documented in `docs/DATABASE.md` §6), and concurrent multi-replica DDL startup on `pg` Pool.

---

## Authentication status

- **Status: Implemented and verified (Vitest, live HTTP smoke, browser checks).**
- **Password security:** bcrypt cost factor `12`; password hashes never returned by API `pub()` user projections. `new_password` requires 8-128 chars with uppercase, lowercase, and digit (`pwSchema`), verified on change and reset.
- **Session transport:** JWTs in **HttpOnly cookies** (`tp_access` max-age fixed 15 min, `tp_refresh` `JWT_REFRESH_TTL_DAYS` default 7 days), never accessible to JS or stored in `localStorage` (verified in live smoke `HttpOnly` flags and browser localStorage inspection).
- **Token lifecycle:** refresh tokens stored only as **SHA-256 hashes** in `refresh_tokens` and rotated on `POST /auth/refresh` (old row `revoked_at` set; presenting revoked/rotated token returns `401` — replay rejection tested). Password change revokes all other sessions' refresh tokens (or all if no current refresh cookie) and keeps current session active (tested); password reset revokes all of the user's refresh tokens.
- **Account state & role security:** `requireAuth` re-queries `users` on every request, so deactivated (`is_active=false`) or deleted users are rejected immediately with `401`. Login on disabled account returns `403` `"Account is disabled"`. Self-registration cannot select `ADMIN`. Admin `PUT /users/:id` cannot demote/deactivate own admin account (`400`).
- **CSRF & CORS interplay:** double-submit `tp_csrf` (non-HttpOnly) + `x-csrf-token` header enforced on all non-`GET`/`HEAD`/`OPTIONS` `/api/v1` requests including login/register/refresh/logout (`403` on missing/mismatch — verified by smoke and Vitest); token rotated on login/register/refresh. Credentialed CORS restricted to `CLIENT_ORIGIN`.
- **Known auth boundaries (not marked complete beyond code behavior):**
  - No email delivery provider -> production self-service password reset cannot email tokens (`devToken` only returned when `NODE_ENV !== "production"`).
  - `accessMaxAgeMs` cookie max-age is fixed at 15 minutes regardless of `JWT_ACCESS_TTL`.
  - Refresh-token replay rejects the replayed token but does **not** perform cascading token-family revocation of descendant tokens.
  - Rate limiting and lack of CAPTCHA/account lockout are in-memory per-process controls.

---

## API status

- **Status: Implemented under `/api/v1`; documented in `docs/API.md`; verified by 45 Supertest integration tests and 57 live HTTP checks.**
- **Routers mounted (11 groups + health/csrf/print-helper):**
  - `/api/v1/auth`: `POST /register`, `POST /login`, `POST /logout`, `POST /refresh`, `GET /me`, `POST /forgot-password`, `POST /reset-password`, plus `GET /auth/csrf` (mounted before CSRF guard).
  - `/api/v1/users`: `GET /lookup`, `GET /me`, `PUT /me`, `PUT /me/preferences`, `PUT /me/password`, `GET /`, `GET /:id`, `PUT /:id`.
  - `/api/v1/projects`: `GET /`, `POST /`, `GET /:id`, `PUT /:id`, `DELETE /:id` (archive), `GET /:id/members`, `POST /:id/members`, `DELETE /:id/members/:userId`, `GET /:id/sites`, `POST /:id/sites` (verified against `router.*` definitions in `projects.js`).
  - `/api/v1/sites`: `GET /:id`, `PUT /:id`, `DELETE /:id` (`409` when site has trees).
  - `/api/v1/trees`: `GET /`, `POST /`, `GET /:id`, `PUT /:id`, `GET /:id/inspections`, `GET /:id/photos`, `GET /:id/history`, `POST /:id/replacements`.
  - `/api/v1/inspections`: `GET /` (with `can_review`), `POST /`, `GET /:id`, `PUT /:id`, `POST /:id/submit`, `POST /:id/review`.
  - `/api/v1/tasks`: `GET /`, `POST /`, `GET /:id`, `PUT /:id`, `POST /:id/complete`, `POST /:id/cancel`.
  - `/api/v1/uploads`: `POST /images`, `DELETE /:id` (`503` when Cloudinary unconfigured — verified live).
  - `/api/v1/analytics`: `GET /dashboard`, `GET /projects/:id`, `GET /survival`, `GET /species`, `GET /maintenance` (auth required).
  - `/api/v1/reports`: `GET /print-helper.js`, `GET /projects/:id`, `GET /plantation`, `GET /survival`, `GET /inspections`, `GET /maintenance` (auth required), `GET /species`, `GET /replacements` (`format=json|csv|pdf|html`).
  - `/api/v1/notifications`: `GET /`, `POST /read-all`, `POST /:id/read`.
  - Plus `GET /api/v1/health` (`{ status: "up" }`, liveness only) and JSON `404 {"success":false,"message":"Route not found"}` for unmatched `/api` routes.
- **Response contract:** `{ success: true, message, data }` on success; `{ success: false, message, errors }` on failure (`errors` populated with dot-joined Zod paths on `400` validation). Clean PG error-code mapping (`23505` -> 409, `23503`/`23502`/`23514`/`22P02` etc. -> 400) with generic `"Internal server error"` on HTTP 500. Minor `/auth/csrf` quirk: returns `{ success: true, data: { csrfToken } }` without `message` key (documented).

---

## Test results

All numbers below are from **actual runs in this workspace** (no projected results).

### 1. Automated unit/integration suite - Vitest + Supertest

Final clean run executed on `20:30:40` in `backend/` via `npm test` (`vitest run`), Node `v26.15.0`:

```text
✓ tests/sync-notifications.test.js (18 tests) 5213ms
✓ tests/features.test.js (9 tests) 17135ms
✓ tests/api.test.js (18 tests) 6564ms

 Test Files  3 passed (3)
      Tests  45 passed (45)
   Duration  46.09s (transform 374ms, setup 0ms, collect 15.34s, tests 28.91s, environment 1ms, prepare 617ms)
```

- **Total: 45 passed, 0 failed, 0 skipped** across 3 test files (`api.test.js` 18, `features.test.js` 9, `sync-notifications.test.js` 18).
- Environment isolation (`backend/vitest.config.js`): in-memory PGlite (`PGLITE_DATA_DIR=memory`), `NODE_ENV=test`, dedicated test JWT secrets, `RATE_LIMIT_MAX=100000`, `fileParallelism: false` (fork pool), 120s timeouts.
- Coverage highlights: registration/login/HttpOnly/CSRF, bcrypt password rules, concurrent Tree ID uniqueness and DB unique constraint, PRD 500-tree survival scenario (`84%` / `40` replacements / `30` unconfirmed), private-project and non-member 401/403 hiding, role-based project creation (`INDIVIDUAL`/`ORGANIZER`/`ADMIN` allowed, `CARETAKER`/`INSPECTOR` 403), member management, **review-permission alignment assertions** (project `MEMBER` review -> 403; project `ADMIN` review -> 200 with `can_review === true`; caretaker `can_review === false`; project `ORGANIZER` review -> 200; `INDIVIDUAL` project owner gets `can_review === true` and reviews caretaker submission -> 200), privacy masking and public `APPROVED` inspection access, search/filter/pagination, PDF `%PDF` magic bytes, CSV BOM, HTML without inline JS, admin user management, password reset `devToken` and preferences, offline sync idempotency (replay/concurrency/per-user isolation), all 7 notification types and bell endpoints, overdue/due/reminder job dedup, refresh rotation/replay rejection, password-change revocation.

### 2. Live HTTP smoke suite - real `node src/server.js` process on `http://localhost:4000`

Executed against a freshly started server on a brand-new PGlite DB (auto-migrated + seeded) after all code and doc changes:

- **Result: `SMOKE SUMMARY: 57/57 passed, 0 failed`.**
- Checks passed: all 16 PRD pages + `offline.html` HTTP 200 with `<html`, `/` root page, `manifest.json`, `service-worker.js`, `styles.css`, `icon-192.png`, `icon-512.png`, `/api/v1/reports/print-helper.js`, `/api/v1/health`, Helmet CSP without `script-src 'unsafe-inline'`, `X-Content-Type-Options: nosniff`, organizer login, `tp_access`/`tp_refresh` HttpOnly flags, CSRF-less `POST /projects` rejected with `403`, 14 organizer `GET` API endpoints returning `success: true` (auth/me, users/me, projects, trees, inspections, tasks, notifications, dashboard, maintenance, species, 4 report JSON endpoints), PDF `%PDF` magic bytes (1739 bytes), CSV BOM raw bytes `EF BB BF` + attachment header, HTML report external `print-helper.js` + `#print-btn` without inline `onclick`, organizer scoped survival formula consistency (`living/original` -> `73.33%` on accessible 60 originals / 44 living including private p3 membership), non-empty dashboard chart series, `/notifications/read-all` setting `unread_count` to 0, caretaker login & scoped tasks (8 tasks), non-admin `/users` `403`, public visitor sees `PUBLIC` trees/projects only and `GET /users/me` `401`, untrusted `Origin: https://evil.example.com` not reflected in CORS header.
- Follow-up Cloudinary-unconfigured live check (`check-upload503.mjs`): caretaker login `200`, multipart upload of valid PNG signature bytes to `/api/v1/uploads/images` returned **HTTP `503`** with exact message: `"Image storage (Cloudinary) is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET environment variables."`

### 3. Static / syntax / encoding checks (final runs)

- **`node --check` syntax checks:** **52/52 `.js` files passed** (all backend `src`, `database`, `tests` modules checked with file path so `package.json` `"type": "module"` applies; all 19 frontend ES modules checked via `node --input-type=module --check`; `service-worker.js` checked as script).
- **UTF-8 / U+FFFD / BOM scan:** **95 text source/config/doc files** decoded with fatal UTF-8 `TextDecoder` -> **0 decode errors, 0 U+FFFD replacement characters, 0 files with UTF-8 BOM** (scan caught and fixed a BOM on `.gitignore` that would have broken Git's first ignore rule; verified after fix).
- **PRD integrity:** `docs/PRD.md` SHA-256 matches the original pasted PRD byte-for-byte (`true`).
- **Cleanup verification:** server stopped after smoke (`PID` exited), **0 listeners on port 4000**, **0 `node.exe` processes remaining**, smoke-generated `backend/data/pglite` removed.

### 4. Browser checks scope note

Full interactive Chromium verification (0 console errors, map/charts/dark theme/notifications, 375px mobile layout/no overflow, caretaker UI gating, end-to-end offline draft -> queue -> sync -> approve/reject lifecycle, logout IndexedDB cleanup, service worker `apiCount: 0` and no localStorage JWT) was completed earlier in the session. After the small review-permission alignment in `inspections.js` and `inspections` routes, automated Vitest (45/45) and live HTTP smoke (57/57) plus `node --check` were re-run green; the interactive browser click-through was not re-repeated end-to-end after that specific edit (though `inspections.js` `userCanReview` reads the new `can_review` field and was syntax-checked). Physical mobile devices were never used (responsive emulation only).

---

## Security checks

| Control (PRD Part 8) | Implementation | Verification status |
|---|---|---|
| Password hashing | bcrypt cost `12`; hashes excluded from API projections | Verified (Vitest + live login) |
| Authentication | JWT in HttpOnly `tp_access`/`tp_refresh` cookies; fresh `users` row lookup per request blocks deactivated users (`401`) | Verified (tests + smoke `HttpOnly` + browser) |
| RBAC & authorization | 5 global roles + public visitor; project-level `getProjectRole` / `canAccessProject` / `canManageTask` / `loadTreeAccess` guards; never self-register `ADMIN`; review rights aligned across review route, `can_review` flag and UI | Verified (45/45 tests incl. explicit role matrices + smoke `403`/`401`) |
| Input validation | Zod schemas on auth/project/site/tree/inspection/task bodies; UUID/numeric/date PG codes mapped to clean `400` | Verified (tests) |
| SQL injection | Parameterized `$1..$n` binding everywhere user values touch SQL; hardcoded column allowlists for `SET`/`WHERE`/sort | Code audited + all queries executed on PostgreSQL parser |
| XSS prevention | Frontend `esc()` escaping for user strings; report HTML escapes values; no inline `onclick` in printable HTML | Verified (tests + smoke HTML check + browser 0 errors) |
| CSRF | Double-submit `tp_csrf` cookie + required `x-csrf-token` header on all non-GET `/api/v1/*`, rotated on login/register/refresh | Verified (403 in Vitest & live smoke) |
| HTTP security headers | Helmet with CSP `script-src 'self' https://unpkg.com https://cdn.jsdelivr.net` (no `'unsafe-inline'` scripts), `object-src 'none'`, `frame-ancestors 'self'`, `nosniff` | Verified (live smoke CSP & nosniff headers) |
| Rate limiting | Global `/api/` limiter + separate stricter auth limiter (login/register/forgot/reset) | Configured; code inspected (limits raised in tests so suite doesn't self-throttle; per-process MemoryStore limit documented) |
| CORS | Credentialed allowlist from `CLIENT_ORIGIN`; untrusted origins get no `Access-Control-Allow-Origin` | Verified (live smoke with `https://evil.example.com`) |
| Upload security | Multer memory storage, 5 MB cap (`400`), JPEG/PNG/WebP magic-byte checks, target RBAC before storage | Magic-byte/limit/RBAC code inspected; unconfigured `503` verified live; real Cloudinary upload not executed |
| Token & secret hygiene | Refresh tokens stored SHA-256 hashed, rotated on use; `.env` excluded by `.gitignore`/`.dockerignore` (BOM-free `.gitignore` verified); `.env.example` placeholders only; never touched `backend/.env` | Verified (rotation/replay tests + file checks) |
| Error handling | Generic `"Internal server error"` on 500; no SQL/stack leakage to client; stack logged server-side only | Verified (code audit + tests) |
| Audit logging | `activity_logs` written in transactions for registration (`REGISTER`), status updates (`STATUS_CHANGE`), replacements, inspections (`INSPECTION`), reviews (`INSPECTION_REVIEW`), admin user updates (`ADMIN_UPDATE`) | Verified (tests + history endpoint) |
| PWA/offline data safety | Service worker Cache Storage never caches `/api/` or auth responses; IndexedDB holds offline profile/records/queue and is cleared on logout (with unsynced-queue confirmation) | Verified in browser (`apiCount: 0`, no JWT in localStorage, logout cleanup) |

Residual security items intentionally disclosed in `docs/KNOWN_LIMITATIONS.md`: `DATABASE_SSL=true` uses `rejectUnauthorized: false`, refresh-token family cascade not implemented, `accessMaxAgeMs` fixed 15m, in-memory rate limits (multi-replica / restart reset), `TRUST_PROXY=true` must only be enabled behind a trusted proxy, no login CAPTCHA/lockout beyond auth rate limit, notification failures swallowed by `safeNotify` to protect business transactions.

---

## Deployment readiness

- **Overall status: Ready for controlled single-instance staging deployment after configuring real secrets and external services; production readiness requires validating the items NOT executed in this workspace.**
- **Ready now (verified components):**
  - Same-origin packaging works out of the box (`npm ci` in `backend/`, `.env` from `backend/.env.example`, `npm start` serves both API and 16-page PWA on `PORT` `4000`).
  - PGlite embedded PostgreSQL works with zero external services for local demos/pilots on one process (not for multi-replica or high-concurrency production).
  - Environment-driven production config exists (`DB_DRIVER=postgres` + `DATABASE_URL` for external Postgres, `COOKIE_SECURE`, `COOKIE_SAMESITE`, `CLIENT_ORIGIN`, `CSP_CONNECT_SRC`, `TRUST_PROXY`, `RUN_MIGRATIONS`, `SEED_DEMO`).
  - Deployment docs written: `docs/DEPLOYMENT.md` (Compose, Render/Railway PaaS without `backend` root-dir assumption, Nginx/Caddy reverse proxy TLS configs, managed Postgres TLS note, cookie matrix, Compose variable interpolation & `${VAR:-default}` fallback warning), `docs/INSTALLATION.md`, `docs/DATABASE.md` §6 backup/restore guidance.
- **Authored but NOT executed deployment artifacts:** `backend/Dockerfile` (multi-stage `node:20-bookworm-slim`, `npm ci --omit=dev`, non-root `node` user, `/app/frontend` alongside `/app/backend` so relative paths match, `HEALTHCHECK` on `/api/v1/health`) and `docker-compose.yml` (`postgres:16-alpine` with `pg_isready` healthcheck and `service_healthy` dependency, `DB_DRIVER=postgres`, named volume `pgdata`, build context = repo root). **Must be validated with `docker compose build && docker compose up` in an environment with Docker.**
- **Production pre-flight checklist (mandatory before real user data):**
  1. Use a real PostgreSQL 13+ server (`DB_DRIVER=postgres`) — do not use PGlite for multi-instance production.
  2. Generate strong distinct `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (`openssl rand -hex 48`); do not rely on Compose's `dev-only-...` fallback defaults — create `.env` explicitly (or harden Compose to `${VAR:?required}`).
  3. Set `SEED_DEMO=false` so sample accounts (`Password123!`) never enter production, and change/remove any seeded accounts on staging before exposing publicly.
  4. Terminate TLS (HTTPS) at a reverse proxy or PaaS; set `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax` (same-origin) or `none` (cross-site frontend, with matching `CLIENT_ORIGIN` and `CSP_CONNECT_SRC`), `CLIENT_ORIGIN=https://your-domain`, and `TRUST_PROXY=true` **only** when behind a proxy that strips client-supplied `X-Forwarded-For`.
  5. Run migrations once per release (or keep `RUN_MIGRATIONS=true` on single instance only; set `RUN_MIGRATIONS=false` on additional replicas to avoid concurrent DDL).
  6. Configure Cloudinary credentials (or accept that uploads return `503` honestly). Plan external uptime checks against a DB-reading endpoint (e.g., `/api/v1/analytics/survival`) because `/api/v1/health` is liveness-only and HTTP starts even if DB init fails.
  7. Set up scheduled `pg_dump` backups and off-site retention (3-2-1 guidance in `docs/DATABASE.md` §6.1); `pg_dump` itself was not executed locally and should be run in staging first.
  8. Run single app replica or externalize rate-limit store + scheduled job leader election (current MemoryStore limiters and hourly `setInterval` job run per process).

---

## Required external configuration

All values belong in `.env` (git-ignored) or platform environment variables — never commit real credentials (templates contain placeholders only). Modules read env at process start; restart after changes.

| External dependency | Required variables / settings | Current local state & behavior if absent |
|---|---|---|
| **Cloudinary** (image storage) | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, optional `CLOUDINARY_FOLDER` (default `treeproof`; `/profiles` and `/projects` subfolders) | Blank locally. Image uploads return honest `503` naming missing vars; non-photo business records still save with warning toasts |
| **PostgreSQL server** (production DB) | `DB_DRIVER=postgres`, `DATABASE_URL=postgresql://user:password@host:5432/db` (URL-encode special password chars; Compose builds its own URL from `POSTGRES_*` and requires URL-safe `POSTGRES_PASSWORD`), `DATABASE_SSL=true` for TLS-requiring managed DBs (currently sets `rejectUnauthorized:false`) | Not running locally (no Postgres server installed). Dev used `DB_DRIVER=pglite` with `PGLITE_DATA_DIR=./data/pglite`. PG 13+ required for `gen_random_uuid()` |
| **JWT signing secrets** (mandatory) | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (distinct 48-byte random hex strings), `JWT_ACCESS_TTL` (`15m` recommended to match cookie maxAge), `JWT_REFRESH_TTL_DAYS` (`7`) | Set in local `backend/.env` (not shown here). Code throws if missing when signing/verifying |
| **Compose Postgres bootstrap** (only for `docker compose`) | Root `.env`: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` (URL-safe), `APP_PORT`, `DB_PUBLISH_PORT` | Compose falls back to `treeproof`/`treeproof` if `.env` missing — override for real use. Compose `app` ignores `DATABASE_URL` from `.env` and builds its own from `POSTGRES_*` |
| **Domain / HTTPS / CORS / proxy** | `PORT` (`4000`), `CLIENT_ORIGIN` (comma-separated exact origins), `COOKIE_SECURE=true` on HTTPS (breaks plain HTTP if `true`), `COOKIE_SAMESITE` (`lax` or `none`), `TRUST_PROXY=true` behind reverse proxy, `CSP_CONNECT_SRC` extra API origins only if split-origin | Local `.env` uses `CLIENT_ORIGIN=http://localhost:4000`, `COOKIE_SECURE=false`, `COOKIE_SAMESITE=lax`. Code fallback if `CLIENT_ORIGIN` unset is `http://localhost:3000` (templates set 4000) |
| **App tuning** | `RUN_MIGRATIONS` (`true`), `SEED_DEMO` (`false` in prod), `INSPECTION_REMINDER_DAYS` (`30`), `RATE_LIMIT_WINDOW_MS` (`900000`), `RATE_LIMIT_MAX` (`300`), `AUTH_RATE_LIMIT_MAX` (`50` prod / `1000` non-prod; Compose default `50`) | Local `.env` has `SEED_DEMO=true`, `PORT=4000` |
| **Map & chart CDNs** (browser-side, no API key) | Public internet access from users' browsers to `unpkg.com` (Leaflet `1.9.4`), `cdn.jsdelivr.net` (Chart.js `4.4.3`), `*.tile.openstreetmap.org` | Reachable over internet at runtime; not cached by service worker. OSM tile usage policy applies (self-host tiles for heavy production traffic) |
| **Email / SMS / push provider** | **None configurable today** — provider SDK integration code does not exist | No emails/SMS sent. Password reset returns non-delivery explanation; `devToken` only outside production |

---

## Known bugs

No crash-causing or data-corrupting bugs are known in the tested local flows (all 45 Vitest tests and 57 HTTP smoke checks pass). The following **confirmed defects, inconsistencies, and rough edges** are present in current code and documented honestly (full detail in `docs/KNOWN_LIMITATIONS.md`):

1. **Cookie lifetime mismatch with `JWT_ACCESS_TTL`:** `tp_access` cookie `Max-Age` is hardcoded to 15 minutes (`accessMaxAgeMs`) while JWT `expiresIn` uses `JWT_ACCESS_TTL`. Changing `JWT_ACCESS_TTL` produces mismatched cookie vs token lifetimes.
2. **Tree `current_status` desynchronization on inspection edit / backdated auto-approve:**
   - `PUT /inspections/:id` edits `condition` but does not recompute `trees.current_status` (tree status only updates on create, submit -> `UNDER_REVIEW`, or review-approve). Even a global `ADMIN` editing an `APPROVED` inspection's condition leaves tree status unchanged until another status-applying event.
   - Creating an **auto-approved** inspection with an **older/backdated** `inspection_date` sets `trees.current_status` directly to that submission's condition, whereas review-approval picks `ORDER BY inspection_date DESC LIMIT 1`.
3. **Non-deterministic tie-break on equal inspection timestamps:** latest-approved status lookup uses `ORDER BY inspection_date DESC LIMIT 1` without a secondary tiebreaker (`created_at`/`inspection_id`), so two approved inspections sharing identical `inspection_date` can select either condition.
4. **Notification preferences saved but ignored on write:** `notify_task_assigned`, `notify_inspection_review`, `notify_project_updates` toggles persist in `preferences` but `safeNotify` / notification callers do not check them — users still receive those in-app bell items.
5. **Language preference has no effect on UI strings:** Hindi/Marathi/Spanish labels on `settings.html` save `preferences.language`, but no translations are applied anywhere.
6. **Unused `PENDING` review status filter:** `review_status` enum and `inspections.html` status dropdown include `PENDING`, but no write path ever creates `PENDING` inspections — filtering by `PENDING` always returns empty results.
7. **Phone field cannot be cleared to `null` via `PUT /users/me`:** `phone=COALESCE($2, phone)` means sending `phone: null` keeps the existing phone rather than clearing it (`profile_image` supports clearing via `""`).
8. **Orphaned Cloudinary assets on replace (when Cloudinary configured):** `purpose=profile` and `purpose=project` uploads do not persist `public_id` in a deletable `tree_photos` row, so replacing a profile image or project banner never calls `cloudinary.uploader.destroy` on the old asset (manual cleanup required in Cloudinary console). Also any authenticated user can upload profile/project-purpose files to Cloudinary storage (attaching a project banner URL to a project still requires project organizer/admin rights).
9. **Offline sync / conflict UX limitations (by design, may surprise users):**
   - Photos attached to offline inspections are not stored/queued in IndexedDB — inspection queues, photo must be uploaded later online.
   - On sync `4xx` rejection, item is removed from local queue and listed in `conflictDetails`; no merge/retry editor is provided (user must re-enter data after fixing cause). Concurrent offline `TASK_UPDATE` patches are last-write-wins per patched field.
   - Turning off `offline_cache_enabled` stops new record snapshot caching but leaves already-cached IndexedDB snapshots and the static app-shell cache in place until Settings clear or logout.
10. **Operational robustness gaps:**
    - Server starts listening even when DB initialization fails, and `/api/v1/health` returns `200` without checking DB -> external liveness probes can route traffic to a broken instance.
    - No `SIGTERM` graceful-shutdown handler (`app.close` / `pool.end` drain not wired).
    - Hourly scheduled job runs in every process/replica with check-then-insert dedup (race window can create duplicate notifications across concurrent replicas); in-memory rate limits multiply by replica count and reset on restart.
    - Overdue tasks whose `due_date` is extended remain `OVERDUE` until `task_status` is explicitly updated (`PUT /tasks/:id` doesn't auto-clear `OVERDUE`).
11. **Auth/session edge behaviors:**
    - `optionalAuth` delegates to `requireAuth` when `tp_access` cookie exists, so an expired access token causes `401` on public/optional endpoints (`GET /inspections`, `GET /trees/:id`, report GETs) until frontend `api.js` refreshes and retries — raw non-browser API clients with stale cookies see `401` instead of anonymous public view.
    - Logout while offline cannot clear HttpOnly cookies server-side (local state is cleared; cookies expire naturally or on next online request).
    - `login.html` does not auto-redirect already-signed-in users; `terms` is optional in server Zod schema but required by client UI.
12. **Environment-specific data note:** Local browser testing earlier in the session modified the dev PGlite folder; that smoke/final DB folder has been deleted after stopping the server, so first `npm start` now produces clean fresh-seed numbers (public projects: 48 originals, 38 living originals = `79.17%`, 5 unconfirmed, 3 replacements; organizer dashboard across all 3 accessible projects: 60 originals, 44 living = `73.33%`).

---

## Next recommended development steps

Ordered by priority to close verification gaps and harden production use:

1. **Verify real Cloudinary end-to-end (closes PRD acceptance criterion 9):**
   - Create a Cloudinary account (free tier suffices) and set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` in `backend/.env`.
   - Restart server and test `purpose=tree`/`inspection` upload on `add-tree.html` / inspection form and `tree-details.html` Photos tab, confirm `secure_url` loads from `res.cloudinary.com` under Helmet `img-src`, test non-image spoofed MIME / oversized file rejection (`400`), and verify `DELETE /api/v1/uploads/:id` removes the asset from Cloudinary (`cloudinary.uploader.destroy`) as well as `tree_photos`.
2. **Verify PostgreSQL server (`pg` driver) and Docker Compose in a Docker/Postgres-enabled environment (e.g., CI runner or dev machine with Docker Desktop):**
   - Run `docker compose build` and `docker compose up` from repo root with real `.env` (`SEED_DEMO=false` or test seed first), verify `postgres:16-alpine` healthchecks, app migration, and non-root container runtime.
   - Run `npm test` (already PGlite-isolated) plus the 57-check HTTP smoke script pointed at a `DB_DRIVER=postgres` server to exercise `pg` `Pool` TCP, `withTransaction` client checkout, and concurrent DDL/migrations.
   - Test `pg_dump -Fc` and `pg_restore` on a disposable database and document exact commands/versions verified. Improve `DATABASE_SSL=true` to verify CA chain (`rejectUnauthorized: true` with configurable CA bundle / `NODE_EXTRA_CA_CERTS`).
3. **Close PRD Part 12 workflow items and CI:**
   - Initialize Git in the project root (`git init`, verify `.env` and `backend/data/` ignored via `.gitignore`), commit clean source, and push to a GitHub repository (PRD lists Git/GitHub among development software; current workspace is **not** a git repo).
   - Add a GitHub Actions CI workflow running `npm ci` + `npm test` in `backend/` on every push/PR, plus a job with a `postgres:16` service container running migrations and HTTP smoke under `DB_DRIVER=postgres`, and a Docker build job so Dockerfile drift is caught automatically.
4. **Physical device and PWA field testing:**
   - Test on a real Android phone (Chrome) and iPhone (Safari): responsive touch targets and tables with real keyboard/gestures, PWA install to home screen, offline page reload from SW cache, offline inspection queue -> online sync with poor/intermittent network, camera photo capture flow, and geolocation prompt on `map.html`. Measure performance with remote OSM tile loading.
5. **Decide production password-reset / notification delivery strategy (requires new code):**
   - Integrate a transactional email provider (e.g., SMTP via `nodemailer`, SendGrid, or AWS SES) behind a provider interface so `POST /auth/forgot-password` actually emails reset links and only reports `"Email sent"` when provider confirms acceptance (PRD Part 9 rule). Until implemented, publish an admin runbook for resetting passwords directly in DB with bcrypt for locked-out production users.
6. **Small targeted bug fixes in existing code (high value, low effort):**
   - Compute `accessMaxAgeMs` from `JWT_ACCESS_TTL` instead of fixed 15 minutes.
   - Recompute `trees.current_status` consistently from latest `APPROVED` inspection (`ORDER BY inspection_date DESC, created_at DESC LIMIT 1` with deterministic tiebreaker) inside DB triggers or shared helper after `PUT /inspections/:id` and auto-approve create.
   - Honor `notify_task_assigned` / `notify_inspection_review` / `notify_project_updates` in `safeNotify` call sites (or remove/relabel toggles), remove unused `PENDING` from `inspections.html` filter (or implement draft state deliberately), and let `PUT /users/me` clear `phone` when explicitly set to `""`/`null` via `COALESCE` distinction.
   - Add `app.close`/`closeDb()` graceful `SIGTERM`/`SIGINT` shutdown and a DB-checking `/api/v1/health/ready` endpoint while keeping `/health` for liveness.
7. **Medium-term scaling & UX hardening:**
   - Implement refresh-token reuse detection with token-family revocation (`family_id` column on `refresh_tokens` -> revoke all family rows on reuse of a rotated token) and shorten session fixation window.
   - For multi-replica deployments, replace rate-limit `MemoryStore` with a shared store (e.g., Redis) and run overdue/reminder jobs in a single dedicated worker or cron container rather than inside every web replica.
   - Introduce a migration-history table (e.g., `node-pg-migrate` or `schema_migrations`) before shipping non-idempotent schema changes, and tighten `pg` pool sizing/timeouts explicitly in config.
   - Track `public_id` for profile images and project banners (columns on `users`/`projects` or a generic upload assets table) so replaced images are cleaned from Cloudinary; enforce folder/purpose permissions server-side.
   - If desired beyond the fixed 16-page scope, add admin user-management and global audit-log views (or a Settings admin modal), full i18n dictionary support for saved language preferences, and a 3-way merge/conflict-resolution UI for offline queue `4xx` rejections plus IndexedDB offline photo blob queuing (with storage-quota handling).
