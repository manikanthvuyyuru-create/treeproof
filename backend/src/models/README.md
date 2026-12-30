# Models — documented structure adjustment (PRD Part 13)

TreeProof uses **parameterized SQL with `node-postgres` (`pg`) / PGlite** rather than an ORM (Sequelize/Prisma/TypeORM). Therefore there are no ORM model classes in this directory.

Where the "model" responsibilities live:

- **Table, enum, constraint and index definitions:** `backend/database/schema.sql` (and incremental scripts in `backend/database/migrations/`).
- **Data shapes and input contracts:** Zod schemas in `src/validators/schemas.js`.
- **Database queries and transactions:** `src/config/db.js` (`query(text, params)` and `withTransaction(fn)`), called from `src/routes/*.js` and `src/services/*.js`. All external values are bound as `$1, $2, ...` parameters — never interpolated into SQL strings.

This is a deliberate, documented Part 13 structure adjustment; see `docs/ARCHITECTURE.md` and `docs/DATABASE.md`.
