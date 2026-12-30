import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
import { validate, inspectionSchema } from "../validators/schemas.js";
import { query, withTransaction } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { canAccessProject, getProjectIdForTree } from "../middleware/access.js";
import { recordActivity } from "../services/trees.js";
import { safeNotify } from "../services/notifications.js";

const VALID_CONDITIONS = ["ALIVE","DEAD","MISSING","NEEDS_ATTENTION","NEEDS_INSPECTION","UNDER_REVIEW"];

async function notifyProjectOrganizerOfSubmission(treeId, inspectionId, inspectorId) {
  try {
    const r = await query(
      `SELECT p.organizer_id, t.tree_code, u.full_name AS inspector_name
       FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
       JOIN users u ON u.user_id=$2 WHERE t.tree_id=$1`,
      [treeId, inspectorId]
    );
    const row = r.rows[0];
    if (row && row.organizer_id && row.organizer_id !== inspectorId) {
      await safeNotify({
        userId: row.organizer_id,
        type: "INSPECTION_SUBMITTED",
        title: "Inspection submitted for review",
        body: `${row.inspector_name} submitted an inspection for tree ${row.tree_code} (awaiting review).`,
        entityType: "INSPECTION",
        entityId: inspectionId
      });
    }
  } catch (err) {
    console.error("[notify] submission organizer lookup failed:", err.message);
  }
}

const router = Router();

// List inspections
router.get("/", optionalAuth, asyncHandler(async (req, res) => {
  const params = [];
  let where = "WHERE 1=1";
  if (!req.user) {
    where += " AND p.visibility='PUBLIC' AND i.review_status='APPROVED'";
  } else if (req.user.role !== "ADMIN") {
    params.push(req.user.user_id);
    where += ` AND ((p.visibility='PUBLIC' AND i.review_status='APPROVED') OR p.organizer_id=$${params.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${params.length}) OR i.inspector_id=$${params.length} OR t.caretaker_id=$${params.length})`;
  }
  const { tree_id, review_status, inspector_id, from, to, q, project_id, condition } = req.query;
  if (tree_id) { params.push(tree_id); where += ` AND i.tree_id=$${params.length}`; }
  if (review_status) { params.push(review_status); where += ` AND i.review_status=$${params.length}`; }
  if (inspector_id) { params.push(inspector_id); where += ` AND i.inspector_id=$${params.length}`; }
  if (project_id) { params.push(project_id); where += ` AND s.project_id=$${params.length}`; }
  if (condition) { params.push(condition); where += ` AND i.condition=$${params.length}`; }
  if (from) { params.push(from); where += ` AND i.inspection_date >= $${params.length}::date`; }
  if (to) { params.push(to); where += ` AND i.inspection_date < ($${params.length}::date + INTERVAL '1 day')`; }
  if (q) { params.push(`%${q}%`); where += ` AND (t.tree_code ILIKE $${params.length} OR i.remarks ILIKE $${params.length} OR u.full_name ILIKE $${params.length})`; }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(req.query.pageSize, 10) || 50));
  const totalR = await query(
    `SELECT COUNT(*)::int AS total FROM inspections i
     JOIN trees t ON t.tree_id=i.tree_id JOIN users u ON u.user_id=i.inspector_id
     JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id ${where}`, params);
  params.push(pageSize, (page - 1) * pageSize);
  const r = await query(
    `SELECT i.*, t.tree_code, u.full_name AS inspector_name, p.project_name, p.organizer_id, s.project_id, t.caretaker_id
     FROM inspections i
     JOIN trees t ON t.tree_id=i.tree_id
     JOIN users u ON u.user_id=i.inspector_id
     JOIN sites s ON s.site_id=t.site_id
     JOIN projects p ON p.project_id=s.project_id
     ${where} ORDER BY i.inspection_date DESC, i.created_at DESC LIMIT $${params.length-1} OFFSET $${params.length}`, params);
  let memberSet = new Set();
  let managerSet = new Set();
  if (req.user && req.user.role !== "ADMIN" && req.user.role !== "INSPECTOR") {
    const pm = await query("SELECT project_id FROM project_members WHERE user_id=$1", [req.user.user_id]);
    memberSet = new Set(pm.rows.map(m => m.project_id));
    const mgr = await query(
      `SELECT project_id FROM projects WHERE organizer_id=$1
       UNION SELECT project_id FROM project_members WHERE user_id=$1 AND role IN ('ORGANIZER','ADMIN')`,
      [req.user.user_id]
    );
    managerSet = new Set(mgr.rows.map(m => m.project_id));
  }
  const inspections = r.rows.map(i => {
    const isGlobalReviewer = !!(req.user && (req.user.role === "ADMIN" || req.user.role === "INSPECTOR"));
    const canReview = !!(isGlobalReviewer || (req.user && (i.organizer_id === req.user.user_id || managerSet.has(i.project_id))));
    const insider = !!(req.user && (isGlobalReviewer || i.inspector_id === req.user.user_id || i.caretaker_id === req.user.user_id || i.organizer_id === req.user.user_id || memberSet.has(i.project_id)));
    return insider ? { ...i, can_review: canReview } : { ...i, inspector_name: "Inspector", can_review: canReview };
  });
  return ok(res, { inspections, total: totalR.rows[0].total, page, pageSize });
}));

router.post("/", requireAuth, validate(inspectionSchema), asyncHandler(async (req, res) => {
  const b = req.body;
  const projectId = await getProjectIdForTree(b.tree_id);
  if (!projectId) return fail(res, "Tree not found", 404);
  const access = await canAccessProject(req.user, projectId);
  // Allow organizer/admin/member, caretaker of tree, inspector role
  const treeR = await query("SELECT caretaker_id FROM trees WHERE tree_id=$1", [b.tree_id]);
  const isTreeCaretaker = treeR.rows[0]?.caretaker_id === req.user.user_id;
  if (access.reason === "not_found") return fail(res, "Tree not found", 404);
  const canInspect = (access.ok && ["ADMIN","ORGANIZER","MEMBER"].includes(access.role)) || isTreeCaretaker || req.user.role === "INSPECTOR";
  if (!canInspect) return fail(res, "Forbidden", 403);

  if (b.idempotency_key) {
    const dup = await query("SELECT * FROM inspections WHERE idempotency_key=$1 AND inspector_id=$2", [b.idempotency_key, req.user.user_id]);
    if (dup.rowCount > 0) return ok(res, { inspection: dup.rows[0], deduplicated: true }, "Duplicate submission ignored (already synced)", 200);
  }

  let result;
  try {
    result = await withTransaction(async (client) => {
      const ir = await client.query(
        `INSERT INTO inspections (tree_id, inspector_id, inspection_date, condition, height_cm, trunk_girth_cm, leaf_condition, soil_condition, watering_condition, remarks, review_status, latitude, longitude, idempotency_key)
         VALUES ($1,$2,COALESCE($3::timestamptz,NOW()),$4,$5,$6,$7,$8,$9,$10,'SUBMITTED',$11,$12,$13) RETURNING *`,
        [b.tree_id, req.user.user_id, b.inspection_date || null, b.condition, b.height_cm ?? null, b.trunk_girth_cm ?? null, b.leaf_condition || null, b.soil_condition || null, b.watering_condition || null, b.remarks || null, b.latitude ?? null, b.longitude ?? null, b.idempotency_key || null]
      );
      const insp = ir.rows[0];
      // If submitted by organizer/admin (trusted) or global inspector, auto-approve and apply status;
      // otherwise keep SUBMITTED and set status UNDER_REVIEW until reviewed.
      let finalReview = 'SUBMITTED';
      if (access.role === "ADMIN" || access.role === "ORGANIZER" || req.user.role === "INSPECTOR") {
        finalReview = 'APPROVED';
      }
      if (finalReview === 'APPROVED') {
        await client.query(`UPDATE inspections SET review_status='APPROVED', reviewed_by=$2, reviewed_at=NOW() WHERE inspection_id=$1`, [insp.inspection_id, req.user.user_id]);
        await client.query(`UPDATE trees SET current_status=$1, updated_at=NOW() WHERE tree_id=$2`, [b.condition, b.tree_id]);
      } else {
        await client.query(`UPDATE trees SET current_status='UNDER_REVIEW', updated_at=NOW() WHERE tree_id=$1`, [b.tree_id]);
      }
      insp.review_status = finalReview;
      await recordActivity(client, { userId: req.user.user_id, entityType: "TREE", entityId: b.tree_id, action: "INSPECTION", description: `Inspection recorded: ${b.condition} (${finalReview})` });
      return insp;
    });
  } catch (err) {
    if (err.code === "23505" && b.idempotency_key) {
      const dup = await query("SELECT * FROM inspections WHERE idempotency_key=$1 AND inspector_id=$2", [b.idempotency_key, req.user.user_id]);
      if (dup.rowCount > 0) return ok(res, { inspection: dup.rows[0], deduplicated: true }, "Duplicate submission ignored (already synced)", 200);
    }
    throw err;
  }
  if (result.review_status === "SUBMITTED") {
    await notifyProjectOrganizerOfSubmission(b.tree_id, result.inspection_id, req.user.user_id);
  }
  return ok(res, { inspection: result }, "Inspection submitted", 201);
}));

router.get("/:id", optionalAuth, asyncHandler(async (req, res) => {
  const r = await query(`SELECT i.*, t.tree_code, t.caretaker_id, u.full_name AS inspector_name, p.organizer_id FROM inspections i JOIN trees t ON t.tree_id=i.tree_id JOIN users u ON u.user_id=i.inspector_id JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id WHERE i.inspection_id=$1`, [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Inspection not found", 404);
  const i = r.rows[0];
  const projectId = await getProjectIdForTree(i.tree_id);
  const access = await canAccessProject(req.user, projectId);
  const uid = req.user?.user_id;
  const isOwnerOrCaretaker = !!uid && (i.inspector_id === uid || i.caretaker_id === uid);
  const isInsider = isOwnerOrCaretaker || !!(access.ok && access.role) || req.user?.role === "INSPECTOR" || req.user?.role === "ADMIN";
  if (!isInsider) {
    // Public visitors / non-members on PUBLIC projects may view APPROVED inspection details (never unreviewed ones or PRIVATE projects).
    if (!access.ok || i.review_status !== "APPROVED") {
      return fail(res, access.reason === "auth" ? "Authentication required" : "Forbidden", access.reason === "auth" ? 401 : 403);
    }
  }
  const photos = await query("SELECT * FROM tree_photos WHERE inspection_id=$1", [req.params.id]);
  return ok(res, { inspection: isInsider ? i : { ...i, inspector_name: "Inspector" }, photos: photos.rows });
}));

router.put("/:id", requireAuth, asyncHandler(async (req, res) => {
  const r = await query("SELECT * FROM inspections WHERE inspection_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Inspection not found", 404);
  const insp = r.rows[0];
  if (insp.inspector_id !== req.user.user_id && req.user.role !== "ADMIN") return fail(res, "Forbidden", 403);
  if (insp.review_status === 'APPROVED' && req.user.role !== "ADMIN") return fail(res, "Approved inspections cannot be edited by submitter", 403);
  if (req.body.condition !== undefined && !VALID_CONDITIONS.includes(req.body.condition)) {
    return fail(res, `condition must be one of: ${VALID_CONDITIONS.join(", ")}`, 400);
  }
  for (const nf of ["height_cm", "trunk_girth_cm"]) {
    if (req.body[nf] !== undefined && req.body[nf] !== null) {
      const n = Number(req.body[nf]);
      if (!Number.isFinite(n) || n < 0) return fail(res, `${nf} must be a non-negative number or null`, 400);
      req.body[nf] = n;
    }
  }
  const fields = ["condition","height_cm","trunk_girth_cm","leaf_condition","soil_condition","watering_condition","remarks"];
  const sets = []; const vals = [];
  for (const f of fields) if (req.body[f] !== undefined) { vals.push(req.body[f]); sets.push(`${f}=$${vals.length}`); }
  if (!sets.length) return fail(res, "No fields to update", 400);
  vals.push(req.params.id);
  const u = await query(`UPDATE inspections SET ${sets.join(",")} WHERE inspection_id=$${vals.length} RETURNING *`, vals);
  return ok(res, { inspection: u.rows[0] }, "Inspection updated");
}));

router.post("/:id/submit", requireAuth, asyncHandler(async (req, res) => {
  const r = await query("SELECT * FROM inspections WHERE inspection_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Inspection not found", 404);
  if (r.rows[0].inspector_id !== req.user.user_id && req.user.role !== "ADMIN") return fail(res, "Forbidden", 403);
  if (r.rows[0].review_status === "APPROVED") return fail(res, "Approved inspections cannot be resubmitted", 400);
  await withTransaction(async (client) => {
    await client.query("UPDATE inspections SET review_status='SUBMITTED' WHERE inspection_id=$1", [req.params.id]);
    await client.query("UPDATE trees SET current_status='UNDER_REVIEW', updated_at=NOW() WHERE tree_id=$1", [r.rows[0].tree_id]);
  });
  await notifyProjectOrganizerOfSubmission(r.rows[0].tree_id, req.params.id, r.rows[0].inspector_id);
  return ok(res, null, "Inspection submitted for review");
}));

router.post("/:id/review", requireAuth, asyncHandler(async (req, res) => {
  const r = await query(
    `SELECT i.*, t.tree_code FROM inspections i JOIN trees t ON t.tree_id=i.tree_id WHERE i.inspection_id=$1`,
    [req.params.id]
  );
  if (r.rowCount === 0) return fail(res, "Inspection not found", 404);
  const insp = r.rows[0];
  const projectId = await getProjectIdForTree(insp.tree_id);
  const access = await canAccessProject(req.user, projectId);
  const canReview = req.user.role === "ADMIN" || access.role === "ADMIN" || access.role === "ORGANIZER" || req.user.role === "INSPECTOR";
  if (!canReview) return fail(res, "Forbidden", 403);
  const decision = (req.body?.decision || req.body?.review_status || "").toUpperCase();
  if (!["APPROVED","REJECTED","FLAGGED"].includes(decision)) return fail(res, "decision must be APPROVED, REJECTED or FLAGGED", 400);
  await withTransaction(async (client) => {
    await client.query(`UPDATE inspections SET review_status=$1, reviewed_by=$2, reviewed_at=NOW() WHERE inspection_id=$3`, [decision, req.user.user_id, req.params.id]);
    if (decision === "APPROVED") {
      // Update tree status to latest approved inspection condition
      const latest = await client.query(`SELECT condition FROM inspections WHERE tree_id=$1 AND review_status='APPROVED' ORDER BY inspection_date DESC LIMIT 1`, [insp.tree_id]);
      if (latest.rowCount > 0) {
        await client.query("UPDATE trees SET current_status=$1, updated_at=NOW() WHERE tree_id=$2", [latest.rows[0].condition, insp.tree_id]);
      }
    }
    await recordActivity(client, { userId: req.user.user_id, entityType: "TREE", entityId: insp.tree_id, action: "INSPECTION_REVIEW", description: `Inspection ${decision.toLowerCase()}` });
  });
  if (insp.inspector_id && insp.inspector_id !== req.user.user_id) {
    await safeNotify({
      userId: insp.inspector_id,
      type: "INSPECTION_REVIEWED",
      title: `Inspection ${decision.toLowerCase()}`,
      body: `Your inspection for tree ${insp.tree_code} was reviewed: ${decision}.`,
      entityType: "INSPECTION",
      entityId: insp.inspection_id
    });
  }
  return ok(res, null, `Inspection ${decision.toLowerCase()}`);
}));

export default router;
