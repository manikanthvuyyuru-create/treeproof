import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, fmtDateTime, fmtLabel, badge, toast, openModal, closeModal, formErrorMessage, renderPagination, getCurrentUser } from "./ui.js";
import { fillTreeSelect, fillProjectSelect, openInspectionModal } from "./forms.js";
import { cacheRecords, getCachedRecords, listQueue, syncQueue, onSyncChange, getDraft, getLastSyncReport, clearLastSyncReport } from "./offline.js";

const params = new URLSearchParams(window.location.search);
const state = {
  page: 1, pageSize: 20,
  q: "", tree_id: params.get("tree_id") || "", project_id: params.get("project_id") || "",
  inspector_id: "", from: "", to: "", review_status: params.get("review_status") || "", condition: "",
  inspections: [], total: 0
};

function userCanReview(insp = null) {
  const u = getCurrentUser();
  if (!u) return false;
  if (u.role === "ADMIN" || u.role === "INSPECTOR") return true;
  if (insp) {
    if (typeof insp.can_review === "boolean") return insp.can_review;
    const row = insp.organizer_id ? insp : state.inspections.find(x => x.inspection_id === insp.inspection_id);
    return !!(row && row.organizer_id && row.organizer_id === u.user_id);
  }
  return false;
}

function renderShell() {
  setPageContent(`
    <div class="page-header">
      <div>
        <h2>Inspections</h2>
        <p>Inspectors and project organizers/admins' inspections are auto-approved; other submissions go through review.</p>
      </div>
      <div class="page-actions">
        <button class="btn" id="btn-sync">🔄 Sync Offline Queue (<span id="queue-count">0</span>)</button>
        <button class="btn btn-primary" id="btn-new-insp">+ Record Inspection</button>
      </div>
    </div>

    <div id="offline-box"></div>

    <div class="card">
      <div class="toolbar">
        <input type="search" class="grow" id="f-q" placeholder="Search Tree ID, inspector or remarks…">
        <select id="f-project" aria-label="Filter by project"></select>
        <select id="f-tree" aria-label="Filter by tree"></select>
        <select id="f-status" aria-label="Filter by review status">
          <option value="">All review statuses</option>
          ${["APPROVED","SUBMITTED","PENDING","REJECTED","FLAGGED"].map(s => `<option value="${s}" ${state.review_status === s ? "selected" : ""}>${fmtLabel(s)}</option>`).join("")}
        </select>
        <select id="f-cond" aria-label="Filter by condition">
          <option value="">All conditions</option>
          ${["ALIVE","NEEDS_ATTENTION","NEEDS_INSPECTION","DEAD","MISSING","UNDER_REVIEW"].map(s => `<option value="${s}">${fmtLabel(s)}</option>`).join("")}
        </select>
        <input type="text" id="f-inspector" placeholder="Filter inspector name/email…" style="min-width:170px" autocomplete="off">
        <input type="hidden" id="f-inspector-id">
        <input type="date" id="f-from" title="From date" aria-label="Inspection date from">
        <input type="date" id="f-to" title="To date" aria-label="Inspection date to">
        <button class="btn btn-primary" id="f-apply">Filter</button>
        <button class="btn btn-ghost" id="f-reset">Reset</button>
      </div>
      <div class="muted mb-2" style="font-size:12.5px" id="insp-count">Loading…</div>
      <div id="insp-table"><div class="loading-box"><span class="spinner"></span> Loading inspections…</div></div>
      <div class="pagination" id="insp-pagination"></div>
    </div>
  `);

  fillProjectSelect(document.getElementById("f-project"), { selected: state.project_id, blankLabel: "All projects" });
  fillTreeSelect(document.getElementById("f-tree"), { selected: state.tree_id, blankLabel: "All trees" });

  // Inspector autocomplete dropdown
  const inspInput = document.getElementById("f-inspector");
  inspInput.setAttribute("list", "inspector-datalist");
  const dl = document.createElement("datalist");
  dl.id = "inspector-datalist";
  inspInput.insertAdjacentElement("afterend", dl);
  let timer;
  inspInput.addEventListener("input", () => {
    document.getElementById("f-inspector-id").value = "";
    clearTimeout(timer);
    const q = inspInput.value.trim();
    if (q.length < 2) return;
    timer = setTimeout(async () => {
      try {
        const r = await api(`/users/lookup?q=${encodeURIComponent(q)}`);
        dl.innerHTML = (r.data.users || []).map(u => `<option value="${esc(u.full_name)}" data-uid="${esc(u.user_id)}">${esc(u.full_name)} (${fmtLabel(u.role)})</option>`).join("");
      } catch {}
    }, 250);
  });

  const apply = async () => {
    state.q = document.getElementById("f-q").value.trim();
    state.project_id = document.getElementById("f-project").value;
    state.tree_id = document.getElementById("f-tree").value;
    state.review_status = document.getElementById("f-status").value;
    state.condition = document.getElementById("f-cond").value;
    state.from = document.getElementById("f-from").value;
    state.to = document.getElementById("f-to").value;
    const typed = inspInput.value.trim();
    if (typed) {
      const opt = Array.from(dl.options).find(o => o.value.toLowerCase() === typed.toLowerCase());
      if (opt) state.inspector_id = opt.dataset.uid;
      else {
        try {
          const r = await api(`/users/lookup?q=${encodeURIComponent(typed)}`);
          state.inspector_id = r.data.users?.[0]?.user_id || "";
          if (!state.inspector_id) toast(`No user found matching "${typed}" for inspector filter.`, "warn");
        } catch { state.inspector_id = ""; }
      }
    } else state.inspector_id = "";
    state.page = 1;
    loadInspections();
  };

  document.getElementById("f-apply").addEventListener("click", apply);
  document.getElementById("f-q").addEventListener("keydown", e => { if (e.key === "Enter") apply(); });
  document.getElementById("f-status").addEventListener("change", apply);
  document.getElementById("f-cond").addEventListener("change", apply);
  document.getElementById("f-project").addEventListener("change", apply);
  document.getElementById("f-tree").addEventListener("change", apply);
  document.getElementById("f-reset").addEventListener("click", () => {
    ["f-q", "f-inspector", "f-inspector-id", "f-from", "f-to"].forEach(id => document.getElementById(id).value = "");
    ["f-project", "f-tree", "f-status", "f-cond"].forEach(id => document.getElementById(id).value = "");
    Object.assign(state, { q: "", tree_id: "", project_id: "", inspector_id: "", from: "", to: "", review_status: "", condition: "", page: 1 });
    loadInspections();
  });

  document.getElementById("btn-new-insp").addEventListener("click", () => openInspectionModal({ onSaved: () => { refreshOfflineUi(); loadInspections(); } }));
  document.getElementById("btn-sync").addEventListener("click", async () => {
    const r = await syncQueue();
    toast(r.synced || r.conflicts ? `Sync finished: ${r.synced} synced, ${r.conflicts} conflict(s).` : "Nothing to sync right now.", r.conflicts ? "warn" : "success");
    refreshOfflineUi();
    loadInspections();
  });
  onSyncChange(() => refreshOfflineUi());
}

async function refreshOfflineUi() {
  const q = await listQueue();
  const qc = document.getElementById("queue-count");
  if (qc) qc.textContent = String(q.length);
  const draft = await getDraft("inspection-form");
  const box = document.getElementById("offline-box");
  if (!box) return;
  const report = getLastSyncReport();
  const hasConflicts = report && report.conflictDetails && report.conflictDetails.length > 0;
  if (!q.length && !draft && !hasConflicts) { box.innerHTML = ""; return; }
  box.innerHTML = `
    ${(q.length || draft) ? `<div class="alert alert-warn flex justify-between items-center flex-wrap gap-2">
      <div>${draft ? `📝 You have a saved inspection <strong>draft</strong> on this device (restored when you open Record Inspection). ` : ""}${q.length ? `📤 <strong>${q.length}</strong> offline inspection(s)/change(s) waiting to sync.` : ""}</div>
      ${q.length ? `<button class="btn btn-sm btn-primary" id="box-sync-now" ${navigator.onLine ? "" : "disabled"}>Sync Now</button>` : ""}
    </div>` : ""}
    ${hasConflicts ? `<div class="alert alert-danger" style="display:block">
      <div class="flex justify-between items-center flex-wrap gap-2">
        <strong>Sync conflicts: ${report.conflictDetails.length} offline change(s) were rejected by the server and removed from the queue.</strong>
        <button class="btn btn-sm btn-ghost" id="dismiss-sync-report">Dismiss</button>
      </div>
      <div class="table-wrap mt-2"><table class="data-table responsive-table">
        <thead><tr><th>Change</th><th>Server Message</th><th>Detail</th></tr></thead>
        <tbody>${report.conflictDetails.map(c => `<tr><td data-label="Change">${esc(c.summary || c.kind)}</td><td data-label="Server Message">${esc(c.message)}</td><td data-label="Detail">${esc(c.detail || "—")}</td></tr>`).join("")}</tbody>
      </table></div>
      <div class="mt-2" style="font-size:12.5px">Re-enter corrected data while online using “+ Record Inspection”. Also viewable under Settings → Offline Data.</div>
    </div>` : ""}
  `;
  document.getElementById("box-sync-now")?.addEventListener("click", async () => {
    const r = await syncQueue();
    toast(`Synced ${r.synced} item(s)${r.conflicts ? `, ${r.conflicts} conflict(s)` : ""}.`, r.conflicts ? "warn" : "success");
    refreshOfflineUi(); loadInspections();
  });
  document.getElementById("dismiss-sync-report")?.addEventListener("click", () => { clearLastSyncReport(); refreshOfflineUi(); });
}

async function loadInspections() {
  const qs = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize) });
  ["q", "tree_id", "project_id", "inspector_id", "from", "to", "review_status", "condition"].forEach(k => { if (state[k]) qs.set(k, state[k]); });
  try {
    const r = await api(`/inspections?${qs}`);
    state.inspections = r.data.inspections || [];
    state.total = r.data.total || 0;
    await cacheRecords("inspections:list", state.inspections);
    renderTable(false);
  } catch (err) {
    const cached = await getCachedRecords("inspections:list");
    if (cached && (!navigator.onLine || !err.status || err.status >= 500)) {
      state.inspections = (cached.data || []).filter(i => !state.q || (i.tree_code || "").includes(state.q) || (i.remarks || "").toLowerCase().includes(state.q.toLowerCase()));
      state.total = state.inspections.length;
      renderTable(true);
    } else {
      document.getElementById("insp-table").innerHTML = `<div class="alert alert-danger">Unable to load inspections: ${esc(formErrorMessage(err))}</div>`;
    }
  }
}

function renderTable(isCached) {
  document.getElementById("insp-count").textContent = `${state.total} inspection(s) found${isCached ? " (offline cached)" : ""}`;
  const box = document.getElementById("insp-table");
  if (!state.inspections.length) {
    box.innerHTML = `<div class="empty-state"><div class="empty-icon">🔍</div><h3>No inspections found</h3><p>Record a field inspection to start tracking condition and growth.</p></div>`;
    document.getElementById("insp-pagination").innerHTML = "";
    return;
  }
  box.innerHTML = `<div class="table-wrap"><table class="data-table responsive-table">
    <thead><tr><th>Date</th><th>Tree ID</th><th>Condition</th><th>Height / Girth</th><th>Inspector</th><th>Review Status</th><th>Project</th><th>Actions</th></tr></thead>
    <tbody>${state.inspections.map(i => `
      <tr>
        <td data-label="Date">${fmtDateTime(i.inspection_date)}</td>
        <td data-label="Tree ID"><a class="mono" href="tree-details.html?id=${esc(i.tree_id)}&tab=inspections">${esc(i.tree_code)}</a></td>
        <td data-label="Condition">${badge(i.condition)}</td>
        <td data-label="Height / Girth">${i.height_cm != null ? `${i.height_cm} cm` : "—"} / ${i.trunk_girth_cm != null ? `${i.trunk_girth_cm} cm` : "—"}</td>
        <td data-label="Inspector">${esc(i.inspector_name)}</td>
        <td data-label="Review Status">${badge(i.review_status)}</td>
        <td data-label="Project">${esc(i.project_name || "—")}</td>
        <td data-label="Actions"><div class="actions">
          <button class="btn btn-sm" data-view="${esc(i.inspection_id)}">Details</button>
          <a class="btn btn-sm btn-ghost" href="tree-details.html?id=${esc(i.tree_id)}">Tree</a>
          ${userCanReview(i) && i.review_status !== "APPROVED" ? `<button class="btn btn-sm btn-primary" data-review="${esc(i.inspection_id)}">Review</button>` : ""}
        </div></td>
      </tr>`).join("")}</tbody>
  </table></div>`;

  box.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => openInspectionDetailModal(b.dataset.view)));
  box.querySelectorAll("[data-review]").forEach(b => b.addEventListener("click", () => openReviewModal(b.dataset.review)));

  renderPagination(document.getElementById("insp-pagination"), { page: state.page, pageSize: state.pageSize, total: state.total }, pg => { state.page = pg; loadInspections(); });
}

async function openInspectionDetailModal(id) {
  openModal("Inspection Details", `<div class="loading-box"><span class="spinner"></span> Loading…</div>`, { wide: true });
  try {
    const r = await api(`/inspections/${id}`);
    const i = r.data.inspection;
    const photos = r.data.photos || [];
    document.getElementById("modal-body").innerHTML = `
      <div class="flex justify-between items-center mb-3"><a class="mono" href="tree-details.html?id=${esc(i.tree_id)}"><strong>${esc(i.tree_code)}</strong> →</a><div class="flex gap-2">${badge(i.condition)} ${badge(i.review_status)}</div></div>
      <dl class="kv-list">
        <dt>Inspector</dt><dd>${esc(i.inspector_name)}</dd>
        <dt>Inspection date</dt><dd>${fmtDateTime(i.inspection_date)}</dd>
        <dt>Tree condition</dt><dd>${fmtLabel(i.condition)}</dd>
        <dt>Height</dt><dd>${i.height_cm != null ? `${i.height_cm} cm` : "—"}</dd>
        <dt>Trunk measurement</dt><dd>${i.trunk_girth_cm != null ? `${i.trunk_girth_cm} cm girth` : "—"}</dd>
        <dt>Leaf condition</dt><dd>${i.leaf_condition ? esc(fmtLabel(i.leaf_condition)) : "Not recorded"}</dd>
        <dt>Soil condition</dt><dd>${i.soil_condition ? esc(fmtLabel(i.soil_condition)) : "Not recorded"}</dd>
        <dt>Watering condition</dt><dd>${i.watering_condition ? esc(fmtLabel(i.watering_condition)) : "Not recorded"}</dd>
        <dt>GPS coordinates</dt><dd>${i.latitude != null && i.longitude != null ? `<span class="mono">${i.latitude}, ${i.longitude}</span>` : "Not available"}</dd>
        <dt>Remarks</dt><dd>${esc(i.remarks || "—")}</dd>
        <dt>Reviewed</dt><dd>${i.reviewed_at ? `${fmtDateTime(i.reviewed_at)}` : "Pending review"}</dd>
      </dl>
      <h4 class="mt-4">Photographs (${photos.length})</h4>
      ${photos.length ? `<div class="photo-grid">${photos.map(p => `<div class="photo-card"><a href="${esc(p.photo_url)}" target="_blank" rel="noopener"><img src="${esc(p.photo_url)}" alt="Inspection photo"></a></div>`).join("")}</div>` : `<p class="muted">No photographs attached to this inspection.</p>`}
      ${userCanReview(i) && i.review_status !== "APPROVED" ? `<hr style="border:none;border-top:1px solid var(--border);margin:18px 0"><div class="flex gap-2 flex-wrap"><span style="font-weight:600;align-self:center">Review decision:</span><button class="btn btn-sm btn-primary" data-d="APPROVED">Approve</button><button class="btn btn-sm" data-d="FLAGGED">Flag</button><button class="btn btn-sm btn-danger" data-d="REJECTED">Reject</button></div>` : ""}
    `;
    document.querySelectorAll("[data-d]").forEach(b => b.addEventListener("click", async () => {
      try {
        await api(`/inspections/${i.inspection_id}/review`, { method: "POST", body: { decision: b.dataset.d } });
        closeModal(); toast(`Inspection ${b.dataset.d.toLowerCase()}.`); loadInspections();
      } catch (err) { toast(formErrorMessage(err), "error"); }
    }));
  } catch (err) {
    document.getElementById("modal-body").innerHTML = `<div class="alert alert-danger">${esc(formErrorMessage(err))}</div>`;
  }
}

function openReviewModal(id) {
  const item = state.inspections.find(x => x.inspection_id === id);
  openModal("Review Inspection", `
    <p>Tree: <strong class="mono">${esc(item?.tree_code || "")}</strong> · Condition: <strong>${esc(fmtLabel(item?.condition))}</strong> · Height: <strong>${item?.height_cm ?? "—"} cm</strong></p>
    <p class="muted">Approving sets review status to APPROVED and updates the tree's current condition to the latest approved inspection.</p>`,
    {
      footerHtml: `<button class="btn btn-ghost" id="rv-cancel">Cancel</button><button class="btn" id="rv-flag">Flag</button><button class="btn btn-danger" id="rv-reject">Reject</button><button class="btn btn-primary" id="rv-approve">Approve</button>`
    });
  document.getElementById("rv-cancel").addEventListener("click", closeModal);
  const decide = async (decision) => {
    try {
      await api(`/inspections/${id}/review`, { method: "POST", body: { decision } });
      closeModal(); toast(`Inspection ${decision.toLowerCase()}.`); loadInspections();
    } catch (err) { toast(formErrorMessage(err), "error"); }
  };
  document.getElementById("rv-approve").addEventListener("click", () => decide("APPROVED"));
  document.getElementById("rv-reject").addEventListener("click", () => decide("REJECTED"));
  document.getElementById("rv-flag").addEventListener("click", () => decide("FLAGGED"));
}

(async () => {
  if (await ready) {
    renderShell();
    refreshOfflineUi();
    await loadInspections();
  }
})();
