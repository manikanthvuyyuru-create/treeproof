import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import app from "./app.js";
import { query, isPgLite, execSql } from "./config/db.js";
import { runScheduledJobs } from "./jobs/overdue.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4000);

async function start() {
  try {
    if (process.env.RUN_MIGRATIONS !== "false") {
      const schemaSql = fs.readFileSync(path.resolve(__dirname, "../database/schema.sql"), "utf8");
      await execSql(schemaSql);
      const incPath = path.resolve(__dirname, "../database/migrations/002_offline_idempotency.sql");
      if (fs.existsSync(incPath)) await execSql(fs.readFileSync(incPath, "utf8"));
      console.log("[db] schema migration applied (idempotent)");
    }
    await query("SELECT 1");
    console.log(`[db] connected (${isPgLite ? "PGlite embedded PostgreSQL" : "PostgreSQL"})`);

    const shouldSeed = process.env.SEED_DEMO === "true" || (isPgLite && process.env.SEED_DEMO !== "false");
    if (shouldSeed) {
      const u = await query("SELECT COUNT(*)::int AS c FROM users");
      if (u.rows[0].c === 0) {
        console.log("[seed] Empty database — loading clearly labelled sample demo data...");
        const { seedDatabase } = await import("../database/seed.js");
        await seedDatabase();
      }
    }
  } catch (e) {
    console.warn("[db] initialization warning:", e.message);
    console.warn("[db] server will start, but DB-dependent endpoints will fail until database is reachable.");
  }

  // Scheduled automation: overdue marking/notifications, maintenance-due alerts, inspection reminders (hourly)
  const timer = setInterval(() => {
    runScheduledJobs().catch(err => console.error("[job] scheduled jobs failed:", err.message));
  }, 60 * 60 * 1000);
  timer.unref();
  runScheduledJobs().catch(err => console.warn("[job] initial scheduled jobs warning:", err.message));

  app.listen(port, () => {
    console.log(`TreeProof backend listening on http://localhost:${port}`);
    console.log(`Open http://localhost:${port} in your browser (frontend is served automatically).`);
  });
}

start();
