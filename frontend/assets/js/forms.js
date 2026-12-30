import { api } from "./api.js";
import { esc, fmtLabel, toast, openModal, closeModal, formErrorMessage, getCurrentUser } from "./ui.js";
import { queueItem, saveDraft, getDraft, deleteDraft } from "./offline.js";

export const CONDITION_OPTIONS = ["ALIVE","NEEDS_ATTENTION","NEEDS_INSPECTION","DEAD","MISSING","UNDER_REVIEW"];

// Populate a select with accessible trees
export async function fillTreeSelect(sel, { selected = "", includeBlank = true, blankLabel = "Select a tree…" } = {}) {
  try {
    const r = await api("/trees?pageSize=100&sort=created_desc");
    const trees = r.data.trees || [];
    const opts = trees.map(t => `<option value="${esc(t.tree_id)}" ${t.tree_id === selected ? "selected" : ""}>${esc(t.tree_code)} — ${esc(t.common_name || t.species_name || "Tree")}</option>`).join("");
    sel.innerHTML = (includeBlank ? `<option value="">${esc(blankLabel)}</option>` : "") + opts;
    if (selected && !trees.some(t => t.tree_id === selected)) {
      sel.innerHTML += `<option value="${esc(selected)}" selected>Selected tree (${esc(selected.slice(0, 8))})</option>`;
    }
  } catch (err) {
    sel.innerHTML = `<option value="">Could not load trees</option>`;
  }
}

export async function fillProjectSelect(sel, { selected = "", includeBlank = true, blankLabel = "All projects" } = {}) {
  try {
    const r = await api("/projects?pageSize=100");
    const projects = r.data.projects || [];
    sel.innerHTML = (includeBlank ? `<option value="">${esc(blankLabel)}</option>` : "") +
      projects.map(p => `<option value="${esc(p.project_id)}" ${p.project_id === selected ? "selected" : ""}>${esc(p.project_name)}</option>`).join("");
  } catch {}
}

export async function fillSiteSelect(sel, projectId, { selected = "", includeBlank = true, blankLabel = "Select a site…" } = {}) {
  if (!projectId) { sel.innerHTML = includeBlank ? `<option value="">${esc(blankLabel)}</option>` : ""; return; }
  try {
    const r = await api(`/projects/${projectId}/sites`);
    const sites = r.data.sites || [];
    sel.innerHTML = (includeBlank ? `<option value="">${esc(blankLabel)}</option>` : "") +
      sites.map(s => `<option value="${esc(s.site_id)}" ${s.site_id === selected ? "selected" : ""}>${esc(s.site_name)}</option>`).join("");
  } catch {
    sel.innerHTML = `<option value="">Unable to load sites</option>`;
  }
}

// Geolocation helper with explicit explanation
export function bindGeolocationButton(btn, latInput, lngInput) {
  if (!btn) return;
  btn.addEventListener("click", () => {
    if (!navigator.geolocation) return toast("Geolocation is not supported by this browser.", "error");
    const okUse = confirm("TreeProof uses your device location only to attach GPS coordinates to this tree/inspection record so plantation sites can be mapped. Allow location access now?");
    if (!okUse) return;
    btn.disabled = true;
    btn.textContent = "Locating…";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        latInput.value = pos.coords.latitude.toFixed(6);
        lngInput.value = pos.coords.longitude.toFixed(6);
        btn.disabled = false; btn.textContent = "Use my GPS";
        toast("GPS coordinates captured.");
      },
      (err) => {
        btn.disabled = false; btn.textContent = "Use my GPS";
        toast("Could not read location: " + err.message, "error");
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  });
}

async function uploadPhotosToTree(treeId, inspectionId, files) {
  const uploaded = [];
  const failed = [];
  for (const f of Array.from(files || [])) {
    if (!f) continue;
    const fd = new FormData();
    fd.append("image", f);
    fd.append("tree_id", treeId);
    if (inspectionId) fd.append("inspection_id", inspectionId);
    try {
      const r = await api("/uploads/images", { method: "POST", body: fd });
      uploaded.push(r.data.photo);
    } catch (err) {
      failed.push(err.message);
    }
  }
  return { uploaded, failed };
}

// ---------- Inspection modal (also supports offline draft + offline queue) ----------
export async function openInspectionModal({ treeId = "", onSaved } = {}) {
  const nowLocal = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const html = `
    <form id="insp-form" novalidate>
      <div class="alert alert-info" style="font-size:12.5px">Saved inspections update tree condition according to role/review rules. Historical inspections are always preserved. You can save a draft or queue offline if you lose connectivity.</div>
      <div class="form-row">
        <div class="form-group">
          <label for="insp-tree">Tree *</label>
          <select id="insp-tree" name="tree_id" required ${treeId ? "disabled" : ""}></select>
        </div>
        <div class="form-group">
          <label for="insp-date">Inspection Date</label>
          <input type="datetime-local" id="insp-date" name="inspection_date" value="${nowLocal}">
        </div>
      </div>
      <div class="form-row-3">
        <div class="form-group">
          <label for="insp-cond">Tree Condition *</label>
          <select id="insp-cond" name="condition" required>
            ${CONDITION_OPTIONS.map(c => `<option value="${c}">${fmtLabel(c)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="insp-height">Height (cm)</label>
          <input type="number" step="0.1" min="0" id="insp-height" name="height_cm" placeholder="e.g. 45">
        </div>
        <div class="form-group">
          <label for="insp-girth">Trunk girth (cm)</label>
          <input type="number" step="0.1" min="0" id="insp-girth" name="trunk_girth_cm" placeholder="e.g. 6">
        </div>
      </div>
      <div class="form-row-3">
        <div class="form-group">
          <label for="insp-leaf">Leaf Condition</label>
          <select id="insp-leaf" name="leaf_condition"><option value="">Not recorded</option><option value="HEALTHY">Healthy</option><option value="YELLOWING">Yellowing</option><option value="WILTING">Wilting</option><option value="SPARSE">Sparse</option><option value="NONE">No leaves</option></select>
        </div>
        <div class="form-group">
          <label for="insp-soil">Soil Condition</label>
          <select id="insp-soil" name="soil_condition"><option value="">Not recorded</option><option value="MOIST">Moist</option><option value="DRY">Dry</option><option value="COMPACTED">Compacted</option><option value="WATERLOGGED">Waterlogged</option></select>
        </div>
        <div class="form-group">
          <label for="insp-water">Watering Condition</label>
          <select id="insp-water" name="watering_condition"><option value="">Not recorded</option><option value="ADEQUATE">Adequate</option><option value="INSUFFICIENT">Insufficient</option><option value="EXCESSIVE">Excessive</option><option value="NONE">Not watered</option></select>
        </div>
      </div>
      <div class="form-group">
        <label for="insp-remarks">Remarks / Observations</label>
        <textarea id="insp-remarks" name="remarks" rows="2" placeholder="Observations about growth, pests, damage, mulch…"></textarea>
      </div>
      <div class="form-row">
        <div class="form-group"><label for="insp-lat">Latitude</label><input type="number" step="0.000001" id="insp-lat" placeholder="Optional"></div>
        <div class="form-group">
          <label for="insp-lng">Longitude</label>
          <div class="flex gap-2"><input type="number" step="0.000001" id="insp-lng" placeholder="Optional"><button type="button" class="btn btn-sm" id="insp-gps-btn">Use my GPS</button></div>
        </div>
      </div>
      <div class="form-group">
        <label for="insp-photos">Evidence Photographs (JPEG, PNG, WebP — max 5MB each)</label>
        <input type="file" id="insp-photos" accept="image/jpeg,image/png,image/webp" multiple>
        <div class="form-hint">Photos require Cloudinary to be configured on the backend. If offline, photos cannot be queued — record them after reconnecting.</div>
      </div>
      <div id="insp-error" class="form-error" style="display:none"></div>
      <div class="modal-footer" style="padding:16px 0 0;border-top:1px solid var(--border);margin-top:10px">
        <button type="button" class="btn btn-ghost" id="insp-cancel">Cancel</button>
        <button type="button" class="btn" id="insp-draft-btn">Save Draft</button>
        <button type="button" class="btn" id="insp-queue-btn">Queue Offline</button>
        <button type="submit" class="btn btn-primary" id="insp-submit-btn">Submit Inspection</button>
      </div>
    </form>`;

  openModal("Record Tree Inspection", html, { wide: true });
  const treeSel = document.getElementById("insp-tree");
  await fillTreeSelect(treeSel, { selected: treeId, blankLabel: "Select a tree…" });
  if (treeId) {
    try {
      const tr = await api(`/trees/${treeId}`);
      const t = tr.data.tree;
      treeSel.innerHTML = `<option value="${esc(t.tree_id)}" selected>${esc(t.tree_code)} — ${esc(t.common_name || t.species_name || "Tree")}</option>`;
    } catch {
      treeSel.innerHTML = `<option value="${esc(treeId)}" selected>Tree ${esc(treeId.slice(0, 8))}…</option>`;
    }
  }

  bindGeolocationButton(document.getElementById("insp-gps-btn"), document.getElementById("insp-lat"), document.getElementById("insp-lng"));
  document.getElementById("insp-cancel").addEventListener("click", closeModal);

  // Restore draft if exists
  const draft = await getDraft("inspection-form");
  if (draft && !treeId) {
    const f = document.getElementById("insp-form");
    for (const [k, v] of Object.entries(draft.data || {})) {
      if (f.elements[k] && v !== null && v !== undefined) f.elements[k].value = v;
    }
    if (draft.data?.tree_id) treeSel.value = draft.data.tree_id;
    toast("Restored your saved inspection draft.", "success", 2600);
  }

  function collectPayload() {
    return {
      tree_id: treeId || treeSel.value,
      inspection_date: document.getElementById("insp-date").value ? new Date(document.getElementById("insp-date").value).toISOString() : new Date().toISOString(),
      condition: document.getElementById("insp-cond").value,
      height_cm: document.getElementById("insp-height").value !== "" ? Number(document.getElementById("insp-height").value) : null,
      trunk_girth_cm: document.getElementById("insp-girth").value !== "" ? Number(document.getElementById("insp-girth").value) : null,
      leaf_condition: document.getElementById("insp-leaf").value || null,
      soil_condition: document.getElementById("insp-soil").value || null,
      watering_condition: document.getElementById("insp-water").value || null,
      remarks: document.getElementById("insp-remarks").value.trim() || null,
      latitude: document.getElementById("insp-lat").value !== "" ? Number(document.getElementById("insp-lat").value) : null,
      longitude: document.getElementById("insp-lng").value !== "" ? Number(document.getElementById("insp-lng").value) : null
    };
  }

  function showErr(msg) {
    const e = document.getElementById("insp-error");
    e.textContent = msg; e.style.display = msg ? "block" : "none";
  }

  document.getElementById("insp-draft-btn").addEventListener("click", async () => {
    const data = {
      tree_id: treeSel.value, inspection_date: document.getElementById("insp-date").value, condition: document.getElementById("insp-cond").value,
      height_cm: document.getElementById("insp-height").value, trunk_girth_cm: document.getElementById("insp-girth").value,
      leaf_condition: document.getElementById("insp-leaf").value, soil_condition: document.getElementById("insp-soil").value,
      watering_condition: document.getElementById("insp-water").value, remarks: document.getElementById("insp-remarks").value,
      latitude: document.getElementById("insp-lat").value, longitude: document.getElementById("insp-lng").value
    };
    await saveDraft("inspection-form", data);
    toast("Inspection draft saved on this device (IndexedDB).");
  });

  document.getElementById("insp-queue-btn").addEventListener("click", async () => {
    const payload = collectPayload();
    if (!payload.tree_id) return showErr("Please select a tree before queuing.");
    if (payload.height_cm !== null && payload.height_cm < 0) return showErr("Height must be 0 or greater.");
    await queueItem({ kind: "INSPECTION", payload });
    await deleteDraft("inspection-form");
    closeModal();
    toast("Inspection queued for synchronization.", "success");
    onSaved && onSaved({ queued: true });
  });

  document.getElementById("insp-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    showErr("");
    const payload = collectPayload();
    if (!payload.tree_id) return showErr("Tree is required.");
    if (payload.height_cm !== null && payload.height_cm < 0) return showErr("Height must be non-negative.");

    if (!navigator.onLine) {
      await queueItem({ kind: "INSPECTION", payload });
      await deleteDraft("inspection-form");
      closeModal();
      toast("You are offline. Inspection saved to sync queue.");
      onSaved && onSaved({ queued: true });
      return;
    }

    const btn = document.getElementById("insp-submit-btn");
    btn.disabled = true; btn.textContent = "Submitting…";
    try {
      const r = await api("/inspections", { method: "POST", body: payload });
      const insp = r.data.inspection;
      await deleteDraft("inspection-form");
      const files = document.getElementById("insp-photos").files;
      let photoInfo = "";
      if (files && files.length) {
        const res = await uploadPhotosToTree(payload.tree_id, insp.inspection_id, files);
        if (res.failed.length) photoInfo = ` (${res.failed.length} photo(s) not uploaded: ${res.failed[0]})`;
      }
      closeModal();
      toast(`${r.message}.${photoInfo}`, photoInfo ? "warn" : "success", 5000);
      onSaved && onSaved(r.data);
    } catch (err) {
      showErr(formErrorMessage(err));
      btn.disabled = false; btn.textContent = "Submit Inspection";
    }
  });
}

// ---------- Task modal (create or update status offline) ----------
export async function openTaskModal({ treeId = "", projectId = "", onSaved } = {}) {
  // Only allow selecting projects where caller can create tasks (ADMIN/ORGANIZER/MEMBER project role or global ADMIN)
  const me = getCurrentUser();
  if (!me) { toast("Sign in to create maintenance tasks.", "warn"); return; }
  let manageable = [];
  try {
    const pr = await api("/projects?pageSize=100");
    manageable = (pr.data.projects || []).filter(p => me.role === "ADMIN" || ["ADMIN", "ORGANIZER", "MEMBER"].includes(p.my_role));
  } catch {}
  if (!manageable.length) {
    toast("You do not manage any projects where you can create maintenance tasks.", "warn");
    return;
  }

  const html = `
    <form id="task-form" novalidate>
      <div class="form-row">
        <div class="form-group">
          <label for="task-tree">Tree (optional if linked to project)</label>
          <select id="task-tree"></select>
        </div>
        <div class="form-group">
          <label for="task-project">Project</label>
          <select id="task-project"></select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="task-type">Task Type *</label>
          <select id="task-type">
            ${["WATERING","WEEDING","SOIL_MAINTENANCE","MULCHING","TREE_PROTECTION","TREE_INSPECTION","OTHER"].map(t => `<option value="${t}">${fmtLabel(t)}</option>`).join("")}
          </select>
        </div>
        <div class="form-group">
          <label for="task-due">Due Date</label>
          <input type="date" id="task-due">
        </div>
      </div>
      <div class="form-group">
        <label for="task-assign-search">Find Caretaker / Assignee (search name or email)</label>
        <input type="text" id="task-assign-search" placeholder="Type at least 2 characters…" autocomplete="off">
        <select id="task-assigned-to" class="mt-2"></select>
      </div>
      <div class="form-group">
        <label for="task-desc">Description / Instructions</label>
        <textarea id="task-desc" rows="2" placeholder="e.g. Water 5 litres per sapling early morning"></textarea>
      </div>
      <div id="task-error" class="form-error" style="display:none"></div>
      <div class="modal-footer" style="padding:16px 0 0;border-top:1px solid var(--border);margin-top:10px">
        <button type="button" class="btn btn-ghost" id="task-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" id="task-submit">Create Task</button>
      </div>
    </form>`;

  openModal("Create Maintenance Task", html);
  const treeSel = document.getElementById("task-tree");
  const projSel = document.getElementById("task-project");
  const assignSel = document.getElementById("task-assigned-to");
  await fillTreeSelect(treeSel, { selected: treeId, blankLabel: "No specific tree (project-level)" });
  const validSel = projectId && manageable.some(p => p.project_id === projectId) ? projectId : "";
  projSel.innerHTML = `<option value="">— Select project —</option>` +
    manageable.map(p => `<option value="${esc(p.project_id)}" ${p.project_id === validSel ? "selected" : ""}>${esc(p.project_name)}</option>`).join("");

  if (me) assignSel.innerHTML = `<option value="${esc(me.user_id)}">${esc(me.full_name)} (me)</option><option value="">Unassigned</option>`;

  let searchTimer;
  document.getElementById("task-assign-search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    if (q.length < 2) return;
    searchTimer = setTimeout(async () => {
      try {
        const r = await api(`/users/lookup?q=${encodeURIComponent(q)}`);
        const users = r.data.users || [];
        assignSel.innerHTML = users.map(u => `<option value="${esc(u.user_id)}">${esc(u.full_name)} (${fmtLabel(u.role)})</option>`).join("") || `<option value="">No users found</option>`;
      } catch {}
    }, 250);
  });

  document.getElementById("task-cancel").addEventListener("click", closeModal);

  function collect() {
    return {
      tree_id: treeSel.value || null,
      project_id: projSel.value || null,
      task_type: document.getElementById("task-type").value,
      assigned_to: assignSel.value || null,
      description: document.getElementById("task-desc").value.trim() || null,
      due_date: document.getElementById("task-due").value || null
    };
  }

  document.getElementById("task-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = collect();
    const errEl = document.getElementById("task-error");
    errEl.style.display = "none";
    if (!body.tree_id && !body.project_id) {
      errEl.textContent = "Select a tree or a project for this task.";
      errEl.style.display = "block";
      return;
    }
    if (!navigator.onLine) {
      await queueItem({ kind: "TASK_CREATE", payload: body });
      closeModal();
      toast("Offline: task queued for creation on sync.");
      onSaved && onSaved({ queued: true });
      return;
    }
    const btn = document.getElementById("task-submit");
    btn.disabled = true;
    try {
      await api("/tasks", { method: "POST", body });
      closeModal();
      toast("Maintenance task created.");
      onSaved && onSaved();
    } catch (err) {
      errEl.textContent = formErrorMessage(err);
      errEl.style.display = "block";
      btn.disabled = false;
    }
  });
}

export async function openReplacementModal(tree, onSaved) {
  const today = new Date().toISOString().slice(0, 10);
  openModal(`Register Replacement for ${tree.tree_code}`, `
    <div class="alert alert-warn">Replacement trees have their own ID and inspection history. They are never counted toward original cohort survival.</div>
    <form id="rep-form">
      <div class="form-row">
        <div class="form-group"><label for="rep-date">Planting Date *</label><input type="date" id="rep-date" value="${today}" required></div>
        <div class="form-group"><label for="rep-species">Species</label><input type="text" id="rep-species" value="${esc(tree.species_name || "")}"></div>
      </div>
      <div class="form-group"><label for="rep-common">Common Name</label><input type="text" id="rep-common" value="${esc(tree.common_name || "")}"></div>
      <div class="form-group"><label for="rep-remarks">Remarks</label><textarea id="rep-remarks" rows="2" placeholder="Replacement reason / notes"></textarea></div>
      <div id="rep-error" class="form-error" style="display:none"></div>
    </form>`, {
      footerHtml: `<button class="btn btn-ghost" id="rep-cancel">Cancel</button><button class="btn btn-primary" id="rep-submit">Register Replacement</button>`
    });
  document.getElementById("rep-cancel").addEventListener("click", closeModal);
  document.getElementById("rep-submit").addEventListener("click", async () => {
    const planted_date = document.getElementById("rep-date").value;
    const err = document.getElementById("rep-error");
    if (!planted_date) { err.textContent = "Planting date is required"; err.style.display = "block"; return; }
    try {
      const r = await api(`/trees/${tree.tree_id}/replacements`, {
        method: "POST",
        body: { planted_date, species_name: document.getElementById("rep-species").value, common_name: document.getElementById("rep-common").value, remarks: document.getElementById("rep-remarks").value }
      });
      closeModal();
      toast(`Replacement registered: ${r.data.tree.tree_code}`);
      onSaved && onSaved(r.data.tree);
    } catch (e) {
      err.textContent = formErrorMessage(e); err.style.display = "block";
    }
  });
}
