import { verifyAccessToken } from "../utils/auth.js";
import { fail } from "../utils/response.js";
import { query } from "../config/db.js";

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.tp_access;
    if (!token) return fail(res, "Authentication required", 401);
    const payload = verifyAccessToken(token);
    const r = await query("SELECT user_id, full_name, email, phone, role, profile_image, is_active, created_at, preferences FROM users WHERE user_id=$1", [payload.sub]);
    if (r.rowCount === 0 || !r.rows[0].is_active) return fail(res, "Invalid or inactive account", 401);
    req.user = r.rows[0];
    next();
  } catch (e) {
    return fail(res, "Authentication required", 401);
  }
}

export function optionalAuth(req, res, next) {
  // Attach user if token present, but don't fail if missing.
  const token = req.cookies?.tp_access;
  if (!token) return next();
  return requireAuth(req, res, () => next());
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return fail(res, "Authentication required", 401);
    if (!roles.includes(req.user.role)) return fail(res, "Forbidden", 403);
    next();
  };
}
