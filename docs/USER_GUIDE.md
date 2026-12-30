# TreeProof User Guide

TreeProof helps organizations and individuals register planted trees with permanent Tree IDs (`TP-YYYY-000001`), track their survival and health through field inspections, assign and complete maintenance tasks, review inspection evidence, visualize growth on maps and charts, and export reports.

- **Where to open it:** run the backend (`npm start` inside `backend/`, or `docker compose up -d`) and visit **http://localhost:4000** in a modern browser (Chrome, Edge, Firefox, Safari).
- **Do not open HTML files directly via `file://`** or `npx serve frontend` — pages load data from `/api/v1` on the same Express origin.
- **Sample data notice:** all pre-loaded accounts and projects have "Sample" names and descriptions so demo records are easy to distinguish from real data. Delete or stop seeding them before using TreeProof for real field operations.

Related docs: [`INSTALLATION.md`](./INSTALLATION.md) (setup) · [`API.md`](./API.md) (REST reference) · [`KNOWN_LIMITATIONS.md`](./KNOWN_LIMITATIONS.md) (current boundaries).

---

## 1. Accounts, Roles, and Sample Logins

### Sample accounts (local development only)

All five sample accounts use password **`Password123!`** (bcrypt-hashed; never stored in plain text):

| Email | Role | Best used for trying… |
|---|---|---|
| `admin@treeproof.local` | `ADMIN` | Seeing all projects (public and private), reviewing any inspection, managing all tasks |
| `organizer@treeproof.local` | `ORGANIZER` | Creating/editing projects, adding sites & members, registering/replacing trees, reviewing project inspections |
| `organizer2@treeproof.local` | `ORGANIZER` | Organizing the PRIVATE Sample Coastal Shelterbelt Pilot |
| `caretaker@treeproof.local` | `CARETAKER` | Viewing assigned trees, starting/completing assigned maintenance tasks, submitting field inspections that go to `SUBMITTED` review |
| `inspector@treeproof.local` | `INSPECTOR` | Conducting inspections that are auto-`APPROVED` and reviewing others' submitted inspections |

To create your own account, click **Register** on the landing page or open `register.html`. **You cannot self-register as `ADMIN`** — the registration form and backend both restrict self-selected roles to `INDIVIDUAL`, `ORGANIZER`, `CARETAKER`, and `INSPECTOR`. Only an existing `ADMIN` can promote an account to `ADMIN` (via `PUT /api/v1/users/:id`; see note below).

### What each role can do

| Capability | Public visitor (not signed in) | `INDIVIDUAL` | `ORGANIZER` (global role) | `CARETAKER` | `INSPECTOR` (global) | `ADMIN` (global) |
|---|---|---|---|---|---|---|
| Browse `index.html`, public stats, public projects grid | Yes | Yes | Yes | Yes | Yes | Yes |
| Sign in / register / request password reset token | Yes | — | — | — | — | — |
| Open workspace pages (dashboard, trees, map, reports, etc.) | Redirected to login | Yes (scoped data) | Yes (scoped data) | Yes (scoped data) | Yes (scoped data) | Yes (all data) |
| Create a project | No | **Yes** (becomes its organizer) | **Yes** | **No** (page shows warning) | **No** | **Yes** |
| Edit/archive a project, manage its sites & members | No | Only if project `ORGANIZER` role | Own projects (or if given project `ORGANIZER` role) | Only if given project `ORGANIZER` role | Only if given project `ORGANIZER` role | Yes |
| Register a tree on a project | No | If project member (`MEMBER`/`ORGANIZER` role) | Own/member projects | Only if also a project `MEMBER` (care tasks/inspections do not require `MEMBER`) | Only if also a project `MEMBER` | Yes |
| Edit tree details / register a replacement | No | Only if project `ORGANIZER` or `ADMIN` role | Projects with `ORGANIZER`/`ADMIN` project role | Only if project `ORGANIZER` or `ADMIN` role | Only if project `ORGANIZER` or `ADMIN` role | Yes |
| Submit a tree inspection | No | If project `MEMBER`+ (auto-`APPROVED` if project `ORGANIZER`/`ADMIN` role; `SUBMITTED` if plain `MEMBER`) | Auto-`APPROVED` on own/member projects where project role is `ORGANIZER`/`ADMIN` (plain `MEMBER` → `SUBMITTED`) | **Yes** on assigned trees or member projects (`SUBMITTED` unless project role is `ORGANIZER`/`ADMIN`) | **Yes** on any tree (**auto-`APPROVED`**) | Yes (auto-`APPROVED`) |
| Review inspections (`APPROVED` / `REJECTED` / `FLAGGED`) | No | If project `ORGANIZER` or `ADMIN` role (incl. projects they own) | Own projects & projects where project role is `ORGANIZER`/`ADMIN` | If project `ORGANIZER` or `ADMIN` role | **Yes** (any inspection) | **Yes** (any inspection) |
| Create maintenance tasks | No | If project `MEMBER`+ | Own projects | Only if project `MEMBER` (not just caretaker assignment) | Only if project `MEMBER` | Yes |
| Complete / update assigned tasks | No | Assigned tasks you can manage/be assigned | Yes on scoped tasks | **Assigned to them** (cannot cancel) | Assigned to them | Yes |
| Cancel a task | No | Creator or project `ORGANIZER`/`ADMIN` role | Yes on managed tasks | Only if task creator or project `ORGANIZER`/`ADMIN` role | Only if creator or project `ORGANIZER`/`ADMIN` role | Yes |
| Upload tree photos | No | Project `MEMBER`+, tree caretaker | Own projects / assigned | Assigned trees | Any tree (global inspector) | Yes |
| Manage user roles / deactivate accounts | No | No | No | No | No | **REST API only** (no admin user-management screen in UI) |

> **Two layers of protection:** the interface hides/disables buttons that don't apply to your role, and **every** API endpoint independently enforces authorization on the server. Hiding a button is for usability; the server check is the security boundary.

---

## 2. The 16 Pages at a Glance

TreeProof is a 16-page application: **3 public-shell pages** (`index.html`, `login.html`, `register.html`) and **13 workspace-shell pages** that require an active signed-in session.

> **What can an unauthenticated visitor see?** `index.html` shows live public statistics, searchable public projects, and FAQs without signing in. Workspace pages such as `projects.html`, `trees.html`, or `map.html` show the signed-in app shell and therefore **redirect anonymous visitors to `login.html?next=<page>`** (and return you to that page after login). Separately, the underlying public JSON APIs and public report URLs (`/api/v1/projects`, `/api/v1/trees`, `APPROVED` public inspections, `/api/v1/analytics/survival`, public `/api/v1/reports/*?format=csv`) are accessible without login for developers/integrations.

| # | Page file | Shell | Who can open | Main purpose |
|---|---|---|---|---|
| 1 | `index.html` | Public | Everyone | Landing page, live public survival stats, public project search, FAQs |
| 2 | `login.html` | Public | Everyone | Sign in, request/complete password reset, redirect back via `?next=` |
| 3 | `register.html` | Public | Everyone | Create a non-admin account |
| 4 | `dashboard.html` | App | Signed-in roles | KPI summary cards, charts, recent trees/projects/inspections |
| 5 | `projects.html` | App | Signed-in roles | Browse/search/filter projects; details, sites, members modals |
| 6 | `create-project.html` | App | `INDIVIDUAL`, `ORGANIZER`, `ADMIN` (page warns others) | Create a new plantation project |
| 7 | `trees.html` | App | Signed-in roles | Searchable/filterable tree registry with pagination |
| 8 | `add-tree.html` | App | Members of chosen project (`edit` mode: org role) | Register a new tree, or edit an existing tree (`?edit=<treeId>`) |
| 9 | `tree-details.html` | App | Signed-in users with tree access | Full tree lifecycle, photos, inspections, history, replacements, tasks |
| 10 | `inspections.html` | App | Signed-in roles | Inspection list, new inspection modal (draft/queue/submit), review |
| 11 | `tasks.html` | App | Signed-in roles | Maintenance task board, status updates, offline sync |
| 12 | `map.html` | App | Signed-in roles | Interactive Leaflet/OpenStreetMap view of trees |
| 13 | `analytics.html` | App | Signed-in roles | Survival statistics, species/planting/inspection/growth/comparison charts |
| 14 | `reports.html` | App | Signed-in roles | Preview and export 7 report types (CSV, PDF, printable HTML, JSON) |
| 15 | `profile.html` | App | Signed-in roles | Edit name/phone/photo, change password |
| 16 | `settings.html` | App | Signed-in roles | Theme, notification/privacy/language flags, API base, offline data |

### App shell navigation (pages 4–16)

- **Sidebar (desktop):** dark-green fixed sidebar (`#176B3A`) with Workspace links (Dashboard, Projects, Trees, Inspections, Maintenance, Map, Analytics, Reports, Profile, Settings) and a Public link back to the Landing Page. `+ Add Tree` quick button in the top bar appears for `ADMIN`, `ORGANIZER`, and `INDIVIDUAL`.
- **Mobile navigation:** below tablet width the sidebar slides off-canvas. Tap the **hamburger (☰)** button to open/close it; tap the dimmed overlay to dismiss it. Tables transform into stacked label/value cards using `data-label` headers so there is no sideways scrolling.
- **Notification bell (🔔):** shows a red badge with your unread count (hidden when `0`). Click to open the dropdown: **Mark all read**, per-item mark read, and **Open** links that jump to the related page (task, tree, project, or inspection) and mark that notification read. The bell refreshes when you open it and on page load.
- **Online / Offline badge:** top bar shows a green **Online** badge or amber **Offline** badge based on browser connectivity, plus a yellow sync banner when offline changes are queued or being synced. Reconnecting to the internet automatically triggers a background `syncQueue()` pass.
- **Logout:** click **Logout** (top right). If you have unsent offline items in your queue, TreeProof asks for confirmation first because **unsynced offline changes on this device will be discarded**. It then calls `/auth/logout` (revoking the refresh token on the server), removes the cached offline profile from `localStorage`, and clears IndexedDB cached records, queue, and drafts.

---

## 3. Page-by-Page Guide

### 1. Landing Page (`index.html`) — Public

- Displays TreeProof's mission, feature overview, FAQ accordion (click a question to expand/collapse), and navigation links to Sign in and Register. On narrow screens use the public menu button to expand/collapse the nav links.
- **Live public impact cards** load from `/api/v1/analytics/survival` scoped to public projects: *Original Trees (Public)*, *Living Original Trees*, *Original Survival Rate* (explicitly labelled "Replacements excluded"), and *Replacement Trees* ("Tracked separately").
- **Public projects section** lists up to 6 public projects with a search box; cards show project name, status badge, description, location, and `registered / target` tree counts. Organizer names follow the organizer's public-name privacy preference (default `"Organizer"`).

### 2. Login (`login.html`) — Public

- Sign in with **email** and **password**. On success you are sent to the `?next=` query value if present, otherwise `dashboard.html` (400 ms after "Login successful").
- Optional **Remember me** checkbox stores **only your email address** in `localStorage` (`tp_remember_email`) to pre-fill the email field next time — never passwords or tokens.
- Opening `login.html` while already signed in does not auto-redirect; submitting the form signs in as the entered account.
- **Forgot password:** click the forgot-password link on `login.html` to open the **"Reset your password"** modal, enter your email, and click **Generate Reset Token**.
  - The page explicitly warns: **"Email delivery is not configured on this server - no email was sent."**
  - **Development (`NODE_ENV !== "production"`):** the development reset token is pre-filled into the token field (valid **30 minutes**, single-use). Enter a strong new password (min 8 chars with uppercase, lowercase, and number) and click Reset.
  - **Production:** no token is returned or shown — contact your administrator to reset your password (see Known Limitations).

### 3. Register (`register.html`) — Public

- Fields: **Full name** (2–120 chars), **Email**, optional **Phone**, **Account type** (`Individual`, `Organizer`, `Caretaker`, `Inspector` — no `Admin` option), **Password**, **Confirm password**, and a **Terms acceptance checkbox** (required by the form: `terms` is marked optional in the server Zod schema, but `auth.js` blocks form submission until you accept).
- A live **password strength meter** (`#pw-bar` / `#pw-hint`) scores length and character variety and explicitly flags whether the password meets minimum requirements.
- Password rules: 8–128 characters, at least one uppercase letter, one lowercase letter, and one digit; both password fields must match.
- Successful registration signs you in immediately and opens the dashboard (`INDIVIDUAL` by default if no type selected).

### 4. Dashboard (`dashboard.html`) — Signed-in

- Scoped to what your account can access: public projects plus projects you organize/join plus trees assigned to you (all projects for `ADMIN`).
- Shows summary KPI cards (originals, living originals, survival rate, replacements, pending inspections, overdue tasks where applicable) and **Chart.js charts** (plantation/species breakdown, monthly planting, inspection activity, growth, etc. depending on scope data).
- Recent sections list recent trees, inspections, and (for signed-in users) projects with links to their detail views.
- If charts are blank while offline, remember Chart.js loads from `cdn.jsdelivr.net` and needs internet connectivity.

### 5. Projects (`projects.html`) — Signed-in

- Filter and sort projects by search text (`q` matches name/description/location), status, "My projects" (`mine=true`), and sort order (newest, oldest, name A–Z/Z–A, start date). Results are paginated.
- **Project Details modal:** clicking a project loads its details, sites, and (if you are a member/organizer) its member roster. Depending on your project role you will see actions to:
  - **Edit project** (org role `ADMIN`/`ORGANIZER`): update name, description, dates, target count, location, visibility (`PUBLIC`/`PRIVATE`), and status (`PLANNED`, `ACTIVE`, `COMPLETED`, `ARCHIVED`).
  - **Archive project** (org role): soft-archives (`status = 'ARCHIVED'`) rather than permanently deleting trees/inspections.
  - **Manage sites** (org role): add sites (name, address, latitude/longitude). Deleting a site is rejected (`409`) if trees are registered under it.
  - **Manage members** (org role): add a member by registered **email** (must already have an account — `404` otherwise) and choose their project role (`MEMBER`, `CARETAKER`, `INSPECTOR`, `ORGANIZER`, or `ADMIN`), or remove members. Removing the primary organizer is blocked. Added members receive a `PROJECT_INVITATION` in-app notification.

### 6. Create (or Edit) Project (`create-project.html`) — `INDIVIDUAL`, `ORGANIZER`, `ADMIN`

- Fill **Project name** (required, 2–160 chars), description, start/end dates, target tree count (non-negative integer), location (`≤300` chars), visibility (`PUBLIC` to include in public statistics, or `PRIVATE` — default), and status (`PLANNED`, `ACTIVE` — default, `COMPLETED`, `ARCHIVED`). This form does not collect project-level lat/lng (set coordinates per **site**).
- **First plantation site (create mode only, optional):** enter an optional Site name (≥2 chars), site address, latitude/longitude (or click **Use my GPS**). After the project is created, the form posts `POST /projects/:id/sites`; if site creation fails you get an honest note in the success message to add it later from Projects → View Details. Trees cannot be registered until a site exists.
- **Project image (optional):** either choose a JPEG/PNG/WebP file (≤5 MB) to upload via Cloudinary **or** paste an existing `https://` image URL. Uploading a file requires `CLOUDINARY_*` on the server — if unconfigured (`503`) or the upload fails, a warning toast says *"Project image not uploaded: … Continuing with project details."* and **the project is still created/saved without the uploaded banner**.
- If your global role is `CARETAKER` or `INSPECTOR` (and not `?id=` edit mode), the page shows an explanatory warning alert instead of letting you create a project (matching the server's `POST /projects` restriction).
- Creator is automatically added as an `ORGANIZER` member of the new project.
- **Edit mode (`create-project.html?id=<projectId>`):** loads the project (`GET /projects/:id`), pre-fills fields, button reads **Save Changes**, submits `PUT /projects/:id` and redirects to `projects.html?open=<projectId>` (which opens that project's details modal). Allowed for project `ORGANIZER`/`ADMIN` role (server enforces).

### 7. Trees Registry (`trees.html`) — Signed-in

- Search and filter trees by keyword, species, project, status (`ALIVE`, `DEAD`, `MISSING`, `NEEDS_ATTENTION`, `NEEDS_INSPECTION`, `UNDER_REVIEW`), and sort order (planted date, tree code, status).
- Each row/card shows Tree ID (`TP-YYYY-NNNNNN`), species/common name, project and site, planted date, status badge, assigned caretaker name (shown as `"Assigned Caretaker"` if you are not privileged on that tree), and last inspection date.
- **Tree data is cached in IndexedDB** (`trees:list`) when online and offline caching is enabled, so revisiting while offline shows previously loaded records.
- Click a tree to open `tree-details.html?id=<tree_id>` (or tree identifier parameter used by the link).

### 8. Register or Edit a Tree (`add-tree.html`) — Project Members (Edit: Org Role)

Two modes:

- **Register mode (default, or `?project_id=` / `?site_id=` prefill):** choose **Project** (dropdown only lists projects where your project role `my_role` is `ADMIN`, `ORGANIZER`, or `MEMBER`, or all projects for global `ADMIN`) and **Site**, enter **planted date** (required) and **species** (required by form validation), optional common name, assigned **caretaker** (user lookup), initial status, and remarks. Tree ID is generated on the **server** in a transaction (`TP-` + current year + 6-digit sequence). You never type the Tree ID yourself.
- **GPS helpers:** selecting a site pre-fills empty latitude/longitude with the site centre coordinates (editable), and **Use my GPS** (`bindGeolocationButton`) fills your browser's geolocation if you grant permission.
- **Initial photograph (optional):** if you select a photo file, the tree is saved first (`POST /trees`), then the photo is uploaded in a second request (`POST /uploads/images`). If photo upload fails (for example Cloudinary not configured → `503`), the page clearly warns **"Tree registered, but photo was not uploaded"** with the reason and confirms the tree record itself is saved — you can upload it later from Tree Details.
- **Edit mode (`?edit=<treeId>`):** heading changes to "Edit Tree Record" ("Tree ID and site remain fixed"); submits `PUT /trees/:id` and redirects to `tree-details.html?id=<treeId>`. Server restricts edits to project `ORGANIZER`/`ADMIN` role.

**Replacements are registered from Tree Details, not `add-tree.html`:** open the tree's details page and use **Register Replacement** (top actions) or **+ Register Replacement** (Replacement Information tab), which opens the Replacement modal.

### 9. Tree Details (`tree-details.html?id=<treeId>`) — Signed-in with Tree Access

Layout:

- **Header & KPI strip:** large Tree ID code, current status badge, Original vs Replacement cohort badge, species/common/project/site line, and action buttons (**All Trees**, **Map** linking to `map.html?focus=<treeId>`, **+ Record Inspection**, plus **Edit Tree** and **Register Replacement** only when `userCanManageTree()` — project organizer/admin role). Four KPI cards show *Growth Since Previous Approved* (`growth_cm` with `+` sign, or `-` when fewer than two approved height measurements exist), *Latest Approved Height*, *GPS Coordinates*, and *Planted* date with caretaker name.
- **Six tabs** (deep-linkable with `?tab=` — e.g. `overview`, `inspections`, `photos`, `growth`, `maintenance`, `replacements`):
  1. **Overview:** profile fields, caretaker, remarks, `original_tree` link if this is a replacement, cohort details.
  2. **Inspection History (count):** inspections with condition, height/girth, review status badge, and inspector name (masked to `"Inspector"` for non-privileged viewers). Non-privileged viewers only receive `APPROVED` inspections. **Review buttons** (Approve / Reject / Flag) appear for eligible reviewers (global `ADMIN`, global `INSPECTOR`, or project `ORGANIZER`/`ADMIN` role) and **are hidden once `review_status === "APPROVED"`**.
  3. **Photographs (count):** gallery of `tree_photos`. Authorized users (project `MEMBER`+ role, assigned tree caretaker, global `INSPECTOR`) can upload photos (JPEG/PNG/WebP ≤5 MB via Cloudinary; honest error if Cloudinary unconfigured). Photo owners, project organizers, and admins can delete photos (`DELETE /uploads/:id`).
  4. **Growth History:** height/trunk-girth progression across approved inspections (measurements over time).
  5. **Maintenance History (count):** tasks associated with the tree — `data.tasks` from `GET /trees/:id`, which the server returns as **`[]` for non-privileged viewers** so internal work assignments are not exposed on public trees.
  6. **Replacement Information:** explains the survival rule (living originals ÷ originals × 100; replacements excluded), links to the original tree if this is a replacement, lists `replacements` of this tree, and offers **+ Register Replacement** to organizers. The **Replacement modal** (`openReplacementModal` in `forms.js`) asks for **Planting Date** (required), **Species** (pre-filled from original), **Common Name**, and **Remarks** and posts `POST /trees/:id/replacements` → toast with the new `tree_code`.
- **Tree Lifecycle Timeline card (below tabs):** chronological audit trail (newest events first) combining registrations, status changes, inspections, reviews, replacements, and completed care (`GET /trees/:id/history` — non-privileged viewers only see `APPROVED` inspections in it).

To register a replacement: click **Register Replacement**, fill planting date/notes, submit — the new tree receives its own Tree ID, `replacement_of` pointing to the original, status `NEEDS_INSPECTION`, and its own independent inspection history.

### 10. Inspections (`inspections.html`) — Signed-in

- Filter by search text, project, tree (`?tree_id=` supported), condition, review status (`SUBMITTED`, `APPROVED`, `REJECTED`, `FLAGGED` — the dropdown also lists the schema's legacy `PENDING` enum value, which no write path creates so it matches 0 rows), and date range (`from`, `to`).
- Click **+ New Inspection** (`#btn-new-insp`) to open the inspection modal:
  - Choose a **tree** and observed **condition**, enter height (cm), trunk girth (cm), leaf/soil/watering condition, inspection date, GPS coordinates (optional manual entry), and remarks.
  - **Three ways to save (buttons in modal):**
    1. **Save Draft** (`#insp-draft-btn`): stores form values in IndexedDB `drafts` on this browser only. Nothing is sent to the server; reopening the modal restores your draft.
    2. **Submit** (`#insp-submit-btn`): sends immediately online via `POST /api/v1/inspections`. Submissions by global `ADMIN`, global `INSPECTOR`, or a caller whose **project role** on that tree's project is `ORGANIZER` or `ADMIN` (including the primary organizer even if their global role is `INDIVIDUAL`) are **auto-`APPROVED`** and immediately apply the condition to the tree. Other submitters (plain `MEMBER` project role or assigned tree caretakers who are not project `ORGANIZER`/`ADMIN`) become **`SUBMITTED`**, set the tree's status to `UNDER_REVIEW`, and notify the organizer `INSPECTION_SUBMITTED`.
    3. **Queue Offline** (`#insp-queue-btn`): stores the inspection in IndexedDB `queue` with a unique `idempotency_key` for later sync. Useful offline or when you want to batch field entries.
  - After creating an inspection, uploaded photos (if selected) are sent in a second request to `/uploads/images`; if a photo upload fails, your inspection record is already saved and a warning toast tells you the photo didn't upload.
- **Sync button** on the page syncs queued items and displays a Sync Status / conflict report (see §4).
- **Reviewing (eligible roles):** a **Review** button is shown for non-`APPROVED` rows when `userCanReview(i)` is true — global `ADMIN`, global `INSPECTOR`, or `can_review === true` from the API (primary organizer or project `ORGANIZER`/`ADMIN` role member). Clicking Review opens the inspection detail/review modal with **Approve** (`#rv-approve`), **Reject** (`#rv-reject`), **Flag** (`#rv-flag`), and **Cancel** (`#rv-cancel`). Approving updates the tree's `current_status` to the latest `APPROVED` inspection's condition (ordered by `inspection_date DESC`, falling back to that inspection's condition on creation auto-approve). Inspector is notified `INSPECTION_REVIEWED` when reviewer ≠ inspector.
- **Submitting an earlier saved item:** inspections you own that are not yet `APPROVED` can be edited/submitted (`PUT /inspections/:id` and `POST /inspections/:id/submit`).

### 11. Maintenance Tasks (`tasks.html`) — Signed-in

- Filter by status (`PENDING`, `IN_PROGRESS`, `COMPLETED`, `OVERDUE`, `CANCELLED`), project, tree, overdue-only checkbox, and search text. "Mine" filters (`?mine=true` via URL) are supported.
- **Create task** (project `MEMBER`/`ORGANIZER`/`ADMIN`): choose a tree or project, task type (`WATERING`, `WEEDING`, `SOIL_MAINTENANCE`, `MULCHING`, `TREE_PROTECTION`, `TREE_INSPECTION`, `OTHER`), description, due date, and assignee. Creating a task online notifies the assignee (`TASK_ASSIGNED`). Task creation can also be queued offline (`TASK_CREATE`) with an idempotency key.
- **Actions on each task** (shown according to permissions):
  - **Start / Mark In Progress:** moves `PENDING`/`OVERDUE` task to `IN_PROGRESS` (`PUT /tasks/:id` with `task_status`).
  - **Complete:** marks `COMPLETED`, sets `completed_at` (optional completion notes via API). Already-completed tasks are idempotent. Cancelled tasks cannot be completed (`400`).
  - **Edit / Reassign:** managers (task creator, global `ADMIN`, or project `ORGANIZER`/`ADMIN` role) can change type, due date, or assignee (reassignment to a new assignee sends `TASK_ASSIGNED`). Non-manager assignees can update only `task_status` and `description`.
  - **Cancel:** managers only (assignees who aren't managers get `403`; UI hides/disables it).
- **Offline behavior:** when offline (or when you choose offline queueing where offered), status/description updates are stored as `TASK_UPDATE` items in IndexedDB with the target `task_id` and field patch. Click **Sync Offline (`#btn-sync`)** or reconnect to apply them to the server.

### 12. Plantation Map (`map.html`) — Signed-in

- Uses **Leaflet 1.9.4** (`unpkg.com`) with **OpenStreetMap** raster tiles (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`, max zoom 19). Default view before data loads is India (`[20.5937, 78.9629]`, zoom 5).
- **Toolbar:** project filter dropdown (`?project_id=` URL parameter pre-selects a project), status filter dropdown (all 6 tree statuses), **Show site markers** checkbox (toggles square green `📍` site badges), and **Reset View**.
- **Tree markers:** colored circular markers plotted only for trees with their own non-null `latitude` and `longitude` (up to **500** trees fetched in batches of 100 across 5 pages for the current filter):
  - Alive `#176B3A` (green), Needs attention `#E9A23B` (amber), Under review `#3B82F6` (blue), Needs inspection `#64748B` (slate), Dead `#DC4545` (red), Missing `#991B1B` (dark red).
  - Popups show Tree ID, common/species name, status, replacement flag, planted date, site, project, GPS, and an **Open full tree details →** link to `tree-details.html?id=...`.
  - Trees without GPS coordinates are **not** plotted at site fallback coordinates — the status line above/below the map reports e.g. `"12 tree(s) matched filter; 10 plotted with GPS coordinates (2 without GPS coordinates)"`.
- **Site markers:** square dark-green `📍` badges at site coordinates (loaded for the selected project, or up to the first 15 accessible projects when showing all). Popups show site name, project, address, tree count, and a **View trees at this site →** link to `trees.html?site_id=...`.
- **Deep-link focus:** opening `map.html?focus=<treeId>` (the **Map** button on Tree Details) zooms to that tree (zoom 16) and opens its popup after data loads.
- **Show my location on map (`#map-locate-btn`):** after an explicit `confirm()` dialog and browser geolocation permission, plots a blue dot for your device location and centers the map. Your GPS coordinates are never sent to the TreeProof backend (normal OpenStreetMap tile requests are made to OSM servers to render the tiles).
- **`+ Register Tree`** button in the header appears for global `ADMIN`, `ORGANIZER`, `INDIVIDUAL` and links to `add-tree.html`.
- **Requires internet:** Leaflet script and OSM tiles load from external CDNs (the service worker intentionally does not cache them). If `window.L` does not load within ~6 seconds (100 retries × 60 ms), the map container shows a friendly "Map library could not be loaded" message with a **Retry Loading Map** reload button.

### 13. Analytics (`analytics.html`) — Signed-in

- Presents survival accounting and visual breakdowns using `/api/v1/analytics/*`:
  - **Survival summary:** original trees planted, living originals (`ALIVE` + `NEEDS_ATTENTION`), dead, missing, unconfirmed (`NEEDS_INSPECTION`/`UNDER_REVIEW`), replacement trees (counted separately), and **original survival rate %**.
  - **Charts (Chart.js):** species mix, monthly planting trend, inspection activity over time, height/growth trends from approved inspections, and project comparison (for logged-in users). Project filter (`project_id`) narrows analytics to a single project you can access.
  - Maintenance completion/overdue summary (`/analytics/maintenance`) is available to signed-in users.
- All figures respect your data access scope — users only see analytics for projects they are authorized to view (plus public projects).

### 14. Reports (`reports.html`) — Signed-in (Public Reports Also Exportable via API)

Seven report types are available in the dropdown:

1. **Project Report** (`project` — requires selecting a `project_id`)
2. **Plantation Report** (`plantation` — optional `cohort` filter `ORIGINAL` or `REPLACEMENT`)
3. **Survival Report** (`survival`)
4. **Inspection Report** (`inspections` — non-`APPROVED` rows only appear for users authorized on that project)
5. **Maintenance Report** (`maintenance` — requires signed-in session, scoped to your tasks/projects)
6. **Species Report** (`species`)
7. **Replacement Report** (`replacements`)

How to use:

- Choose report type, optional project filter (`project_id`), and click **Preview**. The preview shows metadata chips (report title, filters, generated timestamp, row counts) and renders **up to the first 200 rows** in the table so large reports stay responsive in the browser.
- **Export buttons** open the report in a new browser tab:
  - **CSV:** downloads a UTF-8 (BOM-prefixed) `.csv` file — opens cleanly in Excel/LibreOffice/Google Sheets. Row limits: plantation 10,000; inspections & maintenance 5,000.
  - **PDF:** downloads a formatted `.pdf` generated server-side by PDFKit.
  - **HTML / Print:** opens a printable HTML page with a **Print** button (wired by `/api/v1/reports/print-helper.js` so CSP is respected). Use your browser's "Save as PDF" print destination for PDFs with custom page setup. Keep same-origin hosting so the root-relative print-helper script loads.

### 15. Profile (`profile.html`) — Signed-in

- View account email, global role, account status, and member-since date (email and role cannot be self-edited).
- **Edit profile:** update **Full name** (2–120 chars) and **Phone** (≤40 chars). Note: saving an empty phone or `null` via API keeps existing non-null phone (`COALESCE`).
- **Profile photo:** upload JPEG/PNG/WebP ≤5 MB via Cloudinary (`purpose=profile`) — updates `users.profile_image` and refreshes the header avatar on next load. Returns an honest error if Cloudinary is not configured.
- **Change password:** enter current password, new password (8–128 chars, upper+lower+digit), and confirmation. On success, **all other signed-in sessions are signed out** (their refresh tokens are revoked); your current browser session stays signed in.

### 16. Settings (`settings.html`) — Signed-in

Sections:

1. **Appearance (theme):** choose **Light**, **Dark**, or **System**. Applied immediately in the current browser (stored in `localStorage.tp_theme` and saved to your server preferences `preferences.theme`). Dark mode uses dark green/charcoal surfaces (`rgb(15, 23, 18)` background).
2. **Notification preferences:** checkboxes for task assigned, inspection review outcomes, project updates, and "Request weekly email digest".
   - **Honest behavior:** these flags are **saved to `preferences`** but **do not suppress in-app bell notifications** (TreeProof always creates relevant in-app notifications). The weekly email digest checkbox does **not** send emails — an email provider is not implemented (the page states this explicitly).
3. **Privacy preferences:**
   - **Allow my full name to appear as organizer on public project listings** (`privacy_public_name`): **enforced by the server.** Off by default — non-members and visitors see `"Organizer"` instead of your full name on public projects, trees, and reports. Project members/organizers/admins still see your real name.
   - **Allow caching of viewed record data in IndexedDB** (`offline_cache_enabled`): toggles offline record caching (`localStorage.tp_offline_cache_disabled` set to `"1"` when unchecked; already-cached data stays until cleared). Authentication tokens are never cached in IndexedDB or `localStorage`.
4. **Language preference:** English, हिन्दी (Hindi), मराठी (Marathi), Español (Spanish). **Saved as a preference flag only** — the interface text bundle is currently English only (the page states this explicitly).
5. **API connection settings (`api-form`):** lets you view/set a custom API base URL stored in `localStorage.tp_api_base` (advanced — leave default `/api/v1` unless running a split-origin setup; clear it to return to default).
6. **Offline Data panel:** shows counts of queued changes, saved drafts, and cached record sets; lets you inspect and remove individual queued items, delete saved drafts, **Sync now**, clear cached record snapshots, or clear all offline data. Also shows the latest **Sync Status / conflict details** after a sync attempt.

---

## 4. Working Offline: PWA, Drafts, Queue, and Conflict Resolution

### How offline support works

1. **Installability (PWA):** `manifest.json` and icons (`icon-192.png`, `icon-512.png`, `icon.svg`) are included. In a supporting desktop/mobile browser you can use the address-bar "Install app" prompt.
2. **Service worker (`treeproof-static-v4`):** precaches all 16 HTML pages, `offline.html`, CSS, and JS modules.
   - **Never caches `/api/` responses or auth cookies** in Cache Storage — your private records are never written to the HTTP Cache API by the service worker.
   - When offline and you navigate to an already-visited workspace URL, the service worker serves the cached page shell.
3. **Offline app shell:** when `/auth/me` cannot reach the server because you are offline, TreeProof uses the non-sensitive cached display identity (`tp_offline_profile` containing only `user_id`, `full_name`, `role` — never tokens or passwords) to render the sidebar/header and shows the banner *"Offline mode: showing previously cached records on this device."*
   - If you have **never signed in on this device** (no `tp_offline_profile`), offline workspace pages show a clear "You are offline" card with links to Login and Home instead of looping.
4. **IndexedDB database `treeproof-offline`:** three stores:
   - `cache` — previously loaded lists (`trees:list`, `inspections:list`, `projects:list`, `tasks:list`, dashboard) and `tree:<id>` detail bundles.
   - `drafts` — inspection form drafts saved with **Save Draft**.
   - `queue` — pending mutations to push to the server.

### What works offline vs. what needs internet

| Works offline (after initial online load) | Requires internet |
|---|---|
| Opening previously visited app pages (`offline.html` fallback otherwise) | Leaflet library & OpenStreetMap tiles (map is blank/unavailable without network) |
| Reading previously viewed tree lists, tree details, projects, inspections, tasks from IndexedDB | Chart.js library from `cdn.jsdelivr.net` on first visit (charts unavailable offline unless already in browser HTTP cache) |
| Writing/saving inspection drafts in IndexedDB | Logging in for the first time on a device / refreshing expired tokens |
| Queueing new inspections (`INSPECTION`) and task creates/updates (`TASK_CREATE` / `TASK_UPDATE`) | Uploading photos to Cloudinary (photo files are **not** queued offline) |
| Viewing cached survival analytics/dashboard data previously loaded | Live server data, approving/rejecting inspections, report exports (PDF/CSV generation runs on server) |

### Syncing queued changes

- **Automatic sync:** when the browser fires the `online` event (you reconnect to the network), `ui.js` triggers `syncQueue()` in the background.
- **Manual sync:** click **Sync Offline** on `tasks.html` (`#btn-sync`) / `inspections.html` or **Sync now** in Settings → Offline Data.
- **Result handling (`syncQueue()`):**
  - **Success (`2xx`):** item removed from the queue and counted in `synced`.
  - **Duplicate replay:** create requests carry `idempotency_key`. If the server already received that exact key from **you**, it returns `200` with `deduplicated: true` and does **not** create a duplicate row (verified by automated tests, including isolation between different users).
  - **Server rejection (`4xx` — validation error, lost permission, deleted tree):** the item is **removed from the retry queue** so it doesn't loop forever, and is recorded in the **conflict report** (`conflicts`, `conflictDetails` with item kind, summary, server message, and field errors). You see it in the sync banner and Sync Status panel on Inspections / Settings. **Conflicts are reported honestly as rejected, never counted as synced.** Re-enter the data after fixing the underlying issue.
  - **Network drop or server outage (`5xx` / fetch failure):** syncing stops immediately and leaves the current item and all remaining items **in the queue** so nothing is lost. Retry once connectivity returns.
- **Shared computers:** always use **Logout** when finishing on a shared device. Logout warns if unsynced queue items exist and then wipes cached records, drafts, queue, and your offline profile from that browser.

---

## 5. Notifications and Automation

TreeProof creates **in-app bell notifications** for:

| Type | When you receive it |
|---|---|
| `TASK_ASSIGNED` | A maintenance task is assigned to you (manual create or reassignment) |
| `MAINTENANCE_DUE` | Scheduled hourly job finds tasks due within today + 2 days (sent to assignee, or organizer if unassigned; max once per user/task/day) |
| `TASK_OVERDUE` | Scheduled job marks past-due `PENDING`/`IN_PROGRESS` tasks `OVERDUE` and alerts assignee + organizer (max once per user/task/day) |
| `INSPECTION_REMINDER` | Sent to project organizers at most once every 7 days when trees planted ≥7 days ago lack an `APPROVED` inspection within `INSPECTION_REMINDER_DAYS` (default 30) |
| `INSPECTION_SUBMITTED` | A caretaker/member submits an inspection on your project that needs review |
| `INSPECTION_REVIEWED` | Someone else approves/rejects/flags an inspection you submitted |
| `PROJECT_INVITATION` | Someone adds you as a member to a project |
| `WELCOME` | Sample notification included with demo seed data |

- **Deduplication:** scheduled notifications check for an existing matching notification for the same user/entity on the same day (or 7-day window for reminders), so hourly runs don't spam your bell.
- **No email or SMS is ever sent or claimed.** Password reset tokens are not emailed either (see Login → Forgot password).
- Notifications are created even if you uncheck the notification preference boxes in Settings (those flags are stored for future provider integrations).

---

## 6. Privacy, Security, and Good Field Practices

- **Survival metric:** `survival_rate` counts only original trees (`replacement_of` is `NULL`) whose status is `ALIVE` or `NEEDS_ATTENTION`. Replacement trees get their own counts and never mask dead originals. For example: 500 originals with 420 living, 50 dead, and 30 awaiting inspection, plus 40 replacements → **84% survival, 40 replacements, 30 unconfirmed**.
- **Tree IDs:** format `TP-YYYY-NNNNNN` (current calendar year of registration, 6-digit global sequence). Tree IDs are unique forever and never reused when a tree is archived or replaced — plant a replacement via "Replacement" so both histories stay linked and auditable.
- **Personal names:** by default your full name is hidden as `"Organizer"` on public project listings unless you opt in via Settings → Privacy. Inspector names in public/non-member lists are shown as `"Inspector"` and caretaker names to non-privileged viewers as `"Assigned Caretaker"`.
- **Passwords and tokens:** passwords are hashed with bcrypt (cost 12). Session tokens live only in HttpOnly cookies (`tp_access`, `tp_refresh`), which JavaScript cannot read; CSRF protection uses a double-submit token cookie/header.
- **Audit trail:** registrations, manual status edits, replacements, inspections, review decisions, and admin user updates are recorded in `activity_logs` with actor and timestamp and surfaced in tree history.
