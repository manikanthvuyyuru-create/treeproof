import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { query, withTransaction } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { hashPassword, verifyPassword } from "../utils/auth.js";
import { z } from "zod";
import { validate } from "../validators/schemas.js";
import { consumeEmailCode } from "../utils/email-verification.js";

const router = Router();

function pub(u) {
  return { user_id: u.user_id, full_name: u.full_name, email: u.email, phone: u.phone, role: u.role, profile_image: u.profile_image, is_active: u.is_active, created_at: u.created_at, preferences: u.preferences || {} };
}

router.get("/lookup", requireAuth, asyncHandler(async (req, res) => {
  const q = (req.query.q || "").trim();
  if (q.length < 2) return ok(res, { users: [] });
  const r = await query(`SELECT user_id, full_name, role FROM users WHERE is_active=true AND (email ILIKE $1 OR full_name ILIKE $1) ORDER BY full_name LIMIT 20`, [`%${q}%`]);
  return ok(res, { users: r.rows });
}));

router.put("/me/preferences", requireAuth, asyncHandler(async (req, res) => {
  const prefs = req.body || {};
  if (typeof prefs !== "object" || Array.isArray(prefs)) return fail(res, "Preferences must be an object", 400);
  const json = JSON.stringify(prefs).slice(0, 5000);
  const r = await query("UPDATE users SET preferences=$1::jsonb, updated_at=NOW() WHERE user_id=$2 RETURNING user_id, full_name, email, phone, role, profile_image, is_active, created_at, preferences",
    [json, req.user.user_id]);
  return ok(res, { user: pub(r.rows[0]), preferences: r.rows[0].preferences }, "Preferences saved");
}));

router.get("/me", requireAuth, asyncHandler(async (req, res) => ok(res, { user: pub(req.user) })));

const profileSchema = z.object({
  full_name: z.string().min(2).max(120).optional(),
  phone: z.string().max(40).optional().nullable(),
  profile_image: z.string().url().optional().nullable().or(z.literal(""))
});

router.put("/me", requireAuth, validate(profileSchema), asyncHandler(async (req, res) => {
  const { full_name, phone, profile_image } = req.body;
  const r = await query(
    `UPDATE users SET full_name=COALESCE($1,full_name), phone=COALESCE($2,phone),
       profile_image=CASE WHEN $3::text IS NOT NULL THEN NULLIF($3,'') ELSE profile_image END, updated_at=NOW()
     WHERE user_id=$4 RETURNING user_id, full_name, email, phone, role, profile_image, is_active, created_at`,
    [full_name ?? null, phone ?? null, profile_image !== undefined ? profile_image : null, req.user.user_id]
  );
  return ok(res, { user: pub(r.rows[0]) }, "Profile updated");
}));

const pwSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8).max(128).regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/),
  confirm_password: z.string()
}).refine(d => d.new_password === d.confirm_password, { message: "Passwords do not match", path:["confirm_password"] });

router.put("/me/password", requireAuth, validate(pwSchema), asyncHandler(async (req, res) => {
  const r = await query("SELECT password_hash FROM users WHERE user_id=$1", [req.user.user_id]);
  const match = await verifyPassword(req.body.current_password, r.rows[0].password_hash);
  if (!match) return fail(res, "Current password is incorrect", 400);
  const newHash = await hashPassword(req.body.new_password);
  await query("UPDATE users SET password_hash=$1, updated_at=NOW() WHERE user_id=$2", [newHash, req.user.user_id]);
  // Revoke all other refresh sessions; keep current session's refresh token active if present
  const crypto = await import("crypto");
  const currentRefresh = req.cookies?.tp_refresh;
  if (currentRefresh) {
    const curHash = crypto.createHash("sha256").update(currentRefresh).digest("hex");
    await query("UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND token_hash<>$2 AND revoked_at IS NULL", [req.user.user_id, curHash]);
  } else {
    await query("UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL", [req.user.user_id]);
  }
  return ok(res, null, "Password updated");
}));

const emailChangeSchema = z.object({
  new_email: z.string().trim().email().max(160),
  confirm_email: z.string().trim(),
  current_password: z.string().min(1),
  verification_code: z.string().optional()
}).refine(d => d.new_email.toLowerCase() === d.confirm_email.toLowerCase(), {
  message: "Email addresses do not match", path: ["confirm_email"]
});

router.put("/me/email", requireAuth, validate(emailChangeSchema), asyncHandler(async (req, res) => {
  const r = await query("SELECT email, password_hash FROM users WHERE user_id=$1", [req.user.user_id]);
  if (r.rowCount === 0) return fail(res, "User not found", 404);
  const match = await verifyPassword(req.body.current_password, r.rows[0].password_hash);
  if (!match) return fail(res, "Current password is incorrect", 400);
  const newEmail = req.body.new_email.toLowerCase();
  if (newEmail === String(r.rows[0].email || "").toLowerCase()) {
    return fail(res, "New email is the same as your current email", 400);
  }
  const exists = await query("SELECT 1 FROM users WHERE LOWER(email)=LOWER($1) AND user_id<>$2", [newEmail, req.user.user_id]);
  if (exists.rowCount > 0) return fail(res, "Email is already registered", 409);
  await consumeEmailCode(newEmail, req.body.verification_code, "change_email");
  const crypto = await import("crypto");
  const currentRefresh = req.cookies?.tp_refresh;
  try {
    const updated = await query(
      `UPDATE users SET email=$1, updated_at=NOW() WHERE user_id=$2
       RETURNING user_id, full_name, email, phone, role, profile_image, is_active, created_at`,
      [newEmail, req.user.user_id]
    );
    // Revoke other sessions when the sign-in identity changes; keep the current session active
    if (currentRefresh) {
      const curHash = crypto.createHash("sha256").update(currentRefresh).digest("hex");
      await query("UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND token_hash<>$2 AND revoked_at IS NULL", [req.user.user_id, curHash]);
    } else {
      await query("UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL", [req.user.user_id]);
    }
    await query("INSERT INTO activity_logs (user_id,entity_type,entity_id,action,description) VALUES ($1,'USER',$2,'EMAIL_CHANGED',$3)",
      [req.user.user_id, req.user.user_id, "Account login email changed"]);
    return ok(res, { user: pub(updated.rows[0]) }, "Email updated");
  } catch (err) {
    if (err?.code === "23505") return fail(res, "Email is already registered", 409);
    throw err;
  }
}));

// Admin: list users (limited fields)
router.get("/", requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== "ADMIN") return fail(res, "Forbidden", 403);
  const q = (req.query.q || "").trim();
  const params = [];
  let where = "WHERE 1=1";
  if (q) { params.push(`%${q}%`); where += ` AND (full_name ILIKE $${params.length} OR email ILIKE $${params.length})`; }
  const r = await query(`SELECT user_id, full_name, email, phone, role, is_active, created_at FROM users ${where} ORDER BY created_at DESC LIMIT 200`, params);
  return ok(res, { users: r.rows });
}));

router.get("/:id", requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== "ADMIN" && req.user.user_id !== req.params.id) return fail(res, "Forbidden", 403);
  const r = await query("SELECT user_id, full_name, email, phone, role, profile_image, is_active, created_at FROM users WHERE user_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "User not found", 404);
  return ok(res, { user: r.rows[0] });
}));

// Admin-only user management: change role or active status (cannot deactivate/demote own account)
router.put("/:id", requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== "ADMIN") return fail(res, "Forbidden: admin role required", 403);
  const target = await query("SELECT user_id, role, is_active FROM users WHERE user_id=$1", [req.params.id]);
  if (target.rowCount === 0) return fail(res, "User not found", 404);
  const { role, is_active } = req.body || {};
  const validRoles = ["INDIVIDUAL", "ORGANIZER", "CARETAKER", "INSPECTOR", "ADMIN"];
  if (role !== undefined && !validRoles.includes(role)) return fail(res, "Invalid role", 400);
  if (is_active !== undefined && typeof is_active !== "boolean") return fail(res, "is_active must be boolean", 400);
  if (req.params.id === req.user.user_id && ((role && role !== "ADMIN") || is_active === false)) {
    return fail(res, "You cannot demote or deactivate your own administrator account", 400);
  }
  const r = await query(
    `UPDATE users SET role=COALESCE($1,role), is_active=COALESCE($2,is_active), updated_at=NOW() WHERE user_id=$3
     RETURNING user_id, full_name, email, phone, role, profile_image, is_active, created_at`,
    [role ?? null, is_active ?? null, req.params.id]
  );
  await query(`INSERT INTO activity_logs (user_id,entity_type,entity_id,action,description) VALUES ($1,'USER',$2,'ADMIN_UPDATE',$3)`,
    [req.user.user_id, req.params.id, `Admin updated user (role=${r.rows[0].role}, is_active=${r.rows[0].is_active})`]);
  return ok(res, { user: r.rows[0] }, "User updated by administrator");
}));

// Admin-only permanent member deletion. Reassigns records that require a user
// (projects.organizer_id, inspections.inspector_id) to the acting admin so
// monitoring history and audit records are preserved.
router.delete("/:id", requireAuth, asyncHandler(async (req, res) => {
  if (req.user.role !== "ADMIN") return fail(res, "Forbidden: admin role required", 403);
  if (req.params.id === req.user.user_id) return fail(res, "You cannot delete your own administrator account", 400);
  const target = await query("SELECT user_id, full_name, email, role FROM users WHERE user_id=$1", [req.params.id]);
  if (target.rowCount === 0) return fail(res, "User not found", 404);
  if (target.rows[0].role === "ADMIN") {
    return fail(res, "Change the other administrator's role to a non-admin role before deleting it", 400);
  }
  const deleted = target.rows[0];
  const result = await withTransaction(async (tx) => {
    const projects = await tx.query(
      "UPDATE projects SET organizer_id=$1, updated_at=NOW() WHERE organizer_id=$2",
      [req.user.user_id, req.params.id]
    );
    const inspections = await tx.query(
      "UPDATE inspections SET inspector_id=$1 WHERE inspector_id=$2",
      [req.user.user_id, req.params.id]
    );
    await tx.query("DELETE FROM users WHERE user_id=$1", [req.params.id]);
    await tx.query(
      "INSERT INTO activity_logs (user_id,entity_type,entity_id,action,description) VALUES ($1,'USER',$2,'ADMIN_DELETE_USER',$3)",
      [req.user.user_id, req.params.id, `Permanently deleted ${deleted.email} (reassigned ${projects.rowCount} project(s), ${inspections.rowCount} inspection(s))`]
    );
    return { reassigned_projects: projects.rowCount, reassigned_inspections: inspections.rowCount };
  });
  return ok(res, { deleted_user_id: req.params.id, ...result }, "Member permanently deleted");
}));

export default router;
