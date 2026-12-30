import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
import { validate, taskSchema } from "../validators/schemas.js";
import { query, withTransaction } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { canAccessProject, getProjectIdForTree } from "../middleware/access.js";
import { safeNotify } from "../services/notifications.js";

const VALID_TASK_STATUS = ["PENDING","IN_PROGRESS","COMPLETED","OVERDUE","CANCELLED"];
const VALID_TASK_TYPE = ["WATERING","WEEDING","SOIL_MAINTENANCE","MULCHING","TREE_PROTECTION","TREE_INSPECTION","OTHER"];

const router = Router();

router.get("/", requireAuth, asyncHandler(async (req, res) => {
  const params = [];
  let where = "WHERE 1=1";
  const { status, assigned_to, tree_id, project_id, overdue, q } = req.query;
  // Non-admin sees tasks in accessible projects or assigned to them
  if (req.user.role !== "ADMIN") {
    params.push(req.user.user_id);
    where += ` AND (ct.assigned_to=$${params.length} OR p.organizer_id=$${params.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=COALESCE(ct.project_id, s.project_id) AND pm.user_id=$${params.length}))`;
  }
  if (status) { params.push(status); where += ` AND ct.task_status=$${params.length}`; }
  if (assigned_to) { params.push(assigned_to); where += ` AND ct.assigned_to=$${params.length}`; }
  if (tree_id) { params.push(tree_id); where += ` AND ct.tree_id=$${params.length}`; }
  if (project_id) { params.push(project_id); where += ` AND COALESCE(ct.project_id, s.project_id)=$${params.length}`; }
  if (overdue === "true") { where += ` AND ct.due_date < CURRENT_DATE AND ct.task_status NOT IN ('COMPLETED','CANCELLED')`; }
  if (q) { params.push(`%${q}%`); where += ` AND (t.tree_code ILIKE $${params.length} OR ct.description ILIKE $${params.length} OR ct.task_type::text ILIKE $${params.length})`; }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(req.query.pageSize, 10) || 50));
  const totalR = await query(
    `SELECT COUNT(*)::int AS total FROM care_tasks ct
     LEFT JOIN trees t ON t.tree_id=ct.tree_id
     LEFT JOIN sites s ON s.site_id=t.site_id
     LEFT JOIN projects p ON p.project_id=COALESCE(ct.project_id, s.project_id) ${where}`, params);
  params.push(pageSize, (page - 1) * pageSize);

  const r = await query(
    `SELECT ct.*, t.tree_code, u.full_name AS assigned_name, p.project_name, p.organizer_id,
       CASE WHEN ct.due_date < CURRENT_DATE AND ct.task_status NOT IN ('COMPLETED','CANCELLED') THEN true ELSE false END AS is_overdue
     FROM care_tasks ct
     LEFT JOIN trees t ON t.tree_id=ct.tree_id
     LEFT JOIN sites s ON s.site_id=t.site_id
     LEFT JOIN projects p ON p.project_id=COALESCE(ct.project_id, s.project_id)
     LEFT JOIN users u ON u.user_id=ct.assigned_to
     ${where} ORDER BY ct.due_date ASC NULLS LAST, ct.created_at DESC LIMIT $${params.length-1} OFFSET $${params.length}`, params);
  return ok(res, { tasks: r.rows, total: totalR.rows[0].total, page, pageSize });
}));

router.post("/", requireAuth, validate(taskSchema), asyncHandler(async (req, res) => {
  const b = req.body;
  if (!b.tree_id && !b.project_id) return fail(res, "tree_id or project_id required", 400);
  let projectId = b.project_id || null;
  if (b.tree_id) {
    const pid = await getProjectIdForTree(b.tree_id);
    if (!pid) return fail(res, "Tree not found", 404);
    if (projectId && projectId !== pid) return fail(res, "project_id does not match the selected tree's project", 400);
    projectId = projectId || pid;
  }
  const access = await canAccessProject(req.user, projectId);
  if (!access.ok || !(access.role === "ADMIN" || access.role === "ORGANIZER" || access.role === "MEMBER")) {
    return fail(res, "Forbidden", 403);
  }
  if (b.idempotency_key) {
    const dup = await query("SELECT * FROM care_tasks WHERE idempotency_key=$1 AND created_by=$2", [b.idempotency_key, req.user.user_id]);
    if (dup.rowCount > 0) return ok(res, { task: dup.rows[0], deduplicated: true }, "Duplicate submission ignored (already synced)", 200);
  }
  let r;
  try {
    r = await query(
      `INSERT INTO care_tasks (tree_id, project_id, assigned_to, created_by, task_type, description, due_date, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [b.tree_id || null, projectId, b.assigned_to || null, req.user.user_id, b.task_type || 'OTHER', b.description || null, b.due_date || null, b.idempotency_key || null]
    );
  } catch (err) {
    if (err.code === "23505" && b.idempotency_key) {
      const dup = await query("SELECT * FROM care_tasks WHERE idempotency_key=$1 AND created_by=$2", [b.idempotency_key, req.user.user_id]);
      if (dup.rowCount > 0) return ok(res, { task: dup.rows[0], deduplicated: true }, "Duplicate submission ignored (already synced)", 200);
    }
    throw err;
  }
  if (b.assigned_to) {
    await safeNotify({
      userId: b.assigned_to,
      type: "TASK_ASSIGNED",
      title: "New maintenance task assigned",
      body: `You have been assigned a ${String(r.rows[0].task_type).replace(/_/g, " ").toLowerCase()} task${b.due_date ? ` due ${b.due_date}` : ""}.`,
      entityType: "TASK",
      entityId: r.rows[0].task_id
    });
  }
  return ok(res, { task: r.rows[0] }, "Task created", 201);
}));

router.get("/:id", requireAuth, asyncHandler(async (req, res) => {
  const r = await query("SELECT * FROM care_tasks WHERE task_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Task not found", 404);
  const task = r.rows[0];
  const projectId = task.project_id || (task.tree_id ? await getProjectIdForTree(task.tree_id) : null);
  const access = projectId ? await canAccessProject(req.user, projectId) : { ok: false, role: null };
  if (!(req.user.role === "ADMIN" || task.assigned_to === req.user.user_id || task.created_by === req.user.user_id || access.role)) {
    return fail(res, "Forbidden", 403);
  }
  return ok(res, { task });
}));

async function canManageTask(req, task) {
  if (req.user.role === "ADMIN") return true;
  if (task.created_by === req.user.user_id) return true;
  const projectId = task.project_id || (task.tree_id ? await getProjectIdForTree(task.tree_id) : null);
  if (!projectId) return false;
  const access = await canAccessProject(req.user, projectId);
  return access.role === "ADMIN" || access.role === "ORGANIZER";
}

router.put("/:id", requireAuth, asyncHandler(async (req, res) => {
  const r = await query("SELECT * FROM care_tasks WHERE task_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Task not found", 404);
  const task = r.rows[0];
  const isManager = await canManageTask(req, task);
  const isAssignee = task.assigned_to === req.user.user_id;
  if (!isManager && !isAssignee) return fail(res, "Forbidden", 403);
  if (req.body.task_status !== undefined && !VALID_TASK_STATUS.includes(req.body.task_status)) {
    return fail(res, `task_status must be one of: ${VALID_TASK_STATUS.join(", ")}`, 400);
  }
  if (req.body.task_type !== undefined && !VALID_TASK_TYPE.includes(req.body.task_type)) {
    return fail(res, `task_type must be one of: ${VALID_TASK_TYPE.join(", ")}`, 400);
  }
  if (req.body.task_status === "CANCELLED" && !isManager) {
    return fail(res, "Only task managers or project organizers can cancel tasks", 403);
  }
  if (req.body.task_status === "COMPLETED" && task.task_status === "CANCELLED") {
    return fail(res, "Cancelled tasks cannot be completed", 400);
  }
  // Assignees may update status/description and progress; only managers may change type, due date or assignee
  const allowedFields = isManager
    ? ["task_type","description","due_date","task_status","assigned_to"]
    : ["description","task_status"];
  const sets = []; const vals = [];
  for (const f of allowedFields) {
    if (req.body[f] !== undefined) {
      vals.push(req.body[f]); sets.push(`${f}=$${vals.length}`);
    }
  }
  if (!sets.length && req.body.task_status === undefined) return fail(res, "No permitted fields to update", 400);
  if (req.body.task_status !== undefined) {
    sets.push(req.body.task_status === "COMPLETED" ? "completed_at=COALESCE(completed_at, NOW())" : "completed_at=NULL");
  }
  vals.push(req.params.id);
  const u = await query(`UPDATE care_tasks SET ${sets.join(",")}, updated_at=NOW() WHERE task_id=$${vals.length} RETURNING *`, vals);
  const updated = u.rows[0];
  if (isManager && updated.assigned_to && updated.assigned_to !== task.assigned_to) {
    await safeNotify({
      userId: updated.assigned_to,
      type: "TASK_ASSIGNED",
      title: "New maintenance task assigned",
      body: `You have been assigned a maintenance task (${String(updated.task_type).replace(/_/g, " ")}).`,
      entityType: "TASK",
      entityId: updated.task_id
    });
  }
  return ok(res, { task: updated }, "Task updated");
}));

router.post("/:id/complete", requireAuth, asyncHandler(async (req, res) => {
  const r = await query("SELECT * FROM care_tasks WHERE task_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Task not found", 404);
  const task = r.rows[0];
  if (!(await canManageTask(req, task)) && task.assigned_to !== req.user.user_id) return fail(res, "Forbidden", 403);
  if (task.task_status === "CANCELLED") return fail(res, "Cancelled tasks cannot be completed", 400);
  if (task.task_status === "COMPLETED") return ok(res, { task }, "Task already completed");
  const notes = req.body?.notes || null;
  const u = await query("UPDATE care_tasks SET task_status='COMPLETED', completed_at=NOW(), description=COALESCE(description,'') || CASE WHEN $2::text IS NOT NULL THEN ' | Note: ' || $2 ELSE '' END, updated_at=NOW() WHERE task_id=$1 RETURNING *",
    [req.params.id, notes]);
  return ok(res, { task: u.rows[0] }, "Task completed");
}));

router.post("/:id/cancel", requireAuth, asyncHandler(async (req, res) => {
  const r = await query("SELECT * FROM care_tasks WHERE task_id=$1", [req.params.id]);
  if (r.rowCount === 0) return fail(res, "Task not found", 404);
  const task = r.rows[0];
  if (!(await canManageTask(req, task))) return fail(res, "Forbidden", 403);
  const u = await query("UPDATE care_tasks SET task_status='CANCELLED', updated_at=NOW() WHERE task_id=$1 RETURNING *", [req.params.id]);
  return ok(res, { task: u.rows[0] }, "Task cancelled");
}));

export default router;
