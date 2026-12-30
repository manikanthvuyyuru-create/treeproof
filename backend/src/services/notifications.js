import { query } from "../config/db.js";

export async function sendNotification({ userId, type, title, body = null, entityType = null, entityId = null }) {
  if (!userId) return null;
  const r = await query(
    `INSERT INTO notifications (user_id, type, title, body, entity_type, entity_id)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [userId, type, title, body, entityType, entityId]
  );
  return r.rows[0];
}

// Notifications emitted after a business write commits must never roll back or 500 that write.
export async function safeNotify(payload) {
  try {
    return await sendNotification(payload);
  } catch (err) {
    console.error("[notify] failed to create notification:", err.message);
    return null;
  }
}
