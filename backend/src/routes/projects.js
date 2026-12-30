import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
import { validate, projectSchema, siteSchema } from "../validators/schemas.js";
import { query } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { canAccessProject, getProjectRole } from "../middleware/access.js";
import { parsePagination } from "../utils/misc.js";
import { safeNotify } from "../services/notifications.js";

const router = Router();

// Hide organizer's full name from anonymous / non-member viewers unless privacy_public_name preference is enabled
function applyOrganizerPrivacy(row, isInsider) {
  const { organizer_public_name_pref, ...rest } = row;
  return {
    ...rest,
    organizer_name: (isInsider || organizer_public_name_pref === "true") ? row.organizer_name : "Organizer"
  };
}

// List projects (public + mine)
router.get("/", optionalAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const q = (req.query.q || "").trim();
  const status = (req.query.status || "").trim();
  const visibility = (req.query.visibility || "").trim();
  const mine = req.query.mine === "true";
  const params = [];
  let where = "WHERE 1=1";
  if (!req.user) {
    where += " AND p.visibility='PUBLIC'";
  } else if (req.user.role !== "ADMIN") {
    if (mine) {
      params.push(req.user.user_id);
      where += ` AND (p.organizer_id=$${params.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${params.length}))`;
    } else {
      // show public + ones user can access
      params.push(req.user.user_id);
      where += ` AND (p.visibility='PUBLIC' OR p.organizer_id=$${params.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${params.length}))`;
    }
  } else {
    if (mine) { params.push(req.user.user_id); where += ` AND p.organizer_id=$${params.length}`; }
  }
  if (q) { params.push(`%${q}%`); where += ` AND (p.project_name ILIKE $${params.length} OR p.description ILIKE $${params.length} OR p.location ILIKE $${params.length})`; }
  if (status) { params.push(status); where += ` AND p.status=$${params.length}`; }
  if (visibility && (req.user?.role === "ADMIN" || mine)) { params.push(visibility); where += ` AND p.visibility=$${params.length}`; }
  const { from, to, sort } = req.query;
  if (from) { params.push(from); where += ` AND (p.start_date >= $${params.length} OR p.start_date IS NULL)`; }
  if (to) { params.push(to); where += ` AND (p.start_date <= $${params.length} OR p.start_date IS NULL)`; }

  const sortMap = {
    newest: "p.created_at DESC",
    oldest: "p.created_at ASC",
    name_asc: "p.project_name ASC",
    name_desc: "p.project_name DESC",
    start_asc: "p.start_date ASC NULLS LAST",
    start_desc: "p.start_date DESC NULLS LAST"
  };
  const orderBy = sortMap[sort] || "p.created_at DESC";

  const countR = await query(`SELECT COUNT(*)::int AS total FROM projects p ${where}`, params);
  params.push(limit); params.push(offset);
  const r = await query(
    `SELECT p.*, u.full_name as organizer_name, u.preferences->>'privacy_public_name' AS organizer_public_name_pref,
      (SELECT COUNT(*)::int FROM sites s WHERE s.project_id=p.project_id) as site_count,
      (SELECT COUNT(*)::int FROM trees t JOIN sites s ON s.site_id=t.site_id WHERE s.project_id=p.project_id) as tree_count
     FROM projects p JOIN users u ON u.user_id=p.organizer_id
     ${where}
     ORDER BY ${orderBy} LIMIT $${params.length-1} OFFSET $${params.length}`,
    params
  );
  let roleMap = new Map();
  if (req.user) {
    const pm = await query("SELECT project_id, role FROM project_members WHERE user_id=$1", [req.user.user_id]);
    roleMap = new Map(pm.rows.map(m => [m.project_id, m.role]));
  }
  const rows = r.rows.map(p => {
    const isInsider = !!(req.user && (req.user.role === "ADMIN" || p.organizer_id === req.user.user_id || roleMap.has(p.project_id)));
    const out = applyOrganizerPrivacy(p, isInsider);
    if (req.user) out.my_role = req.user.role === "ADMIN" ? "ADMIN" : (p.organizer_id === req.user.user_id ? "ORGANIZER" : (roleMap.get(p.project_id) || null));
    return out;
  });
  return ok(res, { projects: rows, page, pageSize, total: countR.rows[0].total });
}));

router.post("/", requireAuth, validate(projectSchema), asyncHandler(async (req, res) => {
  // PRD 2.1/2.2: Individual, Organizer and Admin can create projects; Caretaker and Inspector roles cannot.
  if (!["INDIVIDUAL", "ORGANIZER", "ADMIN"].includes(req.user.role)) {
    return fail(res, "Caretaker and Inspector accounts cannot create projects", 403);
  }
  const { project_name, description, start_date, end_date, target_tree_count, location, visibility, status, image_url } = req.body;
  const r = await query(
    `INSERT INTO projects (project_name,description,organizer_id,start_date,end_date,target_tree_count,location,visibility,status,image_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [project_name, description || null, req.user.user_id, start_date || null, end_date || null, target_tree_count ?? null, location || null, visibility || 'PRIVATE', status || 'ACTIVE', image_url || null]
  );
  const project = r.rows[0];
  await query(`INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,'ORGANIZER') ON CONFLICT DO NOTHING`, [project.project_id, req.user.user_id]);
  await query(`INSERT INTO activity_logs (user_id,entity_type,entity_id,action,description) VALUES ($1,'PROJECT',$2,'CREATE',$3)`,
    [req.user.user_id, project.project_id, `Created project ${project_name}`]);
  return ok(res, { project }, "Project created", 201);
}));

router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok) {
    if (access.reason === "not_found") return fail(res, "Project not found", 404);
    if (access.reason === "auth") return fail(res, "Authentication required", 401);
    return fail(res, "Forbidden", 403);
  }
  const r = await query(
    `SELECT p.*, u.full_name as organizer_name, u.preferences->>'privacy_public_name' AS organizer_public_name_pref,
      (SELECT COUNT(*)::int FROM sites s WHERE s.project_id=p.project_id) as site_count,
      (SELECT COUNT(*)::int FROM trees t JOIN sites s ON s.site_id=t.site_id WHERE s.project_id=p.project_id) as tree_count
     FROM projects p JOIN users u ON u.user_id=p.organizer_id WHERE p.project_id=$1`, [req.params.id]);
  const isInsider = !!(access.role || (req.user && req.user.role === "ADMIN"));
  return ok(res, { project: applyOrganizerPrivacy(r.rows[0], isInsider), role: access.role });
}));

router.put("/:id", requireAuth, validate(projectSchema.partial()), asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok) return fail(res, access.reason === "not_found" ? "Project not found" : "Forbidden", access.reason === "not_found" ? 404 : 403);
  if (!(access.role === "ADMIN" || access.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  const fields = ["project_name","description","start_date","end_date","target_tree_count","location","visibility","status","image_url"];
  const sets = []; const vals = [];
  for (const f of fields) {
    if (req.body[f] !== undefined) { vals.push(req.body[f] === "" ? null : req.body[f]); sets.push(`${f}=$${vals.length}`); }
  }
  if (sets.length === 0) return fail(res, "No fields to update", 400);
  vals.push(req.params.id);
  const r = await query(`UPDATE projects SET ${sets.join(",")}, updated_at=NOW() WHERE project_id=$${vals.length} RETURNING *`, vals);
  return ok(res, { project: r.rows[0] }, "Project updated");
}));

router.delete("/:id", requireAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok) return fail(res, access.reason === "not_found" ? "Project not found" : "Forbidden", access.reason === "not_found" ? 404 : 403);
  if (!(access.role === "ADMIN" || access.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  // soft delete/archive by default; hard delete only if no trees? We'll archive.
  await query("UPDATE projects SET status='ARCHIVED', updated_at=NOW() WHERE project_id=$1", [req.params.id]);
  return ok(res, null, "Project archived");
}));

// Members
router.get("/:id/members", requireAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok || !access.role) return fail(res, "Forbidden", 403);
  const r = await query(
    `SELECT pm.membership_id, pm.role as member_role, pm.joined_at, u.user_id, u.full_name, u.email, u.role as user_role
     FROM project_members pm JOIN users u ON u.user_id=pm.user_id WHERE pm.project_id=$1 ORDER BY pm.joined_at ASC`, [req.params.id]);
  return ok(res, { members: r.rows });
}));

router.post("/:id/members", requireAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok || !(access.role === "ADMIN" || access.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  const { email, user_id, role } = req.body || {};
  let memberId = user_id;
  if (!memberId && email) {
    const u = await query("SELECT user_id FROM users WHERE LOWER(email)=LOWER($1)", [email]);
    if (u.rowCount === 0) return fail(res, "User not found", 404);
    memberId = u.rows[0].user_id;
  }
  if (!memberId) return fail(res, "user_id or email required", 400);
  const memberRole = (role || "MEMBER").toUpperCase();
  if (!["MEMBER","ORGANIZER","CARETAKER","INSPECTOR","ADMIN"].includes(memberRole)) {
    return fail(res, "role must be one of: MEMBER, ORGANIZER, CARETAKER, INSPECTOR, ADMIN", 400);
  }
  await query(`INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,$3)
    ON CONFLICT (project_id,user_id) DO UPDATE SET role=EXCLUDED.role`, [req.params.id, memberId, memberRole]);
  const r = await query(`SELECT pm.*, u.full_name, u.email FROM project_members pm JOIN users u ON u.user_id=pm.user_id WHERE pm.project_id=$1 AND pm.user_id=$2`, [req.params.id, memberId]);
  const proj = await query("SELECT project_name FROM projects WHERE project_id=$1", [req.params.id]);
  await safeNotify({
    userId: memberId,
    type: "PROJECT_INVITATION",
    title: "Added to project",
    body: `You have been added to the project "${proj.rows[0]?.project_name || "TreeProof project"}" as ${memberRole.toLowerCase()}.`,
    entityType: "PROJECT",
    entityId: req.params.id
  });
  return ok(res, { member: r.rows[0] }, "Member added", 201);
}));

router.delete("/:id/members/:userId", requireAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok || !(access.role === "ADMIN" || access.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  if (req.params.userId === access.project.organizer_id) return fail(res, "The primary project organizer cannot be removed from project membership", 400);
  await query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [req.params.id, req.params.userId]);
  return ok(res, null, "Member removed");
}));

// Sites under project
router.get("/:id/sites", optionalAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok) return fail(res, access.reason === "not_found" ? "Project not found" : "Forbidden", access.reason === "not_found" ? 404 : 403);
  const r = await query(`SELECT s.*, (SELECT COUNT(*)::int FROM trees t WHERE t.site_id=s.site_id) as tree_count FROM sites s WHERE s.project_id=$1 ORDER BY s.created_at DESC`, [req.params.id]);
  return ok(res, { sites: r.rows });
}));

router.post("/:id/sites", requireAuth, validate(siteSchema), asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok || !(access.role === "ADMIN" || access.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  const { site_name, address, latitude, longitude } = req.body;
  const r = await query(`INSERT INTO sites (project_id,site_name,address,latitude,longitude) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [req.params.id, site_name, address || null, latitude ?? null, longitude ?? null]);
  return ok(res, { site: r.rows[0] }, "Site created", 201);
}));

export default router;
