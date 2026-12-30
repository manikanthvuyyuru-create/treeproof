import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { optionalAuth, requireAuth } from "../middleware/auth.js";
import { query } from "../config/db.js";
import { ok, fail } from "../utils/response.js";
import { computeSurvivalStats, buildScopeWhere } from "../services/analytics.js";
import { canAccessProject } from "../middleware/access.js";
import { buildPdfBuffer } from "../services/pdf.js";

const router = Router();

function toCSV(rows) {
  if (!rows || rows.length === 0) return "no_records\n";
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(","), ...rows.map(r => headers.map(h => esc(r[h])).join(","))].join("\n");
}

async function sendExport(req, res, filename, rows, extraMeta = {}) {
  const format = (req.query.format || "json").toLowerCase();
  const safeName = String(filename).replace(/[^a-zA-Z0-9-_]/g, "_");
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.csv"`);
    return res.send("\uFEFF" + toCSV(rows));
  }
  if (format === "pdf") {
    const pdf = await buildPdfBuffer(filename, extraMeta, rows);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeName}.pdf"`);
    return res.send(pdf);
  }
  if (format === "html") {
    const escHtml = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const metaHtml = Object.entries(extraMeta).map(([k, v]) => `<div><strong>${escHtml(k)}:</strong> ${escHtml(v)}</div>`).join("");
    const headers = rows.length ? Object.keys(rows[0]) : [];
    const table = rows.length
      ? `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr style="background:#eef5ee">${headers.map(h => `<th>${escHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${headers.map(h => `<td>${escHtml(typeof r[h] === 'object' && r[h] !== null ? JSON.stringify(r[h]) : r[h])}</td>`).join("")}</tr>`).join("")}</tbody></table>`
      : "<p>No records.</p>";
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(filename)}</title><style>body{font-family:Arial,sans-serif;color:#1F2937;padding:24px}h1{color:#176B3A}button{padding:8px 14px;margin:12px 0}</style></head><body>
      <h1>TreeProof Report: ${escHtml(filename)}</h1>${metaHtml}
      <p>Generated: ${new Date().toISOString()}</p>
      <button id="print-btn" type="button">Print / Save as PDF</button>
      ${table}
      <script src="/api/v1/reports/print-helper.js"></script>
    </body></html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(html);
  }
  return ok(res, { rows, meta: extraMeta });
}

router.get("/print-helper.js", (req, res) => {
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.send("document.getElementById('print-btn')?.addEventListener('click', function () { window.print(); });");
});

router.get("/projects/:id", optionalAuth, asyncHandler(async (req, res) => {
  const access = await canAccessProject(req.user, req.params.id);
  if (!access.ok) {
    const st = access.reason === "not_found" ? 404 : access.reason === "auth" ? 401 : 403;
    return fail(res, st === 404 ? "Project not found" : st === 401 ? "Authentication required" : "Forbidden", st);
  }
  const p = await query(`SELECT p.*, u.full_name AS organizer_name, u.preferences->>'privacy_public_name' AS organizer_public_name_pref FROM projects p JOIN users u ON u.user_id=p.organizer_id WHERE p.project_id=$1`, [req.params.id]);
  const stats = await computeSurvivalStats(req.user || null, req.params.id);
  const trees = await query(
    `SELECT t.tree_code, COALESCE(t.common_name,'') AS common_name, COALESCE(t.species_name,'') AS species_name, t.planted_date, t.current_status,
      CASE WHEN t.replacement_of IS NULL THEN 'ORIGINAL' ELSE 'REPLACEMENT' END AS cohort, s.site_name
     FROM trees t JOIN sites s ON s.site_id=t.site_id WHERE s.project_id=$1 ORDER BY t.planted_date ASC`, [req.params.id]);
  const isInsider = !!(access.role || req.user?.role === "ADMIN");
  const organizerLabel = (isInsider || p.rows[0].organizer_public_name_pref === "true") ? p.rows[0].organizer_name : "Organizer";
  return sendExport(req, res, `project-${p.rows[0].project_name}`, trees.rows, {
    project_name: p.rows[0].project_name,
    organizer: organizerLabel,
    status: p.rows[0].status,
    visibility: p.rows[0].visibility,
    survival_rate: `${stats.survival_rate}%`,
    original_planted: stats.original_planted,
    living_original: stats.living_original,
    dead_original: stats.dead_original,
    unconfirmed_original: stats.unknown_unconfirmed,
    replacements: stats.replacement_trees
  });
}));

router.get("/plantation", optionalAuth, asyncHandler(async (req, res) => {
  const params = [];
  const where = buildScopeWhere(req.user || null, params, req.query.project_id || null);
  const r = await query(
    `SELECT t.tree_code, COALESCE(t.common_name,'') AS common_name, COALESCE(t.species_name,'') AS species_name,
            t.planted_date, s.site_name, p.project_name, t.current_status,
            CASE WHEN t.replacement_of IS NULL THEN 'ORIGINAL' ELSE 'REPLACEMENT' END AS cohort
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where} ORDER BY t.planted_date DESC LIMIT 10000`, params);
  return sendExport(req, res, "plantation-report", r.rows, { note: "Plantation register" });
}));

router.get("/survival", optionalAuth, asyncHandler(async (req, res) => {
  const stats = await computeSurvivalStats(req.user || null, req.query.project_id || null);
  return sendExport(req, res, "survival-summary", [{
    original_planted: stats.original_planted,
    living_original: stats.living_original,
    dead_original: stats.dead_original,
    missing_original: stats.missing_original,
    unknown_unconfirmed: stats.unknown_unconfirmed,
    replacement_trees: stats.replacement_trees,
    survival_rate_percent: stats.survival_rate
  }], { note: "Replacement trees excluded from original survival denominator" });
}));

router.get("/inspections", optionalAuth, asyncHandler(async (req, res) => {
  const params = [];
  const where = buildScopeWhere(req.user || null, params, req.query.project_id || null);
  let reviewFilter = " AND i.review_status='APPROVED'";
  if (req.user && req.user.role === "ADMIN") {
    reviewFilter = "";
  } else if (req.user) {
    params.push(req.user.user_id);
    const n = params.length;
    reviewFilter = ` AND (i.review_status='APPROVED' OR p.organizer_id=$${n} OR i.inspector_id=$${n} OR t.caretaker_id=$${n} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${n}))`;
  }
  const privName = !!(req.user && (req.user.role === "ADMIN" || req.user.role === "INSPECTOR"));
  const guardParam = req.user ? req.user.user_id : "00000000-0000-0000-0000-000000000000";
  params.push(guardParam);
  const gn = params.length;
  const inspectorCol = privName
    ? "u.full_name AS inspector_name"
    : `CASE WHEN i.inspector_id=$${gn}::uuid OR t.caretaker_id=$${gn}::uuid OR p.organizer_id=$${gn}::uuid OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${gn}::uuid) THEN u.full_name ELSE 'Inspector' END AS inspector_name`;
  const r = await query(
    `SELECT i.inspection_id, t.tree_code, i.inspection_date, i.condition, i.height_cm, i.trunk_girth_cm, i.review_status, ${inspectorCol}
     FROM inspections i JOIN trees t ON t.tree_id=i.tree_id JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     JOIN users u ON u.user_id=i.inspector_id ${where}${reviewFilter} ORDER BY i.inspection_date DESC LIMIT 5000`, params);
  return sendExport(req, res, "inspections-report", r.rows);
}));

router.get("/maintenance", requireAuth, asyncHandler(async (req, res) => {
  const params = [];
  let where = "WHERE 1=1";
  if (req.user.role !== "ADMIN") { params.push(req.user.user_id); where += ` AND (ct.assigned_to=$1 OR p.organizer_id=$1 OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=COALESCE(ct.project_id, s.project_id) AND pm.user_id=$1))`; }
  if (req.query.project_id) { params.push(req.query.project_id); where += ` AND COALESCE(ct.project_id, s.project_id)=$${params.length}`; }
  const r = await query(
    `SELECT ct.task_id, t.tree_code, ct.task_type, ct.task_status, ct.due_date, ct.completed_at, u.full_name AS assigned_to_name, p.project_name
     FROM care_tasks ct LEFT JOIN trees t ON t.tree_id=ct.tree_id LEFT JOIN sites s ON s.site_id=t.site_id
     LEFT JOIN projects p ON p.project_id=COALESCE(ct.project_id,s.project_id) LEFT JOIN users u ON u.user_id=ct.assigned_to
     ${where} ORDER BY ct.created_at DESC LIMIT 5000`, params);
  return sendExport(req, res, "maintenance-report", r.rows);
}));

router.get("/species", optionalAuth, asyncHandler(async (req, res) => {
  const params = [];
  const where = buildScopeWhere(req.user || null, params, req.query.project_id || null);
  const r = await query(
    `SELECT COALESCE(NULLIF(t.species_name,''),'Unknown') AS species_name,
      COUNT(*)::int AS total_trees,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL)::int AS original_trees,
      COUNT(*) FILTER (WHERE t.replacement_of IS NOT NULL)::int AS replacement_trees,
      COUNT(*) FILTER (WHERE t.current_status IN ('ALIVE','NEEDS_ATTENTION'))::int AS living_trees,
      COUNT(*) FILTER (WHERE t.current_status='DEAD')::int AS dead_trees
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where} GROUP BY 1 ORDER BY total_trees DESC`, params);
  return sendExport(req, res, "species-report", r.rows);
}));

router.get("/replacements", optionalAuth, asyncHandler(async (req, res) => {
  const params = [];
  const where = buildScopeWhere(req.user || null, params, req.query.project_id || null);
  const extra = where ? " AND t.replacement_of IS NOT NULL" : " WHERE t.replacement_of IS NOT NULL";
  const r = await query(
    `SELECT t.tree_code AS replacement_code, ot.tree_code AS original_tree_code, COALESCE(t.species_name,'') AS species_name,
            t.planted_date AS replacement_planted_date, t.current_status, s.site_name
     FROM trees t JOIN trees ot ON ot.tree_id=t.replacement_of
     JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where}${extra} ORDER BY t.planted_date DESC`, params);
  return sendExport(req, res, "replacement-report", r.rows);
}));

export default router;
