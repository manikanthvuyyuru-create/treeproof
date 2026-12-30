# Database Seed Scripts

The executable seed script is [`../seed.js`](../seed.js) (invoked via `npm run db:seed` from `backend/`).

It is implemented in JavaScript rather than static SQL because demo user passwords are hashed with **bcrypt** (cost factor 12) at seed time rather than storing pre-baked password hashes.

- `npm run db:seed` runs `seedDatabase()` directly against the configured database.
- `src/server.js` automatically calls `seedDatabase()` on startup **only** when:
  - `SEED_DEMO=true`, **or** `DB_DRIVER=pglite` and `SEED_DEMO` is not `"false"`, **and**
  - the `users` table is completely empty (`COUNT(*) = 0`), and `admin@treeproof.local` does not already exist.
- All seeded projects, sites and remarks are explicitly prefixed/labelled **Sample**.

## Sample accounts (local/demo only — never use in production)

Password for all sample accounts: `Password123!`

| Role | Email |
| --- | --- |
| `ADMIN` | `admin@treeproof.local` |
| `ORGANIZER` | `organizer@treeproof.local` |
| `ORGANIZER` | `organizer2@treeproof.local` |
| `CARETAKER` | `caretaker@treeproof.local` |
| `INSPECTOR` | `inspector@treeproof.local` |

Disable sample seeding in production with `SEED_DEMO=false`.
