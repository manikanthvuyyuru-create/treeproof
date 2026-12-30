import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { query } from "../config/db.js";
import { ok, fail } from "../utils/response.js";

const router = Router();

router.get("/", requireAuth, asyncHandler(async (req, res) => {
  const r = await query(`SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`, [req.user.user_id]);
  const unread = await query(`SELECT COUNT(*)::int AS c FROM notifications WHERE user_id=$1 AND is_read=false`, [req.user.user_id]);
  return ok(res, { notifications: r.rows, unread_count: unread.rows[0].c });
}));

router.post("/read-all", requireAuth, asyncHandler(async (req, res) => {
  await query("UPDATE notifications SET is_read=true WHERE user_id=$1 AND is_read=false", [req.user.user_id]);
  return ok(res, null, "All notifications marked as read");
}));

router.post("/:id/read", requireAuth, asyncHandler(async (req, res) => {
  await query("UPDATE notifications SET is_read=true WHERE notification_id=$1 AND user_id=$2", [req.params.id, req.user.user_id]);
  return ok(res, null, "Marked as read");
}));

export default router;
