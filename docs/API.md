# TreeProof REST API Reference

- **Base URL (same-origin default)**: `/api/v1` on `http://localhost:4000` (full URL `http://localhost:4000/api/v1`).
- **Format**: JSON request/response bodies (`Content-Type: application/json`), except image uploads (`multipart/form-data`, field name `image`) and CSV/PDF/HTML report downloads.
- **Body size limit**: JSON bodies up to `1mb` (`express.json({ limit: "1mb" })`).
- **Interactive docs / OpenAPI**: not bundled; this file and `backend/src/validators/schemas.js` are the authoritative contract.

---

## 1. Response Envelope and Error Format

### Success (`src/utils/response.js` `ok()`)

```json
{
  "success": true,
  "message": "Login successful",
  "data": { "user": { "user_id": "...", "role": "ORGANIZER" }, "csrfToken": "..." }
}
```

### Error (`fail()`)

```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [{ "path": "password", "message": "Password must contain at least 8 characters" }]
}
```

- `errors` is only populated for Zod validation failures (`[{ path, message }]`); other errors omit `errors` or return an empty list depending on helper.
- `src/middleware/errors.js` maps database/validation errors safely (never leaking SQL text or stack traces):

| Condition | HTTP status | Message |
|---|---|---|
| Zod schema failure (`ZodError`) | 400 | `"Validation failed"` with `errors[]` |
| Postgres `23505` (unique violation) | 409 | `"A record with this value already exists"` |
| Postgres `23503` (foreign key violation) | 400 | `"Related record not found"` |
| Postgres `22P02`, `22007`, `22008` | 400 | `"Invalid input format (check UUID, date or numeric values)"` |
| Postgres `22001` (value too long) | 400 | `"A value is too long for its field"` |
| Postgres `22003` (numeric out of range) | 400 | `"A numeric value is out of range"` |
| Postgres `23502` (not-null violation) | 400 | `"A required field is missing"` |
| Postgres `23514` (check violation) | 400 | `"A value violates a data constraint"` |
| Unmatched `/api/*` route | 404 | `"Route not found"` |
| Unhandled error | 500 | Generic internal error message (logged server-side) |

### Common status codes

- `200 OK` — successful reads, updates, login, logout, review, and **idempotent replays** (`data.deduplicated === true`).
- `201 Created` — registration, project creation, member addition, site creation, tree registration, replacement registration, task creation, inspection creation, image upload.
- `400 Bad Request` — validation failure, malformed UUID/date/number, business rule violation (e.g. cancelling rules on tasks, replacement missing `planted_date`).
- `401 Unauthorized` — missing/expired access token, invalid credentials, revoked refresh token, inactive account on `/auth/me`.
- `403 Forbidden` — authenticated (or public) user lacks required role/membership permission; **also returned on CSRF token mismatch/missing** (`"Invalid CSRF token"`). Disabled accounts on `/auth/login` get `403` `"Account is disabled"`.
- `404 Not Found` — resource does not exist (or hidden private resource where the route intentionally reports `404`).
- `409 Conflict` — duplicate email on register, unique constraint collision, removing site that still has trees, duplicate idempotency handled as `200` (not `409`).
- `502 Bad Gateway` — Cloudinary provider rejected/failed an upload after local validation passed.
- `503 Service Unavailable` — image upload attempted while `CLOUDINARY_*` env vars are not configured.

---

## 2. Authentication, Cookies, and CSRF

TreeProof uses **HttpOnly cookie sessions**, never bearer tokens in `localStorage`. Frontend `api.js` uses `fetch(..., { credentials: "include" })`.

| Cookie | HttpOnly | TTL / Max-Age | Purpose |
|---|---|---|---|
| `tp_access` | Yes | Cookie maxAge fixed **15 minutes** (JWT `exp` uses `JWT_ACCESS_TTL`, default `15m`) | Access JWT (`sub`, `role`) |
| `tp_refresh` | Yes | `JWT_REFRESH_TTL_DAYS` (default 7 days) | Refresh JWT; SHA-256 hash stored in `refresh_tokens` and rotated on `/auth/refresh` |
| `tp_csrf` | **No** (JS-readable) | 7 days (rotated on login/register/refresh; cleared on logout) | Double-submit CSRF token |

Cookie security attributes come from `cookieOptions()` in `src/utils/auth.js`: `secure` = `COOKIE_SECURE === "true"`, `sameSite` = `COOKIE_SAMESITE` (default `lax`; use `none` + `COOKIE_SECURE=true` only for cross-site HTTPS frontends).

### CSRF rules

- `ensureCsrfCookie` runs globally and sets `tp_csrf` if absent.
- `requireCsrf` runs on `/api/v1/*` **after** the two bootstrap GET routes (`GET /api/v1/health` and `GET /api/v1/auth/csrf`). All non-`GET`/`HEAD`/`OPTIONS` requests under `/api/v1` (including `/auth/login`, `/auth/register`, `/auth/logout`, `/auth/refresh`) must send header **`x-csrf-token`** matching cookie `tp_csrf`, or receive `403 "Invalid CSRF token"`.
- **Client bootstrap recipe:**
  1. `GET /api/v1/auth/csrf` → returns `200` with `{ "success": true, "data": { "csrfToken": "<token>" } }` and sets the `tp_csrf` cookie (if not already set).
  2. Send subsequent non-GET requests with `Cookie: tp_csrf=<token>` and header `x-csrf-token: <token>`.
  3. After `POST /auth/login`, `POST /auth/register`, or `POST /auth/refresh`, replace your CSRF token with `data.csrfToken` from the response (the cookie was rotated).
- Frontend `api.js` handles this automatically, and on `401` (for non-auth endpoints) calls `POST /auth/refresh` once and retries the original request once.

### Rate limits

- All `/api/` requests: `RATE_LIMIT_MAX` (default `300`) per `RATE_LIMIT_WINDOW_MS` (default `900000` ms = 15 min), in-memory per Node process.
- Stricter limiter on `/api/v1/auth/{login,register,forgot-password,reset-password}`: `AUTH_RATE_LIMIT_MAX` (default `50` when `NODE_ENV=production`, `1000` otherwise; an empty env value falls back to those defaults).
- Standard `express-rate-limit` `429` JSON response when exceeded.

---

## 3. Roles, Visibility, and Pagination Conventions

- Global roles: `INDIVIDUAL`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, `ADMIN`, plus unauthenticated public visitors.
- Legend in tables below:
  - **Public** = no authentication required (`optionalAuth` attaches user if cookie valid).
  - **Auth** = `requireAuth` (any active account).
  - **Org role** = effective project role `ORGANIZER` or `ADMIN` (primary organizer, `project_members.role`, or global `ADMIN`).
  - **Member role** = effective project role `ADMIN` / `ORGANIZER` / `MEMBER`.
- Project privacy:
  - `PUBLIC` projects and their non-sensitive tree/survival data are visible to everyone.
  - `PRIVATE` projects are visible only to their organizer, `project_members`, global `ADMIN`, and (for trees specifically assigned to them) `caretaker_id`. Non-members accessing a private project get `401` if anonymous, `403` if logged in.
- Pagination query params: `page` (1-based, default `1`), `pageSize`.
  - `GET /projects` and `GET /trees`: default `pageSize=20`, max `100` (from `parsePagination` in `src/utils/misc.js`).
  - `GET /inspections` and `GET /tasks`: default `pageSize=50`, max `200`.
  - Response `data` shape: `{ "<resourceKey>": [...], "total": N, "page": P, "pageSize": S }`.

---

## 4. Health, Auth, and Users

### Health & CSRF bootstrap

| Method & Path | Access | Body / Query | Response `data` & Notes |
|---|---|---|---|
| `GET /api/v1/health` | Public | — | `{ status: "up" }` — liveness only, does **not** query the database; CSRF-exempt |
| `GET /api/v1/auth/csrf` | Public | — | `{ csrfToken }` — CSRF-exempt bootstrap (mounted before `requireCsrf`); note envelope from `csrfTokenHandler` is `{ success: true, data: { csrfToken } }` |

### `/api/v1/auth`

| Method & Path | Access | Body | Status / Response `data` |
|---|---|---|---|
| `POST /register` | Public (rate-limited) | `full_name` (2–120), `email` (≤160), `password` (8–128, upper+lower+digit), `confirm_password` (must equal), optional `phone` (≤40), `account_type` (`INDIVIDUAL`/`ORGANIZER`/`CARETAKER`/`INSPECTOR` — **`ADMIN` rejected by Zod**), `terms` (bool) | `201` `{ user, csrfToken }`, sets auth cookies; `409` if email exists; logs `REGISTER` |
| `POST /login` | Public (rate-limited) | `{ email, password }` | `200` `{ user, csrfToken }`, sets auth cookies; `401` bad credentials, `403` disabled account |
| `POST /logout` | CSRF (no auth required) | — | Revokes current refresh token hash if cookie present; clears `tp_access`, `tp_refresh`, `tp_csrf`; `200` `{ null }` (`data: null`) |
| `POST /refresh` | Refresh cookie + CSRF | — | Rotates refresh token and CSRF; returns `200` `{ csrfToken }`; `401` if missing/revoked/expired token (replay of rotated token → `401`, no family-wide revocation) |
| `GET /me` | Auth | — | `{ user }` with `{ user_id, full_name, email, phone, role, profile_image, created_at, preferences, is_active }` |
| `POST /forgot-password` | Public (rate-limited) | `{ email }` | Always `200` (anti-enumeration). `data = { configured: false }` (+ `devToken` only when `NODE_ENV !== "production"` and email exists). Production message honestly states email delivery is not configured and to contact an administrator |
| `POST /reset-password` | Public (rate-limited) | `{ token, password }` | `200` `data: null`. Token valid 30 minutes, single-use (`:used` marker); updates bcrypt hash and revokes **all** user refresh tokens; `400` on invalid/used/expired token or weak password |

### `/api/v1/users`

| Method & Path | Access | Body / Query | Response `data` / Notes |
|---|---|---|---|
| `GET /lookup?q=` | Auth | `q` (≥2 chars) | Up to 20 active users `{ user_id, full_name, role }` for pickers |
| `GET /me` | Auth | — | `{ user }` (includes `is_active`, `preferences`) |
| `PUT /me` | Auth | `full_name` (2–120, optional in partial update), `phone` (≤40), `profile_image` (URL or `""` → `NULL`) | `{ user }`. Uses `COALESCE` — passing `null` for `full_name`/`phone` keeps existing value |
| `PUT /me/preferences` | Auth | Non-array object of preferences | **Replaces entire `preferences` JSONB** (serialized up to 5000 chars). Clients must send the merged object (as `settings.js` does) |
| `PUT /me/password` | Auth | `{ current_password, new_password, confirm_password }` | `200` `data: null` (`"Password updated"`). `new_password` 8–128 upper/lower/digit and must match `confirm_password`; wrong `current_password` → `400`. Updates hash and revokes all other refresh tokens **except** caller's current refresh session (or all sessions if no refresh cookie) |
| `GET /` | Global `ADMIN` | `q?` | Up to 200 users `{ users }` (no password hashes). **No frontend screen calls this** (API-only admin user management) |
| `GET /:id` | Self or global `ADMIN` | — | `{ user }` |
| `PUT /:id` | Global `ADMIN` | `{ role?, is_active? }` | Updates role/active status, logs `ADMIN_UPDATE`; `400` if an admin tries to demote or deactivate their own account |

---

## 5. Projects, Sites, and Membership

### `/api/v1/projects`

| Method & Path | Access | Body / Query | Response `data` / Notes |
|---|---|---|---|
| `GET /` | Public | `q`, `status`, `visibility` (honored for global `ADMIN` or `mine=true` depending on filters), `mine=true`, `from`, `to`, `sort` (`newest`, `oldest`, `name_asc`, `name_desc`, `start_asc`, `start_desc`), `page`, `pageSize` | `{ projects, total, page, pageSize }`. Anonymous sees `PUBLIC` only; non-admin sees `PUBLIC` + organized + member projects (or `mine=true` restricts to organized/member); `organizer_name` masked per privacy preference |
| `POST /` | Auth (`INDIVIDUAL`, `ORGANIZER`, `ADMIN` roles) | `project_name` (2–160), optional `description` (≤5000), `start_date`, `end_date`, `target_tree_count` (int ≥0), `location` (≤300), `visibility` (`PUBLIC`/`PRIVATE`, default `PRIVATE`), `status` (`PLANNED`/`ACTIVE`/`COMPLETED`/`ARCHIVED`, default `ACTIVE`), `image_url` (URL or `""`) | `201` `{ project }`. Sets `organizer_id = req.user`, auto-inserts creator into `project_members` as `ORGANIZER` |
| `GET /:id` | Public (`canAccessProject`) | — | `{ project, role }` (role is caller's project role or `null`; private non-member → `401`/`403`/`404`). `project` includes `site_count`, `tree_count`, and `organizer_name` (masked unless `privacy_public_name === true` or viewer is insider) |
| `PUT /:id` | Org role | Partial `projectSchema` (`""` converted to `null` for provided nullable fields) | `{ project }` |
| `DELETE /:id` | Org role | — | `200` `data: null` (`"Project archived"`); sets `status = 'ARCHIVED'` (soft archive, no row delete) |
| `GET /:id/members` | Auth + project role (member/organizer/admin) | — | `{ members }` (public non-members → `403`) |
| `POST /:id/members` | Org role | `{ user_id }` **or** `{ email }`, optional `role` in `MEMBER`, `ORGANIZER`, `CARETAKER`, `INSPECTOR`, `ADMIN` (default `MEMBER`) | `201` `{ member }`. Upserts on `UNIQUE(project_id,user_id)`; `404` if email not registered; sends `PROJECT_INVITATION` notification |
| `DELETE /:id/members/:userId` | Org role | — | `200` `data: null` (`"Member removed"`). Removing primary `organizer_id` blocked with `400` |
| `GET /:id/sites` | Public (`canAccessProject`) | — | `{ sites }` |
| `POST /:id/sites` | Org role | `site_name` (2–160), optional `address` (≤500), `latitude` (-90..90), `longitude` (-180..180) | `201` `{ site }` |

### `/api/v1/sites`

| Method & Path | Access | Body | Response / Notes |
|---|---|---|---|
| `GET /:id` | Public (`canAccessProject`) | — | `{ site }` (`200`); private non-member `401`/`403`, missing `404` |
| `PUT /:id` | Org role | Partial `siteSchema` | `{ site }` |
| `DELETE /:id` | Org role | — | `200` `data: null` (`"Site deleted"`); **`409`** if trees still reference this site (application pre-check) |

---

## 6. Trees, Replacements, and Inspections

### `/api/v1/trees`

Tree list visibility (`GET /trees`): anonymous sees trees on `PUBLIC` projects; non-admin authenticated users see `PUBLIC` projects + projects they organize or belong to + trees where `caretaker_id = self`; global `ADMIN` sees all.

| Method & Path | Access | Body / Query | Response `data` / Notes |
|---|---|---|---|
| `GET /` | Public | `q`, `species`, `project_id`, `site_id`, `status`, `caretaker_id`, `sort` (`planted_date_asc`, `planted_date_desc`, `code_asc`, `code_desc`, `status_asc`, `created_desc`, default `planted_date DESC, created_at DESC`), `page`, `pageSize` (max 100) | `{ trees, total, page, pageSize }`. `caretaker_name` masked to `"Assigned Caretaker"` for non-privileged viewers (when assigned) |
| `POST /` | Member role (`ADMIN`/`ORGANIZER`/`MEMBER`) | `site_id` (UUID, required), `planted_date` (required), optional `species_name` (≤120), `common_name` (≤120), `caretaker_id` (UUID/`""`/null), `current_status`, `latitude`, `longitude`, `remarks` (≤2000) | `201` `{ tree }`. Generates `tree_code` `TP-YYYY-NNNNNN` in transaction via `tree_code_seq`; default `current_status = 'NEEDS_INSPECTION'`; logs `REGISTER` |
| `GET /:id` | Public on PUBLIC projects; member/organizer/global admin/assigned tree caretaker on private | — | `{ tree, access_role, latest_inspection, previous_height_cm, growth_cm, photos, tasks, replacements, original_tree }`. Non-privileged viewers get `caretaker_name` masked and **`tasks: []`** |
| `PUT /:id` | Org role | Partial `treeSchema` (`site_id` in body is ignored by SQL update) | `{ tree }`. `COALESCE` on text fields; omitted `caretaker_id` preserves, `null`/`""` clears; `current_status` change logs `STATUS_CHANGE` |
| `POST /:id/replacements` | Org role | `{ planted_date` (required, `400` if missing`), species_name?, common_name?, caretaker_id?, latitude?, longitude?, remarks? }` | `201` `{ tree }`. Inherits site/species/common/caretaker defaults, sets `replacement_of` to original `tree_id`, status `NEEDS_INSPECTION`, logs `REPLACEMENT_REGISTERED` on original tree |
| `GET /:id/inspections` | Public on PUBLIC projects; authorized viewers otherwise | — | `{ inspections }`. Non-privileged viewers see **`APPROVED` only** and `inspector_name` masked to `"Inspector"` |
| `GET /:id/photos` | Same tree access | — | `{ photos }` |
| `GET /:id/history` | Same tree access | — | `{ history }` — merges `activity_logs`, inspections (`APPROVED` only for non-privileged), and completed `care_tasks`, sorted `created_at DESC` |

`GET /trees/:id` `growth_cm` = difference between the two most recent `APPROVED` inspection heights (`previous_height_cm` and latest height) when available.

### `/api/v1/inspections`

List visibility (`GET /inspections`): anonymous sees `PUBLIC` projects with `review_status='APPROVED'`; non-admin sees (`PUBLIC` + `APPROVED`) OR projects they organize / are a `project_members` row of / inspections they submitted (`inspector_id=self`) / trees assigned to them (`caretaker_id=self`); global `ADMIN` sees all. `inspector_name` is masked to `"Inspector"` for viewers who are not project members/privileged.

| Method & Path | Access | Body / Query | Response `data` / Notes |
|---|---|---|---|
| `GET /` | Public | `tree_id`, `project_id`, `review_status`, `inspector_id`, `condition`, `from`, `to`, `q`, `page`, `pageSize` (default 50, max 200) | `{ inspections, total, page, pageSize }` ordered `inspection_date DESC, created_at DESC`. Each row includes `can_review` (boolean: `true` for global `ADMIN`/`INSPECTOR`, primary organizer, or project `ORGANIZER`/`ADMIN` role member) |
| `POST /` | Project `ADMIN`/`ORGANIZER`/`MEMBER`, assigned tree caretaker, or global `INSPECTOR` | `tree_id` (UUID), `condition` (required `tree_status` enum), optional `inspection_date`, `height_cm` (≥0), `trunk_girth_cm` (≥0), `leaf_condition`/`soil_condition`/`watering_condition` (≤60), `remarks` (≤2000), `latitude`, `longitude`, `idempotency_key` (≤80) | `201` `{ inspection }`. Project `ADMIN`/`ORGANIZER` role or global `INSPECTOR` → auto-`APPROVED` (`reviewed_by/at` set, tree `current_status = condition`). Otherwise `SUBMITTED` and tree → `UNDER_REVIEW`, notifies organizer `INSPECTION_SUBMITTED`. Logs `INSPECTION`. **Idempotency**: duplicate `(inspector_id, idempotency_key)` returns `200` `{ inspection, deduplicated: true }` |
| `GET /:id` | Public if `APPROVED` on PUBLIC project; insiders/privileged/submitter/tree caretaker otherwise | — | `{ inspection, photos }`. `inspector_name` masked to `"Inspector"` when caller is not an insider. Public `APPROVED` details viewable anonymously; `SUBMITTED`/private non-member → `401`/`403` |
| `PUT /:id` | Inspection owner or global `ADMIN` | Editable fields: `condition`, `height_cm`, `trunk_girth_cm`, `leaf_condition`, `soil_condition`, `watering_condition`, `remarks` | `{ inspection }`. `APPROVED` inspections editable **only by global `ADMIN`**. Does **not** change tree `current_status` (resubmit/review applies status) |
| `POST /:id/submit` | Owner or global `ADMIN` | — | `200` `data: null` (`"Inspection submitted for review"`). Sets `SUBMITTED` (not allowed on `APPROVED`), tree → `UNDER_REVIEW`, notifies organizer `INSPECTION_SUBMITTED` |
| `POST /:id/review` | Global `ADMIN`, project `ORGANIZER` or `ADMIN` role (`access.role`), or global `INSPECTOR` | `{ decision: "APPROVED" \| "REJECTED" \| "FLAGGED" }` (`review_status` accepted as alias) | `200` `data: null` (`"Inspection approved"`, etc.). On `APPROVED`, tree `current_status` set to latest `APPROVED` inspection `condition` (ordered `inspection_date DESC LIMIT 1`). Logs `INSPECTION_REVIEW`; notifies inspector `INSPECTION_REVIEWED` when reviewer ≠ inspector |

---

## 7. Maintenance Tasks (`/api/v1/tasks`)

List visibility (`GET /tasks`): global `ADMIN` sees all tasks; non-admin users see tasks where `assigned_to = self` OR they organize the project OR they hold a `project_members` row for the project. Non-admin caretakers who are not project members only see tasks assigned directly to them.

| Method & Path | Access | Body / Query | Response `data` / Notes |
|---|---|---|---|
| `GET /` | Auth | `status`, `assigned_to`, `tree_id`, `project_id`, `overdue=true`, `q`, `page`, `pageSize` (default 50, max 200) | `{ tasks, total, page, pageSize }` ordered `due_date ASC NULLS LAST, created_at DESC`, with computed `is_overdue` |
| `POST /` | Member role (`ADMIN`/`ORGANIZER`/`MEMBER` on project) | `tree_id` and/or `project_id` (at least one required; must belong to same project if both), optional `assigned_to` (UUID/null), `task_type` (`task_type` enum, default `OTHER`), `description` (≤2000), `due_date`, `idempotency_key` (≤80) | `201` `{ task }`; `403` for non-member caretakers trying to create tasks. Sends `TASK_ASSIGNED` notification if `assigned_to` set. Duplicate `(created_by, idempotency_key)` → `200` `{ task, deduplicated: true }` |
| `GET /:id` | Auth and (`global ADMIN` or `task.assigned_to === self` or `task.created_by === self` or any `access.role` on the task's project) | — | `{ task }` (`404` if task missing, `403` if not permitted) |
| `PUT /:id` | Manager (`canManageTask`: global `ADMIN`, `created_by=self`, or project `ORGANIZER`/`ADMIN` role) **or assignee** | Manager: `description`, `task_status`, `task_type`, `due_date`, `assigned_to`. Assignee only: `description`, `task_status` | `{ task }`. `CANCELLED` status changes require manager (`403` for assignee); `CANCELLED` → `COMPLETED` blocked (`400`). `completed_at` set on `COMPLETED`, cleared otherwise. Notifies `TASK_ASSIGNED` on manager reassignment |
| `POST /:id/complete` | Manager or assignee | Optional `{ notes }` (appended to `description` after `" \| Note: "`) | `{ task }` `200`. Already `COMPLETED` → `200` idempotent; `CANCELLED` → `400` |
| `POST /:id/cancel` | Manager only | — | `{ task }` with `task_status = 'CANCELLED'` |

---

## 8. Uploads (`/api/v1/uploads`)

Images are streamed from Multer `memoryStorage` (max **5 MB**, 1 file, field name **`image`**) to **Cloudinary**. Nothing is written to local disk.

Validation order (important for predictable status codes):

1. CSRF check (`requireCsrf` on `/api/v1`) and `requireAuth` → `403` on bad CSRF, `401` if unauthenticated.
2. Multer size/count check → `LIMIT_FILE_SIZE` (>5 MB) or extra files returns `400` `"Image exceeds 5MB size limit"`.
3. File presence (`400` `"No image file provided (field name: image)"`) and **magic-byte check** (`detectImageType` verifies JPEG `FF D8 FF`, PNG `89 50 4E 47`, or WebP `RIFF....WEBP` bytes — invalid content rejected `400` `"Unsupported or invalid image content..."`).
4. Target permission check for tree photos (default purpose, i.e., `purpose` is neither `profile` nor `project`): `tree_id` required (`400`), tree must exist (`404`), and caller must have project membership/organizer role (`access.role`) OR be the tree's `caretaker_id` OR have global role `INSPECTOR` (otherwise `403 "Forbidden"`). For `purpose=profile` and `purpose=project` there is no additional target check here (any authenticated user can upload an image for themselves or to attach later); attaching `image_url` to a project still requires org role on `PUT /projects/:id`.
5. Cloudinary configuration check: if `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, or `CLOUDINARY_API_SECRET` is unset → **`503`** `"Image storage (Cloudinary) is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET environment variables."` (checked **after** file and RBAC validation, so invalid files always fail with `400` and unauthorized tree photos with `403`).
6. Cloudinary SDK `upload_stream` (`folder` = `${CLOUDINARY_FOLDER || "treeproof"}` plus `/profiles` for `purpose=profile`, `/projects` for `purpose=project`, or base folder for tree photos; `resource_type: "image"`, `overwrite: false`); provider failure → `502` `"Cloudinary storage upload failed: ..."`.

| Method & Path | Access | Form fields / Body | Response `data` |
|---|---|---|---|
| `POST /images` | Auth (tree-photo RBAC above) | Multipart `image` file; optional fields `purpose` (`profile`, `project`, or omit/other for tree photo), `tree_id`, `inspection_id`, `latitude`, `longitude` | Profile (`purpose=profile`): `201` `{ profile_image, public_id }` and updates `users.profile_image`. Project (`purpose=project`): `201` `{ image_url, public_id }` (caller saves `image_url` on project via `POST`/`PUT /projects`). Tree photo: inserts `tree_photos` row, `201` `{ photo }` |
| `DELETE /:id` | Uploader (`uploaded_by=self`), project `ORGANIZER`, or global `ADMIN` | — | `200` `data: null` (`"Photo deleted"`). Deletes `tree_photos` row after calling `cloudinary.uploader.destroy(public_id)` if Cloudinary is configured |

---

## 9. Analytics (`/api/v1/analytics`)

All endpoints honor scope (`buildScopeWhere`): anonymous → `PUBLIC` projects only; non-admin → `PUBLIC` + organized + member + trees where `caretaker_id=self`; global `ADMIN` → everything. Optional `project_id` query param narrows scope.

| Method & Path | Access | Query | Response `data` |
|---|---|---|---|
| `GET /dashboard` | Public | `project_id?` | `{ stats, charts: { species, monthly_planting, inspection_activity, growth_trends }, project_comparison, recent: { projects, trees, inspections } }`. `stats` adds `pending_inspections` and `overdue_tasks` (`0` for anonymous). `project_comparison` and `recent.projects` are `[]` for anonymous users |
| `GET /projects/:id` | Public (`canAccessProject`) | — | `{ stats, species, sites }` |
| `GET /survival` | Public | `project_id?` | `{ stats }` (`original_planted`, `living_original`, `dead_original`, `missing_original`, `needs_attention_original`, `unknown_unconfirmed`, `replacement_trees`, `living_replacement`, `survival_rate`) |
| `GET /species` | Public | `project_id?` | `{ species: [{ species, count, original_count }] }` |
| `GET /maintenance` | Auth | — | `{ maintenance: { total_due, completed, overdue, completion_rate, reporting_period } }` (excludes `CANCELLED` tasks) |

---

## 10. Reports (`/api/v1/reports`)

All endpoints return one of four formats selected by `?format=`:

- `json` (default): `{ "success": true, "message": "...", "data": { "rows": [...], "meta": {...} } }`
- `csv`: `text/csv` download with `Content-Disposition: attachment; filename="..."` and leading UTF-8 BOM (`\uFEFF`) for spreadsheet compatibility.
- `pdf`: `application/pdf` binary generated with PDFKit.
- `html`: printable HTML document referencing `/api/v1/reports/print-helper.js` (works when opened from the same origin; contains no inline scripts so it complies with CSP).

`?project_id=<uuid>` filters non-project-specific reports.

| Method & Path | Access | Notes | Rows limit |
|---|---|---|---|
| `GET /projects/:id` | Public (`canAccessProject`) | Project summary meta (`organizer` name respects privacy preference) + tree rows | Project trees |
| `GET /plantation` | Public | Plantation registry; optional `cohort=ORIGINAL` or `cohort=REPLACEMENT` | 10,000 |
| `GET /survival` | Public | Survival summary/rows for scope | Scoped aggregate rows |
| `GET /inspections` | Public | Anonymous: `APPROVED` only, `inspector_name` masked. Logged-in: `APPROVED` plus inspections on projects they organize/are member/inspector/tree caretaker on | 5,000 |
| `GET /maintenance` | **Auth** (`requireAuth`) | Care task maintenance report (respects role scope) | 5,000 |
| `GET /species` | Public | Species distribution report | Scoped rows |
| `GET /replacements` | Public | Replacement trees with links to original `tree_code` | Scoped rows |
| `GET /print-helper.js` | Public | Static JS (`res.type("application/javascript")`) attaching the print click handler for HTML reports; CSRF-exempt GET | — |

---

## 11. Notifications (`/api/v1/notifications`)

All endpoints require `requireAuth`. Users only read/mark their own notifications.

| Method & Path | Body | Response `data` |
|---|---|---|
| `GET /` | — | `{ notifications, unread_count }` — latest 50 notifications for `req.user` ordered newest first, plus total unread count |
| `POST /read-all` | — | Marks all caller's unread notifications `is_read = TRUE`; `200` |
| `POST /:id/read` | — | Marks one of caller's notifications read via `WHERE notification_id=$1 AND user_id=$2`; always returns `200` `data: null` `"Marked as read"` (already-read or non-owned IDs are an idempotent no-op, not `404`) |

Notification `type` values emitted at runtime: `TASK_ASSIGNED`, `MAINTENANCE_DUE`, `TASK_OVERDUE`, `INSPECTION_REMINDER`, `INSPECTION_SUBMITTED`, `INSPECTION_REVIEWED`, `PROJECT_INVITATION` (the demo seeder also inserts a sample `WELCOME` row). There is **no email or SMS delivery endpoint**; in-app only.

---

## 12. Example Session with `curl` (Windows PowerShell compatible via curl.exe)

```bash
# 1. Bootstrap CSRF cookie and token (cookie jar saved to cookies.txt)
curl -c cookies.txt -b cookies.txt http://localhost:4000/api/v1/auth/csrf

# Copy "csrfToken" from the JSON response into TP_CSRF, then log in:
curl -c cookies.txt -b cookies.txt -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -H "x-csrf-token: $TP_CSRF" \
  -d '{"email":"organizer@treeproof.local","password":"Password123!"}'

# Subsequent requests use cookies.txt and the rotated csrfToken from login response:
curl -b cookies.txt "http://localhost:4000/api/v1/projects?mine=true&page=1&pageSize=20"

# Logout (CSRF header still required):
curl -b cookies.txt -c cookies.txt -X POST http://localhost:4000/api/v1/auth/logout \
  -H "x-csrf-token: <current-csrfToken>"
```
