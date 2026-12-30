import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
import { validate, siteSchema } from "../validators/schemas.js";
import { query } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { canAccessProject, getProjectIdForSite } from "../middleware/access.js";

const router = Router();

async function accessSite(req, res) {
  const site = await query("SELECT * FROM sites WHERE site_id=$1", [req.params.id]);
  if (site.rowCount === 0) { fail(res, "Site not found", 404); return null; }
  const access = await canAccessProject(req.user, site.rows[0].project_id);
  if (!access.ok) { fail(res, access.reason === "not_found" ? "Site not found" : "Forbidden", access.reason === "not_found" ? 404 : 403); return null; }
  return { site: site.rows[0], role: access.role };
}

router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const ctx = await accessSite(req, res);
  if (!ctx) return;
  return ok(res, { site: ctx.site });
}));

router.put("/:id", requireAuth, validate(siteSchema.partial()), asyncHandler(async (req, res) => {
  const ctx = await accessSite(req, res);
  if (!ctx) return;
  if (!(ctx.role === "ADMIN" || ctx.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  const { site_name, address, latitude, longitude } = req.body;
  const r = await query(`UPDATE sites SET site_name=COALESCE($1,site_name), address=COALESCE($2,address), latitude=COALESCE($3,latitude), longitude=COALESCE($4,longitude) WHERE site_id=$5 RETURNING *`,
    [site_name ?? null, address ?? null, latitude ?? null, longitude ?? null, req.params.id]);
  return ok(res, { site: r.rows[0] }, "Site updated");
}));

router.delete("/:id", requireAuth, asyncHandler(async (req, res) => {
  const ctx = await accessSite(req, res);
  if (!ctx) return;
  if (!(ctx.role === "ADMIN" || ctx.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  const treeCount = await query("SELECT COUNT(*)::int AS c FROM trees WHERE site_id=$1", [req.params.id]);
  if (treeCount.rows[0].c > 0) return fail(res, "Cannot delete a site that contains trees. Move or remove trees first.", 409);
  await query("DELETE FROM sites WHERE site_id=$1", [req.params.id]);
  return ok(res, null, "Site deleted");
}));

export default router;
