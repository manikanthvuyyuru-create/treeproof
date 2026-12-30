import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
import { validate, treeSchema } from "../validators/schemas.js";
import { query, withTransaction } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { canAccessProject, getProjectIdForSite, getProjectIdForTree } from "../middleware/access.js";
import { nextTreeCode, recordActivity } from "../services/trees.js";
import { parsePagination } from "../utils/misc.js";

const router = Router();

// List trees with filters and RBAC scoping
router.get("/", optionalAuth, asyncHandler(async (req, res) => {
  const { page, pageSize, offset, limit } = parsePagination(req.query);
  const params = [];
  let where = "WHERE 1=1";
  if (!req.user) {
    where += " AND p.visibility='PUBLIC'";
  } else if (req.user.role !== "ADMIN") {
    params.push(req.user.user_id);
    where += ` AND (p.visibility='PUBLIC' OR p.organizer_id=$${params.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${params.length}) OR t.caretaker_id=$${params.length})`;
  }
  const { q, species, project_id, site_id, status, caretaker_id } = req.query;
  if (q) { params.push(`%${q}%`); where += ` AND (t.tree_code ILIKE $${params.length} OR t.species_name ILIKE $${params.length} OR t.common_name ILIKE $${params.length})`; }
  if (species) { params.push(`%${species}%`); where += ` AND t.species_name ILIKE $${params.length}`; }
  if (project_id) { params.push(project_id); where += ` AND s.project_id=$${params.length}`; }
  if (site_id) { params.push(site_id); where += ` AND t.site_id=$${params.length}`; }
  if (status) { params.push(status); where += ` AND t.current_status=$${params.length}`; }
  if (caretaker_id) { params.push(caretaker_id); where += ` AND t.caretaker_id=$${params.length}`; }

  const totalR = await query(`SELECT COUNT(*)::int AS total FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id ${where}`, params);
  params.push(limit, offset);
  const sortMap = {
    planted_date_asc: "t.planted_date ASC, t.created_at ASC",
    planted_date_desc: "t.planted_date DESC, t.created_at DESC",
    code_asc: "t.tree_code ASC",
    code_desc: "t.tree_code DESC",
    status_asc: "t.current_status ASC, t.planted_date DESC",
    created_desc: "t.created_at DESC"
  };
  const sortBy = sortMap[req.query.sort] || "t.planted_date DESC, t.created_at DESC";
  const r = await query(
    `SELECT t.*, s.site_name, s.project_id, p.project_name, p.visibility, p.organizer_id, u.full_name AS caretaker_name,
      (SELECT MAX(i.inspection_date) FROM inspections i WHERE i.tree_id=t.tree_id) AS last_inspection
     FROM trees t
     JOIN sites s ON s.site_id=t.site_id
     JOIN projects p ON p.project_id=s.project_id
     LEFT JOIN users u ON u.user_id=t.caretaker_id
     ${where} ORDER BY ${sortBy} LIMIT $${params.length-1} OFFSET $${params.length}`,
    params
  );
  let roleMap = new Map();
  if (req.user) {
    const pm = await query("SELECT project_id, role FROM project_members WHERE user_id=$1", [req.user.user_id]);
    roleMap = new Map(pm.rows.map(m => [m.project_id, m.role]));
  }
  const rows = r.rows.map(t => {
    const canSeeCaretakerName = !!(req.user && (req.user.role === "ADMIN" || req.user.role === "INSPECTOR" || t.organizer_id === req.user.user_id || roleMap.has(t.project_id) || t.caretaker_id === req.user.user_id));
    const out = { ...t, caretaker_name: canSeeCaretakerName ? t.caretaker_name : (t.caretaker_id ? "Assigned Caretaker" : null) };
    if (req.user) out.my_role = req.user.role === "ADMIN" ? "ADMIN" : (t.organizer_id === req.user.user_id ? "ORGANIZER" : (roleMap.get(t.project_id) || (t.caretaker_id === req.user.user_id ? "CARETAKER" : null)));
    return out;
  });
  return ok(res, { trees: rows, page, pageSize, total: totalR.rows[0].total });
}));

router.post("/", requireAuth, validate(treeSchema), asyncHandler(async (req, res) => {
  const { site_id, species_name, common_name, planted_date, caretaker_id, current_status, latitude, longitude, remarks } = req.body;
  const projectId = await getProjectIdForSite(site_id);
  if (!projectId) return fail(res, "Site not found", 404);
  const access = await canAccessProject(req.user, projectId);
  if (!access.ok || !(access.role === "ADMIN" || access.role === "ORGANIZER" || access.role === "MEMBER")) {
    return fail(res, "Forbidden: you cannot register trees in this project", 403);
  }
  const tree = await withTransaction(async (client) => {
    const code = await nextTreeCode(client);
    const r = await client.query(
      `INSERT INTO trees (tree_code,site_id,species_name,common_name,planted_date,planted_by,caretaker_id,current_status,latitude,longitude,remarks)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [code, site_id, species_name || null, common_name || null, planted_date, req.user.user_id, caretaker_id || null, current_status || "NEEDS_INSPECTION", latitude ?? null, longitude ?? null, remarks || null]
    );
    const t = r.rows[0];
    await recordActivity(client, { userId: req.user.user_id, entityType: "TREE", entityId: t.tree_id, action: "REGISTER", description: `Registered tree ${code}` });
    return t;
  });
  return ok(res, { tree }, "Tree registered successfully", 201);
}));

async function loadTreeAccess(req, res) {
  const r = await query(
    `SELECT t.*, s.site_name, s.address AS site_address, s.project_id, p.project_name, p.visibility, p.organizer_id,
      u.full_name AS caretaker_name
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     LEFT JOIN users u ON u.user_id=t.caretaker_id WHERE t.tree_id=$1`, [req.params.id]);
  if (r.rowCount === 0) { fail(res, "Tree not found", 404); return null; }
  const tree = r.rows[0];
  const access = await canAccessProject(req.user, tree.project_id);
  // Caretaker assigned to this specific tree is allowed to view it even on private projects
  const isCaretaker = !!(req.user && tree.caretaker_id === req.user.user_id);
  if (!access.ok && !isCaretaker) {
    fail(res, access.reason === "not_found" ? "Tree not found" : "Forbidden", access.reason === "not_found" ? 404 : access.reason === "auth" ? 401 : 403);
    return null;
  }
  if (req.user && req.user.role === "ADMIN") return { tree, role: "ADMIN" };
  return { tree, role: access.role || (isCaretaker ? "CARETAKER" : null) };
}

router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const ctx = await loadTreeAccess(req, res);
  if (!ctx) return;
  const privileged = isPrivilegedOnTree(req, ctx);
  const tree = privileged ? { ...ctx.tree } : { ...ctx.tree, caretaker_name: ctx.tree.caretaker_id ? "Assigned Caretaker" : null };
  // latest approved inspection height and previous for growth
  const insp = await query(`SELECT * FROM inspections WHERE tree_id=$1 AND review_status='APPROVED' ORDER BY inspection_date DESC LIMIT 2`, [tree.tree_id]);
  const photos = await query(`SELECT * FROM tree_photos WHERE tree_id=$1 ORDER BY created_at DESC LIMIT 50`, [tree.tree_id]);
  const tasks = privileged
    ? await query(`SELECT t.*, u.full_name AS assigned_name FROM care_tasks t LEFT JOIN users u ON u.user_id=t.assigned_to WHERE t.tree_id=$1 ORDER BY t.created_at DESC LIMIT 50`, [tree.tree_id])
    : { rows: [] };
  const replacements = await query(`SELECT tree_id, tree_code, current_status, planted_date FROM trees WHERE replacement_of=$1`, [tree.tree_id]);
  const original = tree.replacement_of ? (await query(`SELECT tree_id, tree_code, current_status FROM trees WHERE tree_id=$1`, [tree.replacement_of])).rows[0] : null;
  let growth_cm = null;
  if (insp.rows.length >= 2 && insp.rows[0].height_cm !== null && insp.rows[1].height_cm !== null) {
    growth_cm = Number(insp.rows[0].height_cm) - Number(insp.rows[1].height_cm);
  }
  return ok(res, {
    tree,
    access_role: ctx.role,
    latest_inspection: insp.rows[0] || null,
    previous_height_cm: insp.rows[1]?.height_cm ?? null,
    growth_cm,
    photos: photos.rows,
    tasks: tasks.rows,
    replacements: replacements.rows,
    original_tree: original
  });
}));

router.put("/:id", requireAuth, validate(treeSchema.partial()), asyncHandler(async (req, res) => {
  const ctx = await loadTreeAccess(req, res);
  if (!ctx) return;
  // Only organizer/admin can edit tree info, or caretaker can edit caretaker fields? Keep organizer/admin.
  if (!(ctx.role === "ADMIN" || ctx.role === "ORGANIZER")) {
    // allow assigned caretaker to edit remarks? PRD: edit authorized records. Keep admin/organizer.
    return fail(res, "Forbidden", 403);
  }
  const { common_name, species_name, planted_date, caretaker_id, latitude, longitude, remarks, current_status } = req.body;
  const r = await query(
    `UPDATE trees SET common_name=COALESCE($1,common_name), species_name=COALESCE($2,species_name), planted_date=COALESCE($3,planted_date), caretaker_id=$4, latitude=COALESCE($5,latitude), longitude=COALESCE($6,longitude), remarks=COALESCE($7,remarks), current_status=COALESCE($9::tree_status, current_status), updated_at=NOW()
     WHERE tree_id=$8 RETURNING *`,
    [common_name ?? null, species_name ?? null, planted_date ?? null, caretaker_id === undefined ? ctx.tree.caretaker_id : (caretaker_id || null), latitude ?? null, longitude ?? null, remarks ?? null, req.params.id, current_status ?? null]
  );
  if (current_status && current_status !== ctx.tree.current_status) {
    await query(`INSERT INTO activity_logs (user_id,entity_type,entity_id,action,description) VALUES ($1,'TREE',$2,'STATUS_CHANGE',$3)`,
      [req.user.user_id, req.params.id, `Status manually changed from ${ctx.tree.current_status} to ${current_status}`]);
  }
  return ok(res, { tree: r.rows[0] }, "Tree updated");
}));

function isPrivilegedOnTree(req, ctx) {
  return !!(req.user && (req.user.role === "ADMIN" || req.user.role === "INSPECTOR" || ctx.role));
}

router.get("/:id/inspections", optionalAuth, asyncHandler(async (req, res) => {
  const ctx = await loadTreeAccess(req, res);
  if (!ctx) return;
  const onlyApproved = !isPrivilegedOnTree(req, ctx);
  const r = await query(`SELECT i.*, u.full_name AS inspector_name FROM inspections i JOIN users u ON u.user_id=i.inspector_id WHERE i.tree_id=$1 ${onlyApproved ? "AND i.review_status='APPROVED'" : ""} ORDER BY i.inspection_date DESC, i.created_at DESC`, [req.params.id]);
  const inspections = onlyApproved ? r.rows.map(i => ({ ...i, inspector_name: "Inspector" })) : r.rows;
  return ok(res, { inspections });
}));

router.get("/:id/photos", optionalAuth, asyncHandler(async (req, res) => {
  const ctx = await loadTreeAccess(req, res);
  if (!ctx) return;
  const r = await query(`SELECT p.*, u.full_name AS uploader_name FROM tree_photos p LEFT JOIN users u ON u.user_id=p.uploaded_by WHERE p.tree_id=$1 ORDER BY p.created_at DESC`, [req.params.id]);
  return ok(res, { photos: r.rows });
}));

router.get("/:id/history", optionalAuth, asyncHandler(async (req, res) => {
  const ctx = await loadTreeAccess(req, res);
  if (!ctx) return;
  // Combine inspections, tasks completion, activity logs, replacements into timeline
  const logs = await query(
    `SELECT created_at, entity_type, action, description FROM activity_logs WHERE (entity_type='TREE' AND entity_id=$1) ORDER BY created_at DESC LIMIT 100`, [req.params.id]);
  const onlyApproved = !isPrivilegedOnTree(req, ctx);
  const insp = await query(
    `SELECT inspection_date AS created_at, 'INSPECTION' AS entity_type, 'INSPECTION_' || review_status AS action,
            ('Condition: ' || condition || COALESCE(' | Height: ' || height_cm || 'cm', '') || COALESCE(' | ' || remarks, '')) AS description
     FROM inspections WHERE tree_id=$1 ${onlyApproved ? "AND review_status='APPROVED'" : ""} ORDER BY inspection_date DESC`, [req.params.id]);
  const done = await query(
    `SELECT completed_at AS created_at, 'TASK' AS entity_type, 'TASK_COMPLETED' AS action, ('Completed task: ' || task_type || COALESCE(' - ' || description,'')) AS description
     FROM care_tasks WHERE tree_id=$1 AND completed_at IS NOT NULL ORDER BY completed_at DESC`, [req.params.id]);
  const items = [...logs.rows, ...insp.rows, ...done.rows].sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
  return ok(res, { history: items });
}));

// Create replacement tree under original
router.post("/:id/replacements", requireAuth, asyncHandler(async (req, res) => {
  const ctx = await loadTreeAccess(req, res);
  if (!ctx) return;
  if (!(ctx.role === "ADMIN" || ctx.role === "ORGANIZER")) return fail(res, "Forbidden", 403);
  const { planted_date, species_name, common_name, caretaker_id, remarks } = req.body || {};
  if (!planted_date) return fail(res, "planted_date is required", 400);
  const tree = await withTransaction(async (client) => {
    const code = await nextTreeCode(client);
    const r = await client.query(
      `INSERT INTO trees (tree_code,site_id,species_name,common_name,planted_date,planted_by,caretaker_id,current_status,replacement_of,remarks)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'NEEDS_INSPECTION',$8,$9) RETURNING *`,
      [code, ctx.tree.site_id, species_name || ctx.tree.species_name, common_name || ctx.tree.common_name, planted_date, req.user.user_id, caretaker_id || ctx.tree.caretaker_id || null, ctx.tree.tree_id, remarks || null]
    );
    await recordActivity(client, { userId: req.user.user_id, entityType: "TREE", entityId: ctx.tree.tree_id, action: "REPLACEMENT_REGISTERED", description: `Replacement tree ${code} registered` });
    return r.rows[0];
  });
  return ok(res, { tree }, "Replacement tree registered", 201);
}));

export default router;
