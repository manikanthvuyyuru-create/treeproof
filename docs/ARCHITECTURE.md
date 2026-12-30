# TreeProof Architecture

TreeProof (**Tree Plantation & Survival Monitoring System**) is a full-stack web application for registering trees with unique Tree IDs, recording and reviewing field inspections, scheduling maintenance, tracking replacements, computing original-cohort survival statistics, and visualizing progress on maps, charts, and exportable reports.

Related documents:

- [`PRD.md`](./PRD.md) — verbatim source Product Requirements Document
- [`DATABASE.md`](./DATABASE.md) — schema, enums, indexes, survival math, and backup guidance
- [`API.md`](./API.md) — REST endpoint reference and response envelope
- [`INSTALLATION.md`](./INSTALLATION.md) — local, PostgreSQL, and Docker installation
- [`DEPLOYMENT.md`](./DEPLOYMENT.md) — production deployment and configuration
- [`KNOWN_LIMITATIONS.md`](./KNOWN_LIMITATIONS.md) — honest capability boundaries
- [`USER_GUIDE.md`](./USER_GUIDE.md) — end-user guide by page and role

---

## 1. High-Level System Overview

```text
                           Browser (Desktop / Mobile / PWA)
 ┌─────────────────────────────────────────────────────────────────────────────┐
 │ 16 static HTML pages + offline.html (ES modules, no frontend build step)     │
 │ assets/css/styles.css (palette tokens, dark theme, responsive card tables)   │
 │ assets/js/{api,ui,offline,forms,<page>}.js                                   │
 │                                                                             │
 │ IndexedDB "treeproof-offline" ── cache | queue | drafts                      │
 │ Service Worker (treeproof-static-v4) ── static shell only, NEVER /api/       │
 │ CDN over HTTPS: Leaflet (unpkg.com), Chart.js (cdn.jsdelivr.net), OSM tiles  │
 └───────────────────────────────┬─────────────────────────────────────────────┘
                                 │ Same-origin HTTP(S) on port 4000 by default
                                 │ Cookies: tp_access (HttpOnly), tp_refresh (HttpOnly), tp_csrf
                                 │ Header on non-GET: x-csrf-token (double-submit)
 ┌───────────────────────────────▼─────────────────────────────────────────────┐
 │ Express 4 application (backend/src/app.js)                                   │
 │  Helmet CSP/headers → CORS (CLIENT_ORIGIN allowlist) → cookie-parser         │
 │  → JSON body parser (1mb) → /api rate limiter → CSRF guard                   │
 │  → /api/v1 routers → 404 handler → centralized error handler                │
 │  → express.static(frontend/) + GET / → index.html                           │
 └───────┬───────────────────────────────┬─────────────────────────┬───────────┘
         │ SQL ($1..$n parameters)       │ HTTPS SDK               │ setInterval (1h, unref'd)
 ┌───────▼───────────────────┐   ┌───────▼──────────┐   ┌──────────▼───────────┐
 │ PostgreSQL 13+ (`pg` Pool)│   │ Cloudinary CDN   │   │ Overdue & reminder   │
 │ OR PGlite (embedded WASM  │   │ (images only;    │   │ jobs (in-app alerts) │
 │ PostgreSQL, dev/tests)    │   │ 503 if unset)    │   │                      │
 └───────────────────────────┘   └──────────────────┘   └──────────────────────┘
```

### Same-origin serving model (recommended)

`backend/src/app.js` serves `frontend/` statically from `path.resolve(__dirname, "../../frontend")`. Both the UI and `/api/v1` share `http://localhost:4000`:

- Cookies are first-party (`COOKIE_SAMESITE=lax`, `COOKIE_SECURE=false` on local HTTP).
- CSRF double-submit cookie `tp_csrf` and `x-csrf-token` header work without cross-site cookie exceptions.
- Frontend `api()` defaults to `/api/v1`. It can be overridden via `localStorage.tp_api_base` or `window.TREEPROOF_API_BASE` for split-origin hosting, which then requires CORS `CLIENT_ORIGIN`, CSP `CSP_CONNECT_SRC`, and cross-site cookie settings (`COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`).

---

## 2. Repository Layout and Documented Structure Adjustments

```text
.
├── docker-compose.yml          # Postgres 16-alpine + app (multi-stage Dockerfile)
├── .dockerignore               # Keeps node_modules, backend/data, .env out of build context
├── .env.example                # Root template (Docker Compose + backend/.env source)
├── .gitignore                  # Ignores node_modules, .env, backend/data/, logs
├── package.json                # Root convenience scripts delegating to npm --prefix backend
├── README.md                   # Quickstart, accounts, scripts, links
├── COMPLETION_REPORT.md        # Part 16 status report
├── docs/
│   ├── ABSTRACT.md             # Project abstract
│   ├── PRD.md                  # Verbatim source PRD
│   ├── ARCHITECTURE.md         # This file
│   ├── DATABASE.md
│   ├── API.md
│   ├── INSTALLATION.md
│   ├── USER_GUIDE.md
│   ├── DEPLOYMENT.md
│   └── KNOWN_LIMITATIONS.md
├── backend/
│   ├── Dockerfile              # Build context = repo root; node:20-bookworm-slim, non-root user
│   ├── .env.example            # Backend-local template (placeholders only)
│   ├── package.json            # ESM ("type": "module"), Vitest scripts
│   ├── database/
│   │   ├── schema.sql          # 7 enums, 11 tables, tree_code_seq, 20 explicit indexes
│   │   ├── migrations/002_offline_idempotency.sql
│   │   ├── migrate.js          # CLI migration runner (npm run db:migrate)
│   │   ├── seed.js             # Sample dataset seeder (npm run db:seed)
│   │   └── seeds/README.md     # Pointer to seed.js
│   ├── src/
│   │   ├── server.js           # Entry point: DB init, migrations, seed policy, jobs, listen
│   │   ├── app.js              # Express middleware, security headers, routers, static hosting
│   │   ├── config/db.js        # Driver selection (pg vs PGlite), query, withTransaction
│   │   ├── controllers/README.md  # Explains route-as-controller structure (see below)
│   │   ├── models/README.md       # Explains SQL-in-services structure (no ORM models)
│   │   ├── jobs/overdue.js     # Hourly overdue / due-soon / inspection-reminder job
│   │   ├── middleware/         # auth.js, access.js, csrf.js, errors.js
│   │   ├── routes/             # auth, users, projects, sites, trees, inspections, tasks,
│   │   │                       # uploads, analytics, reports, notifications (controllers)
│   │   ├── services/           # analytics.js (survival math), trees.js, notifications.js
│   │   ├── utils/              # auth.js (JWT/bcrypt/cookies), misc.js, response.js
│   │   └── validators/schemas.js  # Zod schemas and validate() middleware
│   └── tests/                  # Vitest + Supertest suites (45 tests)
└── frontend/
    ├── index.html ... settings.html  # Exactly 16 HTML pages (see §7)
    ├── offline.html            # Offline fallback page
    ├── manifest.json           # PWA web app manifest
    ├── service-worker.js       # Static-shell cache (treeproof-static-v4)
    └── assets/
        ├── css/styles.css
        ├── icons/              # icon.svg, icon-192.png, icon-512.png
        └── js/                 # api, ui, offline, forms, auth, public + per-page modules
```

### Permitted structure adjustments (explicitly documented per Part 13)

1. **Route handlers act as controllers (`src/routes/`), not `src/controllers/`.** Express routers combine routing, authorization checks, and handler logic with `asyncHandler`. `src/controllers/README.md` explains this mapping so reviewers can find controller logic directly beside its route and middleware chain.
2. **SQL lives in `src/config/db.js`, `src/routes/`, and `src/services/`, with no ORM models (`src/models/`).** Queries use parameterized SQL directly (`$1`, `$2`, …) via `pg` or PGlite. Domain SQL helpers (tree code sequence generation, activity logging, survival aggregation, notifications) are in `src/services/`. `src/models/README.md` documents this choice.
3. **Seeding lives in `database/seed.js` rather than separate files under `database/seeds/`.** `database/seeds/README.md` points to `seed.js` (which exports `seedDatabase` and runs as a CLI).
4. **Static multi-page frontend without a bundler.** Native browser ES modules and CSS custom properties keep the 16 pages simple to audit and deploy without a Node build step on the frontend.

---

## 3. Backend Runtime and Data Access

### Startup sequence (`src/server.js`)

1. Loads `backend/.env` via `dotenv` and selects the DB driver in `src/config/db.js`.
2. Initializes DB connectivity (creates PGlite directory or opens `pg` Pool).
3. Unless `RUN_MIGRATIONS === "false"`, runs `database/schema.sql` and `database/migrations/002_offline_idempotency.sql` (both idempotent). There is **no migration-history table**; every statement uses `IF NOT EXISTS` or guarded `DO` blocks.
4. Seeds sample data automatically only when:
   - `SEED_DEMO === "true"` **or** (`DB_DRIVER` is PGlite and `SEED_DEMO !== "false"`), **and**
   - the `users` table has `0` rows.
   (The CLI `npm run db:seed` is independent of `SEED_DEMO` and skips only if `admin@treeproof.local` already exists.)
5. Starts the scheduled maintenance/inspection job immediately and then every hour (`setInterval(...).unref()`).
6. Listens on `PORT` (default `4000`).

### Database driver abstraction (`src/config/db.js`)

- **`pg` driver** (production / `DB_DRIVER=postgres`): uses `pg.Pool` with `DATABASE_URL`, default `max: 10`, optional `ssl: { rejectUnauthorized: false }` when `DATABASE_SSL === "true"`. `withTransaction(fn)` checks out one client, runs `BEGIN` → `fn(client)` → `COMMIT`, or `ROLLBACK` on error and releases the client.
- **PGlite driver** (`DB_DRIVER=pglite` or `DATABASE_URL` starting with `pglite:`): runs embedded PostgreSQL in WebAssembly (`memory` for in-memory tests, or `PGLITE_DATA_DIR`, relative paths resolved against `backend/`). All PGlite operations are serialized through a single promise queue (`enqueuePgLite`), and `withTransaction` holds one queue slot for the whole transaction. This guarantees transactional safety in a **single Node process** (local dev and tests), not horizontal scaling across multiple instances.
- Exports uniform `query(text, params)` and `withTransaction(fn)` helpers. PGlite results are normalized to `{ rows, rowCount }` and multi-statement migration files run through `pglite.exec` with UTF-8 BOM stripping.

### Middleware order and security pipeline (`src/app.js`)

1. `app.set("trust proxy", 1)` only when `TRUST_PROXY === "true"`.
2. **Helmet** with explicit Content Security Policy (see §6), `objectSrc 'none'`, `frameAncestors 'self'`, and Cross-Origin-Resource-Policy `cross-origin` (so CDN scripts/images load cleanly).
3. **CORS** restricted to origins listed in `CLIENT_ORIGIN` (comma-separated; default in `.env.example` is `http://localhost:4000`), `credentials: true`.
4. `cookie-parser` and `express.json({ limit: "1mb" })` plus URL-encoded parsing.
5. Global `/api/` rate limit (`RATE_LIMIT_MAX`, default 300 per `RATE_LIMIT_WINDOW_MS`, default 15 minutes).
6. `GET /api/v1/health` (mounted outside CSRF/auth: returns `{ status: "up" }` liveness payload without querying the DB).
7. `/api/v1` router group with `ensureCsrfCookie` and `requireCsrf`:
   - `requireCsrf` checks `tp_csrf` cookie equals `x-csrf-token` header on all non-`GET`/`HEAD`/`OPTIONS` requests.
   - `GET /api/v1/auth/csrf` (issues/returns `{ csrfToken }`) is mounted before `requireCsrf` so clients can bootstrap the token.
8. Feature routers under `/api/v1/...` (full list in [`API.md`](./API.md)).
9. API `notFound` handler and centralized `errorHandler` (maps Zod errors to 400 with `errors[]`, Postgres `23505` to 409, foreign-key/format/range errors to 400, and unexpected errors to a generic 500 without stack leaks).

### Authentication and sessions

- Passwords hashed with **bcrypt (cost factor 12)**. Password policy (Zod): 8–128 characters with uppercase, lowercase, and digit; registration also verifies `confirm_password`.
- **Access JWT** (`JWT_ACCESS_SECRET`, default TTL `15m` via `JWT_ACCESS_TTL`) stored in HttpOnly cookie `tp_access`. Note: the cookie `maxAge` is fixed at 15 minutes (`accessMaxAgeMs`) even if `JWT_ACCESS_TTL` is changed (documented in Known Limitations).
- **Refresh JWT** (`JWT_REFRESH_SECRET`, TTL `JWT_REFRESH_TTL_DAYS` default 7 days) stored in HttpOnly cookie `tp_refresh`. Only its SHA-256 hash is persisted in `refresh_tokens`. `POST /auth/refresh` verifies the JWT, checks `refresh_tokens` for an unrevoked matching hash, sets `revoked_at` on the old row, and issues a new token pair. Replaying a rotated token returns `401` (family-wide revocation is not implemented).
- On login, registration, and token refresh, the server also rotates the `tp_csrf` cookie and returns `data.csrfToken`.
- `requireAuth` verifies `tp_access` and **re-reads the user row on every request** (`is_active`, current `role`, `preferences`), so role changes and account deactivation take effect immediately.
- `PUT /users/me/password` changes the password and revokes all other refresh tokens except the caller's current session.
- Password reset uses single-use SHA-256 tokens (30-minute expiry) recorded in `activity_logs.description` as `token_hash:<hash>`. `POST /auth/forgot-password` always returns 200 to prevent account enumeration and only includes `devToken` when `NODE_ENV !== "production"`; no email delivery provider is configured.

---

## 4. Authorization Model (RBAC and Project Membership)

Global account roles (`users.role`, enum `user_role`): `INDIVIDUAL`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, `ADMIN`. Registration only accepts `INDIVIDUAL`, `ORGANIZER`, `CARETAKER`, or `INSPECTOR` — **self-registering as `ADMIN` is rejected by Zod**. Only an existing `ADMIN` can promote a user via `PUT /users/:id` (and cannot demote/deactivate their own admin account).

Project-level roles come from `getProjectRole(user, projectId)` (`src/middleware/access.js`):

1. Global `ADMIN` → project role `"ADMIN"`.
2. `projects.organizer_id === user.user_id` → `"ORGANIZER"`.
3. Matching row in `project_members` → its `role` (`MEMBER`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, or `ADMIN`).

Effective permissions are checked per action, not only per global role:

- **Projects**: `INDIVIDUAL`, `ORGANIZER`, and global `ADMIN` can create projects (creator added as `ORGANIZER` project member). Only project role `ADMIN`/`ORGANIZER` can update a project, manage sites/members, or soft-archive it (`status='ARCHIVED'`).
- **Trees**: project role `ADMIN`/`ORGANIZER`/`MEMBER` can register trees; only `ADMIN`/`ORGANIZER` project role can edit tree records or register replacements. A tree's assigned `caretaker_id` can view that tree even on a private project.
- **Inspections**: submit allowed for project role `ADMIN`/`ORGANIZER`/`MEMBER`, the tree's assigned caretaker, or a global `INSPECTOR`. Submissions by project `ADMIN`/`ORGANIZER` or global `INSPECTOR` are auto-`APPROVED`; others are `SUBMITTED` and place the tree in `UNDER_REVIEW`. Reviews (`APPROVED`/`REJECTED`/`FLAGGED`) are allowed for global `ADMIN`, project `ORGANIZER` role, or global `INSPECTOR`.
- **Tasks**: creation requires project role `ADMIN`/`ORGANIZER`/`MEMBER`. Management (reassign, change due date/type, cancel) requires global `ADMIN`, `created_by === self`, or project role `ADMIN`/`ORGANIZER`. Assignees can update `description`/`task_status` and mark complete, but cannot cancel or move a `CANCELLED` task to `COMPLETED`.
- **Privacy protections for non-members/visitors**: organizer full name is masked to `"Organizer"` unless `preferences.privacy_public_name === true`; caretaker names are masked to `"Assigned Caretaker"` for non-privileged viewers; inspector names are masked to `"Inspector"` in non-member inspection lists and public reports; non-privileged tree details omit `tasks` (`tasks: []`); project member lists require project membership; anonymous/non-member users only see `APPROVED` inspections on `PUBLIC` projects.

---

## 5. Frontend Architecture

### Pages (16 HTML files in `frontend/`)

| # | File | Purpose |
|---|---|---|
| 1 | `index.html` | Public landing page, impact summary, featured public projects |
| 2 | `login.html` | Sign in, forgot-password request, demo account hints |
| 3 | `register.html` | Self-registration (excludes `ADMIN` role) |
| 4 | `dashboard.html` | Role-aware KPI cards, 5 Chart.js charts, recent activity |
| 5 | `projects.html` | Project search/filter/sort/pagination, detail & member management modals |
| 6 | `create-project.html` | Create project form with validation, optional first site, optional image upload; edit mode with `?id=<projectId>` |
| 7 | `trees.html` | Tree registry with filters, sort, pagination, offline cache indicator |
| 8 | `add-tree.html` | Register a tree, or edit an existing tree (`?edit=<treeId>`); replacements are created via modal on `tree-details.html` |
| 9 | `tree-details.html` | Tree KPIs, 6 tabs (overview, inspections, photos, growth, maintenance, replacements), review/replacement modals, lifecycle timeline |
| 10 | `inspections.html` | Inspection list, new inspection modal (draft/submit/queue), review modals |
| 11 | `tasks.html` | Maintenance tasks with status actions, offline queue and `#btn-sync` |
| 12 | `map.html` | Leaflet + OpenStreetMap tree markers with status popups/filters |
| 13 | `analytics.html` | Survival statistics, species, monthly planting, inspection activity, growth, comparison |
| 14 | `reports.html` | 7 report types with preview and CSV / PDF / printable HTML export |
| 15 | `profile.html` | View/edit name, phone, profile photo, and change password |
| 16 | `settings.html` | Theme, notification flags, privacy flag, language flag, offline data & queue management |

### Shared JavaScript modules (`frontend/assets/js/`)

- `api.js` — `fetch` wrapper with `credentials: "include"`. Reads `tp_csrf` cookie (calling `/auth/csrf` if absent) and sends `x-csrf-token` on non-GET requests. Parses the `{ success, message, data }` envelope and returns it intact (callers use `r.data.<field>`). On `401` (outside auth endpoints) it calls `/auth/refresh` once and retries the original request once (`ApiError` carries `status`, `errors`, `data`).
- `ui.js` — shell renderer (dark-green sidebar on desktop, collapsible mobile drawer, top bar, notification bell with unread badge and dropdown, theme application, logout). Escape helper `esc()` is used when interpolating server strings into HTML to prevent XSS. `logoutUser()` confirms before discarding any non-empty offline queue, calls `/auth/logout`, removes `tp_offline_profile` from `localStorage`, and clears IndexedDB `cache`, `queue`, and `drafts`.
- `offline.js` — IndexedDB wrapper and sync engine (see §6).
- `forms.js` — shared project/tree/site dropdown fillers, project/task/inspection modals, photo upload helper (`uploadPhotosToTree`).
- `auth.js` — login, registration, forgot/reset password handlers; keeps demo credentials and API base handling consistent with `api.js`.
- `<page>.js` — one ES module per page wired via `<script type="module" src="assets/js/<page>.js">`.

### Design system and responsiveness

- Palette CSS custom properties: `#176B3A` (primary dark green), `#2E8B57` (secondary green), `#A3D977` (accent light green), `#F5F8F4` (surface tint), `#1F2937` (body text), `#E9A23B` (warning amber), `#DC4545` (danger red).
- Dark theme (`body.dark` / theme token overrides, saved in `preferences.theme` as `light`/`dark`/`system` and applied locally immediately).
- Desktop layout uses a fixed dark-green sidebar; below mobile breakpoints it collapses into a slide-over drawer with a hamburger toggle and overlay.
- Data tables use `data-label` attributes on `<td>` cells so narrow viewports render stacked label/value cards with **no horizontal page overflow** (verified at 375 px width in browser checks).
- Third-party browser libraries load from CDNs allowed by CSP `scriptSrc`/`styleSrc`:
  - Leaflet from `https://unpkg.com`
  - Chart.js from `https://cdn.jsdelivr.net`
  - OpenStreetMap raster tiles from `https://*.tile.openstreetmap.org`

---

## 6. PWA, Offline Storage, and Sync

### Service worker (`frontend/service-worker.js`)

- Cache name: `treeproof-static-v4`. Precaches all 16 HTML pages, `offline.html`, `manifest.json`, the stylesheet, icons, and JS modules on install.
- Fetch strategy:
  - Only handles **same-origin GET** requests.
  - Never intercepts `/api/` requests or cross-origin requests (so authenticated JSON, login state, Leaflet, Chart.js, and OSM tiles are never placed into Cache Storage).
  - Navigation requests (`request.mode === "navigate"`) use network-first and fall back to the cached page (matched with `ignoreSearch: true` on `url.origin + url.pathname`) or `offline.html`.
  - Static assets use cache-first with network update.
- Limitation: because CDN scripts/tiles are bypassed by the service worker, maps and Chart.js charts require internet connectivity on first load unless already in the browser's HTTP cache.

### IndexedDB (`treeproof-offline`, version 1)

Three object stores:

| Store | Key | Contents |
|---|---|---|
| `cache` | `key` | Read-through snapshots of `trees:list`, `inspections:list`, `projects:list`, `tasks:list`, `tree:${treeId}` (`{data, inspections, historyItems}`), and dashboard data |
| `queue` | `qid` (autoIncrement) | Pending mutations: `INSPECTION` (`POST /inspections`), `TASK_CREATE` (`POST /tasks`), `TASK_UPDATE` (`PUT /tasks/:id`) |
| `drafts` | `key` | Unsubmitted inspection form drafts (`getDraft`/`saveDraft`) |

- Create operations (`INSPECTION` and `TASK_CREATE`) carry a client-generated `idempotency_key` (UUID). Server-side partial unique indexes on `(inspector_id, idempotency_key)` and `(created_by, idempotency_key)` guarantee safe retries: a replay returns `200` with `{ ..., deduplicated: true }` instead of inserting a duplicate. `TASK_UPDATE` targets an existing `task_id` with a field patch (`PUT /tasks/:id`), so applying the same patch again is naturally idempotent.
- `syncQueue()` processes queued items in FIFO order (`qid` insertion order) and returns `{ synced, conflicts, conflictDetails, finishedAt }` (or `{ synced: 0, conflicts: 0, skipped: true, conflictDetails: [] }` when offline or already syncing):
  - `2xx` → item removed from queue and counted in `synced`.
  - `4xx` (validation/permission/missing-record rejection) → item is **removed from the queue so it is never retried forever**, and is recorded in `lastSyncReport.conflictDetails` (`kind`, `qid`, `message`, `detail`, `summary`) and reported in the persistent sync banner and the Sync Status views on the Inspections and Settings pages. Conflicts are explicitly reported to the user, never reported as synced.
  - Network error or `5xx` outage → breaks the loop immediately, leaving the current and all remaining items in the queue for a later retry.
- Read caching is skipped when `localStorage.tp_offline_cache_disabled === "1"` (controlled by Settings → offline cache toggle).
- `localStorage` only holds non-sensitive preferences (`tp_theme`, `tp_offline_cache_disabled`, optional `tp_api_base`) and never JWTs or password data.

---

## 7. Analytics and Survival Math

Implemented in `backend/src/services/analytics.js` (`computeSurvivalStats`) and shared by dashboard, analytics endpoints, and survival reports:

- **Original cohort**: trees where `replacement_of IS NULL`.
- `original_planted` = count of original trees in scope.
- `living_original` = originals with `current_status IN ('ALIVE','NEEDS_ATTENTION')`.
- `dead_original` = originals with `current_status = 'DEAD'`; `missing_original` = originals `'MISSING'`.
- `unknown_unconfirmed` = originals with status `NEEDS_INSPECTION` or `UNDER_REVIEW` (not in the confirmed living/dead/missing buckets).
- `replacement_trees` = count with `replacement_of IS NOT NULL`; `living_replacement` = replacements in `ALIVE`/`NEEDS_ATTENTION`.
- **`survival_rate` = `ROUND(living_original * 100.0 / NULLIF(original_planted, 0), 2)`**, returning `0` when `original_planted = 0`. Replacements never inflate the survival denominator or numerator.

Scope filtering (`buildScopeWhere`):

- Anonymous: `PUBLIC` projects only.
- Non-admin authenticated: `PUBLIC` projects, projects they organize or belong to via `project_members`, or trees where they are `caretaker_id`.
- Global `ADMIN`: all projects (optionally filtered by `project_id`).

Acceptance scenario verified in automated tests: 500 original trees with 420 living (`ALIVE`+`NEEDS_ATTENTION`), 50 dead, 30 unconfirmed, plus 40 replacement trees → **survival 84%**, **40 replacements**, **30 unconfirmed**.

---

## 8. File Uploads and Reports

- **Uploads** (`src/routes/uploads.js`): Multer v2 `memoryStorage` (max 5 MB, single file field `image`). Magic-byte inspection (`detectImageType`) validates JPEG, PNG, or WebP regardless of filename/MIME before contacting Cloudinary. Files are never written to local disk. Uploads require authentication and purpose-specific authorization (`profile` self, `project` organizer, tree photo project member / assigned caretaker / inspector). Cloudinary credentials must all be present; otherwise the API returns **`503`** with an honest configuration message. Provider failure returns `502`. Metadata (`public_id`, `url`, dimensions/format where returned) is stored in `tree_photos` (or `users.profile_image` / returned `image_url` for profiles and projects).
- **Reports** (`src/routes/reports.js`): 7 report endpoints supporting `format=json` (default `{ rows, meta }`), `format=csv` (UTF-8 BOM prepended for Excel compatibility, `Content-Disposition: attachment`), `format=pdf` (generated in memory with PDFKit), and `format=html` (printable standalone view). `GET /api/v1/reports/print-helper.js` serves a tiny external JS file that wires the print button without inline scripts (CSP-compliant). Same-origin hosting is assumed for the root-relative print-helper script.

---

## 9. Notifications and Scheduled Automation

- **In-app notifications** (`notifications` table, `src/services/notifications.js`, `src/routes/notifications.js`): 7 runtime types — `TASK_ASSIGNED`, `MAINTENANCE_DUE`, `TASK_OVERDUE`, `INSPECTION_REMINDER`, `INSPECTION_SUBMITTED`, `INSPECTION_REVIEWED`, `PROJECT_INVITATION` (plus a sample `WELCOME` row inserted by the demo seeder). `safeNotify` catches and logs errors so a notification failure never rolls back a core business transaction.
- **Bell UI**: `ui.js` polls/loads `/notifications` for the latest 50 notifications and `unread_count`, supports mark-one-read and mark-all-read.
- **Scheduled job** (`src/jobs/overdue.js`, startup + hourly):
  1. Marks `PENDING`/`IN_PROGRESS` tasks with `due_date < CURRENT_DATE` as `OVERDUE` and notifies assignee and organizer (`TASK_OVERDUE`, deduplicated per user/task/day).
  2. Sends `MAINTENANCE_DUE` reminders for tasks due today through +2 days (`assigned_to || organizer_id`, deduplicated per user/task/day).
  3. Sends `INSPECTION_REMINDER` to project organizers once per 7 days for non-archived projects having trees planted ≥7 days ago in `ALIVE`/`NEEDS_ATTENTION`/`NEEDS_INSPECTION` without an `APPROVED` inspection within `INSPECTION_REMINDER_DAYS` (default 30).
- **No email/SMS gateway is implemented.** The application never claims an email or SMS was sent; Settings labels the email digest option as requiring external provider configuration.

---

## 10. Testing Architecture

- **Runner**: Vitest 2 + Supertest 7 against the real Express `app` (`src/app.js`) using in-memory PGlite (`PGLITE_DATA_DIR=memory`), with schema and seed executed per suite setup. No mocks replace SQL or RBAC logic.
- **Suites** (45 tests total):
  - `tests/api.test.js` (18) — auth/CSRF/registration rules, RBAC, CRUD, validation, security boundaries.
  - `tests/features.test.js` (9) — survival math (500/420/50/30/40 scenario), replacements, review lifecycle, privacy masking and public `APPROVED` inspection detail, uploads RBAC/validation/503, reports formats.
  - `tests/sync-notifications.test.js` (18) — idempotency deduplication and cross-user isolation, offline replay, notifications, scheduled overdue/reminder jobs, password/session management.
- **HTTP smoke script** (`smoke-http.mjs`, run externally against a live server on port 4000) checks 57 real HTTP interactions including cookies, CSRF, role gating, CRUD, analytics, reports, and static asset delivery.
- External boundaries (real Cloudinary network calls, external PostgreSQL server, Docker daemon) are not exercised in this environment and are reported as untested in `COMPLETION_REPORT.md` and `KNOWN_LIMITATIONS.md`.
