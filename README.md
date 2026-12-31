# TreeProof — Tree Plantation & Survival Monitoring System

**"Track Your Trees. Prove Their Growth."**

TreeProof is a full-stack tree plantation registration, survival monitoring, field inspection, and maintenance management system built with **Node.js + Express**, **PostgreSQL** (`pg` Pool for servers / PGlite embedded PostgreSQL for zero-setup local dev), **JWT in HttpOnly cookies**, **Zod**, **Multer + Cloudinary**, and a **no-build 16-page HTML/CSS/ES-module frontend** using **Leaflet + OpenStreetMap** and **Chart.js**.

> **Honesty & verification notice:** all 45 automated Vitest/Supertest tests and a 57-check live HTTP smoke suite pass against PostgreSQL (PGlite WASM engine). Browser verification (desktop + 375px mobile, maps, charts, dark theme, offline queue/sync, inspection review lifecycle, logout cleanup, service worker cache safety) passed with zero console errors.
> **Not executed in the build environment:** real Cloudinary cloud uploads/deletions (uploads intentionally return `503` when credentials are unset — validation, RBAC, and the 503 fallback are tested), live external PostgreSQL daemon over TCP (`pg` Pool code path), and Docker image build / `docker compose up` (Dockerfiles/Compose authored and statically reviewed only). See [`docs/KNOWN_LIMITATIONS.md`](./docs/KNOWN_LIMITATIONS.md) and [`COMPLETION_REPORT.md`](./COMPLETION_REPORT.md).

---

## 1. Quick Start (Zero Setup — PGlite Embedded PostgreSQL)

Requires **Node.js >= 18** (Node 20/22 LTS recommended; developed and tested on Node `v26.15.0`). No PostgreSQL server installation, no Docker, and no frontend build step are needed.

```bash
# From the repository root
cd backend
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
npm start
```

Open **http://localhost:4000** in your browser.

Express serves the entire `frontend/` folder on the **same origin** as the API (`/api/v1`) — do **not** run `npx serve frontend` or open HTML files via `file://` (cookies, service worker scope, and relative `/api/v1` URLs expect the Express server on port 4000).

What happens automatically on first startup with PGlite:
1. Connects to embedded PostgreSQL (WASM) at `backend/data/pglite` (configurable via `PGLITE_DATA_DIR`).
2. Applies `database/schema.sql` and `database/migrations/002_offline_idempotency.sql` idempotently (unless `RUN_MIGRATIONS=false`).
3. Seeds clearly labelled **Sample** projects, trees, inspections, tasks, notifications, and 5 demo accounts **only if the `users` table is empty** (default for PGlite; controlled by `SEED_DEMO`).

### Sample accounts (DEMO / SAMPLE DATA ONLY — password `Password123!` for all)

| Email | Global Role | Sample Use |
|---|---|---|
| `admin@treeproof.local` | `ADMIN` | Sees all projects (public + private), reviews inspections, manages users via API |
| `organizer@treeproof.local` | `ORGANIZER` | Owns Sample Urban Greening Drive (PUBLIC) and Sample Campus Biodiversity Park (PUBLIC) |
| `organizer2@treeproof.local` | `ORGANIZER` | Organizes Sample Coastal Shelterbelt Pilot (PRIVATE) |
| `caretaker@treeproof.local` | `CARETAKER` | Assigned trees, maintenance tasks, field inspections that enter `SUBMITTED` review |
| `inspector@treeproof.local` | `INSPECTOR` | Inspections auto-approved, can review/approve/reject/flag submitted inspections |

> Change demo passwords and set `SEED_DEMO=false` before any non-local deployment. Self-registration can never create an `ADMIN` account (Zod `account_type` enum excludes `ADMIN` → `400`).

---

## 2. Other Ways to Run

### PostgreSQL server (`pg` driver — recommended for production)

Create a PostgreSQL **13+** database (uses built-in `gen_random_uuid()`, no `pgcrypto` needed), then set in `backend/.env`:

```ini
DB_DRIVER=postgres
DATABASE_URL=postgresql://treeproof:<url-safe-or-encoded-password>@localhost:5432/treeproof
DATABASE_SSL=false
SEED_DEMO=false
JWT_ACCESS_SECRET=<openssl-rand-hex-48>
JWT_REFRESH_SECRET=<different-openssl-rand-hex-48>
```

Then (from `backend/`): `npm run db:migrate` (also runs automatically at startup when `RUN_MIGRATIONS=true`), optionally `npm run db:seed` (CLI seed **ignores** `SEED_DEMO` — never run it on production unless you want sample data), and `npm start`.

### Docker Compose (`postgres:16-alpine` + Node 20 app)

From the **repository root** (build context must be root so `frontend/` is included):

```bash
cp .env.example .env        # Windows: Copy-Item .env.example .env
# Edit .env: set strong POSTGRES_PASSWORD (URL-safe letters/digits/-/_ only), JWT_ACCESS_SECRET, JWT_REFRESH_SECRET,
#            SEED_DEMO=false, COOKIE_SECURE=true (behind HTTPS), CLIENT_ORIGIN=https://your-domain
docker compose up --build -d
```

Compose overrides `DB_DRIVER=postgres` and builds `DATABASE_URL` from `POSTGRES_*`. It also supplies fallback dev defaults if `.env` is missing — always create `.env` for real deployments. Full details: [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md).

### 100% Free with no credit card (Render Free + Neon Free + GitHub Free)

For a live public website at **$0/month with no card**, use Render's free web service (runs this root `Dockerfile`), a permanent free Neon PostgreSQL database, and a free GitHub repo. A ready-to-import `render.yaml` Blueprint is at the project root (auto-generates JWT secrets, asks only for `DATABASE_URL`). Full steps and honest free-tier limits: [`docs/DEPLOYMENT.md` §11](./docs/DEPLOYMENT.md#11-free-hosting-with-no-credit-card-render-free--neon-free--github-free).

### Google Cloud Run (publish the whole project as a live Google website — card required by Google)

A root `Dockerfile` (for `gcloud run deploy --source .`) and `.gcloudignore` (keeps `.env`, `node_modules/`, and `backend/data/` out of Google's build upload) are provided at the project root. **Note:** Google Cloud requires a billing account with a debit/credit card even for free-tier usage. Cloud Run needs a real PostgreSQL `DATABASE_URL` (not PGlite), `TRUST_PROXY=true`, `COOKIE_SECURE=true`, and strong `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`. Step-by-step browser/Cloud Shell instructions (no local Docker needed): [`docs/DEPLOYMENT.md` §10](./docs/DEPLOYMENT.md#10-deployment-option-c---google-cloud-run-live-website-on-google).

---

## 3. npm Scripts

Root `package.json` delegates to `backend/` (`npm --prefix backend ...`), which runs scripts with `backend/` as working directory:

| From root | From `backend/` | Action |
|---|---|---|
| `npm run setup` | `npm install` | Install backend dependencies (frontend has none to bundle) |
| `npm start` | `npm start` | Run `node src/server.js` (serves API + frontend on `PORT`, default `4000`) |
| `npm run dev` | `npm run dev` | Run `nodemon src/server.js` with auto-restart |
| `npm run db:migrate` | `npm run db:migrate` | Run `database/migrate.js` (`schema.sql` + `migrations/002_offline_idempotency.sql`, then close DB) |
| `npm run db:seed` | `npm run db:seed` | Run `database/seed.js` directly (**ignores `SEED_DEMO`**; skips if `admin@treeproof.local` already exists) |
| `npm test` | `npm test` | Run `vitest run` (45 tests, isolated in-memory PGlite; never touches `backend/data/pglite` or real Cloudinary) |

---

## 4. Key Features

- **16 HTML pages (exact PRD count):** `index`, `login`, `register`, `dashboard`, `projects`, `create-project` (create + `?id=` edit), `trees`, `add-tree` (create + `?edit=` edit), `tree-details` (6 tabs + timeline), `inspections`, `tasks`, `map`, `analytics`, `reports`, `profile`, `settings`. Plus PWA extras `offline.html`, `manifest.json`, `service-worker.js`, and icons in `frontend/assets/icons/`.
- **RBAC (5 global roles + public visitors):** `INDIVIDUAL`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, `ADMIN`, and unauthenticated public access to `PUBLIC` project trees and `APPROVED` inspection details (with personal names masked by default). Two-level authorization: global role **and** project-level membership (`project_members.role` `MEMBER`/`ORGANIZER`/`ADMIN`/`CARETAKER`/`INSPECTOR` or `projects.organizer_id`).
- **Unique Tree IDs:** `TP-YYYY-NNNNNN` generated inside a DB transaction from PostgreSQL sequence `tree_code_seq` (`UNIQUE` constraint; concurrent registration tested).
- **Survival accounting (honest cohort math):**
  - `survival_rate` = (`ALIVE` + `NEEDS_ATTENTION` original trees where `replacement_of IS NULL`) ÷ total original trees × 100 (2 decimals, `0` when no originals).
  - `unknown_unconfirmed` = original `NEEDS_INSPECTION` + `UNDER_REVIEW`.
  - Replacements (`replacement_of IS NOT NULL`) are counted separately (`replacement_trees`, `living_replacement`) and **never** inflate original survival.
  - PRD acceptance scenario verified by automated test: 500 originals, 420 living, 50 dead, 30 unconfirmed, 40 replacements → **84% survival, 40 replacements, 30 unconfirmed**.
- **Inspection workflow:** create (draft in IndexedDB / online submit / offline queue) → auto-`APPROVED` for global `ADMIN`/`INSPECTOR` and project `ORGANIZER`/`ADMIN` role, else `SUBMITTED` with tree `UNDER_REVIEW` and organizer notification → review `APPROVED`/`REJECTED`/`FLAGGED` (updates tree to latest `APPROVED` condition, notifies inspector, logs `INSPECTION_REVIEW`). Growth (`height_cm`, `trunk_girth_cm`) and `tree_photos` tracked over time.
- **Maintenance tasks:** `WATERING`, `WEEDING`, `SOIL_MAINTENANCE`, `MULCHING`, `TREE_PROTECTION`, `TREE_INSPECTION`, `OTHER` across `PENDING`, `IN_PROGRESS`, `COMPLETED`, `OVERDUE`, `CANCELLED`, with assignee vs. manager permissions and idempotent create/complete.
- **In-app notifications + hourly job:** 7 runtime types (`TASK_ASSIGNED`, `MAINTENANCE_DUE`, `TASK_OVERDUE`, `INSPECTION_REMINDER`, `INSPECTION_SUBMITTED`, `INSPECTION_REVIEWED`, `PROJECT_INVITATION`) + bell badge, dropdown, per-item read & mark-all-read. Hourly overdue/due-soon/inspection-reminder job with per-day (or 7-day) deduplication. **Optional free Gmail SMTP** delivers 6-digit verification codes on registration, login and email change plus password-reset tokens; **no SMS delivery is configured**.
- **PWA & offline (IndexedDB):** Cache Storage `treeproof-static-v4` caches **only** same-origin static app-shell files — never `/api/` responses or auth data. IndexedDB `treeproof-offline` stores viewed-record snapshots, inspection drafts, and queued `INSPECTION`/`TASK_CREATE`/`TASK_UPDATE` mutations with per-user `idempotency_key` deduplication and conflict reporting. Reconnect auto-syncs; manual `#btn-sync` and Settings → Offline Data controls. Logout confirms before discarding non-empty queue and clears local offline data.
- **Analytics & reports:** survival, species, monthly planting, inspection activity, growth trends, project comparison, maintenance completion. **7 report types** exported as **JSON, CSV (UTF-8 BOM), PDF (PDFKit), or printable HTML** (CSP-safe external print helper).
- **Privacy & security:** organizer full name masked as `"Organizer"` on public views unless `preferences.privacy_public_name` is enabled; caretaker names masked as `"Assigned Caretaker"` and task lists hidden (`tasks: []`) for non-privileged tree viewers; inspector names masked as `"Inspector"` for non-insiders. Dark/light/system theme, mobile `data-label` card tables with no horizontal overflow.

---

## 5. Technology Stack & Selected Versions (PRD Part 12)

Backend `package.json` declared ranges and exact versions installed in `backend/node_modules` during build/verification:

| Package | Declared (`package.json`) | Installed / lockfile | Role |
|---|---|---|---|
| `express` | `^4.21.2` | `4.22.3` | HTTP server & static hosting |
| `pg` | `^8.13.1` | `8.23.1` | PostgreSQL server pool (`Pool`) |
| `bcrypt` | `^5.1.1` | `5.1.1` | Password hashing (cost factor 12) |
| `jsonwebtoken` | `^9.0.2` | `9.0.3` | Access & refresh JWT signing/verification |
| `multer` | `^2.0.2` | `2.0.2` | Multipart memory upload (`5MB` cap) |
| `cloudinary` | `^2.5.1` | `2.12.1` | Cloud image storage (`upload_stream`, `destroy`) |
| `helmet` | `^8.0.0` | `8.3.1` | Security headers & CSP |
| `cors` | `^2.8.5` | `2.8.6` | Origin allowlist CORS with credentials |
| `express-rate-limit` | `^7.5.0` | `7.5.1` | General & stricter auth rate limits |
| `zod` | `^3.24.1` | `3.25.76` | Request body validation |
| `dotenv` | `^16.4.7` | `16.6.1` | `.env` loading |
| `cookie-parser` | `^1.4.7` | `1.4.7` | Cookie parsing (`tp_access`, `tp_refresh`, `tp_csrf`) |
| `pdfkit` | `^0.15.2` | `0.15.2` | Server-side PDF report generation |
| `nodemon` (dev) | `^3.1.9` | `3.1.15` | Dev auto-reload |
| `vitest` (dev) | `^2.1.8` | `2.1.9` | Test runner |
| `supertest` (dev) | `^7.0.0` | `7.3.2` | HTTP integration testing |
| `@electric-sql/pglite` (dev) | `^0.2.17` | `0.2.17` | Embedded PostgreSQL (WASM) for dev & tests |

Frontend libraries via CDN (allowlisted in Helmet CSP): **Leaflet `1.9.4`** (`https://unpkg.com/leaflet@1.9.4/dist/leaflet.js` on `map.html`) and **Chart.js `4.4.3`** (`https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js` on `dashboard.html`, `analytics.html`, and `tree-details.html` for its growth chart).

---

## 6. Environment Variables Reference

Backend loads `backend/.env` via `dotenv` when run from `backend/` (or via root npm scripts, which set script cwd to `backend/`). Both `.env.example` (root, also used by Docker Compose) and `backend/.env.example` contain **placeholders only**.

| Variable | Default | Purpose / Notes |
|---|---|---|
| `NODE_ENV` | `development` (Docker sets `production`) | `production` enables stricter auth rate limit default (`50`), hides reset `devToken` |
| `PORT` | `4000` | Express listen port |
| `APP_PORT` | `4000` | Host published port used by `docker-compose.yml` (`${APP_PORT:-4000}:4000`) |
| `DB_PUBLISH_PORT` | `5432` | Host published port for Compose `db` service |
| `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` | `treeproof` / `treeproof` / `treeproof` (Compose fallback) | Compose `db` container credentials & interpolated into `DATABASE_URL`. Keep `POSTGRES_PASSWORD` URL-safe |
| `DB_DRIVER` | unset (falls back to `pg` unless `pglite` or `pglite:` URL) | `pglite` → embedded PGlite; otherwise `pg` `Pool`. Compose forces `postgres` |
| `PGLITE_DATA_DIR` | `./data/pglite` (resolved against `backend/`) | PGlite storage directory; `memory` for in-memory DB |
| `DATABASE_URL` | none | Connection string for `pg` Pool (ignored by Compose `app`, which builds its own) |
| `DATABASE_SSL` | `false` | `true` → `ssl: { rejectUnauthorized: false }` (encrypts, does not verify CA chain) |
| `RUN_MIGRATIONS` | `true` | Run idempotent schema + migration files at server startup |
| `SEED_DEMO` | PGlite: seeds on empty DB unless `"false"`; otherwise only `"true"` | Startup demo seed on empty `users` table only. **CLI `db:seed` ignores it.** |
| `INSPECTION_REMINDER_DAYS` | `30` | Days without an `APPROVED` inspection before reminder eligible (trees planted ≥7 days ago; 7-day notification dedup) |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | none (required) | Secrets for signing JWTs; code throws if missing. Use `openssl rand -hex 48` |
| `JWT_ACCESS_TTL` | `15m` | JWT `exp` claim TTL. **Note:** `tp_access` cookie `Max-Age` is fixed at 15 min (`accessMaxAgeMs`) |
| `JWT_REFRESH_TTL_DAYS` | `7` | Refresh token TTL in days (JWT `exp` and `tp_refresh` cookie `maxAge`) |
| `COOKIE_SECURE` | `false` unless `"true"` | `true` sets `Secure` on cookies — required for HTTPS / `COOKIE_SAMESITE=none`, breaks plain HTTP login |
| `COOKIE_SAMESITE` | `lax` | `lax` (same-origin) or `none` (cross-site frontend, requires `COOKIE_SECURE=true`) |
| `CLIENT_ORIGIN` | `http://localhost:3000` if unset (templates set `http://localhost:4000`) | Comma-separated CORS origin allowlist |
| `CSP_CONNECT_SRC` | empty | Extra origins appended to Helmet `connectSrc` (for cross-origin API calls) |
| `TRUST_PROXY` | `false` | `true` sets Express `trust proxy` to `1` (for reverse proxies / PaaS) |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | empty | If unset/blank, image uploads return honest `503` naming these variables |
| `CLOUDINARY_FOLDER` | `treeproof` | Base Cloudinary folder (`/profiles` and `/projects` subfolders used for those purposes) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | empty | Optional Gmail SMTP (`smtp.gmail.com`, `465`, Gmail address, 16-char App Password). When all three of host/user/pass are set, registration and `PUT /users/me/email` require a 6-digit emailed code and `POST /auth/forgot-password` emails its token instead of returning a dev token |
| `EMAIL_VERIFICATION_REQUIRED` | `true` when SMTP configured, else `false` | Force-enable (`true`) or disable (`false`) emailed 6-digit verification codes for registration and email changes |
| `LOGIN_OTP_REQUIRED` | follows `EMAIL_VERIFICATION_REQUIRED` | Force-enable (`true`) or disable (`false`) 6-digit login OTP (`POST /auth/login` returns `requires_otp: true` + a 10-min challenge token; `POST /auth/verify-login` exchanges challenge + code for session cookies; `POST /auth/resend-login-code` resends with cooldown). Users must have a real, reachable email address |
| `RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | General `/api/` and auth limiter window |
| `RATE_LIMIT_MAX` | `300` | Max requests per IP per window on `/api/` |
| `AUTH_RATE_LIMIT_MAX` | `50` in prod / `1000` non-prod (unset/empty var uses those defaults; **Compose sets default `50`** via `${AUTH_RATE_LIMIT_MAX:-50}`) | Max requests per window on `/auth/{login,register,forgot-password,reset-password}` |

---

## 7. Project Structure & Documented Structure Adjustments (PRD Part 13)

PRD Part 13 explicitly permits adjusting the structure with documentation. Adjustments made (all cross-referenced by pointer README files in the repo):

1. **Route handlers act as controllers (`src/routes/`):** Express router files combine route definitions and controller logic (calling shared services/helpers), so `backend/src/controllers/` contains a `README.md` explaining this convention instead of duplicate pass-through files.
2. **No ORM models (`src/models/`):** all SQL is parameterized through `src/config/db.js` (`query`, `execSql`, `withTransaction`) inside `src/routes/` and `src/services/`. `backend/src/models/README.md` documents this design (and keeps SQL injection protection explicit).
3. **Seed script location:** seed implementation lives at `backend/database/seed.js` (invoked by `npm run db:seed` and imported by startup seeding), with `backend/database/seeds/README.md` pointing to it. Migrations live in `backend/database/migrations/` (`002_offline_idempotency.sql` plus `README.md`) alongside `schema.sql` and `migrate.js`.
4. **No-build native ES module frontend:** HTML pages load `<script type="module" src="assets/js/<page>.js">` directly (no bundler/transpiler needed), sharing `api.js`, `ui.js`, `forms.js`, and `offline.js`. Leaflet and Chart.js are loaded via CDN `<script>` tags allowlisted by Helmet CSP.
5. **Extra deployment/limitations docs:** in addition to the 6 docs in Part 13's `docs/` list, `docs/DEPLOYMENT.md` (Part 15 deliverable 15) and `docs/KNOWN_LIMITATIONS.md` (Part 15 deliverable 16) are provided as dedicated files and linked everywhere. Root `COMPLETION_REPORT.md` provides Part 15 deliverable 17 / Part 16.

### Directory tree

```text
TreeProof/
├── README.md                     # This file
├── COMPLETION_REPORT.md          # Part 16 report (13 required sections)
├── package.json                  # Root script delegators + node>=18 engines
├── .env.example                  # Root/Compose env template (placeholders only)
├── .gitignore                    # Ignores node_modules, .env, backend/data, logs, etc.
├── .dockerignore                 # Keeps .env, node_modules, docs, data out of image context
├── Dockerfile                    # Root build for Google Cloud Run (`gcloud run deploy --source .`)
├── .gcloudignore                 # Keeps .env, node_modules, backend/data out of Cloud Build uploads
├── render.yaml                   # Render FREE Blueprint (Docker + Neon Postgres, no card required)
├── docker-compose.yml            # postgres:16-alpine + app (DB_DRIVER=postgres)
├── docs/
│   ├── PRD.md                    # Verbatim copy of the master PRD
│   ├── ABSTRACT.md               # Project abstract (preserved untouched)
│   ├── ARCHITECTURE.md           # Architecture, shell, PWA/offline, survival math, jobs
│   ├── DATABASE.md               # 11 tables, 7 enums, 20 indexes, ER diagram, backups, survival
│   ├── API.md                    # Full REST endpoint reference, auth/CSRF, codes, examples
│   ├── INSTALLATION.md           # PGlite, PostgreSQL server, Docker, tests, troubleshooting
│   ├── USER_GUIDE.md             # All 16 pages, role matrix, offline, notifications, settings
│   ├── DEPLOYMENT.md             # Compose, PaaS (Render/Railway), Nginx/Caddy, env matrix, backups
│   └── KNOWN_LIMITATIONS.md      # Honest external-untested items, limits, behavioral nuances
├── frontend/                     # Exactly 16 app HTML pages + offline.html
│   ├── index.html, login.html, register.html, dashboard.html,
│   │   projects.html, create-project.html, trees.html, add-tree.html,
│   │   tree-details.html, inspections.html, tasks.html, map.html,
│   │   analytics.html, reports.html, profile.html, settings.html
│   ├── offline.html              # PWA offline fallback page
│   ├── manifest.json             # PWA manifest (standalone, theme #176B3A)
│   ├── service-worker.js         # treeproof-static-v4 (static shell only; never /api/)
│   └── assets/
│       ├── css/styles.css        # Palette #176B3A etc., dark sidebar, dark theme, responsive tables
│       ├── icons/                # icon-192.png, icon-512.png, icon.svg
│       ├── images/               # Reserved folder for local static imagery (currently empty)
│       └── js/                   # 19 ES modules: api.js, ui.js, forms.js, offline.js, auth.js,
│                                 # public.js, dashboard.js, projects.js, create-project.js,
│                                 # trees.js, add-tree.js, tree-details.js, inspections.js,
│                                 # tasks.js, map-page.js, analytics.js, reports.js, profile.js, settings.js
└── backend/
    ├── README.md                 # Backend-specific architecture & operations guide
    ├── Dockerfile                # Multi-stage node:20-bookworm-slim (root build context)
    ├── .env.example              # Backend env template (placeholders only)
    ├── package.json              # type: module; scripts start/dev/test/db:migrate/db:seed
    ├── database/
    │   ├── schema.sql             # Enums, 11 tables, indexes, tree_code_seq
    │   ├── migrate.js             # CLI migration runner
    │   ├── seed.js                # Demo/sample seed implementation (5 accounts, 3 projects, 63 trees)
    │   ├── migrations/            # 002_offline_idempotency.sql + README.md
    │   └── seeds/                 # README.md pointer to ../seed.js
    ├── src/
    │   ├── app.js                 # Express app: helmet, CORS, body/cookie parsers, CSRF, rate limits, routes, static
    │   ├── server.js              # Startup DB init/migrations, seed policy, hourly job start, listen
    │   ├── config/                # db.js (pg / PGlite, query, execSql, withTransaction), cloudinary.js
    │   ├── controllers/README.md  # Documents route-as-controller convention
    │   ├── models/README.md       # Documents no-ORM parameterized SQL convention
    │   ├── middleware/            # auth.js, access.js, csrf.js, errors.js
    │   ├── routes/                # auth, users, projects, sites, trees, inspections, tasks,
    │   │                          # uploads, analytics, reports, notifications
    │   ├── services/              # analytics.js (survival math), trees.js (codes/activity), notifications.js (safeNotify), pdf.js
    │   ├── jobs/overdue.js        # Startup + hourly overdue, due-soon, inspection-reminder job
    │   ├── validators/schemas.js  # Zod schemas (register, login, project, site, tree, inspection, task)
    │   └── utils/                 # auth.js (bcrypt/JWT/cookies), misc.js, response.js (ok/fail envelope)
    └── tests/                     # 3 Vitest + Supertest suites (45 tests total)
        ├── api.test.js            # 18 tests
        ├── features.test.js       # 9 tests
        └── sync-notifications.test.js # 18 tests
```

---

## 8. Running Tests & Smoke Checks

### Automated backend suite (Vitest + Supertest, in-memory PGlite)

```bash
npm test          # from repo root, or cd backend && npm test
```

`backend/vitest.config.js` forces `DB_DRIVER=pglite`, `PGLITE_DATA_DIR=memory`, `NODE_ENV=test`, test-only JWT secrets, and high general rate limits. No external PostgreSQL, Docker, network access, or Cloudinary credentials are used.

Verified result in this environment: **Test Files 3 passed (3), Tests 45 passed (45)** (`api.test.js` 18, `features.test.js` 9, `sync-notifications.test.js` 18). Runtime ~35–66 seconds depending on CPU (WASM Postgres initialization and bcrypt cost-12 hashing dominate). Includes concurrent Tree ID uniqueness, the PRD 500-tree survival scenario (84% / 40 / 30), per-user idempotency isolation, offline sync replay safety, RBAC & private-project isolation, privacy masking, notifications & overdue job, refresh rotation & password-change revocation, admin user management, and PDF/CSV/HTML report magic-byte/CSP checks.

### Live HTTP smoke suite (against a running server)

With the server running on `http://localhost:4000` (fresh PGlite DB recommended), a 57-check Node fetch smoke script exercising static pages, PWA assets, CSRF/cookie login, CRUD, RBAC, survival math, public privacy boundaries, reports, notifications, and CORS passes **57/57**. Upload without Cloudinary returns honest `503` (verified separately).

---

## 9. Security Overview (PRD Part 8)

1. **Password hashing:** bcrypt cost 12; hashes never selected into public API user payloads.
2. **Authentication middleware:** `requireAuth` verifies `tp_access` JWT and re-queries `users` each request (disabled `is_active=false` accounts blocked immediately; login for disabled account → `403`). Sliding renewal via `api.js` on `401` using `/auth/refresh`.
3. **RBAC & project membership:** global roles + `getProjectRole`/`canAccessProject`/`canManageTask` enforce project-level `ORGANIZER`/`ADMIN`/`MEMBER` rights and tree-caretaker rights on server routes.
4. **Validation:** Zod schemas on auth, project, site, tree, inspection, task bodies; upload magic-byte checks (JPEG/PNG/WebP only, 5 MB limit); allowlist column/sort field mapping in dynamic SQL builders.
5. **SQL injection prevention:** parameterized `$1, $2…` queries via `pg`/PGlite everywhere user input reaches SQL (dynamic `SET`/`WHERE` strings interpolate only hardcoded column names and placeholder indices).
6. **XSS prevention:** frontend HTML built through `esc()` helper for user-provided strings; PDFKit/HTML report generator escapes values and uses external `print-helper.js` instead of inline scripts.
7. **CSRF protection:** `tp_csrf` double-submit cookie + required `x-csrf-token` header on every non-`GET` `/api/v1/*` request (`403` on mismatch), enforced globally after `/auth/csrf` and `/health`.
8. **Secure HTTP headers (Helmet):** CSP with `scriptSrc` limited to `'self'`, `unpkg.com`, `cdn.jsdelivr.net` (no script `'unsafe-inline'`), `objectSrc 'none'`, `frameAncestors 'self'`, OSM/Cloudinary `imgSrc` rules, CORP `cross-origin`.
9. **Rate limiting:** global `/api/` limiter and separate stricter auth limiter on login/register/forgot/reset.
10. **Restricted CORS:** credentialed CORS reflects only origins listed in `CLIENT_ORIGIN`; untrusted origins receive no `Access-Control-Allow-Origin` header.
11. **HttpOnly cookies & token hygiene:** `tp_access` (HttpOnly, 15m) and `tp_refresh` (HttpOnly, 7d, SHA-256 hashed in `refresh_tokens`, rotated on refresh); JWTs never stored in `localStorage` or exposed to JS. Logout revokes refresh row and clears cookies.
12. **Environment & error safety:** `.env` git-ignored and docker-ignored; only `.env.example` placeholders committed; generic `"Internal server error"` on `500` (PG error codes mapped to clean `400`/`409` messages without leaking SQL or credentials).
13. **Audit logs & backup guidance:** `activity_logs` records registrations, status changes, replacements, inspections, reviews, and admin updates; password changes/reset revoke refresh tokens. Backup/restore procedures documented in [`docs/DATABASE.md` §6](./docs/DATABASE.md).

---

## 10. Documentation Index

| Document | What it covers |
|---|---|
| [`docs/PRD.md`](./docs/PRD.md) | Complete original product requirements (Parts 1–16) |
| [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | System design, middleware chain, frontend shell, offline sync algorithm, jobs |
| [`docs/DATABASE.md`](./docs/DATABASE.md) | Schema reference (11 tables, 7 enums, 20 indexes, sequence), ER diagram, migrations/seed, `pg_dump`/PGlite backup & restore |
| [`docs/API.md`](./docs/API.md) | Complete `/api/v1` REST reference with permissions, payloads, status codes, response shapes |
| [`docs/INSTALLATION.md`](./docs/INSTALLATION.md) | Step-by-step local PGlite, external Postgres, Docker setup, tests, reset, troubleshooting |
| [`docs/USER_GUIDE.md`](./docs/USER_GUIDE.md) | Role capability matrix, page-by-page walkthrough, offline/conflict guide, notification & settings behavior |
| [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) | Production checklist, Docker Compose, Render/Railway PaaS, **free no-card hosting (Render+Neon)**, Google Cloud Run, managed Postgres TLS, Nginx/Caddy TLS proxy, cookie matrix |
| [`docs/KNOWN_LIMITATIONS.md`](./docs/KNOWN_LIMITATIONS.md) | Untested external integrations, PGlite/scaling limits, session quirks, offline conflicts, API nuances |
| [`backend/README.md`](./backend/README.md) | Backend internals, module responsibilities, response/error conventions, scripts |
| [`COMPLETION_REPORT.md`](./COMPLETION_REPORT.md) | Part 16 report with completed/pending modules, test evidence, security, deployment readiness |
