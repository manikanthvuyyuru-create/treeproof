# TreeProof Deployment Guide

TreeProof can be deployed as **one service** that serves both the REST API (`/api/v1`) and the 16-page frontend (`frontend/`), backed by **PostgreSQL 13+**. Same-origin deployment is strongly recommended because it keeps cookies first-party (`SameSite=Lax`) and avoids cross-origin CORS/CSP friction.

> **Verification honesty (read first):** the machine where TreeProof was built and tested did **not** have Docker or a system PostgreSQL server installed. `backend/Dockerfile` and `docker-compose.yml` were authored and statically reviewed, but **`docker compose build`, container startup, and live `pg` connections to a PostgreSQL daemon were not executed** in this environment. All automated tests (45/45) and HTTP smoke checks ran against PGlite (embedded PostgreSQL WASM). Validate container builds and your first production rollout in a staging environment before go-live.

Related docs: [`INSTALLATION.md`](./INSTALLATION.md) · [`DATABASE.md`](./DATABASE.md) (backup/restore §6) · [`KNOWN_LIMITATIONS.md`](./KNOWN_LIMITATIONS.md).

---

## 1. Production Readiness Checklist

Before exposing TreeProof on a public URL:

1. **Database:** run PostgreSQL **13+** (16 recommended) with `DB_DRIVER=postgres` and a strong `DATABASE_URL`. Do **not** use PGlite for production or multi-instance deployments (PGlite serializes all queries on one in-process WASM connection and stores data on local ephemeral disk in most PaaS containers).
2. **Secrets:** generate fresh, independent secrets of at least 32–48 random bytes:
   ```bash
   openssl rand -hex 48   # JWT_ACCESS_SECRET
   openssl rand -hex 48   # JWT_REFRESH_SECRET (different value)
   ```
   Never commit `.env` (`.gitignore` and `.dockerignore` already exclude it). `.env.example` files contain placeholders only.
3. **Disable demo data and secure accounts:**
   - Set `SEED_DEMO=false`. (Startup seeding also only runs on an empty `users` table, and `docker-compose.yml` defaults `SEED_DEMO` to `true` — override it explicitly.)
   - Never run `npm run db:seed` against production unless you explicitly want sample accounts/data (the CLI ignores `SEED_DEMO` and inserts accounts with known password `Password123!`).
   - If demo accounts already exist in the database, delete them or reset their passwords and change roles via `PUT /api/v1/users/:id` as an admin.
4. **Runtime mode & rate limits:** set `NODE_ENV=production`. This enables the stricter default auth rate limit (`AUTH_RATE_LIMIT_MAX` default `50` per window instead of `1000`) and suppresses `devToken` in `/auth/forgot-password` responses. Note: auth endpoints `/login`, `/register`, `/forgot-password`, `/reset-password` also require a valid CSRF cookie+header pair (`403` otherwise), which browsers satisfy via `login.html` and `api.js`.
5. **Cookies & TLS:**
   - Always serve production traffic over **HTTPS**.
   - Set `COOKIE_SECURE=true` and `COOKIE_SAMESITE=lax` (same-origin) or `COOKIE_SAMESITE=none` (only if frontend and API are on different sites).
   - Set `CLIENT_ORIGIN` to your exact public origin (no trailing slash, e.g. `https://trees.example.org`). Code fallback is `http://localhost:3000` if unset — set it explicitly.
   - Set `TRUST_PROXY=true` when behind a reverse proxy / load balancer (Render, Railway, Nginx, Cloudflare) so Express derives client IPs from `X-Forwarded-For` for rate limiting (`trust proxy = 1` — trust the **last** proxy hop). Only enable `TRUST_PROXY=true` when direct unproxied access to port 4000 is blocked or not exposed publicly.
6. **Migrations:** keep `RUN_MIGRATIONS=true` for first boot so `schema.sql` and `002_offline_idempotency.sql` run idempotently. **There is no migration-history table**; if running multiple app replicas, prefer running `npm run db:migrate` once as a pre-deploy/release step and setting `RUN_MIGRATIONS=false` on replicas to avoid concurrent DDL.
7. **Backups:** configure automated `pg_dump` or provider snapshots and test a restore before storing real data (see [`DATABASE.md` §6](./DATABASE.md#6-database-backup-restore-and-retention-guidance-prd-part-8-item-15)).
8. **Cloudinary:** configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` if image uploads are needed; otherwise uploads intentionally return `503` and nothing is written to local disk.

---

## 2. Health Checks and Startup Behavior (Important for Monitoring)

- `GET /api/v1/health` returns `200` `{ "success": true, "message": "ok", "data": { "status": "up" } }` **without querying the database**.
- In `src/server.js`, if DB migration/connection fails at startup, the error is caught (`[db] initialization warning: ...`), a second warning says the server will still start, and **`app.listen` still runs**. Static pages and `/health` can therefore return `200` while database endpoints fail!

**Operational rule:** do not rely on `/api/v1/health` alone for readiness checks. In deployment checks also verify:
- Logs contain `[db] schema migration applied (idempotent)` and `[db] connected (PostgreSQL)`.
- `GET /api/v1/analytics/survival` returns `200` with a numeric `data.stats.survival_rate`.

---

## 3. Deployment Option A — Docker Compose (Recommended Self-Hosted)

`docker-compose.yml` builds a two-stage `node:20-bookworm-slim` image (`backend/Dockerfile`) that:

- Installs production dependencies with `npm ci --omit=dev` (so dev-only PGlite, Vitest, and nodemon are not in the runtime image; `bcrypt` native module is built/prebuilt in the `deps` stage which includes `python3`, `make`, `g++`).
- Copies `backend/src`, `backend/database`, and `frontend/` into `/app/backend` and `/app/frontend` (preserving sibling layout expected by `app.js`).
- Runs as non-root user **`node`**, exposes port `4000`, and has a container `HEALTHCHECK` against `http://127.0.0.1:4000/api/v1/health` (liveness only — see §2).

### Steps

1. On a host with Docker Engine 24+ and Docker Compose v2, copy the repository (including `docker-compose.yml`, `backend/`, `frontend/`, `.dockerignore`).
2. From the **repository root**, create `.env` from `.env.example`:

   ```bash
   cp .env.example .env   # Windows: Copy-Item .env.example .env
   ```

   Edit `.env`:

   ```ini
   NODE_ENV=production
   APP_PORT=4000
   # Set DB_PUBLISH_PORT to a non-public port or bind only to localhost in compose if host access is needed
   DB_PUBLISH_PORT=5432

   POSTGRES_DB=treeproof
   POSTGRES_USER=treeproof
   # IMPORTANT: URL-safe characters only (letters, digits, -, _) because Compose interpolates this unencoded into DATABASE_URL
   POSTGRES_PASSWORD=<strong-url-safe-password>

   DB_DRIVER=postgres
   RUN_MIGRATIONS=true
   SEED_DEMO=false
   INSPECTION_REMINDER_DAYS=30

   JWT_ACCESS_SECRET=<openssl-rand-hex-48>
   JWT_REFRESH_SECRET=<different-openssl-rand-hex-48>
   JWT_ACCESS_TTL=15m
   JWT_REFRESH_TTL_DAYS=7

   # Behind HTTPS reverse proxy on same domain:
   COOKIE_SECURE=true
   COOKIE_SAMESITE=lax
   CLIENT_ORIGIN=https://trees.example.org
   TRUST_PROXY=true
   CSP_CONNECT_SRC=

   CLOUDINARY_CLOUD_NAME=
   CLOUDINARY_API_KEY=
   CLOUDINARY_API_SECRET=
   CLOUDINARY_FOLDER=treeproof

   RATE_LIMIT_WINDOW_MS=900000
   RATE_LIMIT_MAX=300
   AUTH_RATE_LIMIT_MAX=50
   ```

3. **Compose variable interpolation rules (important):**
   - `docker-compose.yml` sets `DB_DRIVER: postgres` and `DATABASE_URL: postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}` **directly** — values of `DB_DRIVER` or `DATABASE_URL` in root `.env` are **not** forwarded to the `app` service by Compose. Change Postgres credentials via `POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD` in `.env` (and keep `POSTGRES_PASSWORD` URL-safe).
   - Compose uses `${VAR:-default}` fallbacks: if root `.env` is missing or omits a key, Compose silently falls back to `POSTGRES_PASSWORD=treeproof`, `JWT_ACCESS_SECRET=dev-only-access-secret-change-me-32chars`, `JWT_REFRESH_SECRET=dev-only-refresh-secret-change-me-32chars`, `SEED_DEMO=true`, `COOKIE_SECURE=false`, and `CLIENT_ORIGIN=http://localhost:4000`. Always create root `.env` with real values before any non-local run (or edit `docker-compose.yml` to use `${VAR:?required}` syntax so Compose refuses to start without secrets).
   - **Restrict database network exposure:** in production, Postgres only needs to be reachable from the `app` container over the internal Compose network. Edit `docker-compose.yml` to remove `db.ports` (or bind `ports: - "127.0.0.1:5432:5432"` so only local host tools can reach it — never expose Postgres publicly to the internet).
4. Start the stack:

   ```bash
   docker compose up -d --build
   docker compose ps
   docker compose logs -f app
   ```

5. Verify `curl http://127.0.0.1:4000/api/v1/analytics/survival` and place your HTTPS reverse proxy (§6) in front of port `4000` (or `${APP_PORT}`).
6. Back up the `pgdata` volume using `pg_dump` from inside the container — named volumes alone are **not** backups (commands in `DATABASE.md` §6.1).
7. Updating to a new release:

   ```bash
   docker compose build app
   docker compose up -d app
   # Optional one-off migration if RUN_MIGRATIONS=false:
   docker compose run --rm -e RUN_MIGRATIONS=true app node database/migrate.js
   ```

### Running the image without Compose

Always use the **repository root** as build context (`-f backend/Dockerfile`):

```bash
docker build -f backend/Dockerfile -t treeproof:1.0 .
docker run -d --name treeproof \
  -p 127.0.0.1:4000:4000 \
  -e NODE_ENV=production \
  -e DB_DRIVER=postgres \
  -e DATABASE_URL="postgresql://treeproof:<password>@<db-host>:5432/treeproof" \
  -e DATABASE_SSL=false \
  -e JWT_ACCESS_SECRET="<secret1>" \
  -e JWT_REFRESH_SECRET="<secret2>" \
  -e COOKIE_SECURE=true \
  -e COOKIE_SAMESITE=lax \
  -e CLIENT_ORIGIN="https://trees.example.org" \
  -e TRUST_PROXY=true \
  -e SEED_DEMO=false \
  -e CLOUDINARY_CLOUD_NAME -e CLOUDINARY_API_KEY -e CLOUDINARY_API_SECRET \
  treeproof:1.0
```

If you set `backend` as build context instead of the repo root, `COPY frontend /app/frontend` fails because `frontend/` is outside `backend/`.

---

## 4. Deployment Option B — Managed Platforms (Render, Railway, etc.) Without Docker

Because Express serves `frontend/` via `../../frontend` relative to `backend/src/app.js`, **`frontend/` and `backend/` must both exist at the deploy root**. **Do not set a PaaS "Root Directory" of `backend`** for non-Docker builds — `frontend/` would not be deployed and pages would 404.

Recommended settings (PaaS using native Node buildpack, repo root as root directory, Node 20 via `NODE_VERSION=20` or `.node-version`):

| Setting | Value |
|---|---|
| Root directory | *(repository root — leave blank)* |
| Build command | `cd backend && npm ci --omit=dev` |
| Start command | `cd backend && npm start` (or `npm --prefix backend start` from root — npm sets script cwd to `backend/`) |
| Health check path | `/api/v1/health` *(plus check startup logs and `/api/v1/analytics/survival` per §2)* |
| Instance count | 1 (or scale horizontally **only** on `DB_DRIVER=postgres`; note in-memory rate limit and scheduled jobs run per instance) |

Environment variables on the service:

```text
NODE_ENV=production
NODE_VERSION=20
PORT=4000                       # Most PaaS assign PORT dynamically; leaving PORT unset lets the platform inject it
DB_DRIVER=postgres
DATABASE_URL=<managed-postgres-connection-string>
DATABASE_SSL=true               # When provider requires TLS (uses rejectUnauthorized:false - see Known Limitations)
RUN_MIGRATIONS=true
SEED_DEMO=false
JWT_ACCESS_SECRET=<openssl-rand-hex-48>
JWT_REFRESH_SECRET=<openssl-rand-hex-48>
COOKIE_SECURE=true
COOKIE_SAMESITE=lax
CLIENT_ORIGIN=https://<your-service-domain>    # Exact https origin users open in browser
TRUST_PROXY=true
CLOUDINARY_CLOUD_NAME=<...>
CLOUDINARY_API_KEY=<...>
CLOUDINARY_API_SECRET=<...>
```

### Render-specific note

When creating a **Web Service**:
- Choose **Docker** environment (Render detects `backend/Dockerfile` if you set **Dockerfile Path** = `backend/Dockerfile` and **Docker Build Context Directory** = `.` / repo root), **or**
- Choose **Node** environment with Root Directory empty, Build Command `cd backend && npm ci --omit=dev`, Start Command `cd backend && npm start`.
- Add a Render PostgreSQL instance, copy its **Internal Database URL** into `DATABASE_URL` (internal URL usually doesn't need SSL, external URL does), and set `DATABASE_SSL=true` if using the external URL from outside Render.

### Railway-specific note

- Deploy from the repository (Dockerfile detected at `backend/Dockerfile` — set `RAILWAY_DOCKERFILE_PATH=backend/Dockerfile` or configure Dockerfile path in service settings, keeping root build context `.`).
- Add a **PostgreSQL** plugin, reference `${{Postgres.DATABASE_URL}}` as `DATABASE_URL`, set `DB_DRIVER=postgres`, `SEED_DEMO=false`, `NODE_ENV=production`, `TRUST_PROXY=true`.
- Attach a public domain and set `CLIENT_ORIGIN` to `https://<that-domain>` and `COOKIE_SECURE=true`.

---

## 5. Managed PostgreSQL Notes (RDS, Neon, Supabase, Render, etc.)

- **Version:** must be PostgreSQL **13+** (`gen_random_uuid()`).
- **TLS:** `src/config/db.js` sets `ssl: { rejectUnauthorized: false }` when `DATABASE_SSL=true`. This encrypts traffic but **does not verify the server's certificate chain against a CA** (makes self-signed provider chains work out of the box, but is weaker against MITM than full verification). If your compliance policy requires strict CA verification, change `db.js` to use provider CA certs (`ssl: { ca: fs.readFileSync(...) }`) — do not silently claim full verification today.
- **Connection limits:** `pg` `Pool` uses its default `max` of **10** connections per Node process (code passes `connectionString` and `ssl` only). Ensure your Postgres plan allows `instances × pool size` connections, or use a transaction pooler (PgBouncer/Supabase pooler). If using PgBouncer in transaction mode, session-level features like `SET` or temp tables aren't used by TreeProof — TreeProof uses simple queries and short transactions, which are compatible.
- **Passwords in `DATABASE_URL`:** URL-encode `@`, `:`, `/`, `#`, `%` in passwords.
- **Persistence:** application containers are stateless (uploads go to Cloudinary, data goes to PostgreSQL). No persistent volume is required for the `app` service on `postgres` driver.

---

## 6. Reverse Proxy & HTTPS (Nginx / Caddy Example)

Terminating TLS at Nginx on the same host (proxying to `127.0.0.1:4000`):

```nginx
server {
    listen 443 ssl http2;
    server_name trees.example.org;

    ssl_certificate     /etc/letsencrypt/live/trees.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/trees.example.org/privkey.pem;

    client_max_body_size 6m;   # uploads capped at 5MB by Multer; allow multipart overhead

    location / {
        proxy_pass         http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Real-IP         $remote_addr;
        proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
    }
}

server {
    listen 80;
    server_name trees.example.org;
    return 301 https://$host$request_uri;
}
```

Matching environment settings:

```ini
CLIENT_ORIGIN=https://trees.example.org
COOKIE_SECURE=true
COOKIE_SAMESITE=lax
TRUST_PROXY=true
```

For Caddy, a minimal Caddyfile is simply:

```caddyfile
trees.example.org {
    encode gzip
    reverse_proxy 127.0.0.1:4000
}
```

Caddy handles HTTPS certificates automatically. Keep `TRUST_PROXY=true` in TreeProof.

---

## 7. Cookie and Origin Configuration Matrix

| Scenario | `CLIENT_ORIGIN` | `COOKIE_SECURE` | `COOKIE_SAMESITE` | `TRUST_PROXY` | Extra settings |
|---|---|---|---|---|---|
| Local dev (Express serves both on `localhost:4000`) | `http://localhost:4000` | `false` | `lax` | `false` | `DB_DRIVER=pglite` OK |
| Production same-origin behind HTTPS proxy | `https://trees.example.org` | `true` | `lax` | `true` | None |
| Split-origin: frontend on one domain, API on another (both HTTPS) | `https://app.example.com` (comma-separate multiple) | `true` | **`none`** | `true` | Frontend `localStorage.tp_api_base = "https://api.example.com/api/v1"`; add API origin to `CSP_CONNECT_SRC` if Express-served HTML calls cross-origin |

Important CORS/CSP behavior:

- CORS allowlist (`src/app.js`): requests with `Origin` header are accepted only when `Origin` matches one of the comma-separated entries in `CLIENT_ORIGIN`; disallowed origins get **no** `Access-Control-Allow-Origin` header (`cb(null, false)`), so browsers block the response. Requests without `Origin` (curl, server-to-server) are allowed by CORS (CSRF still protects cookie-based mutations from browsers, while non-browser scripts would also need a valid `tp_csrf` cookie/header pair).
- CSP `scriptSrc` allows only `'self'`, `https://unpkg.com` (Leaflet), and `https://cdn.jsdelivr.net` (Chart.js) — **no `'unsafe-inline'` for scripts**. Don't paste inline `<script>` tags into HTML or `index.html` when customizing. `styleSrc` does include `'unsafe-inline'` because the UI uses inline style attributes and Leaflet sets inline styles.
- `imgSrc` allows `'self'`, `data:`, `blob:`, `https://res.cloudinary.com` (uploaded photos), `https://*.tile.openstreetmap.org` (map tiles), and `https://unpkg.com` (Leaflet marker images).
- If you point `tp_api_base` at a cross-origin API while Express serves the HTML, browsers also enforce CSP `connect-src`: add the API origin to `CSP_CONNECT_SRC` on the Express server (used in Helmet `connectSrc`).

### Split-origin caveats (why same-origin is recommended)

1. **HTML report print button:** `reports.js` builds export links from `getApiBase()`, so opening **Printable HTML** in a new tab opens it on the API origin. That HTML page then loads `/api/v1/reports/print-helper.js` using a **root-relative** URL — which resolves correctly whenever the API is mounted at `/api/v1` on its origin (the standard setup), including cross-origin API hosts. It would fail to load only if the API were mounted under a different root prefix (not `/api/v1`), or if you saved the HTML file and opened it via `file://` — in those cases use `Ctrl+P` / browser menu to print. CSV and PDF downloads are unaffected.
2. **`login.html?next=` navigation:** uses relative URLs (`login.html`, `dashboard.html`, etc.) — frontend HTML files must be reachable under the same directory base as the API base or configured with matching relative hosting (default root `/` works everywhere).
3. **Service worker scope:** `service-worker.js` must be served from the **same origin and root path** as the frontend pages (`/service-worker.js`) to control them. Never serve the frontend from a CDN origin without its own service worker if offline shell support is required.

---

## 8. Cloudinary Configuration

1. Create a Cloudinary product environment (dashboard → Product Environment Credentials) and note Cloud Name, API Key, API Secret.
2. Set all three in server environment (`CLOUDINARY_FOLDER` optional, defaults to `treeproof`):
   - Tree photos → `<folder>/` (public ID generated by Cloudinary).
   - Profile photos (`purpose=profile`) → `<folder>/profiles/`.
   - Project banners (`purpose=project`) → `<folder>/projects/`.
3. Storage quota and network access:
   - Backend uploads from memory (`memoryStorage`, 5 MB cap) via `cloudinary.uploader.upload_stream` — no disk volume needed.
   - `DELETE /api/v1/uploads/:id` calls `cloudinary.uploader.destroy(public_id)` (when Cloudinary is configured) before deleting the `tree_photos` row, so photos deleted in the UI are also removed from Cloudinary.
   - Orphan caveat: profile and project uploads are not tracked in `tree_photos` (only URLs stored on `users.profile_image` / `projects.image_url`), so replacing a profile picture or project banner does **not** delete the old Cloudinary asset (see Known Limitations).
   - Browser uploads never talk directly to Cloudinary — browsers only load the returned `https://res.cloudinary.com/...` image URLs (already in CSP `imgSrc`).

---

## 9. Backups, Updates, and Scaling Notes

- **Backups:** follow [`DATABASE.md` §6](./DATABASE.md#6-database-backup-restore-and-retention-guidance-prd-part-8-item-15) (`pg_dump --format=custom`, 3-2-1 retention, quarterly restore drills). Managed providers: also enable point-in-time recovery (PITR) if available.
- **Multi-instance scaling:**
  - Requires `DB_DRIVER=postgres` (never run multiple Node processes against one PGlite data folder — PGlite is single-process and locks/corrupts on concurrent writers).
  - Rate limit counters are **in-memory per process** (`express-rate-limit` default `MemoryStore`) — with N replicas, effective per-user limits multiply by roughly N. Put global rate limits at your reverse proxy / API gateway or use a shared Redis rate-limit store if you need strict distributed limits.
  - The hourly overdue/inspection-reminder job runs in **every** Node instance (`setInterval` 1h + once at startup). Its notifications are deduplicated per user/task/day (or 7 days for reminders) via database checks, but simultaneous replica runs could race a check. For large multi-replica deployments, run jobs on a single worker/cron instance (set `RUN_MIGRATIONS=false` on web replicas; currently jobs always start in `server.js`).
  - In-memory rate limiting and service worker caches are unaffected by server restarts (users' IndexedDB queues remain in their browsers and sync with idempotency keys after server deploys).
- **Graceful shutdown:** `server.js` does not register a custom `SIGTERM` drain handler; Node exits on SIGTERM (Docker stops it after its stop timeout). With `DB_DRIVER=postgres` and committed transactions, in-flight uncommitted transactions roll back cleanly. Stop `app` containers before cold-copying PGlite data directories (`DATABASE.md` §6.2).
- **Log privacy:** error logs print `err.stack || err.message` for server errors (`src/middleware/errors.js`), never SQL parameter values or password hashes. Audit trail is stored in `activity_logs` (query via `GET /api/v1/trees/:id/history` or directly in DB — there is no separate `/admin/logs` UI page).

---

## 10. Deployment Option C - Google Cloud Run (Live Website on Google)

TreeProof is a full-stack Node.js + PostgreSQL website (frontend and API served from one origin). It **cannot** run on Google Sites, Google Drive, or static-only hosting (Firebase Hosting / Cloud Storage alone cannot run Express or connect to PostgreSQL). On Google Cloud, run it on **Cloud Run** using the root `Dockerfile`.

> **Verification status:** the root `Dockerfile` and `.gcloudignore` were authored from the verified `backend/Dockerfile` layout, and the runtime settings below were checked against `server.js`, `app.js`, `config/db.js`, `utils/auth.js`, and `csrf.js`. An actual Cloud Run build/deploy has **not** been executed here (no Google Cloud account credentials, `gcloud`, or Docker in the build environment).

### 10.1 Why these settings are required on Cloud Run

- **Root `Dockerfile`:** builds `backend/` with `npm ci --omit=dev` and copies `backend/src`, `backend/database`, and `frontend` into `/app`, mirroring `backend/Dockerfile`. Cloud Run's `--source .` buildpack flow automatically uses a root `Dockerfile` when present and uploads only files allowed by `.gcloudignore`.
- **`.gcloudignore`:** excludes `.env`, `backend/.env`, `node_modules/`, `backend/data/` (PGlite), `backend/uploads/`, and `cloud-run.env.yaml` so secrets and local database files are never uploaded to Google Cloud Build. `.env.example` files are still included (`!.env.example`).
- **No PGlite on Cloud Run:** PGlite is a devDependency and container disk is ephemeral — an embedded PGlite database on Cloud Run would be missing in production installs and wiped on every restart/revision. Use a real PostgreSQL server (`DB_DRIVER=postgres` is the default when `DB_DRIVER` is unset or not `pglite`).
- **`TRUST_PROXY=true`:** required because Cloud Run terminates TLS at Google's reverse proxy and sends `X-Forwarded-For`. `app.js` only enables Express `trust proxy` when `TRUST_PROXY === "true"`; without it, `express-rate-limit` v7 can reject proxied API requests with `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR`.
- **`COOKIE_SECURE=true` + `COOKIE_SAMESITE=lax`:** the frontend and API share the `https://<service>-<hash>.<region>.run.app` origin, so `Secure` + `Lax` cookies and the double-submit CSRF cookie work with no cross-site cookie settings.
- **`DATABASE_SSL=true`:** sets `pg` Pool `ssl: { rejectUnauthorized: false }` (see `config/db.js`), needed by external managed Postgres such as Neon/Supabase over TLS.
- **JWT secrets:** `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` must both be set — `utils/auth.js` throws if either is missing when signing or verifying tokens.
- **`PORT`:** Cloud Run injects `PORT` (default `8080`); `server.js` listens on `Number(process.env.PORT || 4000)` on all interfaces, so `--port 8080` matches automatically. Frontend and API are same-origin, so `CLIENT_ORIGIN` does not need to be changed for same-origin requests.
- **Migrations and sample data on startup:** `server.js` applies `schema.sql` and `002_offline_idempotency.sql` idempotently on startup (unless `RUN_MIGRATIONS=false`). With `DB_DRIVER=postgres`, demo seed runs **only** if `SEED_DEMO=true` and the `users` table is empty. Sample admin (`admin@treeproof.local` / `Password123!`) is only created by seed — self-registration can never create `ADMIN` (`ORGANIZER` self-registration can create and manage projects without any seed).
- **Scale-to-zero caveat:** with `--min-instances 0`, Cloud Run stops idle instances. Cold starts run migrations on boot, and the hourly overdue/maintenance/inspection-reminder timer only runs while an instance is alive (plus once at instance startup). Set `--min-instances 1` (paid baseline cost) if you need the hourly timer to run continuously without traffic.

### 10.2 Database options

1. **External managed PostgreSQL (easiest, free tier available):** Neon (`https://neon.tech`), Supabase, or similar. Copy the pooled/direct connection URI (`postgresql://user:password@host/db?sslmode=require`) and set `DATABASE_SSL=true`. Works immediately with the existing `pg` TCP Pool.
2. **Google Cloud SQL for PostgreSQL (all-Google, paid):** create a PostgreSQL instance, enable public IP (with authorized networks or Cloud SQL Auth Proxy) or private IP (requires Serverless VPC Access connector), and pass its `postgresql://...` URI as `DATABASE_URL` with `DATABASE_SSL=true` for public IP SSL. If connecting over the Cloud SQL Unix socket (`/cloudsql/PROJECT:REGION:INSTANCE`), mount the Cloud SQL connection on Cloud Run and URL-encode the socket directory host in the URL (e.g. `postgresql://USER:PASSWORD@/DBNAME?host=%2Fcloudsql%2FPROJECT:REGION:INSTANCE`); verify against your `pg` version before production use. Also note the single migration advisory behavior: run only one migrating revision at a time on first boot.

### 10.3 Deploy from a browser with Google Cloud Shell (no local `gcloud` or Docker needed)

1. Create a clean source ZIP of the project (exclude `.env` files, `node_modules/`, `backend/data/`, `backend/uploads/`). A ready-made `TreeProof-Google-Cloud.zip` can be built from the project root.
2. In **Google Cloud Console** (`https://console.cloud.google.com`):
   - Create/select a project and link a **billing account** (Cloud Run and Cloud Build have monthly free tiers; a billing account is still required by Google. Set a budget alert).
   - Open **Cloud Shell** (`>_` icon, top right). `gcloud` is preinstalled and already signed in.
   - Click **⋮ (More) → Upload** and upload `TreeProof-Google-Cloud.zip` to your home directory.
3. In Cloud Shell, extract the ZIP and create a free PostgreSQL database (e.g., on Neon), then run (replace `PROJECT_ID`, region, and `DATABASE_URL`; pick a region near users, e.g. `asia-south1` for India):

```bash
unzip -o ~/TreeProof-Google-Cloud.zip -d ~/treeproof
cd ~/treeproof

# Use your project ID if it is not already the active gcloud project:
# gcloud config set project YOUR_PROJECT_ID

export DATABASE_URL="postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require"

# Generate strong random JWT secrets and write an env file (avoids comma-escaping issues)
umask 077
cat > cloud-run.env.yaml <<EOF
NODE_ENV: "production"
DB_DRIVER: "postgres"
DATABASE_URL: "${DATABASE_URL}"
DATABASE_SSL: "true"
TRUST_PROXY: "true"
COOKIE_SECURE: "true"
COOKIE_SAMESITE: "lax"
JWT_ACCESS_SECRET: "$(openssl rand -hex 32)"
JWT_REFRESH_SECRET: "$(openssl rand -hex 32)"
SEED_DEMO: "true"
EOF

gcloud run deploy treeproof \
  --source . \
  --region asia-south1 \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 0 \
  --max-instances 3 \
  --env-vars-file cloud-run.env.yaml
```

4. First deploy takes roughly 5–10 minutes (Cloud Build builds the container from the root `Dockerfile`, pushes to Artifact Registry, and creates the Cloud Run service). When it finishes, `gcloud` prints the public `Service URL` (`https://...run.app`).
5. Open that URL and verify:
   - `https://<your-url>/api/v1/health` returns `{"success":true,...,"data":{"status":"up"}}`.
   - If `SEED_DEMO: "true"` was set on an empty database, sign in with `admin@treeproof.local` / `Password123!` (or `organizer@treeproof.local` / `Password123!`), then **change the sample password immediately** (or set `SEED_DEMO` to `"false"` / omit it and register your own `ORGANIZER` account for a clean site). Keep the original `JWT_*` values unchanged on later updates so existing tokens stay valid.
6. **Save `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` somewhere safe** before deleting `cloud-run.env.yaml` (Cloud Run already stores them on the service, and later `gcloud run deploy --source .` without `--env-vars-file` keeps them). Delete the local file afterwards:

```bash
rm -f cloud-run.env.yaml
```

7. **Enable photo uploads (optional):** without Cloudinary, all non-upload features work and photo upload endpoints honestly return `503`. To enable uploads, create a free Cloudinary account and update the service env vars:

```bash
gcloud run services update treeproof --region asia-south1 \
  --update-env-vars "CLOUDINARY_CLOUD_NAME=YOUR_CLOUD_NAME,CLOUDINARY_API_KEY=YOUR_API_KEY,CLOUDINARY_API_SECRET=YOUR_API_SECRET"
```

8. **Updating the live site after code changes:** upload the new ZIP to Cloud Shell, extract over `~/treeproof`, and re-run `gcloud run deploy treeproof --source . --region asia-south1` (existing env vars are kept when `--env-vars-file` / `--set-env-vars` are omitted).

---

## 11. Free Hosting With No Credit Card (Render Free + Neon Free + GitHub Free)

> **Use this option if you do not have a bank card.** Google Cloud Run and Google Cloud free trials **require a billing account with a debit/credit card** even at $0 usage. The three services below require **no card** on their free plans (verified against official provider docs, December 2026):
>
> - **GitHub Free** (`https://github.com`): free public or private repositories; free Render web services can deploy from private GitHub repos. No card required.
> - **Neon Free** (`https://neon.tech`): PostgreSQL free plan at **$0 with no time limit** and **no credit card required**. Includes 1 GB storage per project (20 GB account cap), 100 CU-hours compute per month, 5 GB egress per month, and scale-to-zero after 5 minutes idle. If limits are exceeded on the Free plan, compute/storage pauses until next month — **data is never deleted and you are never billed**.
> - **Render Free Web Service** (`https://render.com`): runs Node/Docker web apps free (`plan: free`), including Docker builds from a GitHub repo. Official Render docs confirm free Docker hosting with **"No credit card required"** and managed TLS (`https://<service>.onrender.com`). Render's docs also state that **if no payment method is on file and you exceed monthly included limits, Render suspends free services for the rest of the month instead of billing you** — so you cannot receive a surprise bill.
>
> **Important warnings:**
> - **Do NOT use Render's own Free Postgres** — it **expires after 30 days** (plus a 14-day grace period, then data is deleted). Use **Neon Free** instead.
> - **Avoid Oracle Cloud Always Free / Koyeb** if you have no card — both require card verification at signup (Koyeb also requires a paid plan for new accounts since February 2026).

### 11.1 What is already prepared in this repository

- **`render.yaml`** (root Blueprint):
  - `type: web`, `name: treeproof`, `runtime: docker`, `plan: free`, `region: singapore` (closest Render free region to India; change to `oregon`/`frankfurt` etc. if desired).
  - Builds the root `Dockerfile` (`dockerfilePath: ./Dockerfile`, `dockerContext: .`), serving frontend + API from one origin over Render's HTTPS URL.
  - `healthCheckPath: /api/v1/health` (does not query the DB, so health checks don't keep Neon compute awake).
  - Sets `DB_DRIVER=postgres`, `DATABASE_SSL=true`, `TRUST_PROXY=true` (Render runs behind a proxy; `app.js` sets Express `trust proxy` to `1`, which satisfies `express-rate-limit` v7), `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`, `SEED_DEMO=true`.
  - Auto-generates `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (`generateValue: true` — 256-bit random base64 values).
  - Prompts you for `DATABASE_URL` (`sync: false`) during initial Blueprint creation only; it is never stored in the repo.
- **`.gitignore`:** excludes `backend/.env`, `.env`, `node_modules/`, `backend/data/`, `backend/uploads/`, `*.zip`, and `cloud-run.env.yaml` — so local secrets and PGlite data are never committed or pushed to GitHub.
- **Neon connection string compatibility:** verified against installed `pg@8.23.1` and `pg-connection-string` — Neon's `?sslmode=require&channel_binding=require` URL works directly with `config/db.js`. (`pg` only sends fixed keys in its startup packet and enables TLS via `sslmode=require` / `DATABASE_SSL=true`).

### 11.2 Step-by-step (no card at any step)

1. **Push code to GitHub:**
   - Create a free GitHub account (or sign in) and create a **new empty repository** named `treeproof` (Public or Private — both work; **do not** tick "Add a README").
   - Push the local project (commit only after confirming `backend/.env` is untracked):
     ```bash
     git init -b main
     git add .
     git commit -m "Initial commit: TreeProof"
     git remote add origin https://github.com/YOUR_USERNAME/treeproof.git
     git push -u origin main
     ```
2. **Create the free database on Neon:**
   - Go to `https://neon.tech` and sign up (e.g. **Continue with Google**) — Free plan requires no card.
   - Create a project (name `treeproof`; choose a region near Render's `singapore` region, e.g. Singapore/Mumbai, so app-to-database latency is low).
   - Copy the **Connection string** (`postgresql://...neon.tech/neondb?sslmode=require...`). Skip any paid-plan/upgrade prompts.
3. **Deploy on Render:**
   - Go to `https://render.com` and sign up with **GitHub** (free Hobby workspace; no card).
   - Click **New + → Blueprint** and select your `treeproof` repository (authorize Render's GitHub app when asked; grant access to the `treeproof` repo).
   - Render reads `render.yaml`. In the environment-variable prompt, paste your Neon connection string for **`DATABASE_URL`** and click **Apply**.
   - First Docker build takes roughly **8–15 minutes** (free build pipeline minutes apply). When live, Render shows a URL like `https://treeproof-xxxx.onrender.com`.
4. **Log in and secure your account:**
   - With `SEED_DEMO=true` and an empty database, sample data and sample users are seeded once. Sign in as `admin@treeproof.local` / `Password123!` and **change the password immediately** (or use `organizer@treeproof.local` / `Password123!`).
   - For a clean site with your own accounts, set `SEED_DEMO` to `false` in Render → Environment (before first deploy, or after deleting demo rows) and register an `ORGANIZER` account. Keep the auto-generated `JWT_*` values unchanged on updates.
5. **Enable photo uploads (optional, free, no card):**
   - Sign up for a free **Cloudinary** account (`https://cloudinary.com`) and copy Cloud Name, API Key, API Secret from the dashboard.
   - In Render → your service → **Environment**, add `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` and save (Render restarts the service). Until set, photo uploads honestly return `503` and all other features work.
6. **Enable real email verification codes (optional, free Gmail SMTP, no card):**
   - In your Google account enable **2-Step Verification** (`https://myaccount.google.com/security`), then create an **App Password** for Mail (`https://myaccount.google.com/apppasswords`) — a 16-character code, not your normal Gmail password. Gmail's free personal SMTP quota is sufficient for verification codes.
   - In Render → your service → **Environment**, add:
     - `SMTP_HOST` = `smtp.gmail.com`
     - `SMTP_PORT` = `465`
     - `SMTP_USER` = your Gmail address
     - `SMTP_PASS` = the 16-character App Password (spaces removed)
     - `SMTP_FROM` = your Gmail address (optional; defaults to `SMTP_USER`)
   - Save to restart. Once `SMTP_HOST`, `SMTP_USER` and `SMTP_PASS` are present, `GET /api/v1/auth/verification-config` reports `required: true`, and **registration**, **login**, and **Profile → Change Email** all require the 6-digit code sent to the user's email address (10-minute expiry, 60-second resend cooldown, max 5 attempts):
     - Registration: enter email → click **Send code** → enter the 6-digit code → account is created.
     - Login: enter email + password → OTP is emailed to that account's email → login form asks for the 6-digit code (`POST /auth/verify-login` with the `challenge` token) → only then are session cookies set. Set `LOGIN_OTP_REQUIRED=false` to disable login OTP while keeping registration/email-change OTP.
     - Profile → Change Email: enter new email → click **Send code** → enter code + current password.
   - Password-reset tokens are emailed too. Codes are stored as HMAC hashes, never plaintext.
   - **Important before enabling:** every account's email must be a **real inbox you control** (never `admin@treeproof.local` or `.local` placeholders) because login codes are delivered to the stored email address. Change placeholder emails to a real email (via Profile → Change Email or SQL) before turning on SMTP.
   - Until SMTP is configured, verification is off so registration, login and email changes still work without codes; the UI shows a clear note where codes would appear.

### 11.3 Honest free-tier limitations to expect

- **Sleep on idle (Render Free):** after **15 minutes** without inbound traffic the web service spins down; the next visit wakes it in **about 1 minute** (Render shows a loading page meanwhile). Database rows in Neon persist across sleeps and restarts.
- **Neon cold start:** Neon compute also sleeps after **5 minutes idle** and wakes on the first query (usually ~0.5–2 seconds).
- **Monthly free quotas (Render Free):** 750 free instance hours/workspace/month (spun-down time does not count — enough for one free service all month), plus monthly included outbound bandwidth and build pipeline minutes. **Without a payment method on file, exceeding bandwidth or build-minute quotas disables further builds / suspends free services until next month — Render does not bill you.**
- **Single instance & in-memory limits:** free services cannot scale past one instance; rate-limit counters are in-memory (fine for one instance).
- **Hourly scheduled job:** `server.js`'s hourly overdue/reminder timer only runs while the Render instance is awake and also runs at each startup wake-up. With free sleep/wake, overdue marking and startup-time reminders still run when the site wakes; exact hour boundaries are not guaranteed without a paid always-on instance.
- **Verification status:** **Executed and verified live on 2026-12-30.** Blueprint `treeproof` deployed from GitHub repo commit `37f948e` to Render Free Web Service (`https://treeproof.onrender.com`) backed by Neon Free PostgreSQL (project `hidden-lake-58152315`). Verified from client PC: `/api/v1/health` returned `200` `{"success":true,"data":{"status":"up"}}`, homepage served TreeProof `index.html`, `/api/v1/analytics/survival` returned `200` with seeded data (`original_planted: 48`, `living_original: 38`, `survival_rate: 79.17` — confirming Neon TCP/SSL connection, startup migrations, and `SEED_DEMO=true` seed), and `POST /api/v1/auth/login` for `admin@treeproof.local` returned `200` with `tp_access`/`tp_refresh` cookies carrying `HttpOnly; Secure; SameSite=Lax` and refresh token persisted in Neon (`refresh_tokens` insert succeeded) plus HSTS header present. Real Cloudinary upload and email delivery remain unconfigured.
