import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, fmtLabel, badge, toast, openModal, closeModal, formErrorMessage, renderPagination, getCurrentUser } from "./ui.js";
import { cacheRecords, getCachedRecords } from "./offline.js";
import { fillProjectSelect, openInspectionModal, openReplacementModal } from "./forms.js";

const params = new URLSearchParams(window.location.search);
const state = {
  page: 1, pageSize: 20,
  q: params.get("q") || "",
  species: params.get("species") || "",
  project_id: params.get("project_id") || "",
  site_id: params.get("site_id") || "",
  status: params.get("status") || "",
  sort: params.get("sort") || "planted_date_desc",
  trees: [], total: 0, lastEditId: null
};

function canEditTree(t) {
  const u = getCurrentUser();
  if (!u || !t) return false;
  return u.role === "ADMIN" || t.organizer_id === u.user_id || ["ADMIN", "ORGANIZER"].includes(t.my_role || "");
}
function canRegisterTrees() {
  const u = getCurrentUser();
  if (!u) return false;
  return ["ADMIN", "ORGANIZER", "INDIVIDUAL"].includes(u.role);
}

function renderShell() {
  setPageContent(`
    <div class="page-header">
      <div><h2>Registered Trees</h2><p>Every tree gets a server-generated unique ID (TP-YYYY-000001). Replacements have independent history.</p></div>
      <div class="page-actions">
        <a href="map.html" class="btn">🗺 View on Map</a>
        ${canRegisterTrees() ? `<a href="add-tree.html${state.project_id ? `?project_id=${esc(state.project_id)}` : ""}" class="btn btn-primary">+ Register Tree</a>` : ""}
      </div>
    </div>

    <div class="card">
      <div class="toolbar">
        <input type="search" class="grow" id="f-q" placeholder="Search by Tree ID (TP-…) or common name…" value="${esc(state.q)}">
        <input type="search" id="f-species" placeholder="Filter by species…" value="${esc(state.species)}" style="min-width:140px">
        <select id="f-project" aria-label="Filter by project"></select>
        <select id="f-site" aria-label="Filter by site"><option value="">All sites</option></select>
        <select id="f-status" aria-label="Filter by status">
          <option value="">All statuses</option>
          ${["ALIVE","NEEDS_ATTENTION","DEAD","MISSING","NEEDS_INSPECTION","UNDER_REVIEW"].map(s => `<option value="${s}" ${state.status === s ? "selected" : ""}>${fmtLabel(s)}</option>`).join("")}
        </select>
        <select id="f-sort" aria-label="Sort trees">
          <option value="planted_date_desc" ${state.sort === "planted_date_desc" ? "selected" : ""}>Plantation date (newest)</option>
          <option value="planted_date_asc" ${state.sort === "planted_date_asc" ? "selected" : ""}>Plantation date (oldest)</option>
          <option value="code_asc" ${state.sort === "code_asc" ? "selected" : ""}>Tree ID (A–Z)</option>
          <option value="code_desc" ${state.sort === "code_desc" ? "selected" : ""}>Tree ID (Z–A)</option>
          <option value="status_asc" ${state.sort === "status_asc" ? "selected" : ""}>Status</option>
        </select>
        <button class="btn btn-primary" id="f-apply">Search</button>
        <button class="btn btn-ghost" id="f-reset">Reset</button>
      </div>

      <div class="flex justify-between items-center flex-wrap gap-2 mb-2">
        <span id="trees-count" class="muted" style="font-size:13px">Loading…</span>
        <label class="checkbox-label" style="font-size:13px;margin:0"><input type="checkbox" id="f-auto"> Auto-apply filters</label>
      </div>

      <div id="trees-table-box"><div class="loading-box"><span class="spinner"></span> Loading trees…</div></div>
      <div class="pagination" id="trees-pagination"></div>
    </div>
  `);

  fillProjectSelect(document.getElementById("f-project"), { selected: state.project_id, blankLabel: "All projects" })
    .then(() => loadSitesForFilter(state.project_id, state.site_id));

  document.getElementById("f-project").addEventListener("change", (e) => {
    state.project_id = e.target.value;
    state.site_id = "";
    loadSitesForFilter(state.project_id, "");
    if (document.getElementById("f-auto").checked) { state.page = 1; loadTrees(); }
  });

  const applyFilters = () => {
    state.q = document.getElementById("f-q").value.trim();
    state.species = document.getElementById("f-species").value.trim();
    state.project_id = document.getElementById("f-project").value;
    state.site_id = document.getElementById("f-site").value;
    state.status = document.getElementById("f-status").value;
    state.sort = document.getElementById("f-sort").value;
    state.page = 1;
    loadTrees();
  };

  document.getElementById("f-apply").addEventListener("click", applyFilters);
  ["f-q", "f-species"].forEach(id => document.getElementById(id).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); applyFilters(); } }));
  ["f-status", "f-sort", "f-site"].forEach(id => document.getElementById(id).addEventListener("change", () => { if (document.getElementById("f-auto").checked) applyFilters(); }));
  document.getElementById("f-reset").addEventListener("click", () => {
    Object.assign(state, { q: "", species: "", project_id: "", site_id: "", status: "", sort: "planted_date_desc", page: 1 });
    document.getElementById("f-q").value = "";
    document.getElementById("f-species").value = "";
    document.getElementById("f-project").value = "";
    document.getElementById("f-status").value = "";
    document.getElementById("f-sort").value = "planted_date_desc";
    loadSitesForFilter("", "");
    loadTrees();
  });
}

async function loadSitesForFilter(projectId, selectedSiteId) {
  const sel = document.getElementById("f-site");
  if (!sel) return;
  if (!projectId) { sel.innerHTML = `<option value="">All sites (pick project to narrow)</option>`; return; }
  try {
    const r = await api(`/projects/${projectId}/sites`);
    const sites = r.data.sites || [];
    sel.innerHTML = `<option value="">All sites in project</option>` + sites.map(s => `<option value="${esc(s.site_id)}" ${s.site_id === selectedSiteId ? "selected" : ""}>${esc(s.site_name)}</option>`).join("");
  } catch {
    sel.innerHTML = `<option value="">Sites unavailable</option>`;
  }
}

async function loadTrees() {
  const qs = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize), sort: state.sort });
  if (state.q) qs.set("q", state.q);
  if (state.species) qs.set("species", state.species);
  if (state.project_id) qs.set("project_id", state.project_id);
  if (state.site_id) qs.set("site_id", state.site_id);
  if (state.status) qs.set("status", state.status);

  try {
    const r = await api(`/trees?${qs}`);
    state.trees = r.data.trees || [];
    state.total = r.data.total || 0;
    await cacheRecords("trees:list", state.trees);
    renderTable(false);
  } catch (err) {
    const cached = await getCachedRecords("trees:list");
    if (cached && (!navigator.onLine || !err.status || err.status >= 500)) {
      state.trees = cached.data || [];
      state.total = state.trees.length;
      renderTable(true);
    } else {
      document.getElementById("trees-table-box").innerHTML = `<div class="alert alert-danger">Could not load trees: ${esc(formErrorMessage(err))}</div>`;
    }
  }
}

function renderTable(isCached) {
  const box = document.getElementById("trees-table-box");
  document.getElementById("trees-count").textContent = `${state.total} tree(s) found${isCached ? " — offline cached view" : ""}`;

  if (!state.trees.length) {
    box.innerHTML = `<div class="empty-state"><div class="empty-icon">🌱</div><h3>No trees match your criteria</h3><p>${canRegisterTrees() ? "Adjust filters or register a new tree." : "Try adjusting your filter criteria."}</p>${canRegisterTrees() ? `<a href="add-tree.html" class="btn btn-primary mt-2">Register a Tree</a>` : ""}</div>`;
    document.getElementById("trees-pagination").innerHTML = "";
    return;
  }

  box.innerHTML = `
    <div class="table-wrap">
      <table class="data-table responsive-table">
        <thead>
          <tr>
            <th>Tree ID</th><th>Tree Name</th><th>Species</th><th>Plantation Date</th><th>Location</th>
            <th>Current Status</th><th>Caretaker</th><th>Last Inspection</th><th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${state.trees.map(t => `
            <tr>
              <td data-label="Tree ID">
                <a href="tree-details.html?id=${esc(t.tree_id)}" class="mono" style="font-weight:700">${esc(t.tree_code)}</a>
                <div class="muted" style="font-size:11px">${t.replacement_of ? "Replacement" : "Original"}</div>
              </td>
              <td data-label="Tree Name">${esc(t.common_name || "—")}</td>
              <td data-label="Species"><em>${esc(t.species_name || "—")}</em></td>
              <td data-label="Plantation Date">${fmtDate(t.planted_date)}</td>
              <td data-label="Location">
                <div>${esc(t.site_name || "—")}</div>
                <div class="muted" style="font-size:11.5px">${esc(t.project_name || "")}</div>
              </td>
              <td data-label="Current Status">${badge(t.current_status)}</td>
              <td data-label="Caretaker">${esc(t.caretaker_name || "Unassigned")}</td>
              <td data-label="Last Inspection">${t.last_inspection ? fmtDate(t.last_inspection) : '<span class="muted">Never</span>'}</td>
              <td data-label="Actions">
                <div class="actions">
                  <a class="btn btn-sm btn-outline" href="tree-details.html?id=${esc(t.tree_id)}">View</a>
                  <button class="btn btn-sm" data-insp="${esc(t.tree_id)}">Inspect</button>
                  ${canEditTree(t) ? `<button class="btn btn-sm btn-ghost" data-edit="${esc(t.tree_id)}">Edit</button>` : ""}
                </div>
              </td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;

  box.querySelectorAll("[data-insp]").forEach(b => b.addEventListener("click", () => {
    openInspectionModal({ treeId: b.dataset.insp, onSaved: () => loadTrees() });
  }));
  box.querySelectorAll("[data-edit]").forEach(b => b.addEventListener("click", () => {
    const t = state.trees.find(x => x.tree_id === b.dataset.edit);
    if (t) openEditModal(t);
  }));

  renderPagination(document.getElementById("trees-pagination"), { page: state.page, pageSize: state.pageSize, total: state.total }, (pg) => {
    state.page = pg; loadTrees();
  });
}

async function openEditModal(t) {
  openModal(`Edit Tree ${t.tree_code}`, `
    <div id="te-warn" class="alert alert-warn" style="display:none"></div>
    <form id="te-form" novalidate>
      <div class="form-row">
        <div class="form-group"><label for="te-common">Tree / Common Name</label><input id="te-common" value="${esc(t.common_name || "")}" maxlength="120"></div>
        <div class="form-group"><label for="te-species">Species (scientific)</label><input id="te-species" value="${esc(t.species_name || "")}" maxlength="120"></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label for="te-date">Plantation Date *</label><input type="date" id="te-date" value="${t.planted_date ? String(t.planted_date).slice(0,10) : ""}" required></div>
        <div class="form-group"><label for="te-status">Current Status</label>
          <select id="te-status">${["ALIVE","NEEDS_ATTENTION","DEAD","MISSING","NEEDS_INSPECTION","UNDER_REVIEW"].map(s => `<option value="${s}" ${t.current_status === s ? "selected" : ""}>${fmtLabel(s)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="form-group">
        <label for="te-care-q">Caretaker (search by name/email, or leave unassigned)</label>
        <input id="te-care-q" placeholder="Search caretaker…" autocomplete="off">
        <div class="flex gap-2 items-center mt-2">
          <select id="te-caretaker"><option value="${esc(t.caretaker_id || "")}">${esc(t.caretaker_name || "Unassigned")}</option><option value="">Unassigned</option></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label for="te-lat">Latitude</label><input type="number" step="0.000001" id="te-lat" value="${t.latitude ?? ""}"></div>
        <div class="form-group"><label for="te-lng">Longitude</label><input type="number" step="0.000001" id="te-lng" value="${t.longitude ?? ""}"></div>
      </div>
      <div class="form-group"><label for="te-remarks">Remarks</label><textarea id="te-remarks" rows="2" maxlength="2000">${esc(t.remarks || "")}</textarea></div>
      <div class="form-hint">Changing status here records a manual override in the tree activity log. Prefer inspections for routine condition updates.</div>
      <div id="te-err" class="form-error mt-2" style="display:none"></div>
    </form>`, {
      wide: true,
      footerHtml: `<button class="btn btn-ghost" id="te-cancel">Cancel</button><button class="btn" id="te-rep-btn">Register Replacement</button><button class="btn btn-primary" id="te-save">Save Changes</button>`
    });

  document.getElementById("te-cancel").addEventListener("click", closeModal);
  document.getElementById("te-rep-btn").addEventListener("click", () => {
    openReplacementModal(t, () => { loadTrees(); });
  });

  let timer;
  document.getElementById("te-care-q").addEventListener("input", (e) => {
    clearTimeout(timer);
    const q = e.target.value.trim();
    if (q.length < 2) return;
    timer = setTimeout(async () => {
      try {
        const r = await api(`/users/lookup?q=${encodeURIComponent(q)}`);
        const sel = document.getElementById("te-caretaker");
        sel.innerHTML = `<option value="">Unassigned</option>` + (r.data.users || []).map(u => `<option value="${esc(u.user_id)}">${esc(u.full_name)} (${fmtLabel(u.role)})</option>`).join("");
      } catch {}
    }, 250);
  });

  document.getElementById("te-save").addEventListener("click", async () => {
    const errEl = document.getElementById("te-err");
    errEl.style.display = "none";
    const planted_date = document.getElementById("te-date").value;
    if (!planted_date) { errEl.textContent = "Plantation date is required."; errEl.style.display = "block"; return; }
    const body = {
      common_name: document.getElementById("te-common").value.trim(),
      species_name: document.getElementById("te-species").value.trim(),
      planted_date,
      current_status: document.getElementById("te-status").value,
      caretaker_id: document.getElementById("te-caretaker").value || null,
      latitude: document.getElementById("te-lat").value !== "" ? Number(document.getElementById("te-lat").value) : null,
      longitude: document.getElementById("te-lng").value !== "" ? Number(document.getElementById("te-lng").value) : null,
      remarks: document.getElementById("te-remarks").value.trim()
    };
    try {
      await api(`/trees/${t.tree_id}`, { method: "PUT", body });
      closeModal();
      toast("Tree record updated.");
      loadTrees();
    } catch (err) {
      errEl.textContent = formErrorMessage(err);
      errEl.style.display = "block";
    }
  });
}

(async () => {
  if (await ready) {
    renderShell();
    await loadTrees();
  }
})();
