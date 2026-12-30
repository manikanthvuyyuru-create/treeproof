import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { optionalAuth, requireAuth } from "../middleware/auth.js";
import { query } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { computeSurvivalStats, buildScopeWhere } from "../services/analytics.js";
import { canAccessProject } from "../middleware/access.js";

const router = Router();

router.get("/dashboard", optionalAuth, asyncHandler(async (req, res) => {
  const projectId = req.query.project_id || null;
  const stats = await computeSurvivalStats(req.user || null, projectId);
  const params = [];
  const where = buildScopeWhere(req.user || null, params, projectId);

  // species distribution
  const species = await query(
    `SELECT COALESCE(NULLIF(t.species_name,''),'Unknown') AS species, COUNT(*)::int AS count
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where} GROUP BY 1 ORDER BY count DESC LIMIT 10`, params);

  // monthly plantation activity (last 12 months with data)
  const monthly = await query(
    `SELECT TO_CHAR(DATE_TRUNC('month', t.planted_date), 'YYYY-MM') AS month, COUNT(*)::int AS planted
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, params);

  // inspection scope
  const inspParams = [];
  let inspWhere = "WHERE 1=1";
  if (projectId) { inspParams.push(projectId); inspWhere += ` AND s.project_id=$${inspParams.length}`; }
  if (!req.user) inspWhere += " AND p.visibility='PUBLIC'";
  else if (req.user.role !== "ADMIN") { inspParams.push(req.user.user_id); inspWhere += ` AND (p.visibility='PUBLIC' OR p.organizer_id=$${inspParams.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${inspParams.length}))`; }

  // inspection activity last 6 months
  const inspections = await query(
    `SELECT TO_CHAR(DATE_TRUNC('month', i.inspection_date), 'YYYY-MM') AS month, COUNT(*)::int AS count
     FROM inspections i JOIN trees t ON t.tree_id=i.tree_id JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${inspWhere} GROUP BY 1 ORDER BY 1 DESC LIMIT 6`, inspParams);

  // growth trends: average recorded height and trunk girth by month of approved inspections
  const growthParams = [...inspParams];
  let growthWhere = inspWhere + ` AND i.review_status='APPROVED' AND i.height_cm IS NOT NULL`;
  const growth = await query(
    `SELECT TO_CHAR(DATE_TRUNC('month', i.inspection_date), 'YYYY-MM') AS month,
            ROUND(AVG(i.height_cm)::numeric, 1) AS avg_height_cm,
            ROUND(AVG(i.trunk_girth_cm)::numeric, 1) AS avg_girth_cm,
            COUNT(*)::int AS measurements
     FROM inspections i JOIN trees t ON t.tree_id=i.tree_id JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${growthWhere} GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, growthParams);

  // pending inspections (review_status in PENDING, SUBMITTED) visible to user
  const pendingInsp = await query(
    `SELECT COUNT(*)::int AS c FROM inspections i JOIN trees t ON t.tree_id=i.tree_id JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${inspWhere} AND i.review_status IN ('PENDING','SUBMITTED')`, inspParams);

  // overdue tasks
  const taskParams = [];
  let taskWhere = "WHERE ct.due_date < CURRENT_DATE AND ct.task_status NOT IN ('COMPLETED','CANCELLED')";
  if (!req.user) { taskWhere += " AND FALSE"; }
  else if (req.user.role !== "ADMIN") {
    taskParams.push(req.user.user_id);
    taskWhere += ` AND (ct.assigned_to=$1 OR p.organizer_id=$1 OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=COALESCE(ct.project_id,s.project_id) AND pm.user_id=$1))`;
  }
  if (projectId && req.user) { taskParams.push(projectId); taskWhere += ` AND COALESCE(ct.project_id,s.project_id)=$${taskParams.length}`; }
  const overdue = await query(
    `SELECT COUNT(*)::int AS c FROM care_tasks ct
     LEFT JOIN trees t ON t.tree_id=ct.tree_id LEFT JOIN sites s ON s.site_id=t.site_id
     LEFT JOIN projects p ON p.project_id=COALESCE(ct.project_id,s.project_id) ${taskWhere}`, taskParams);

  // recent projects, trees, inspections
  let recentProjects = { rows: [] };
  if (req.user) {
    const rpParams = [];
    let rpWhere = "";
    if (req.user.role !== "ADMIN") { rpParams.push(req.user.user_id); rpWhere = `WHERE (organizer_id=$1 OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$1))`; }
    recentProjects = await query(`SELECT p.project_id, p.project_name, p.status, p.visibility, p.start_date,
      (SELECT COUNT(*)::int FROM trees t JOIN sites s ON s.site_id=t.site_id WHERE s.project_id=p.project_id) AS tree_count
      FROM projects p ${rpWhere} ORDER BY p.created_at DESC LIMIT 5`, rpParams);
  }

  const recentTrees = await query(
    `SELECT t.tree_id, t.tree_code, t.common_name, t.species_name, t.current_status, t.planted_date, p.project_name
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where} ORDER BY t.created_at DESC LIMIT 5`, params);

  const recentInspections = await query(
    `SELECT i.inspection_id, i.condition, i.review_status, i.inspection_date, t.tree_code
     FROM inspections i JOIN trees t ON t.tree_id=i.tree_id JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${inspWhere} ORDER BY i.inspection_date DESC LIMIT 5`, inspParams);

  // project comparison (for accessible projects — or just selected project if filtered)
  let comparison = [];
  if (req.user) {
    const cpParams = [];
    let cpWhere = "WHERE 1=1";
    if (projectId) { cpParams.push(projectId); cpWhere += ` AND p.project_id=$${cpParams.length}`; }
    if (req.user.role !== "ADMIN") {
      cpParams.push(req.user.user_id);
      cpWhere += ` AND (p.visibility='PUBLIC' OR p.organizer_id=$${cpParams.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${cpParams.length}))`;
    }
    const cr = await query(
      `SELECT p.project_id, p.project_name,
        COUNT(t.tree_id) FILTER (WHERE t.replacement_of IS NULL)::int AS original_planted,
        COUNT(t.tree_id) FILTER (WHERE t.replacement_of IS NULL AND t.current_status IN ('ALIVE','NEEDS_ATTENTION'))::int AS living_original,
        COUNT(t.tree_id) FILTER (WHERE t.replacement_of IS NULL AND t.current_status='DEAD')::int AS dead_original,
        COUNT(t.tree_id) FILTER (WHERE t.replacement_of IS NOT NULL)::int AS replacement_trees,
        COUNT(t.tree_id)::int AS total_trees
       FROM projects p LEFT JOIN sites s ON s.project_id=p.project_id LEFT JOIN trees t ON t.site_id=s.site_id
       ${cpWhere} GROUP BY p.project_id, p.project_name ORDER BY p.created_at DESC LIMIT 15`, cpParams);
    comparison = cr.rows.map(r => ({
      ...r,
      survival_rate: r.original_planted > 0 ? Number(((r.living_original / r.original_planted) * 100).toFixed(2)) : 0
    }));
  }

  return ok(res, {
    stats: {
      ...stats,
      pending_inspections: pendingInsp.rows[0].c,
      overdue_tasks: overdue.rows[0].c
    },
    charts: {
      species: species.rows,
      monthly_planting: monthly.rows.reverse(),
      inspection_activity: inspections.rows.reverse(),
      growth_trends: growth.rows.reverse()
    },
    project_comparison: comparison,
    recent: {
      projects: recentProjects.rows,
      trees: recentTrees.rows,
      inspections: recentInspections.rows
    }
  });
}));

router.get("/projects/:id", optionalAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok) {
    const status = access.reason === "not_found" ? 404 : access.reason === "auth" ? 401 : 403;
    return fail(res, access.reason === "not_found" ? "Project not found" : status === 401 ? "Authentication required" : "Forbidden", status);
  }
  const stats = await computeSurvivalStats(req.user || null, req.params.id);
  const species = await query(`SELECT COALESCE(NULLIF(t.species_name,''),'Unknown') AS species, COUNT(*)::int AS count FROM trees t JOIN sites s ON s.site_id=t.site_id WHERE s.project_id=$1 GROUP BY 1 ORDER BY count DESC`, [req.params.id]);
  const sites = await query(
    `SELECT s.site_id, s.site_name,
      COUNT(t.tree_id) FILTER (WHERE t.replacement_of IS NULL)::int AS original_count,
      COUNT(t.tree_id) FILTER (WHERE t.replacement_of IS NULL AND t.current_status IN ('ALIVE','NEEDS_ATTENTION'))::int AS living_count
     FROM sites s LEFT JOIN trees t ON t.site_id=s.site_id WHERE s.project_id=$1 GROUP BY s.site_id ORDER BY s.site_name`, [req.params.id]);
  return ok(res, { stats, species: species.rows, sites: sites.rows });
}));

router.get("/survival", optionalAuth, asyncHandler(async (req, res) => {
  const stats = await computeSurvivalStats(req.user || null, req.query.project_id || null);
  return ok(res, { stats });
}));

router.get("/species", optionalAuth, asyncHandler(async (req, res) => {
  const params = [];
  const where = buildScopeWhere(req.user || null, params, req.query.project_id || null);
  const r = await query(
    `SELECT COALESCE(NULLIF(t.species_name,''),'Unknown') AS species, COUNT(*)::int AS count,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL)::int AS original_count
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where} GROUP BY 1 ORDER BY count DESC`, params);
  return ok(res, { species: r.rows });
}));

router.get("/maintenance", requireAuth, asyncHandler(async (req, res) => {
  // Task completion rate = completed / total due tasks (exclude cancelled). Reporting period: all tasks due up to today + upcoming (all non-cancelled)
  const params = [];
  let where = `WHERE ct.task_status <> 'CANCELLED'`;
  if (req.user.role !== "ADMIN") {
    params.push(req.user.user_id);
    where += ` AND (ct.assigned_to=$1 OR p.organizer_id=$1 OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=COALESCE(ct.project_id, s.project_id) AND pm.user_id=$1))`;
  }
  if (req.query.project_id) {
    params.push(req.query.project_id);
    where += ` AND COALESCE(ct.project_id, s.project_id)=$${params.length}`;
  }
  const r = await query(
    `SELECT COUNT(*)::int AS total_due,
      COUNT(*) FILTER (WHERE ct.task_status='COMPLETED')::int AS completed,
      COUNT(*) FILTER (WHERE ct.task_status NOT IN ('COMPLETED') AND ct.due_date < CURRENT_DATE)::int AS overdue
     FROM care_tasks ct LEFT JOIN trees t ON t.tree_id=ct.tree_id LEFT JOIN sites s ON s.site_id=t.site_id
     LEFT JOIN projects p ON p.project_id=COALESCE(ct.project_id, s.project_id) ${where}`, params);
  const row = r.rows[0];
  const rate = row.total_due > 0 ? Number(((row.completed / row.total_due) * 100).toFixed(2)) : 0;
  return ok(res, { maintenance: { ...row, completion_rate: rate, reporting_period: "All non-cancelled tasks (all dates)" } });
}));

export default router;
