import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Pool } from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Driver selection:
// - 'postgres' (default): uses node-postgres Pool with DATABASE_URL (recommended for production)
// - 'pglite': uses embedded PostgreSQL (WASM Postgres via PGlite). Great for local dev/demo/tests on machines without a Postgres server installed.
const usePgLite = process.env.DB_DRIVER === "pglite" || (process.env.DATABASE_URL || "").startsWith("pglite:");

let pgPool = null;
let pglite = null;
let pgliteReady = null;

function normalizePgLiteResult(r) {
  const rows = r.rows || [];
  // node-postgres returns rowCount = returned rows for queries returning fields (SELECT / RETURNING),
  // and affected row count for non-returning INSERT/UPDATE/DELETE. PGlite reports affectedRows=0 for SELECTs.
  const rowCount = (r.fields && r.fields.length > 0) || rows.length > 0
    ? rows.length
    : (typeof r.affectedRows === "number" ? r.affectedRows : 0);
  return { rows, rowCount, fields: r.fields || [] };
}

async function initPgLite() {
  const { PGlite } = await import("@electric-sql/pglite");
  // Relative PGLITE_DATA_DIR paths resolve against backend/ regardless of shell cwd.
  const backendRoot = path.resolve(__dirname, "../..");
  const rawDir = process.env.PGLITE_DATA_DIR;
  const dir = rawDir === "memory"
    ? undefined
    : rawDir
      ? path.resolve(backendRoot, rawDir)
      : path.resolve(backendRoot, "data/pglite");
  if (dir) fs.mkdirSync(dir, { recursive: true });
  pglite = new PGlite(dir);
  const schemaSql = fs.readFileSync(path.resolve(__dirname, "../../database/schema.sql"), "utf8").replace(/^\uFEFF/, "");
  await pglite.exec(schemaSql);
  return pglite;
}

if (usePgLite) {
  pgliteReady = initPgLite();
} else {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.warn("[db] DATABASE_URL is not set (or set DB_DRIVER=pglite for embedded local PostgreSQL).");
  }
  pgPool = new Pool({
    connectionString,
    ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined,
  });
}

export const isPgLite = usePgLite;

// All PGlite operations are serialized on one queue because PGlite is a single-connection
// embedded database: running a bare query while another request's transaction is open
// would otherwise execute that query inside the other request's transaction.
let opQueue = Promise.resolve();
function enqueuePgLite(fn) {
  const run = opQueue.then(fn, fn);
  opQueue = run.then(() => undefined, () => undefined);
  return run;
}

export async function query(text, params = []) {
  if (usePgLite) {
    await pgliteReady;
    return enqueuePgLite(async () => normalizePgLiteResult(await pglite.query(text, params)));
  }
  return pgPool.query(text, params);
}

// Multi-statement SQL execution (migrations/schema files). Never use for user parameters.
export async function execSql(sqlText) {
  const clean = sqlText.replace(/^\uFEFF/, "");
  if (usePgLite) {
    await pgliteReady;
    return enqueuePgLite(() => pglite.exec(clean));
  }
  return pgPool.query(clean);
}

// pool-compatible wrapper (used by migrate/seed scripts and tests)
export const pool = {
  query: (text, params) => query(text, params),
  connect: async () => ({
    query: (text, params) => query(text, params),
    release: () => {},
  }),
  end: async () => {
    if (pgPool) await pgPool.end();
    if (pglite) await pglite.close();
  },
};

export async function withTransaction(fn) {
  if (usePgLite) {
    await pgliteReady;
    return enqueuePgLite(() => pglite.transaction(async (tx) => {
      return fn({ query: (text, params) => tx.query(text, params).then(normalizePgLiteResult) });
    }));
  }
  const client = await pgPool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDb() {
  if (pgPool) await pgPool.end();
  if (pglite) await pglite.close();
}