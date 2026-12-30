import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { closeDb, execSql, isPgLite } from "../src/config/db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function run() {
  const schemaPath = path.join(__dirname, "schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf8");
  console.log(`Running schema migration on ${isPgLite ? "PGlite (embedded PostgreSQL)" : "PostgreSQL"}...`);
  await execSql(sql);
  // Apply incremental migration(s) for pre-existing databases upgrading in place
  const incPath = path.join(__dirname, "migrations", "002_offline_idempotency.sql");
  if (fs.existsSync(incPath)) {
    await execSql(fs.readFileSync(incPath, "utf8"));
  }
  console.log("Migration complete.");
  await closeDb();
}

run().catch(async (err) => {
  console.error("Migration failed:", err.message);
  try { await closeDb(); } catch {}
  process.exit(1);
});
