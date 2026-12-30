# TreeProof Installation Guide

This guide covers three ways to run TreeProof locally or on a server:

1. **Zero-setup local run (PGlite)** — no PostgreSQL installation required (fastest for development, demos, and tests).
2. **Local or remote PostgreSQL server** — uses `pg` `Pool` (`DB_DRIVER=postgres`), suitable for production.
3. **Docker Compose** — runs PostgreSQL 16 and the TreeProof app in containers.

Also see [`DEPLOYMENT.md`](./DEPLOYMENT.md) for production hardening and reverse-proxy setup, and [`KNOWN_LIMITATIONS.md`](./KNOWN_LIMITATIONS.md) for what was and was not executed in the build environment.

---

## 1. Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Node.js | `>=18.0.0` (`package.json` `engines`) | Node 20 LTS (matches Docker image `node:20-bookworm-slim`) or Node 22 LTS recommended. Development and tests in this workspace ran on Node `v26.15.0`. |
| npm | Bundled with Node.js | Lockfile `backend/package-lock.json` is committed-ready for `npm ci` |
| PostgreSQL server | 13+ (Docker Compose uses `postgres:16-alpine`) | **Only** needed for Option B/C. Uses built-in `gen_random_uuid()` — no `pgcrypto` extension required |
| Docker + Docker Compose v2 | Any current Docker Desktop / Engine | **Only** needed for Option C |
| Cloudinary account | Optional | Required only to actually store uploaded images. Without it the app runs normally and image uploads fail honestly with `503` |
| C/C++ build tools on Windows (rare) | Visual Studio Build Tools (optional) | `bcrypt` uses prebuilt binaries for common Node ABIs; if a prebuild is unavailable for your Node version, `npm install` compiles `bcrypt` and needs Python + C++ build tools. Using an LTS Node (20/22) avoids this |

There is **no frontend build step**. Express serves the static HTML/CSS/ES-module files in `frontend/` directly.

---

## 2. Repository Layout Notes Before Installing

- All backend Node commands run from **`backend/`** (or from root using the delegating root `package.json` scripts, which invoke `npm --prefix backend ...`).
- Backend scripts load **`backend/.env`** via `dotenv` (working directory must be `backend/`, or `dotenv` resolves `.env` from `process.cwd()` — so **always `cd backend` before running `npm start`/`npm run dev`/`npm run db:*` directly**, or use root scripts from the root only after confirming cwd behavior).

  > **Working-directory caution with `npm --prefix backend`:** `npm --prefix backend run ...` changes the package prefix, and npm runs package scripts with cwd set to `backend/` — so root `npm start` works from root. However, running `node backend/src/server.js` directly from the repository root makes `dotenv` look for `.env` in the **root** instead of `backend/`. Prefer `cd backend && npm start`, or root `npm start`.

- Express serves the frontend from `path.resolve(__dirname, "../../frontend")` (`backend/src/app.js`), which is `<repo>/frontend` locally and `/app/frontend` inside Docker. Opening `frontend/index.html` via `file://` or `npx serve frontend` is **not recommended** because `/api/v1` and service-worker registration expect the Express origin on port `4000`.

---

## 3. Option A — Zero-Setup Local Run (PGlite, Recommended for Development)

PGlite is an embedded PostgreSQL build (WASM) stored in `backend/data/pglite`. No database server to install or start.

### Windows PowerShell

```powershell
# From the repository root
cd backend
npm install
Copy-Item .env.example .env
```

### macOS / Linux

```bash
cd backend
npm install
cp .env.example .env
```

Check `backend/.env` — the template already has:

```ini
DB_DRIVER=pglite
PGLITE_DATA_DIR=./data/pglite
SEED_DEMO=true
CLIENT_ORIGIN=http://localhost:4000
PORT=4000
COOKIE_SECURE=false
COOKIE_SAMESITE=lax
```

Notes:

- Even though `backend/.env.example` contains a placeholder `DATABASE_URL=postgresql://...`, `src/config/db.js` chooses PGlite whenever `DB_DRIVER=pglite` (or `DATABASE_URL` starts with `pglite:`). `DB_DRIVER=pglite` takes precedence.
- `PGLITE_DATA_DIR` relative paths resolve against `backend/` regardless of shell cwd (default `backend/data/pglite`). Setting `PGLITE_DATA_DIR=memory` gives a fresh in-memory database on each process start.
- `backend/data/` is git-ignored (`.gitignore` includes `backend/data/` and `data/`).

### Start the server

```powershell
# still inside backend/
npm start          # node src/server.js (production-style run)
# or with auto-reload on file changes:
npm run dev        # nodemon src/server.js
```

On startup you should see:

```text
[db] schema migration applied (idempotent)
[db] connected (PGlite embedded PostgreSQL)
[seed] Empty database - loading clearly labelled sample demo data...   (if users table was empty)
TreeProof backend listening on http://localhost:4000
Open http://localhost:4000 in your browser (frontend is served automatically).
```

### Open the app

- Frontend home: **http://localhost:4000** (or `http://localhost:4000/index.html`)
- Login page: `http://localhost:4000/login.html`
- Health check: `http://localhost:4000/api/v1/health` → `{ "success": true, "message": "ok", "data": { "status": "up" } }` (liveness check only — does not query the DB)

Because `DB_DRIVER=pglite` and `SEED_DEMO=true` (default for PGlite), an empty database is seeded automatically with clearly labelled **Sample** projects, trees, and the 5 demo accounts below.

### Sample accounts (all sample data; password `Password123!` for every account)

| Email | Global Role | Sample Purpose |
|---|---|---|
| `admin@treeproof.local` | `ADMIN` | Full platform access, user role/active management via API |
| `organizer@treeproof.local` | `ORGANIZER` | Owns Sample Urban Greening Drive & Sample Campus Biodiversity Park |
| `organizer2@treeproof.local` | `ORGANIZER` | Organizer of Sample Coastal Shelterbelt Pilot (PRIVATE) |
| `caretaker@treeproof.local` | `CARETAKER` | Assigned tree caretaker with sample watering/mulching tasks |
| `inspector@treeproof.local` | `INSPECTOR` | Global inspector (auto-approved inspections, can review) |

> Change these passwords and set `SEED_DEMO=false` for any non-local environment. Registration cannot self-assign `ADMIN`.

---

## 4. Option B — Local or Remote PostgreSQL Server (`pg` Driver)

Use this for production and whenever you want a standard PostgreSQL daemon.

### 4.1 Create the database and user

Connect as a Postgres superuser (`psql -U postgres`) and run:

```sql
CREATE USER treeproof WITH PASSWORD 'choose-a-strong-password';
CREATE DATABASE treeproof OWNER treeproof ENCODING 'UTF8';
```

PostgreSQL **13 or newer** is required (`gen_random_uuid()` built-in, `JSONB`, `ENUM` types). No extensions are needed.

### 4.2 Configure `backend/.env`

Edit `backend/.env`:

```ini
NODE_ENV=development
PORT=4000
DB_DRIVER=postgres
DATABASE_URL=postgresql://treeproof:choose-a-strong-password@localhost:5432/treeproof
DATABASE_SSL=false
RUN_MIGRATIONS=true
SEED_DEMO=true
CLIENT_ORIGIN=http://localhost:4000
JWT_ACCESS_SECRET=<random-64-plus-hex-chars>
JWT_REFRESH_SECRET=<different-random-64-plus-hex-chars>
COOKIE_SECURE=false
COOKIE_SAMESITE=lax
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

Important details:

- **Passwords with special characters:** URL-encode special characters in `DATABASE_URL` userinfo (`@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23`, `%` → `%25`) or choose an alphanumeric password.
- **`DATABASE_SSL`:** set `DATABASE_SSL=true` for managed Postgres requiring SSL; code sets `ssl: { rejectUnauthorized: false }` (see Known Limitations — certificate chain verification is disabled in that mode).
- **`SEED_DEMO`:** startup seeding only runs when `SEED_DEMO=true` (or PGlite default). `docker-compose.yml` defaults `SEED_DEMO` to `true` — set `SEED_DEMO=false` explicitly for production. Even when `SEED_DEMO=true`, startup only seeds if `users` has `0` rows.

### 4.3 Migrate, seed (optional), and start

Run from `backend/`:

```bash
# Optional: explicit CLI migration (also runs automatically on startup unless RUN_MIGRATIONS=false)
npm run db:migrate

# Optional: load sample data (CLI ignores SEED_DEMO; skips if admin@treeproof.local already exists)
npm run db:seed

npm start
```

Open `http://localhost:4000` and verify `http://localhost:4000/api/v1/health`.

### Startup seed vs CLI seed — exact difference

| Trigger | Condition to run | Guard against duplicates |
|---|---|---|
| Server startup (`src/server.js`) | `SEED_DEMO=true` OR (`DB_DRIVER=pglite` and `SEED_DEMO != "false"`) | Runs `seedDatabase()` only when `SELECT COUNT(*) FROM users` equals `0` |
| CLI `npm run db:seed` (`database/seed.js`) | Always when you invoke it (**ignores `SEED_DEMO`**) | `seedDatabase()` checks whether `admin@treeproof.local` exists and returns `already=true` without inserting if present |

---

## 5. Option C — Docker Compose (PostgreSQL 16 + App)

Files used: root `docker-compose.yml`, `backend/Dockerfile`, root `.dockerignore`.

### 5.1 Configure environment

From the **repository root** (not `backend/`):

```powershell
Copy-Item .env.example .env
```

Edit root `.env` and set at minimum (for any shared or production deployment):

```ini
POSTGRES_DB=treeproof
POSTGRES_USER=treeproof
POSTGRES_PASSWORD=UseOnlyUrlSafeStrongChars123456
JWT_ACCESS_SECRET=<openssl-rand-hex-48-output>
JWT_REFRESH_SECRET=<different-openssl-rand-hex-48-output>
SEED_DEMO=false
NODE_ENV=production
APP_PORT=4000
DB_PUBLISH_PORT=5432
```

Why `POSTGRES_PASSWORD` should be URL-safe (letters, digits, `-`, `_`): `docker-compose.yml` interpolates it unencoded into `DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}`. A password containing `@`, `/`, or `:` will corrupt the URL.

### 5.2 Build and start

```bash
# From repository root (where docker-compose.yml lives)
docker compose up --build -d
docker compose ps
docker compose logs -f app
```

- Compose waits for the `db` container healthcheck (`pg_isready`) before starting `app`.
- Container layout: `/app/backend` and `/app/frontend` are siblings, matching what `app.js` and `server.js` expect.
- `Dockerfile` runs `npm ci --omit=dev` (production dependencies only — PGlite is a devDependency and is omitted in the image; `docker-compose.yml` sets `DB_DRIVER=postgres`).
- Open **http://localhost:4000** (or `http://localhost:${APP_PORT}` if you changed `APP_PORT`).
- Note: `DB_PUBLISH_PORT` publishes PostgreSQL on the host (`5432` by default). For production you can remove the `db.ports` block or set it to `127.0.0.1:5432:5432` so only the `app` container talks to Postgres over the internal Compose network.

To stop:

```bash
docker compose down          # keeps the pgdata volume
docker compose down -v       # WARNING: also deletes pgdata (destroys database data)
```

### Verification status in this environment

Docker and a system PostgreSQL server are **not installed in the build environment**. `docker-compose.yml` and `backend/Dockerfile` were authored and statically reviewed, but `docker compose build` / `up` and live `pg` server connections were **not executed here**. PGlite is the engine exercised by all 45 automated tests and the local HTTP smoke suite.

---

## 6. Running the Automated Tests

Tests use **Vitest 2 + Supertest 7** with **in-memory PGlite** — you do not need PostgreSQL or Docker running, and tests never touch `backend/data/pglite` or `backend/.env` DB settings.

`backend/vitest.config.js` forces for the test process:

- `DB_DRIVER=pglite`, `PGLITE_DATA_DIR=memory`
- `NODE_ENV=test`, test-only `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`
- `RATE_LIMIT_MAX=100000` (high so 45 tests don't trip general rate limits), `fileParallelism: false`, `pool: "forks"`, 120s test/hook timeouts (WASM Postgres init per fork is CPU-heavy on first load).

Run from `backend/`:

```bash
npm test              # vitest run (single run, exits)
# or watch mode during development:
npx vitest
```

Or from the repository root:

```bash
npm test              # delegates to npm --prefix backend run test
```

Expected result: **45 tests passed** across 3 files (`tests/api.test.js` 18, `tests/features.test.js` 9, `tests/sync-notifications.test.js` 18). Approximate runtime is ~30–45 seconds depending on CPU.

> Leave `AUTH_RATE_LIMIT_MAX` empty (or ≥1000) in `backend/.env` when running tests, because `vitest.config.js` does not override `AUTH_RATE_LIMIT_MAX` and `dotenv` loads `backend/.env`. With it empty, non-production default is `1000` per window, which is ample for the suite.

---

## 7. Optional Configuration

### 7.1 Cloudinary (image uploads)

1. Create a free account at `cloudinary.com` and open the Dashboard to get **Cloud Name**, **API Key**, and **API Secret**.
2. Set in `backend/.env` (or root `.env` for Compose):
   ```ini
   CLOUDINARY_CLOUD_NAME=your-cloud-name
   CLOUDINARY_API_KEY=your-api-key
   CLOUDINARY_API_SECRET=your-api-secret
   CLOUDINARY_FOLDER=treeproof
   ```
3. Restart the backend (`npm start` — env vars are read at process start / request time from `process.env`, not live-reloaded from `.env`).

Without these values, all other features work and `POST /api/v1/uploads/images` returns `503` naming the three missing variables. Local validation (RBAC, 5 MB limit, JPEG/PNG/WebP magic bytes) still runs before the `503` check.

### 7.2 Hosting frontend separately from the API (split-origin)

Same-origin is recommended and needs none of this. If you host `frontend/` on another origin (for example `https://app.example.com`) and the API on `https://api.example.com`:

1. API `.env`: set `CLIENT_ORIGIN=https://app.example.com` (comma-separate multiple origins if needed), `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`.
2. If browser `connect-src` CSP blocks cross-origin API calls when served through Express CSP, add `CSP_CONNECT_SRC=https://api.example.com` to the server's environment (when Express serves the HTML) and set frontend API base:
   - in browser console once: `localStorage.setItem("tp_api_base", "https://api.example.com/api/v1")`, or
   - define `window.TREEPROOF_API_BASE = "https://api.example.com/api/v1"` before loading `api.js`.
3. Serve over **HTTPS on both origins** — browsers reject `SameSite=None` cookies without `Secure`.

---

## 8. Resetting Local Development Data

- **PGlite:** stop the server first (Ctrl+C and wait for exit). Then delete `backend/data/pglite` (PowerShell: `Remove-Item -Recurse -Force backend\data\pglite`) and run `npm start` again. Schema is recreated and, with `SEED_DEMO=true`, fresh sample data is seeded.
- **PostgreSQL:** drop and recreate the `treeproof` database (or `TRUNCATE ... CASCADE` its tables and reset `tree_code_seq` via `ALTER SEQUENCE tree_code_seq RESTART WITH 1`), then run `npm run db:migrate` and optionally `npm run db:seed`.
- **Browser offline data:** on `settings.html` use the offline data controls (clear cached records / drafts), or in DevTools clear IndexedDB `treeproof-offline` and Cache Storage `treeproof-static-*`. Logging out via the UI also clears IndexedDB after confirmation.

---

## 9. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `Error: listen EADDRINUSE: address already in use :::4000` | Another process (or a previous TreeProof server) is listening on 4000. Find it (`netstat -ano \| findstr :4000` on Windows, `lsof -i :4000` on macOS/Linux) and stop it, or set `PORT=4001` and `CLIENT_ORIGIN=http://localhost:4001` |
| Page loads (`index.html` 200) but API calls fail / login fails with 500 | Server started despite DB init failure. Check terminal for `[db] initialization warning:`. For `DB_DRIVER=postgres`, verify Postgres is running, port and `DATABASE_URL` are correct, and `DB_DRIVER` is not still `pglite` (or vice versa). For PGlite on Windows, ensure no second Node process has `backend/data/pglite` open (PGlite is single-process) and no `EPERM` file lock from antivirus/indexer |
| `403 {"success":false,"message":"Invalid CSRF token"}` when calling API manually | Non-GET `/api/v1/*` calls (including `/auth/login`) need the `tp_csrf` cookie **and** matching `x-csrf-token` header. Call `GET /api/v1/auth/csrf` first, then re-read `tp_csrf` after login/refresh (it rotates) |
| `401 "Authentication required"` shortly after login | `tp_access` expired (15 min) and silent `/auth/refresh` failed (refresh cookie expired/revoked or wrong `COOKIE_SAMESITE`/`COOKIE_SECURE` for your URL scheme). On plain HTTP never set `COOKIE_SECURE=true` — browsers drop Secure cookies over HTTP |
| `403 "Forbidden: admin role required"` | Your account is `ORGANIZER`/`CARETAKER`/etc. Only global `ADMIN` can list all users or change another user's role via `PUT /users/:id`. Use `admin@treeproof.local` locally, or promote a user via SQL/API as an existing admin |
| Upload returns `503` | Expected and intentional when Cloudinary env vars are blank. Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` and restart |
| Upload returns `400` even with a `.jpg` file | Magic-byte validation checks real bytes, not extension. Convert/resize to genuine JPEG, PNG, or WebP and keep under 5 MB |
| Map or charts don't render | Leaflet (`unpkg.com`), Chart.js (`cdn.jsdelivr.net`), and OpenStreetMap tiles (`*.tile.openstreetmap.org`) load from external CDNs and require internet access (CSP already allowlists them). Corporate firewalls/ad-blockers blocking those hosts will prevent them from loading |
| Password reset shows a message instead of sending email | Email delivery is **not configured** in TreeProof. In development (`NODE_ENV !== "production"`) the API response includes `devToken` which `login.html` displays/uses for local testing. In production contact an administrator |
