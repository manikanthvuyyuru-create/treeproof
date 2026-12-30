import { query } from "../config/db.js";

// Collision-safe tree code generation inside a transaction using sequence.
export async function nextTreeCode(client) {
  const r = await client.query("SELECT nextval('tree_code_seq') AS n");
  const n = String(r.rows[0].n).padStart(6, "0");
  const year = new Date().getFullYear();
  return `TP-${year}-${n}`;
}

export async function recordActivity(client, { userId, entityType, entityId, action, description }) {
  await client.query(
    `INSERT INTO activity_logs (user_id, entity_type, entity_id, action, description) VALUES ($1,$2,$3,$4,$5)`,
    [userId || null, entityType, entityId || null, action, description || null]
  );
}
