import { api } from "./api.js";
import { ready, setPageContent, esc, toast, formErrorMessage, getCurrentUser } from "./ui.js";
import { bindGeolocationButton } from "./forms.js";

(async () => {
  if (!await ready) return;
  const editId = new URLSearchParams(window.location.search).get("id");
  const cu = getCurrentUser();
  if (!editId && cu && !["ADMIN", "ORGANIZER", "INDIVIDUAL"].includes(cu.role)) {
    setPageContent(`
      <div class="page-header"><div><h2>Create Plantation Project</h2><p>Restricted by role permissions</p></div><a href="projects.html" class="btn">← Back to Projects</a></div>
      <div class="card"><div class="alert alert-warn">Your account role (${esc(cu.role)}) cannot create plantation projects. Individual, Organizer and Admin accounts can create projects.</div>
      <p class="muted">You can view assigned tasks and submit tree observations from your assigned trees.</p></div>`);
    return;
  }

  setPageContent(`
    <div class="page-header">
      <div><h2>${editId ? "Edit Project" : "Create Plantation Project"}</h2><p>${editId ? "Update project details below." : "Define your plantation campaign. You can add sites and register trees immediately after."}</p></div>
      <a href="projects.html" class="btn">← Back to Projects</a>
    </div>

    <div id="success-box" style="display:none" class="card">
      <h3 class="text-success mt-0" id="success-title">Project created!</h3>
      <p id="success-msg" class="muted"></p>
      <div class="flex gap-2 flex-wrap mt-3">
        <a class="btn btn-primary" id="success-add-tree" href="#">+ Register Trees Now</a>
        <a class="btn btn-outline" id="success-view" href="projects.html">View Projects</a>
        <button class="btn" id="create-another-btn">Create Another Project</button>
      </div>
    </div>

    <form id="project-form" class="card" novalidate>
      <div id="form-alert" style="display:none" class="alert alert-danger" role="alert"></div>
      <div class="form-group">
        <label for="project_name">Project name *</label>
        <input type="text" id="project_name" name="project_name" required minlength="2" maxlength="160" placeholder="e.g. Green Campus Plantation 2026">
        <div class="form-error" data-err="project_name"></div>
      </div>
      <div class="form-group">
        <label for="description">Description</label>
        <textarea id="description" name="description" rows="3" maxlength="5000" placeholder="Goals, community involved, ecological objectives…"></textarea>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label for="start_date">Start date</label>
          <input type="date" id="start_date" name="start_date">
          <div class="form-error" data-err="start_date"></div>
        </div>
        <div class="form-group">
          <label for="end_date">End date</label>
          <input type="date" id="end_date" name="end_date">
          <div class="form-hint">Leave blank for an open-ended monitoring program.</div>
          <div class="form-error" data-err="end_date"></div>
        </div>
      </div>
      <div class="form-row-3">
        <div class="form-group">
          <label for="target_tree_count">Plantation target (tree count)</label>
          <input type="number" min="0" step="1" id="target_tree_count" name="target_tree_count" placeholder="e.g. 500">
          <div class="form-error" data-err="target_tree_count"></div>
        </div>
        <div class="form-group">
          <label for="visibility">Project visibility *</label>
          <select id="visibility" name="visibility">
            <option value="PRIVATE">Private — only members &amp; organizer</option>
            <option value="PUBLIC">Public — visible to visitors &amp; on landing page</option>
          </select>
        </div>
        <div class="form-group">
          <label for="status">Project status</label>
          <select id="status" name="status">
            <option value="PLANNED">Planned</option>
            <option value="ACTIVE" selected>Active</option>
            <option value="COMPLETED">Completed</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label for="location">Main location</label>
        <input type="text" id="location" name="location" maxlength="300" placeholder="City / District / State">
      </div>

      <div class="form-group">
        <label>Project image (optional)</label>
        <div class="form-row">
          <div><input type="file" id="project_image_file" accept="image/jpeg,image/png,image/webp"><div class="form-hint">Upload via Cloudinary (requires CLOUDINARY_* configured on server).</div></div>
          <div><input type="url" id="image_url" name="image_url" placeholder="Or paste an image URL (https://…)"><div class="form-hint">If you already host the banner image, provide its URL here.</div></div>
        </div>
      </div>

      <div id="initial-site-section">
        <hr style="border:none;border-top:1px solid var(--border);margin:20px 0">
        <h3 style="margin-top:0;font-size:16px">Initial Plantation Site (optional — can be added later)</h3>
        <div class="form-row">
          <div class="form-group"><label for="site_name">Site name</label><input type="text" id="site_name" placeholder="e.g. East Gate Plot"></div>
          <div class="form-group"><label for="site_address">Site address</label><input type="text" id="site_address" placeholder="Specific plot address or landmark"></div>
        </div>
        <div class="form-row-3">
          <div class="form-group"><label for="site_lat">Latitude</label><input type="number" step="0.000001" id="site_lat" placeholder="Optional"></div>
          <div class="form-group"><label for="site_lng">Longitude</label>
            <div class="flex gap-2"><input type="number" step="0.000001" id="site_lng" placeholder="Optional"><button type="button" class="btn btn-sm" id="site-gps">Use my GPS</button></div>
          </div>
        </div>
      </div>

      <div class="flex gap-2 mt-3">
        <button type="submit" class="btn btn-primary btn-lg" id="submit-btn">${editId ? "Save Changes" : "Create Project"}</button>
        <a href="projects.html" class="btn btn-lg btn-ghost">Cancel</a>
      </div>
    </form>
  `);

  bindGeolocationButton(document.getElementById("site-gps"), document.getElementById("site_lat"), document.getElementById("site_lng"));

  if (editId) {
    document.body.dataset.title = "Edit Project";
    document.getElementById("initial-site-section").style.display = "none";
    try {
      const r = await api(`/projects/${editId}`);
      const p = r.data.project;
      const f = document.getElementById("project-form");
      f.elements.project_name.value = p.project_name || "";
      f.elements.description.value = p.description || "";
      f.elements.start_date.value = p.start_date ? String(p.start_date).slice(0, 10) : "";
      f.elements.end_date.value = p.end_date ? String(p.end_date).slice(0, 10) : "";
      f.elements.target_tree_count.value = p.target_tree_count ?? "";
      f.elements.visibility.value = p.visibility || "PRIVATE";
      f.elements.status.value = p.status || "ACTIVE";
      f.elements.location.value = p.location || "";
      f.elements.image_url.value = p.image_url || "";
    } catch (err) {
      document.getElementById("form-alert").textContent = formErrorMessage(err);
      document.getElementById("form-alert").style.display = "block";
    }
  }

  document.getElementById("create-another-btn").addEventListener("click", () => {
    window.location.href = "create-project.html";
  });

  document.getElementById("project-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    document.querySelectorAll("[data-err]").forEach(el => el.textContent = "");
    const alertEl = document.getElementById("form-alert");
    alertEl.style.display = "none";

    const f = e.target;
    const project_name = f.elements.project_name.value.trim();
    const start_date = f.elements.start_date.value || null;
    const end_date = f.elements.end_date.value || null;
    const targetRaw = f.elements.target_tree_count.value;

    let valid = true;
    const err = (name, msg) => { document.querySelector(`[data-err="${name}"]`).textContent = msg; valid = false; };
    if (project_name.length < 2) err("project_name", "Project name must be at least 2 characters.");
    if (start_date && end_date && end_date < start_date) err("end_date", "End date cannot be before start date.");
    if (targetRaw !== "" && (Number(targetRaw) < 0 || !Number.isInteger(Number(targetRaw)))) err("target_tree_count", "Target must be a non-negative whole number.");
    if (!valid) return;

    const btn = document.getElementById("submit-btn");
    btn.disabled = true; btn.textContent = editId ? "Saving…" : "Creating…";

    try {
      let image_url = f.elements.image_url.value.trim() || null;
      const file = document.getElementById("project_image_file").files[0];
      if (file) {
        const fd = new FormData();
        fd.append("image", file);
        fd.append("purpose", "project");
        try {
          const up = await api("/uploads/images", { method: "POST", body: fd });
          image_url = up.data.image_url;
        } catch (upErr) {
          toast(`Project image not uploaded: ${upErr.message}. Continuing with project details.`, "warn", 6000);
        }
      }

      const body = {
        project_name,
        description: f.elements.description.value.trim() || null,
        start_date,
        end_date,
        target_tree_count: targetRaw !== "" ? Number(targetRaw) : null,
        location: f.elements.location.value.trim() || null,
        visibility: f.elements.visibility.value,
        status: f.elements.status.value,
        image_url
      };

      if (editId) {
        await api(`/projects/${editId}`, { method: "PUT", body });
        toast("Project updated.");
        window.location.href = "projects.html?open=" + encodeURIComponent(editId);
        return;
      }

      const r = await api("/projects", { method: "POST", body });
      const project = r.data.project;
      let siteNote = "";
      const site_name = document.getElementById("site_name").value.trim();
      if (site_name.length >= 2) {
        try {
          const lat = document.getElementById("site_lat").value;
          const lng = document.getElementById("site_lng").value;
          await api(`/projects/${project.project_id}/sites`, {
            method: "POST",
            body: { site_name, address: document.getElementById("site_address").value.trim() || null, latitude: lat !== "" ? Number(lat) : null, longitude: lng !== "" ? Number(lng) : null }
          });
          siteNote = ` Site "${site_name}" was also created — you can start registering trees right away.`;
        } catch (se) {
          siteNote = ` (Initial site could not be added: ${se.message}. Add it from Projects page.)`;
        }
      } else {
        siteNote = " Remember to add a plantation site before registering trees (you can do that from Projects → View Details).";
      }

      f.style.display = "none";
      document.getElementById("success-box").style.display = "block";
      document.getElementById("success-msg").textContent = `"${project.project_name}" is ready.${siteNote}`;
      document.getElementById("success-add-tree").href = `add-tree.html?project_id=${encodeURIComponent(project.project_id)}`;
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      alertEl.textContent = formErrorMessage(err);
      alertEl.style.display = "block";
      btn.disabled = false; btn.textContent = editId ? "Save Changes" : "Create Project";
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });
})();
