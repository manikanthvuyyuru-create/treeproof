import { query } from "../config/db.js";
import { fail } from "../utils/response.js";

// Returns membership role or null. Organizer/admin also allowed.
export async function getProjectRole(user, projectId) {
  if (!user) return null;
  if (user.role === "ADMIN") return "ADMIN";
  const p = await query("SELECT organizer_id FROM projects WHERE project_id=$1", [projectId]);
  if (p.rowCount === 0) return null;
  if (p.rows[0].organizer_id === user.user_id) return "ORGANIZER";
  const m = await query("SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2", [projectId, user.user_id]);
  if (m.rowCount === 0) return null;
  return m.rows[0].role || "MEMBER";
}

export async function canAccessProject(user, projectId) {
  const p = await query("SELECT project_id, visibility, organizer_id FROM projects WHERE project_id=$1", [projectId]);
  if (p.rowCount === 0) return { ok: false, reason: "not_found", project: null };
  const project = p.rows[0];
  if (project.visibility === "PUBLIC") return { ok: true, project, role: user ? await getProjectRole(user, projectId) : null };
  if (!user) return { ok: false, reason: "auth", project };
  const role = await getProjectRole(user, projectId);
  if (role) return { ok: true, project, role };
  return { ok: false, reason: "forbidden", project };
}

export function requireProjectAccess(paramName = "id", { write = false } = {}) {
  return async (req, res, next) => {
    const projectId = req.params[paramName];
    const access = await canAccessProject(req.user, projectId);
    if (!access.ok) {
      if (access.reason === "not_found") return fail(res, "Project not found", 404);
      if (access.reason === "auth") return fail(res, "Authentication required", 401);
      return fail(res, "Forbidden", 403);
    }
    if (write) {
      const role = access.role;
      const allowed = role && ["ADMIN","ORGANIZER","MEMBER"].includes(role) || (req.user && req.user.role === "ADMIN");
      // only organizer/admin/project-member with elevated role can write; keep simple: organizer/admin
      if (!(role === "ADMIN" || role === "ORGANIZER")) return fail(res, "Forbidden", 403);
    }
    req.project = access.project;
    req.projectRole = access.role;
    next();
  };
}

export async function getProjectIdForSite(siteId) {
  const r = await query("SELECT project_id FROM sites WHERE site_id=$1", [siteId]);
  return r.rowCount ? r.rows[0].project_id : null;
}

export async function getProjectIdForTree(treeId) {
  const r = await query(`SELECT s.project_id FROM trees t JOIN sites s ON s.site_id=t.site_id WHERE t.tree_id=$1`, [treeId]);
  return r.rowCount ? r.rows[0].project_id : null;
}
