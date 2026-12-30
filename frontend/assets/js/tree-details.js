import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, fmtDateTime, fmtLabel, badge, toast, openModal, closeModal, formErrorMessage, getCurrentUser } from "./ui.js";
import { openInspectionModal, openReplacementModal } from "./forms.js";
import { cacheRecords, getCachedRecords } from "./offline.js";

const treeId = new URLSearchParams(window.location.search).get("id");
let data = null; // tree detail payload
let inspections = [];
let historyItems = [];
let growthChart = null;

function userCanManageTree() {
  const u = getCurrentUser();
  if (!u || !data) return false;
  return u.role === "ADMIN" || data.access_role === "ADMIN" || data.access_role === "ORGANIZER";
}
function userCanReview() {
  const u = getCurrentUser();
  if (!u || !data) return false;
  return u.role === "ADMIN" || u.role === "INSPECTOR" || data.access_role === "ADMIN" || data.access_role === "ORGANIZER";
}

function tabsHtml() {
  const tabs = [
    ["overview", "Overview"],
    ["inspections", `Inspection History (${inspections.length})`],
    ["photos", `Photographs (${data.photos?.length || 0})`],
    ["growth", "Growth History"],
    ["maintenance", `Maintenance History (${data.tasks?.length || 0})`],
    ["replacements", "Replacement Information"]
  ];
  return `<div class="tabs" role="tablist">${tabs.map(([k, label], i) => `<button class="tab-btn ${i === 0 ? "active" : ""}" role="tab" data-tab="${k}">${label}</button>`).join("")}</div>
    <div class="card">
      <div class="tab-panel active" id="panel-overview"></div>
      <div class="tab-panel" id="panel-inspections"></div>
      <div class="tab-panel" id="panel-photos"></div>
      <div class="tab-panel" id="panel-growth"></div>
      <div class="tab-panel" id="panel-maintenance"></div>
      <div class="tab-panel" id="panel-replacements"></div>
    </div>`;
}

function renderAll() {
  const t = data.tree;
  const p = data.latest_inspection;
  const initialPhoto = data.photos && data.photos.length ? data.photos[data.photos.length - 1] : null;

  setPageContent(`
    <div class="page-header">
      <div>
        <div class="flex items-center gap-3 flex-wrap">
          <span class="mono" style="font-size:26px;font-weight:800;color:var(--primary)">${esc(t.tree_code)}</span>
          ${badge(t.current_status)}
          <span class="badge ${t.replacement_of ? "badge-amber" : "badge-green"}">${t.replacement_of ? "Replacement Tree" : "Original Tree"}</span>
        </div>
        <p style="margin-top:6px"><strong>${esc(t.common_name || "Unnamed tree")}</strong> · <em>${esc(t.species_name || "Unknown species")}</em> · ${esc(t.project_name)} / ${esc(t.site_name)}</p>
      </div>
      <div class="page-actions">
        <a href="trees.html" class="btn btn-sm">← All Trees</a>
        <a href="map.html?focus=${esc(t.tree_id)}" class="btn btn-sm">Map</a>
        <button class="btn btn-primary btn-sm" id="btn-record-insp">+ Record Inspection</button>
        ${userCanManageTree() ? `<a class="btn btn-sm" href="add-tree.html?edit=${esc(t.tree_id)}" id="btn-edit-tree">Edit Tree</a>
        <button class="btn btn-sm" id="btn-replacement">Register Replacement</button>` : ""}
      </div>
    </div>

    <div class="grid grid-4">
      <div class="stat-card accent">
        <div class="stat-label">Growth Since Previous Approved</div>
        <div class="stat-value">${data.growth_cm !== null && data.growth_cm !== undefined ? `${data.growth_cm >= 0 ? "+" : ""}${Number(data.growth_cm).toFixed(1)} cm` : "—"}</div>
        <div class="stat-sub">${data.growth_cm !== null ? "Latest approved height minus previous approved" : "Needs at least two approved height measurements"}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Latest Approved Height</div>
        <div class="stat-value">${p?.height_cm != null ? `${p.height_cm} cm` : "—"}</div>
        <div class="stat-sub">${p ? `Measured ${fmtDate(p.inspection_date)}` : "No approved height measurement yet"}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">GPS Coordinates</div>
        <div class="stat-value" style="font-size:17px">${t.latitude != null && t.longitude != null ? `${Number(t.latitude).toFixed(5)}, ${Number(t.longitude).toFixed(5)}` : "Not set"}</div>
        <div class="stat-sub">${t.site_address ? esc(t.site_address) : esc(t.site_name)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Planted</div>
        <div class="stat-value" style="font-size:20px">${fmtDate(t.planted_date)}</div>
        <div class="stat-sub">Caretaker: ${esc(t.caretaker_name || "Unassigned")}</div>
      </div>
    </div>

    ${tabsHtml()}

    <div class="card">
      <div class="card-header"><h3 class="card-title">Tree Lifecycle Timeline (Chronological)</h3><span class="muted" style="font-size:12px">Newest events first — registrations, inspections, reviews, replacements &amp; completed care</span></div>
      <div id="timeline-box"></div>
    </div>
  `);

  // Wire top actions
  document.getElementById("btn-record-insp").addEventListener("click", () => {
    openInspectionModal({ treeId: t.tree_id, onSaved: () => loadTreeData() });
  });
  document.getElementById("btn-replacement")?.addEventListener("click", () => {
    openReplacementModal(t, () => { loadTreeData(); });
  });

  // Tabs
  document.querySelectorAll("[data-tab]").forEach(btn => btn.addEventListener("click", () => activateTab(btn.dataset.tab)));

  renderOverview();
  renderInspectionsTab();
  renderPhotosTab();
  renderGrowthTab();
  renderMaintenanceTab();
  renderReplacementsTab();
  renderTimeline();

  const wantedTab = new URLSearchParams(window.location.search).get("tab");
  if (wantedTab && document.getElementById(`panel-${wantedTab}`)) activateTab(wantedTab);
}

function activateTab(key) {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === key));
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `panel-${key}`));
  if (key === "growth") setTimeout(drawGrowthChart, 30);
}

function renderOverview() {
  const t = data.tree;
  const latestOverall = inspections[0] || null;
  const initialPhoto = data.photos && data.photos.length ? data.photos[data.photos.length - 1] : null;
  document.getElementById("panel-overview").innerHTML = `
    <div class="grid grid-2">
      <div>
        <h4 class="mt-0">Tree Information</h4>
        <dl class="kv-list">
          <dt>Tree ID</dt><dd class="mono"><strong>${esc(t.tree_code)}</strong></dd>
          <dt>Tree name</dt><dd>${esc(t.common_name || "—")}</dd>
          <dt>Species</dt><dd><em>${esc(t.species_name || "—")}</em></dd>
          <dt>Plantation date</dt><dd>${fmtDate(t.planted_date)}</dd>
          <dt>Current status</dt><dd>${badge(t.current_status)}</dd>
          <dt>Cohort</dt><dd>${t.replacement_of ? `Replacement of ${data.original_tree ? `<a href="tree-details.html?id=${esc(data.original_tree.tree_id)}">${esc(data.original_tree.tree_code)}</a>` : "original tree"}` : "Original planted tree (included in original survival cohort)"}</dd>
          <dt>Caretaker</dt><dd>${esc(t.caretaker_name || "Unassigned")}</dd>
          <dt>Planted by (user ID)</dt><dd class="mono" style="font-size:12px">${esc(t.planted_by || "—")}</dd>
          <dt>Remarks</dt><dd>${esc(t.remarks || "—")}</dd>
        </dl>
      </div>
      <div>
        <h4 class="mt-0">Location &amp; Project</h4>
        <dl class="kv-list">
          <dt>Plantation project</dt><dd><a href="projects.html?open=${esc(t.project_id)}">${esc(t.project_name)}</a></dd>
          <dt>Plantation site</dt><dd>${esc(t.site_name)}</dd>
          <dt>Site address</dt><dd>${esc(t.site_address || "—")}</dd>
          <dt>GPS coordinates</dt><dd>${t.latitude != null && t.longitude != null ? `<span class="mono">${Number(t.latitude).toFixed(6)}, ${Number(t.longitude).toFixed(6)}</span>` : "Not recorded"}</dd>
          <dt>Visibility</dt><dd>${badge(t.visibility)}</dd>
        </dl>
        <h4>Growth &amp; Latest Inspection</h4>
        <dl class="kv-list">
          <dt>Latest inspection</dt><dd>${latestOverall ? `${fmtDateTime(latestOverall.inspection_date)} (${fmtLabel(latestOverall.condition)}, ${fmtLabel(latestOverall.review_status)})` : "No inspections yet"}</dd>
          <dt>Latest approved height</dt><dd>${data.latest_inspection?.height_cm != null ? `${data.latest_inspection.height_cm} cm` : "—"}</dd>
          <dt>Previous approved height</dt><dd>${data.previous_height_cm != null ? `${data.previous_height_cm} cm` : "—"}</dd>
          <dt>Growth (approved)</dt><dd><strong>${data.growth_cm != null ? `${Number(data.growth_cm).toFixed(1)} cm` : "—"}</strong></dd>
          <dt>Replacements registered</dt><dd>${(data.replacements || []).length}</dd>
        </dl>
      </div>
    </div>
    <h4>Initial Photograph</h4>
    ${initialPhoto ? `<div class="photo-grid"><div class="photo-card"><a href="${esc(initialPhoto.photo_url)}" target="_blank" rel="noopener"><img src="${esc(initialPhoto.photo_url)}" alt="Initial photograph of ${esc(t.tree_code)}"></a><div class="photo-card-body"><span>${fmtDate(initialPhoto.created_at)}</span></div></div></div>` : `<p class="muted">No photograph uploaded yet. Add one in the Photographs tab.</p>`}
  `;
}

function renderInspectionsTab() {
  const box = document.getElementById("panel-inspections");
  if (!inspections.length) {
    box.innerHTML = `<div class="empty-state">No inspections recorded for this tree yet.<br><button class="btn btn-primary mt-3" id="empty-add-insp">Record First Inspection</button></div>`;
    document.getElementById("empty-add-insp")?.addEventListener("click", () => openInspectionModal({ treeId: data.tree.tree_id, onSaved: loadTreeData }));
    return;
  }
  box.innerHTML = `
    <div class="table-wrap"><table class="data-table responsive-table">
      <thead><tr><th>Date</th><th>Inspector</th><th>Condition</th><th>Height / Girth</th><th>Leaf / Soil / Water</th><th>Review</th><th>Actions</th></tr></thead>
      <tbody>${inspections.map(i => `
        <tr>
          <td data-label="Date">${fmtDateTime(i.inspection_date)}</td>
          <td data-label="Inspector">${esc(i.inspector_name)}</td>
          <td data-label="Condition">${badge(i.condition)}</td>
          <td data-label="Height / Girth">${i.height_cm != null ? `${i.height_cm} cm` : "—"} / ${i.trunk_girth_cm != null ? `${i.trunk_girth_cm} cm` : "—"}</td>
          <td data-label="Leaf / Soil / Water" style="font-size:12px">${esc(i.leaf_condition || "—")} / ${esc(i.soil_condition || "—")} / ${esc(i.watering_condition || "—")}</td>
          <td data-label="Review">${badge(i.review_status)}</td>
          <td data-label="Actions"><div class="actions"><button class="btn btn-sm" data-view-insp="${esc(i.inspection_id)}">View</button>${userCanReview() && i.review_status !== "APPROVED" ? `<button class="btn btn-sm btn-primary" data-review-insp="${esc(i.inspection_id)}">Review</button>` : ""}</div></td>
        </tr>`).join("")}</tbody>
    </table></div>`;
  box.querySelectorAll("[data-view-insp]").forEach(b => b.addEventListener("click", () => showInspectionDetails(b.dataset.viewInsp)));
  box.querySelectorAll("[data-review-insp]").forEach(b => b.addEventListener("click", () => reviewInspectionModal(b.dataset.reviewInsp)));
}

function renderPhotosTab() {
  const box = document.getElementById("panel-photos");
  const photos = data.photos || [];
  const me = getCurrentUser();
  box.innerHTML = `
    <div class="card" style="background:var(--surface-2)">
      <h4 class="mt-0">Upload Photograph Evidence</h4>
      <form id="photo-upload-form" class="flex gap-2 flex-wrap items-center">
        <input type="file" id="photo-file" accept="image/jpeg,image/png,image/webp" style="max-width:300px" required>
        <button type="submit" class="btn btn-primary" id="photo-upload-btn">Upload Photo</button>
      </form>
      <div class="form-hint">JPEG, PNG or WebP up to 5MB. Storage requires Cloudinary credentials on the backend; if unconfigured you will see a clear message.</div>
      <div id="photo-upload-msg" style="margin-top:8px"></div>
    </div>
    ${photos.length ? `<div class="photo-grid">${photos.map(p => `
      <div class="photo-card">
        <img src="${esc(p.photo_url)}" alt="Tree photograph uploaded ${fmtDate(p.created_at)}" loading="lazy" style="cursor:zoom-in" data-zoom-photo="${esc(p.photo_url)}" tabindex="0" role="button" aria-label="Enlarge photograph">
        <div class="photo-card-body">
          <div><div>${fmtDate(p.created_at)}</div><small>${esc(p.uploaded_by === me?.user_id ? "Uploaded by you" : "Evidence photo")}</small></div>
          <div class="flex gap-2 items-center">
            <a class="btn btn-sm btn-ghost" href="${esc(p.photo_url)}" target="_blank" rel="noopener" title="Open full-size image in new tab">↗</a>
            <button class="btn btn-sm btn-danger" data-del-photo="${esc(p.photo_id)}" title="Delete photo">✕</button>
          </div>
        </div>
      </div>`).join("")}</div>` : `<div class="empty-state">No photographs uploaded for this tree yet.</div>`}
  `;

  const bindZoom = (root) => {
    root.querySelectorAll("[data-zoom-photo]").forEach(img => {
      const open = () => openModal("Photograph Preview", `
        <img src="${esc(img.dataset.zoomPhoto)}" alt="Enlarged tree photograph" style="width:100%;height:auto;border-radius:8px;max-height:70vh;object-fit:contain;background:var(--surface-2)">
        <p class="mt-3"><a href="${esc(img.dataset.zoomPhoto)}" target="_blank" rel="noopener">Open original file in new tab ↗</a></p>
      `, { wide: true });
      img.addEventListener("click", open);
      img.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
  };
  bindZoom(box);

  document.getElementById("photo-upload-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const file = document.getElementById("photo-file").value ? document.getElementById("photo-file").files[0] : null;
    const msg = document.getElementById("photo-upload-msg");
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { msg.innerHTML = `<div class="alert alert-danger">Image exceeds 5MB size limit.</div>`; return; }
    const btn = document.getElementById("photo-upload-btn");
    btn.disabled = true; btn.textContent = "Uploading…";
    const fd = new FormData();
    fd.append("image", file);
    fd.append("tree_id", data.tree.tree_id);
    try {
      await api("/uploads/images", { method: "POST", body: fd });
      toast("Photo uploaded.");
      await loadTreeData("photos");
    } catch (err) {
      msg.innerHTML = `<div class="alert ${err.status === 503 ? "alert-warn" : "alert-danger"}">${esc(formErrorMessage(err))}</div>`;
    } finally {
      btn.disabled = false; btn.textContent = "Upload Photo";
    }
  });

  box.querySelectorAll("[data-del-photo]").forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Delete this photograph? Only uploaders, project organizers and admins can delete photos.")) return;
    try {
      await api(`/uploads/${b.dataset.delPhoto}`, { method: "DELETE" });
      toast("Photo deleted.");
      await loadTreeData("photos");
    } catch (err) { toast(formErrorMessage(err), "error"); }
  }));
}

function renderGrowthTab() {
  const approved = inspections.filter(i => i.review_status === "APPROVED" && i.height_cm !== null && i.height_cm !== undefined)
    .slice().sort((a, b) => new Date(a.inspection_date) - new Date(b.inspection_date));

  let rowsHtml = "";
  let prev = null;
  const rowsAsc = approved.map(i => {
    const h = Number(i.height_cm);
    const delta = prev !== null ? Number((h - prev).toFixed(1)) : null;
    prev = h;
    return { ...i, h, delta };
  }).reverse();

  rowsHtml = rowsAsc.length ? `<div class="table-wrap mt-4"><table class="data-table responsive-table">
    <thead><tr><th>Date</th><th>Height (cm)</th><th>Growth vs Previous Approved</th><th>Trunk Girth (cm)</th><th>Condition</th><th>Inspector</th></tr></thead>
    <tbody>${rowsAsc.map(r => `<tr>
      <td data-label="Date">${fmtDate(r.inspection_date)}</td>
      <td data-label="Height (cm)"><strong>${r.h}</strong></td>
      <td data-label="Growth vs Previous Approved">${r.delta !== null ? `<span class="${r.delta >= 0 ? "text-success" : "text-danger"}">${r.delta >= 0 ? "+" : ""}${r.delta} cm</span>` : '<span class="muted">Baseline</span>'}</td>
      <td data-label="Trunk Girth (cm)">${r.trunk_girth_cm ?? "—"}</td>
      <td data-label="Condition">${badge(r.condition)}</td>
      <td data-label="Inspector">${esc(r.inspector_name)}</td>
    </tr>`).join("")}</tbody></table></div>`
    : `<p class="muted">Growth history uses APPROVED inspections with recorded heights. Currently ${approved.length} qualifying measurement(s).</p>`;

  document.getElementById("panel-growth").innerHTML = `
    <p class="muted" style="margin-top:0">Growth is computed strictly from APPROVED inspections with non-null heights. Pending, rejected or null-height inspections are never used as previous measurements.</p>
    <div class="chart-box"><canvas id="tree-growth-chart"></canvas></div>
    ${rowsHtml}
  `;
  setTimeout(drawGrowthChart, 30);
}

function drawGrowthChart() {
  const canvas = document.getElementById("tree-growth-chart");
  if (!canvas || !canvas.closest(".tab-panel")?.classList.contains("active")) return;
  if (growthChart) { try { growthChart.destroy(); } catch {} growthChart = null; }
  if (typeof window.Chart === "undefined") return;

  const approved = inspections.filter(i => i.review_status === "APPROVED" && (i.height_cm !== null || i.trunk_girth_cm !== null))
    .slice().sort((a, b) => new Date(a.inspection_date) - new Date(b.inspection_date));

  growthChart = new window.Chart(canvas, {
    type: "line",
    data: {
      labels: approved.map(i => fmtDate(i.inspection_date)),
      datasets: [
        { label: "Height (cm)", data: approved.map(i => i.height_cm !== null ? Number(i.height_cm) : null), borderColor: "#176B3A", backgroundColor: "rgba(23,107,58,0.1)", fill: true, spanGaps: true, tension: 0.25, yAxisID: "y" },
        { label: "Trunk girth (cm)", data: approved.map(i => i.trunk_girth_cm !== null ? Number(i.trunk_girth_cm) : null), borderColor: "#E9A23B", spanGaps: true, tension: 0.25, yAxisID: "y1" }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        y: { position: "left", beginAtZero: true, title: { display: true, text: "Height (cm)" } },
        y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, title: { display: true, text: "Girth (cm)" } }
      }
    }
  });
}

function renderMaintenanceTab() {
  const tasks = data.tasks || [];
  document.getElementById("panel-maintenance").innerHTML = `
    <div class="flex justify-between items-center flex-wrap mb-3">
      <h4 class="mt-0 mb-0">Care &amp; Maintenance Tasks</h4>
      <a class="btn btn-sm btn-primary" href="tasks.html?tree_id=${esc(data.tree.tree_id)}">Manage in Maintenance →</a>
    </div>
    ${tasks.length ? `<div class="table-wrap"><table class="data-table responsive-table">
      <thead><tr><th>Type</th><th>Status</th><th>Assigned To</th><th>Due Date</th><th>Completed</th><th>Description</th></tr></thead>
      <tbody>${tasks.map(t => `<tr>
        <td data-label="Type">${esc(fmtLabel(t.task_type))}</td>
        <td data-label="Status">${badge(t.task_status)}</td>
        <td data-label="Assigned To">${esc(t.assigned_name || "Unassigned")}</td>
        <td data-label="Due Date">${fmtDate(t.due_date)}</td>
        <td data-label="Completed">${t.completed_at ? fmtDate(t.completed_at) : "—"}</td>
        <td data-label="Description">${esc(t.description || "—")}</td>
      </tr>`).join("")}</tbody></table></div>` : `<div class="empty-state">No maintenance tasks for this tree yet.</div>`}
  `;
}

function renderReplacementsTab() {
  const t = data.tree;
  const reps = data.replacements || [];
  document.getElementById("panel-replacements").innerHTML = `
    <div class="alert alert-info">Survival accounting rule: original cohort survival = living original trees ÷ original trees planted × 100. Replacement trees have independent IDs and histories and <strong>never</strong> inflate the original survival rate.</div>
    <div class="grid grid-2">
      <div>
        <h4 class="mt-0">Original Tree Link</h4>
        ${data.original_tree
          ? `<p>This tree is a replacement for:</p><p><a class="btn btn-outline" href="tree-details.html?id=${esc(data.original_tree.tree_id)}">Original: ${esc(data.original_tree.tree_code)} (${fmtLabel(data.original_tree.current_status)})</a></p>`
          : `<p class="muted">This is an <strong>original</strong> planted tree (not a replacement for another tree).</p>`}
      </div>
      <div>
        <div class="flex justify-between items-center">
          <h4 class="mt-0">Replacements of This Tree (${reps.length})</h4>
          <button class="btn btn-sm btn-primary" id="rep-tab-add">+ Register Replacement</button>
        </div>
        ${reps.length ? `<ul>${reps.map(r => `<li style="margin-bottom:8px"><a href="tree-details.html?id=${esc(r.tree_id)}" class="mono"><strong>${esc(r.tree_code)}</strong></a> · planted ${fmtDate(r.planted_date)} · ${badge(r.current_status)}</li>`).join("")}</ul>` : `<p class="muted">No replacement trees have been linked to this tree.</p>`}
      </div>
    </div>`;
  document.getElementById("rep-tab-add").style.display = userCanManageTree() ? "" : "none";
  document.getElementById("rep-tab-add").addEventListener("click", () => openReplacementModal(t, () => loadTreeData()));
}

function renderTimeline() {
  const box = document.getElementById("timeline-box");
  if (!historyItems.length) { box.innerHTML = `<div class="empty-state">No lifecycle events recorded yet.</div>`; return; }
  box.innerHTML = `<ul class="timeline">${historyItems.map(h => `
    <li class="timeline-item">
      <div class="timeline-date">${fmtDateTime(h.created_at)} · ${esc(h.entity_type)}</div>
      <div class="timeline-title">${esc(fmtLabel(h.action))}</div>
      <div class="muted" style="font-size:13px">${esc(h.description || "")}</div>
    </li>`).join("")}</ul>`;
}

export async function showInspectionDetails(id) {
  openModal("Inspection Details", `<div class="loading-box"><span class="spinner"></span> Loading…</div>`, { wide: true });
  try {
    const r = await api(`/inspections/${id}`);
    const i = r.data.inspection;
    const photos = r.data.photos || [];
    document.getElementById("modal-body").innerHTML = `
      <div class="flex justify-between items-center mb-3"><span class="mono"><strong>${esc(i.tree_code)}</strong></span><div class="flex gap-2">${badge(i.condition)} ${badge(i.review_status)}</div></div>
      <dl class="kv-list">
        <dt>Inspector</dt><dd>${esc(i.inspector_name)}</dd>
        <dt>Inspection date</dt><dd>${fmtDateTime(i.inspection_date)}</dd>
        <dt>Height</dt><dd>${i.height_cm != null ? `${i.height_cm} cm` : "—"}</dd>
        <dt>Trunk girth / measurement</dt><dd>${i.trunk_girth_cm != null ? `${i.trunk_girth_cm} cm` : "—"}</dd>
        <dt>Leaf condition</dt><dd>${esc(fmtLabel(i.leaf_condition) || "—")}</dd>
        <dt>Soil condition</dt><dd>${esc(fmtLabel(i.soil_condition) || "—")}</dd>
        <dt>Watering condition</dt><dd>${esc(fmtLabel(i.watering_condition) || "—")}</dd>
        <dt>GPS coordinates</dt><dd>${i.latitude != null && i.longitude != null ? `${i.latitude}, ${i.longitude}` : "Not recorded"}</dd>
        <dt>Remarks</dt><dd>${esc(i.remarks || "—")}</dd>
        <dt>Reviewed at</dt><dd>${i.reviewed_at ? fmtDateTime(i.reviewed_at) : "Not reviewed yet"}</dd>
      </dl>
      ${photos.length ? `<h4>Photographs</h4><div class="photo-grid">${photos.map(p => `<div class="photo-card"><img src="${esc(p.photo_url)}" alt="Inspection evidence" data-zoom-photo="${esc(p.photo_url)}" style="cursor:zoom-in"></div>`).join("")}</div>` : ""}
      ${userCanReview() && i.review_status !== "APPROVED" ? `<div class="flex gap-2 flex-wrap mt-4"><button class="btn btn-primary btn-sm" data-decide="APPROVED">Approve</button><button class="btn btn-sm" data-decide="FLAGGED">Flag for follow-up</button><button class="btn btn-danger btn-sm" data-decide="REJECTED">Reject</button></div>` : ""}
    `;
    document.querySelectorAll("[data-decide]").forEach(b => b.addEventListener("click", async () => {
      try {
        await api(`/inspections/${i.inspection_id}/review`, { method: "POST", body: { decision: b.dataset.decide } });
        closeModal(); toast(`Inspection ${b.dataset.decide.toLowerCase()}.`); loadTreeData("inspections");
      } catch (err) { toast(formErrorMessage(err), "error"); }
    }));
  } catch (err) {
    document.getElementById("modal-body").innerHTML = `<div class="alert alert-danger">${esc(formErrorMessage(err))}</div>`;
  }
}

function reviewInspectionModal(id) {
  openModal("Review Inspection", `
    <p>Choose a review decision. Approving applies this inspection's condition to the tree's current status (using the latest approved inspection).</p>
    <div class="flex gap-2 flex-wrap">
      <button class="btn btn-primary" data-rev="APPROVED">Approve</button>
      <button class="btn" data-rev="FLAGGED">Flag</button>
      <button class="btn btn-danger" data-rev="REJECTED">Reject</button>
    </div>`, { footerHtml: `<button class="btn btn-ghost" id="rev-cancel">Cancel</button>` });
  document.getElementById("rev-cancel").addEventListener("click", closeModal);
  document.querySelectorAll("[data-rev]").forEach(b => b.addEventListener("click", async () => {
    try {
      await api(`/inspections/${id}/review`, { method: "POST", body: { decision: b.dataset.rev } });
      closeModal(); toast(`Inspection ${b.dataset.rev.toLowerCase()}.`); loadTreeData("inspections");
    } catch (err) { toast(formErrorMessage(err), "error"); }
  }));
}

async function loadTreeData(keepTab) {
  if (!treeId) {
    setPageContent(`<div class="alert alert-danger">No tree ID specified. <a href="trees.html">Go to Trees registry</a>.</div>`);
    return;
  }
  try {
    const [dr, ir, hr] = await Promise.all([
      api(`/trees/${treeId}`),
      api(`/trees/${treeId}/inspections`),
      api(`/trees/${treeId}/history`)
    ]);
    data = dr.data;
    inspections = ir.data.inspections || [];
    historyItems = hr.data.history || [];
    await cacheRecords(`tree:${treeId}`, { data, inspections, historyItems });
    renderAll();
    if (keepTab) activateTab(keepTab);
  } catch (err) {
    const cached = await getCachedRecords(`tree:${treeId}`);
    if (cached && (!navigator.onLine || !err.status || err.status >= 500)) {
      ({ data, inspections, historyItems } = cached.data);
      renderAll();
      if (keepTab) activateTab(keepTab);
      toast("Offline: showing cached tree record.", "warn");
    } else {
      setPageContent(`<div class="card" style="max-width:640px;margin:40px auto;text-align:center">
        <h3>Unable to open tree record</h3>
        <p class="muted">${esc(formErrorMessage(err))}</p>
        <p class="muted" style="font-size:13px">If this is a private project, you must be signed in with project membership or caretaker assignment.</p>
        <a href="trees.html" class="btn btn-primary">Back to Trees</a>
      </div>`);
    }
  }
}

(async () => {
  if (await ready) await loadTreeData();
})();
