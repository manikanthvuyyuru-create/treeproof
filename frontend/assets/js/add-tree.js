import { api } from "./api.js";
import { ready, setPageContent, esc, fmtLabel, toast, formErrorMessage, getCurrentUser } from "./ui.js";
import { fillProjectSelect, fillSiteSelect, bindGeolocationButton } from "./forms.js";

const params = new URLSearchParams(window.location.search);
const editId = params.get("edit");

(async () => {
  if (!await ready) return;
  const me = getCurrentUser();
  const today = new Date().toISOString().slice(0, 10);

  setPageContent(`
    <div class="page-header">
      <div>
        <h2>${editId ? "Edit Tree Record" : "Register a Planted Tree"}</h2>
        <p>${editId ? "Update tree details. Tree ID and site remain fixed." : "The server assigns a unique Tree ID (format TP-YYYY-000001) inside a database transaction."}</p>
      </div>
      <a href="${editId ? `tree-details.html?id=${esc(editId)}` : "trees.html"}" class="btn">← Back</a>
    </div>

    <div id="result-card" class="card" style="display:none;border-left:5px solid var(--primary)"></div>

    <form id="tree-form" class="card" novalidate style="max-width:920px">
      <div id="form-alert" class="alert alert-danger" style="display:none" role="alert"></div>

      <h3 style="margin-top:0;font-size:15px;color:var(--primary)">Identity &amp; Species</h3>
      <div class="form-row-3">
        <div class="form-group">
          <label for="common_name">Tree name / Common name</label>
          <input type="text" id="common_name" name="common_name" maxlength="120" placeholder="e.g. Neem sapling 12">
        </div>
        <div class="form-group">
          <label for="species_name">Species *</label>
          <input type="text" id="species_name" name="species_name" maxlength="120" placeholder="e.g. Azadirachta indica" required>
          <div class="form-hint">Common species: Neem (Azadirachta indica), Peepal (Ficus religiosa), Teak (Tectona grandis), Mango (Mangifera indica).</div>
        </div>
        <div class="form-group">
          <label for="planted_date">Plantation date *</label>
          <input type="date" id="planted_date" name="planted_date" value="${today}" required>
          <div class="form-error" data-err="planted_date"></div>
        </div>
      </div>

      <h3 style="font-size:15px;color:var(--primary)">Location</h3>
      <div class="form-row">
        <div class="form-group">
          <label for="project_id">Project *</label>
          <select id="project_id" name="project_id" required></select>
          <div class="form-hint">You must be an organizer, member or admin of the project to register trees.</div>
        </div>
        <div class="form-group">
          <label for="site_id">Plantation site *</label>
          <select id="site_id" name="site_id" required></select>
          <div class="form-hint" id="site-hint">Select a project first. Need a new site? <a href="projects.html">Add one under Projects</a>.</div>
        </div>
      </div>
      <div class="form-row-3">
        <div class="form-group">
          <label for="latitude">Latitude</label>
          <input type="number" step="0.000001" min="-90" max="90" id="latitude" name="latitude" placeholder="e.g. 18.520400">
        </div>
        <div class="form-group">
          <label for="longitude">Longitude</label>
          <input type="number" step="0.000001" min="-180" max="180" id="longitude" name="longitude" placeholder="e.g. 73.856700">
        </div>
        <div class="form-group" style="display:flex;align-items:flex-end">
          <button type="button" class="btn" id="gps-btn" style="width:100%">📍 Use my GPS</button>
        </div>
      </div>

      <h3 style="font-size:15px;color:var(--primary)">People &amp; Care</h3>
      <div class="form-row-3">
        <div class="form-group">
          <label>Planted by</label>
          <input type="text" value="${esc(me?.full_name || "")}" disabled>
          <div class="form-hint">Recorded automatically as your signed-in account.</div>
        </div>
        <div class="form-group" id="caretaker-group">
          <label for="caretaker-search">Caretaker (optional)</label>
          <input type="text" id="caretaker-search" placeholder="Search name or email (min 2 chars)…" autocomplete="off">
          <select id="caretaker_id" name="caretaker_id" class="mt-2"><option value="">— Unassigned —</option></select>
        </div>
        <div class="form-group">
          <label for="current_status">Initial status</label>
          <select id="current_status" name="current_status">
            <option value="ALIVE">Alive</option>
            <option value="NEEDS_ATTENTION">Needs Attention</option>
            <option value="NEEDS_INSPECTION" selected>Needs Inspection (unconfirmed until inspected)</option>
          </select>
          <div class="form-hint">Tip: "Needs Inspection" keeps new plantings out of survival stats until verified alive.</div>
        </div>
      </div>

      <div id="photo-group" class="form-group">
        <label for="photo">Initial photograph</label>
        <input type="file" id="photo" accept="image/jpeg,image/png,image/webp">
        <div class="form-hint">JPEG, PNG or WebP, max 5MB. Upload uses Cloudinary. If Cloudinary is not configured on the server, the tree is still registered and you will be notified honestly that the photo could not be stored.</div>
      </div>

      <div class="form-group">
        <label for="remarks">Remarks</label>
        <textarea id="remarks" name="remarks" rows="3" maxlength="2000" placeholder="Sapling source, pit size, guard installed, initial height…"></textarea>
      </div>

      <div class="flex gap-2 flex-wrap mt-3">
        <button type="submit" class="btn btn-primary btn-lg" id="submit-btn">${editId ? "Save Changes" : "Register Tree & Generate ID"}</button>
        <a href="${editId ? `tree-details.html?id=${esc(editId)}` : "trees.html"}" class="btn btn-lg">Cancel</a>
      </div>
    </form>
  `);

  const projSel = document.getElementById("project_id");
  const siteSel = document.getElementById("site_id");

  bindGeolocationButton(document.getElementById("gps-btn"), document.getElementById("latitude"), document.getElementById("longitude"));

  // Prefill site coordinates when site chosen (if lat/lng empty)
  async function onProjectChange(selectedSite = "") {
    const pid = projSel.value;
    await fillSiteSelect(siteSel, pid, { selected: selectedSite, blankLabel: "Select a plantation site…" });
    try {
      const r = await api(`/projects/${pid}/sites`);
      siteSel.dataset.sites = JSON.stringify(r.data.sites || []);
    } catch { siteSel.dataset.sites = "[]"; }
  }

  await fillProjectSelect(projSel, { selected: params.get("project_id") || "", blankLabel: "— Select project —" });
  if (!editId) {
    try {
      const pr = await api("/projects?pageSize=100");
      const allowedIds = new Set((pr.data.projects || []).filter(p => me && (me.role === "ADMIN" || ["ADMIN", "ORGANIZER", "MEMBER"].includes(p.my_role))).map(p => p.project_id));
      [...projSel.options].forEach(o => { if (o.value && !allowedIds.has(o.value)) o.remove(); });
      if (projSel.value && !allowedIds.has(projSel.value)) projSel.value = "";
    } catch {}
  }
  if (projSel.value) await onProjectChange(params.get("site_id") || "");

  projSel.addEventListener("change", () => onProjectChange(""));
  siteSel.addEventListener("change", () => {
    try {
      const sites = JSON.parse(siteSel.dataset.sites || "[]");
      const s = sites.find(x => x.site_id === siteSel.value);
      if (s && s.latitude != null && s.longitude != null && !document.getElementById("latitude").value && !document.getElementById("longitude").value) {
        // Offer site centroid as a starting hint without forcing it? Fill only if empty — convenient, editable.
        document.getElementById("latitude").value = Number(s.latitude).toFixed(6);
        document.getElementById("longitude").value = Number(s.longitude).toFixed(6);
        toast("Site centre coordinates filled in — you can adjust them or click Use my GPS.", "success", 3000);
      }
    } catch {}
  });

  // Caretaker lookup
  let careTimer;
  document.getElementById("caretaker-search").addEventListener("input", (e) => {
    clearTimeout(careTimer);
    const q = e.target.value.trim();
    if (q.length < 2) return;
    careTimer = setTimeout(async () => {
      try {
        const r = await api(`/users/lookup?q=${encodeURIComponent(q)}`);
        const sel = document.getElementById("caretaker_id");
        const users = r.data.users || [];
        sel.innerHTML = `<option value="">— Unassigned —</option>` + users.map(u => `<option value="${esc(u.user_id)}">${esc(u.full_name)} (${fmtLabel(u.role)})</option>`).join("");
      } catch {}
    }, 250);
  });

  // Edit mode
  if (editId) {
    document.querySelectorAll("h2").forEach(h => h.textContent = "Edit Tree Record");
    document.querySelector("body").dataset.title = "Edit Tree";
    document.getElementById("photo-group").style.display = "none";
    try {
      const r = await api(`/trees/${editId}`);
      const t = r.data.tree;
      if (!["ADMIN", "ORGANIZER"].includes(r.data.access_role)) {
        const a = document.getElementById("form-alert");
        a.textContent = "You do not have permission to edit this tree. Only project organizers/admins can edit tree details.";
        a.style.display = "block";
        document.getElementById("submit-btn").disabled = true;
        document.getElementById("submit-btn").style.display = "none";
        return;
      }
      await fillProjectSelect(projSel, { selected: t.project_id, blankLabel: "— Select project —" });
      await onProjectChange(t.site_id);
      projSel.disabled = true;
      siteSel.disabled = true;
      siteSel.insertAdjacentHTML("afterend", `<div class="form-hint">Site cannot be changed after registration (preserves historical site reporting).</div>`);
      document.getElementById("common_name").value = t.common_name || "";
      document.getElementById("species_name").value = t.species_name || "";
      document.getElementById("planted_date").value = t.planted_date ? String(t.planted_date).slice(0, 10) : today;
      document.getElementById("latitude").value = t.latitude ?? "";
      document.getElementById("longitude").value = t.longitude ?? "";
      document.getElementById("remarks").value = t.remarks || "";
      if (t.caretaker_id) document.getElementById("caretaker_id").innerHTML = `<option value="${esc(t.caretaker_id)}" selected>${esc(t.caretaker_name || "Current caretaker")}</option>`;
    } catch (err) {
      const a = document.getElementById("form-alert");
      a.textContent = "Unable to load tree for editing: " + formErrorMessage(err);
      a.style.display = "block";
    }
  }

  document.getElementById("tree-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById("form-alert");
    alertEl.style.display = "none";
    document.querySelectorAll("[data-err]").forEach(el => el.textContent = "");

    const planted_date = document.getElementById("planted_date").value;
    const latRaw = document.getElementById("latitude").value;
    const lngRaw = document.getElementById("longitude").value;
    const species_name = document.getElementById("species_name").value.trim();

    let ok = true;
    if (!species_name) { document.querySelector('[data-err="planted_date"]').textContent = ""; toast("Species is required.", "error"); ok = false; }
    if (!planted_date) { document.querySelector('[data-err="planted_date"]').textContent = "Plantation date is required."; ok = false; }
    if (!editId && (!projSel.value || !siteSel.value)) { toast("Please choose a project and plantation site.", "error"); ok = false; }
    if (latRaw !== "" && (Number(latRaw) < -90 || Number(latRaw) > 90)) { toast("Latitude must be between -90 and 90.", "error"); ok = false; }
    if (lngRaw !== "" && (Number(lngRaw) < -180 || Number(lngRaw) > 180)) { toast("Longitude must be between -180 and 180.", "error"); ok = false; }
    if (!ok) return;

    const btn = document.getElementById("submit-btn");
    btn.disabled = true; btn.textContent = editId ? "Saving…" : "Registering…";

    const body = {
      common_name: document.getElementById("common_name").value.trim(),
      species_name,
      planted_date,
      caretaker_id: document.getElementById("caretaker_id").value || null,
      latitude: latRaw !== "" ? Number(latRaw) : null,
      longitude: lngRaw !== "" ? Number(lngRaw) : null,
      remarks: document.getElementById("remarks").value.trim()
    };

    try {
      if (editId) {
        await api(`/trees/${editId}`, { method: "PUT", body });
        toast("Tree updated.");
        window.location.href = `tree-details.html?id=${encodeURIComponent(editId)}`;
        return;
      }

      const payload = { ...body, common_name: body.common_name || null, remarks: body.remarks || null, site_id: siteSel.value, current_status: document.getElementById("current_status").value };
      const r = await api("/trees", { method: "POST", body: payload });
      const tree = r.data.tree;

      let photoNote = "";
      const file = document.getElementById("photo").files[0];
      if (file) {
        const fd = new FormData();
        fd.append("image", file);
        fd.append("tree_id", tree.tree_id);
        try {
          await api("/uploads/images", { method: "POST", body: fd });
          photoNote = `<div class="alert alert-success mt-3">Initial photograph uploaded successfully.</div>`;
        } catch (upErr) {
          photoNote = `<div class="alert alert-warn mt-3"><strong>Tree registered, but photo was not uploaded:</strong> ${esc(upErr.message)}<br><small>The tree record itself is saved. You can upload the photograph later from Tree Details → Photographs.</small></div>`;
        }
      }

      document.getElementById("result-card").innerHTML = `
        <h3 class="mt-0 text-success">Tree registered successfully!</h3>
        <p>Your unique Tree ID is:</p>
        <div class="mono" style="font-size:28px;font-weight:800;color:var(--primary);letter-spacing:1px">${esc(tree.tree_code)}</div>
        ${photoNote}
        <div class="flex gap-2 flex-wrap mt-4">
          <a class="btn btn-primary" href="tree-details.html?id=${esc(tree.tree_id)}">Open Tree Details</a>
          <button class="btn btn-outline" id="register-another-btn">Register Another Tree</button>
          <a class="btn" href="trees.html">Go to Trees Registry</a>
        </div>`;
      document.getElementById("result-card").style.display = "block";
      document.getElementById("register-another-btn").addEventListener("click", () => {
        document.getElementById("common_name").value = "";
        document.getElementById("remarks").value = "";
        document.getElementById("photo").value = "";
        document.getElementById("latitude").value = "";
        document.getElementById("longitude").value = "";
        document.getElementById("result-card").style.display = "none";
        btn.disabled = false; btn.textContent = "Register Tree & Generate ID";
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      btn.disabled = false; btn.textContent = "Register Tree & Generate ID";
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast(`Registered ${tree.tree_code}`);
    } catch (err) {
      alertEl.textContent = formErrorMessage(err);
      alertEl.style.display = "block";
      btn.disabled = false; btn.textContent = editId ? "Save Changes" : "Register Tree & Generate ID";
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });
})();
