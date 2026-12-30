import { query } from "../config/db.js";

// Build WHERE clause for project scope based on user permissions
export function buildScopeWhere(user, params, projectId = null) {
  const conds = [];
  if (projectId) {
    params.push(projectId);
    conds.push(`s.project_id=$${params.length}`);
  }
  if (!user) {
    conds.push(`p.visibility='PUBLIC'`);
  } else if (user.role !== "ADMIN") {
    params.push(user.user_id);
    conds.push(`(p.visibility='PUBLIC' OR p.organizer_id=$${params.length} OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id=p.project_id AND pm.user_id=$${params.length}) OR t.caretaker_id=$${params.length})`);
  }
  return conds.length ? "WHERE " + conds.join(" AND ") : "";
}

export async function computeSurvivalStats(user, projectId = null) {
  const params = [];
  const where = buildScopeWhere(user, params, projectId);
  // Caretaker check: t.caretaker_id referenced only valid in trees context
  const r = await query(
    `SELECT
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL)::int AS original_total,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL AND t.current_status IN ('ALIVE','NEEDS_ATTENTION'))::int AS living_original,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL AND t.current_status='ALIVE')::int AS alive_original_strict,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL AND t.current_status='DEAD')::int AS dead_original,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL AND t.current_status='MISSING')::int AS missing_original,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL AND t.current_status NOT IN ('ALIVE','DEAD','MISSING','NEEDS_ATTENTION'))::int AS unknown_original,
      COUNT(*) FILTER (WHERE t.replacement_of IS NULL AND t.current_status='NEEDS_ATTENTION')::int AS needs_attention_original,
      COUNT(*) FILTER (WHERE t.replacement_of IS NOT NULL)::int AS replacement_count,
      COUNT(*) FILTER (WHERE t.replacement_of IS NOT NULL AND t.current_status IN ('ALIVE','NEEDS_ATTENTION'))::int AS living_replacement
     FROM trees t JOIN sites s ON s.site_id=t.site_id JOIN projects p ON p.project_id=s.project_id
     ${where}`, params
  );
  const s = r.rows[0];
  const originalTotal = s.original_total || 0;
  const livingOriginal = s.living_original || 0;
  // PRD survival formula: living original / original planted. Needs attention trees are still alive but flagged; treat ALIVE + NEEDS_ATTENTION as living, also provide alive_original_strict for transparency.
  const survivalRate = originalTotal > 0 ? Number(((livingOriginal / originalTotal) * 100).toFixed(2)) : 0;
  return {
    original_planted: originalTotal,
    living_original: livingOriginal,
    dead_original: s.dead_original || 0,
    missing_original: s.missing_original || 0,
    unknown_unconfirmed: (s.unknown_original || 0),
    needs_attention_original: s.needs_attention_original || 0,
    replacement_trees: s.replacement_count || 0,
    living_replacement: s.living_replacement || 0,
    survival_rate: survivalRate
  };
}
