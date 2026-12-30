# Controllers — documented structure adjustment (PRD Part 13)

PRD Part 13 explicitly permits adjusting the project structure if a maintainable alternative is justified and documented.

In this implementation, **Express route modules in `../routes/` act as the controllers** (HTTP request/response handling, status codes, RBAC checks and orchestration calls), while:

- **Input validation** lives in `../validators/schemas.js` (Zod schemas via `validate()` middleware).
- **Reusable domain/business logic and database aggregations** live in `../services/`:
  - `services/trees.js` — collision-safe `tree_code` generation via `tree_code_seq`, activity audit logging.
  - `services/analytics.js` — server-side survival cohort formula and scoped SQL `WHERE` builders.
  - `services/pdf.js` — PDFKit report generation.
  - `services/notifications.js` — `sendNotification` and post-commit `safeNotify` helpers.
- **SQL access** uses parameterized queries through `../config/db.js` (`query`, `withTransaction`), so no separate ORM model layer is needed in `../models/` (see `../models/README.md`).

Keeping this boundary avoids duplicating controller files that only forward `req`/`res` to `routes/*.js` for a codebase of this size.
