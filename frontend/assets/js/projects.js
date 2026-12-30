import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, badge, toast, openModal, closeModal, formErrorMessage, renderPagination, getCurrentUser } from "./ui.js";
import { cacheRecords, getCachedRecords } from "./offline.js";

const state = { page: 1, pageSize: 12, q: "", status: "", from: "", to: "", sort: "newest", mine: false, projects: [], total: 0 };
const me = () => getCurrentUser();

function renderShell() {
  const u = me();
  const canCreateProj = u && ["ADMIN", "ORGANIZER", "INDIVIDUAL"].includes(u.role);
  setPageContent(`
    <div class="page-header">
      <div>
        <h2>Projects</h2>
        <p>Public plantation projects plus projects you organize or belong to.</p>
      </div>
      <div class="page-actions" id="projects-create-cta">
        ${canCreateProj ? `<a href="create-project.html" class="btn btn-primary">+ Create Project</a>` : ""}
      </div>
    </div>
    <div class="card">
      <div class="toolbar">
        <input type="search" class="grow" id="f-q" placeholder="Search projects by name, description or location…">
        <select id="f-status">
          <option value="">All statuses</option>
          <option value="PLANNED">Planned</option>
          <option value="ACTIVE">Active</option>
          <option value="COMPLETED">Completed</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <input type="date" id="f-from" title="Start date from" aria-label="Start date from">
        <input type="date" id="f-to" title="Start date to" aria-label="Start date to">
        <select id="f-sort" aria-label="Sort projects">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="name_asc">Name (A–Z)</option>
          <option value="name_desc">Name (Z–A)</option>
          <option value="start_desc">Start date (newest)</option>
          <option value="start_asc">Start date (oldest)</option>
        </select>
        <label class="checkbox-label" style="margin:0"><input type="checkbox" id="f-mine"> My projects</label>
        <button class="btn btn-primary" id="f-apply">Apply</button>
        <button class="btn btn-ghost" id="f-reset">Reset</button>
      </div>
      <div id="projects-info" class="muted mb-2" style="font-size:12.5px"></div>
      <div id="projects-list"><div class="loading-box"><span class="spinner"></span> Loading projects…</div></div>
      <div class="pagination" id="projects-pagination"></div>
    </div>
  `);

  const apply = () => {
    state.q = document.getElementById("f-q").value.trim();
    state.status = document.getElementById("f-status").value;
    state.from = document.getElementById("f-from").value;
    state.to = document.getElementById("f-to").value;
    state.sort = document.getElementById("f-sort").value;
    state.mine = document.getElementById("f-mine").checked;
    state.page = 1;
    loadProjects();
  };
  document.getElementById("f-apply").addEventListener("click", apply);
  document.getElementById("f-q").addEventListener("keydown", e => { if (e.key === "Enter") apply(); });
  ["f-status", "f-sort", "f-from", "f-to", "f-mine"].forEach(id => document.getElementById(id).addEventListener("change", apply));
  document.getElementById("f-reset").addEventListener("click", () => {
    ["f-q", "f-from", "f-to"].forEach(id => document.getElementById(id).value = "");
    document.getElementById("f-status").value = ""; document.getElementById("f-sort").value = "newest";
    document.getElementById("f-mine").checked = false;
    Object.assign(state, { q: "", status: "", from: "", to: "", sort: "newest", mine: false, page: 1 });
    loadProjects();
  });
}

async function loadProjects() {
  const box = document.getElementById("projects-list");
  const qs = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize), sort: state.sort });
  if (state.q) qs.set("q", state.q);
  if (state.status) qs.set("status", state.status);
  if (state.from) qs.set("from", state.from);
  if (state.to) qs.set("to", state.to);
  if (state.mine) qs.set("mine", "true");

  try {
    const r = await api(`/projects?${qs}`);
    state.projects = r.data.projects || [];
    state.total = r.data.total || 0;
    await cacheRecords("projects:list", state.projects);
    renderProjects(false);
  } catch (err) {
    const cached = await getCachedRecords("projects:list");
    if (cached && (!navigator.onLine || err.status === undefined || err.status >= 500)) {
      state.projects = (cached.data || []).filter(p => !state.q || p.project_name.toLowerCase().includes(state.q.toLowerCase()));
      state.total = state.projects.length;
      renderProjects(true);
    } else {
      box.innerHTML = `<div class="alert alert-danger">Unable to load projects: ${esc(err.message)}</div>`;
    }
  }
}

function canManage(p) {
  const u = me();
  if (!u) return false;
  return u.role === "ADMIN" || ["ADMIN", "ORGANIZER"].includes(p.my_role) || p.organizer_id === u.user_id;
}
function canAddTreeToProject(p) {
  const u = me();
  if (!u) return false;
  return u.role === "ADMIN" || ["ADMIN", "ORGANIZER", "MEMBER"].includes(p.my_role || "") || ["ADMIN", "ORGANIZER", "MEMBER"].includes(p.role || "") || p.organizer_id === u.user_id;
}

function renderProjects(isCached) {
  const box = document.getElementById("projects-list");
  document.getElementById("projects-info").textContent = `${state.total} project(s) found${isCached ? " (offline cached snapshot)" : ""}.`;
  if (!state.projects.length) {
    const canCreateProj = me() && ["ADMIN", "ORGANIZER", "INDIVIDUAL"].includes(me().role);
  box.innerHTML = `<div class="empty-state"><div class="empty-icon">📁</div><h3>No projects match your filters</h3><p>${canCreateProj ? "Create a new plantation project to get started." : "Try adjusting your search or filter criteria."}</p>${canCreateProj ? `<a href="create-project.html" class="btn btn-primary mt-2">Create Project</a>` : ""}</div>`;
    document.getElementById("projects-pagination").innerHTML = "";
    return;
  }
  box.innerHTML = `<div class="grid grid-2">${state.projects.map(p => {
    const target = p.target_tree_count;
    const pct = target > 0 ? Math.min(100, Math.round(((p.tree_count || 0) / target) * 100)) : null;
    return `
      <div class="card" style="margin-bottom:0;display:flex;flex-direction:column;gap:8px">
        <div class="flex justify-between items-center flex-wrap gap-2">
          <h3 style="margin:0;font-size:18px"><a href="#" data-open="${esc(p.project_id)}">${esc(p.project_name)}</a></h3>
          <div class="flex gap-2">${badge(p.status)} ${badge(p.visibility)}</div>
        </div>
        <p class="muted" style="margin:0;font-size:13.5px">${esc(p.description || "No description provided.")}</p>
        <div class="kv-list" style="grid-template-columns:130px 1fr;font-size:13px;margin-top:4px">
          <dt>Organizer</dt><dd>${esc(p.organizer_name || "—")}</dd>
          <dt>Main location</dt><dd>${esc(p.location || "—")}</dd>
          <dt>Start / End date</dt><dd>${fmtDate(p.start_date)} → ${p.end_date ? fmtDate(p.end_date) : "Open-ended"}</dd>
          <dt>Target count</dt><dd>${target ?? "—"} trees · ${p.tree_count || 0} registered (${p.site_count || 0} sites)</dd>
        </div>
        ${pct !== null ? `<div style="background:var(--border);height:7px;border-radius:99px;overflow:hidden"><div style="height:100%;width:${pct}%;background:var(--primary)"></div></div>` : ""}
        <div class="flex gap-2 flex-wrap mt-2" style="margin-top:auto;padding-top:8px">
          <button class="btn btn-sm btn-outline" data-open="${esc(p.project_id)}">View Details & Sites</button>
          <a class="btn btn-sm" href="analytics.html?project_id=${esc(p.project_id)}">Analytics</a>
          ${canManage(p) ? `<a class="btn btn-sm" href="add-tree.html?project_id=${esc(p.project_id)}">+ Trees</a>` : ""}
          ${canManage(p) ? `<a class="btn btn-sm" href="create-project.html?id=${esc(p.project_id)}">Edit</a>` : ""}
          ${canManage(p) && p.status !== "ARCHIVED" ? `<button class="btn btn-sm btn-danger" data-archive="${esc(p.project_id)}">Archive</button>` : ""}
        </div>
      </div>`;
  }).join("")}</div>`;

  box.querySelectorAll("[data-open]").forEach(el => el.addEventListener("click", (e) => { e.preventDefault(); openProjectDetails(el.dataset.open); }));
  box.querySelectorAll("[data-archive]").forEach(el => el.addEventListener("click", async () => {
    if (!confirm("Archive this project? It will be marked as ARCHIVED (tree records are preserved, not deleted).")) return;
    try {
      await api(`/projects/${el.dataset.archive}`, { method: "DELETE" });
      toast("Project archived.");
      loadProjects();
    } catch (err) { toast(formErrorMessage(err), "error"); }
  }));

  renderPagination(document.getElementById("projects-pagination"), { page: state.page, pageSize: state.pageSize, total: state.total }, (pg) => {
    state.page = pg; loadProjects();
  });
}

async function openProjectDetails(id) {
  openModal("Project Details", `<div class="loading-box"><span class="spinner"></span> Loading project…</div>`, { wide: true });
  try {
    const [pr, sr, mr] = await Promise.all([
      api(`/projects/${id}`),
      api(`/projects/${id}/sites`),
      api(`/projects/${id}/members`).catch(() => ({ data: { members: null } }))
    ]);
    const p = pr.data.project;
    const role = pr.data.role; // 'ADMIN', 'ORGANIZER', or membership role
    const canEdit = role === "ADMIN" || role === "ORGANIZER" || canManage(p);
    const canAddTreeHere = canAddTreeToProject({ ...p, role });
    const sites = sr.data.sites || [];
    const members = mr.data.members;

    const bodyHtml = `
      <div id="pd-alert"></div>
      <div class="kv-list">
        <dt>Project name</dt><dd><strong>${esc(p.project_name)}</strong></dd>
        <dt>Organizer</dt><dd>${esc(p.organizer_name)}</dd>
        <dt>Description</dt><dd>${esc(p.description || "—")}</dd>
        <dt>Start date</dt><dd>${fmtDate(p.start_date)}</dd>
        <dt>End date</dt><dd>${fmtDate(p.end_date)}</dd>
        <dt>Main location</dt><dd>${esc(p.location || "—")}</dd>
        <dt>Target tree count</dt><dd>${p.target_tree_count ?? "—"}</dd>
        <dt>Visibility / Status</dt><dd>${badge(p.visibility)} ${badge(p.status)}</dd>
        <dt>Registered trees</dt><dd>${p.tree_count || 0} across ${p.site_count || 0} site(s)</dd>
      </div>

      <hr style="border:none;border-top:1px solid var(--border);margin:20px 0">
      <div class="flex justify-between items-center flex-wrap gap-2 mb-2">
        <h4 style="margin:0">Plantation Sites</h4>
        ${canEdit ? `<button class="btn btn-sm btn-primary" id="pd-add-site-btn">+ Add Site</button>` : ""}
      </div>
      <div id="pd-add-site-form" style="display:none" class="card">
        <form id="site-form">
          <div class="form-row">
            <div class="form-group"><label>Site name *</label><input name="site_name" required minlength="2" placeholder="e.g. North Plot"></div>
            <div class="form-group"><label>Address / Landmark</label><input name="address" placeholder="Site location"></div>
          </div>
          <div class="form-row-3">
            <div class="form-group"><label>Latitude</label><input type="number" step="0.000001" name="latitude" placeholder="18.5204"></div>
            <div class="form-group"><label>Longitude</label><input type="number" step="0.000001" name="longitude" placeholder="73.8567"></div>
            <div class="form-group" style="display:flex;align-items:flex-end"><button type="button" class="btn btn-sm" id="site-gps-btn">Use my GPS</button></div>
          </div>
          <div class="flex gap-2"><button type="submit" class="btn btn-primary btn-sm">Save Site</button><button type="button" class="btn btn-sm btn-ghost" id="site-cancel-btn">Cancel</button></div>
        </form>
      </div>
      ${sites.length ? `<div class="table-wrap"><table class="data-table responsive-table"><thead><tr><th>Site</th><th>Address</th><th>Coordinates</th><th>Trees</th><th></th></tr></thead><tbody>
        ${sites.map(s => `<tr>
          <td data-label="Site"><strong>${esc(s.site_name)}</strong></td>
          <td data-label="Address">${esc(s.address || "—")}</td>
          <td data-label="Coordinates" class="mono" style="font-size:12px">${s.latitude != null && s.longitude != null ? `${s.latitude}, ${s.longitude}` : "—"}</td>
          <td data-label="Trees">${s.tree_count}</td>
          <td data-label="Actions"><div class="actions">${canAddTreeHere ? `<a class="btn btn-sm" href="add-tree.html?project_id=${esc(p.project_id)}&site_id=${esc(s.site_id)}">+ Tree</a>` : ""}<a class="btn btn-sm btn-ghost" href="trees.html?site_id=${esc(s.site_id)}">View</a>${canEdit ? `<button class="btn btn-sm btn-ghost" data-edit-site="${esc(s.site_id)}">Edit</button>${Number(s.tree_count) === 0 ? `<button class="btn btn-sm btn-danger" data-del-site="${esc(s.site_id)}">Delete</button>` : ""}` : ""}</div></td>
        </tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">No plantation sites added yet. Add a site before registering trees in this project.</p>`}

      <hr style="border:none;border-top:1px solid var(--border);margin:20px 0">
      <div class="flex justify-between items-center flex-wrap gap-2 mb-2">
        <h4 style="margin:0">Project Members ${members ? `(${members.length})` : ""}</h4>
        ${canEdit ? `<button class="btn btn-sm btn-outline" id="pd-add-member-btn">+ Add Member</button>` : ""}
      </div>
      ${members ? (members.length ? `<div class="table-wrap"><table class="data-table responsive-table"><thead><tr><th>Name</th><th>Email</th><th>Project Role</th><th></th></tr></thead><tbody>
        ${members.map(m => `<tr>
          <td data-label="Name">${esc(m.full_name)}</td>
          <td data-label="Email">${esc(m.email)}</td>
          <td data-label="Role">${esc(m.member_role)}</td>
          <td data-label="Actions">${canEdit && m.member_role !== "ORGANIZER" ? `<button class="btn btn-sm btn-danger" data-rm-member="${esc(m.user_id)}">Remove</button>` : ""}</td>
        </tr>`).join("")}</tbody></table></div>` : `<p class="muted">Only the organizer is in this project.</p>`)
        : `<p class="muted">Member details are visible to project members. Public visitors can view public project statistics.</p>`}

      <div class="flex gap-2 flex-wrap mt-4">
        <a class="btn btn-primary btn-sm" href="analytics.html?project_id=${esc(p.project_id)}">Project Analytics</a>
        <a class="btn btn-sm" href="map.html?project_id=${esc(p.project_id)}">View on Map</a>
        <a class="btn btn-sm" href="trees.html?project_id=${esc(p.project_id)}">View Trees</a>
        <a class="btn btn-sm" href="/api/v1/reports/projects/${esc(p.project_id)}?format=pdf" target="_blank" rel="noopener">PDF Report</a>
        ${canEdit ? `<a class="btn btn-sm btn-outline" href="create-project.html?id=${esc(p.project_id)}">Edit Project</a>` : ""}
      </div>
    `;

    const content = document.getElementById("modal-body");
    content.innerHTML = bodyHtml;

    // Wire site add
    const addSiteBtn = document.getElementById("pd-add-site-btn");
    if (addSiteBtn) {
      const formWrap = document.getElementById("pd-add-site-form");
      addSiteBtn.addEventListener("click", () => { formWrap.style.display = formWrap.style.display === "none" ? "block" : "none"; });
      document.getElementById("site-cancel-btn").addEventListener("click", () => { formWrap.style.display = "none"; });
      document.getElementById("site-gps-btn").addEventListener("click", () => {
        const f = document.getElementById("site-form");
        if (!navigator.geolocation) return toast("Geolocation not supported", "error");
        if (!confirm("Use your current device location as this plantation site's GPS coordinates? Location is only sent to this TreeProof server for the site record.")) return;
        navigator.geolocation.getCurrentPosition(pos => {
          f.elements.latitude.value = pos.coords.latitude.toFixed(6);
          f.elements.longitude.value = pos.coords.longitude.toFixed(6);
          toast("Location captured.");
        }, err => toast("Could not get location: " + err.message, "error"));
      });
      document.getElementById("site-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = e.target;
        const payload = {
          site_name: f.elements.site_name.value.trim(),
          address: f.elements.address.value.trim() || null,
          latitude: f.elements.latitude.value !== "" ? Number(f.elements.latitude.value) : null,
          longitude: f.elements.longitude.value !== "" ? Number(f.elements.longitude.value) : null
        };
        try {
          await api(`/projects/${id}/sites`, { method: "POST", body: payload });
          toast("Site added.");
          openProjectDetails(id);
          loadProjects();
        } catch (err) { toast(formErrorMessage(err), "error"); }
      });
    }

    // Wire site edit / delete
    content.querySelectorAll("[data-edit-site]").forEach(btn => btn.addEventListener("click", () => {
      const s = sites.find(x => x.site_id === btn.dataset.editSite);
      if (!s) return;
      openModal(`Edit Site — ${s.site_name}`, `
        <form id="es-form">
          <div class="form-group"><label>Site name *</label><input id="es-name" required value="${esc(s.site_name)}"></div>
          <div class="form-group"><label>Address</label><input id="es-addr" value="${esc(s.address || "")}"></div>
          <div class="form-row">
            <div class="form-group"><label>Latitude</label><input type="number" step="0.000001" id="es-lat" value="${s.latitude ?? ""}"></div>
            <div class="form-group"><label>Longitude</label><input type="number" step="0.000001" id="es-lng" value="${s.longitude ?? ""}"></div>
          </div>
          <div id="es-err" class="form-error" style="display:none"></div>
        </form>`, {
        footerHtml: `<button class="btn" id="es-back">Back</button><button class="btn btn-primary" id="es-save">Save Site</button>`
      });
      document.getElementById("es-back").addEventListener("click", () => openProjectDetails(id));
      document.getElementById("es-save").addEventListener("click", async () => {
        try {
          await api(`/sites/${s.site_id}`, { method: "PUT", body: {
            site_name: document.getElementById("es-name").value.trim(),
            address: document.getElementById("es-addr").value.trim() || null,
            latitude: document.getElementById("es-lat").value !== "" ? Number(document.getElementById("es-lat").value) : null,
            longitude: document.getElementById("es-lng").value !== "" ? Number(document.getElementById("es-lng").value) : null
          } });
          toast("Site updated.");
          openProjectDetails(id);
          loadProjects();
        } catch (err) {
          const e = document.getElementById("es-err"); e.textContent = formErrorMessage(err); e.style.display = "block";
        }
      });
    }));
    content.querySelectorAll("[data-del-site]").forEach(btn => btn.addEventListener("click", async () => {
      if (!confirm("Delete this empty site? (Sites containing trees cannot be deleted.)")) return;
      try {
        await api(`/sites/${btn.dataset.delSite}`, { method: "DELETE" });
        toast("Site deleted.");
        openProjectDetails(id);
        loadProjects();
      } catch (err) { toast(formErrorMessage(err), "error"); }
    }));

    // Wire members
    const addMemberBtn = document.getElementById("pd-add-member-btn");
    if (addMemberBtn) {
      addMemberBtn.addEventListener("click", () => {
        openModal("Add Project Member", `
          <form id="pm-form">
            <div class="form-group"><label>User email *</label><input type="email" id="pm-email" required placeholder="user@example.org"><div class="form-hint">The user must already have a TreeProof account.</div></div>
            <div class="form-group"><label>Project role</label><select id="pm-role"><option value="MEMBER">Member</option><option value="CARETAKER">Caretaker</option><option value="INSPECTOR">Inspector</option></select></div>
            <div id="pm-err" class="form-error" style="display:none"></div>
          </form>`, {
          footerHtml: `<button class="btn" id="pm-cancel">Cancel</button><button class="btn btn-primary" id="pm-save">Add Member</button>`
        });
        document.getElementById("pm-cancel").addEventListener("click", () => openProjectDetails(id));
        document.getElementById("pm-save").addEventListener("click", async () => {
          const email = document.getElementById("pm-email").value.trim();
          const roleVal = document.getElementById("pm-role").value;
          try {
            await api(`/projects/${id}/members`, { method: "POST", body: { email, role: roleVal } });
            toast("Member added.");
            openProjectDetails(id);
          } catch (err) {
            const el = document.getElementById("pm-err");
            el.textContent = formErrorMessage(err); el.style.display = "block";
          }
        });
      });
    }
    content.querySelectorAll("[data-rm-member]").forEach(btn => btn.addEventListener("click", async () => {
      if (!confirm("Remove this member from the project?")) return;
      try {
        await api(`/projects/${id}/members/${btn.dataset.rmMember}`, { method: "DELETE" });
        toast("Member removed.");
        openProjectDetails(id);
      } catch (err) { toast(formErrorMessage(err), "error"); }
    }));

  } catch (err) {
    document.getElementById("modal-body").innerHTML = `<div class="alert alert-danger">${esc(formErrorMessage(err))}</div>`;
  }
}

(async () => {
  if (await ready) {
    renderShell();
    await loadProjects();
    const params = new URLSearchParams(window.location.search);
    if (params.get("open")) openProjectDetails(params.get("open"));
  }
})();
