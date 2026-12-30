import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, fmtLabel, badge, toast, openModal, closeModal, formErrorMessage, renderPagination, getCurrentUser } from "./ui.js";
import { fillProjectSelect, openTaskModal } from "./forms.js";
import { cacheRecords, getCachedRecords, listQueue, syncQueue, queueItem, onSyncChange } from "./offline.js";

const params = new URLSearchParams(window.location.search);
const state = {
  page: 1, pageSize: 20,
  q: "", status: params.get("status") || "", project_id: params.get("project_id") || "",
  tree_id: params.get("tree_id") || "", overdue: params.get("overdue") === "true",
  mine: params.get("mine") === "true",
  tasks: [], total: 0
};

function renderShell() {
  setPageContent(`
    <div class="page-header">
      <div>
        <h2>Maintenance Tasks</h2>
        <p>Watering, weeding, soil maintenance, mulching, tree protection and inspection care rounds.</p>
      </div>
      <div class="page-actions">
        <button class="btn" id="btn-sync">🔄 Sync Offline (<span id="task-queue-count">0</span>)</button>
        <button class="btn btn-primary" id="btn-create-task">+ Create Task</button>
      </div>
    </div>

    <div class="grid grid-4" id="maint-stats">
      <div class="stat-card"><div class="stat-label">Maintenance Completion</div><div class="stat-value"><span class="spinner"></span></div></div>
      <div class="stat-card accent"><div class="stat-label">Completed Tasks</div><div class="stat-value">—</div></div>
      <div class="stat-card"><div class="stat-label">Non-Cancelled Tasks</div><div class="stat-value">—</div></div>
      <div class="stat-card danger"><div class="stat-label">Overdue Tasks</div><div class="stat-value">—</div></div>
    </div>

    <div id="task-offline-banner"></div>

    <div class="card">
      <div class="toolbar">
        <input type="search" class="grow" id="f-q" placeholder="Search task description, Tree ID or type…">
        <select id="f-status">
          <option value="">All statuses</option>
          ${["PENDING","IN_PROGRESS","COMPLETED","OVERDUE","CANCELLED"].map(s => `<option value="${s}" ${state.status === s ? "selected" : ""}>${fmtLabel(s)}</option>`).join("")}
        </select>
        <select id="f-project"></select>
        <label class="checkbox-label" style="margin:0"><input type="checkbox" id="f-overdue" ${state.overdue ? "checked" : ""}> Overdue only</label>
        <label class="checkbox-label" style="margin:0"><input type="checkbox" id="f-mine" ${state.mine ? "checked" : ""}> Assigned to me</label>
        <button class="btn btn-primary" id="f-apply">Apply</button>
        <button class="btn btn-ghost" id="f-reset">Reset</button>
      </div>
      ${state.tree_id ? `<div class="alert alert-info" style="padding:8px 12px">Filtering by specific tree ID. <a href="tasks.html">Clear tree filter</a></div>` : ""}
      <div class="muted mb-2" style="font-size:12.5px" id="task-count">Loading…</div>
      <div id="task-table"><div class="loading-box"><span class="spinner"></span> Loading tasks…</div></div>
      <div class="pagination" id="task-pagination"></div>
    </div>
  `);

  fillProjectSelect(document.getElementById("f-project"), { selected: state.project_id, blankLabel: "All projects" });

  const apply = () => {
    state.q = document.getElementById("f-q").value.trim();
    state.status = document.getElementById("f-status").value;
    state.project_id = document.getElementById("f-project").value;
    state.overdue = document.getElementById("f-overdue").checked;
    state.mine = document.getElementById("f-mine").checked;
    state.page = 1;
    loadTasks();
  };
  document.getElementById("f-apply").addEventListener("click", apply);
  document.getElementById("f-q").addEventListener("keydown", e => { if (e.key === "Enter") apply(); });
  ["f-status", "f-project", "f-overdue", "f-mine"].forEach(id => document.getElementById(id).addEventListener("change", apply));
  document.getElementById("f-reset").addEventListener("click", () => {
    document.getElementById("f-q").value = "";
    document.getElementById("f-status").value = "";
    document.getElementById("f-project").value = "";
    document.getElementById("f-overdue").checked = false;
    document.getElementById("f-mine").checked = false;
    Object.assign(state, { q: "", status: "", project_id: "", tree_id: "", overdue: false, mine: false, page: 1 });
    loadTasks();
  });

  const me = getCurrentUser();
  if (me && !["ADMIN", "ORGANIZER", "INDIVIDUAL"].includes(me.role)) {
    // Caretakers/inspectors may still manage tasks if given a project member role; check via openTaskModal guard,
    // but keep primary CTA hidden unless they organize a project.
    api("/projects?pageSize=100").then(pr => {
      const canCreate = (pr.data.projects || []).some(p => me.role === "ADMIN" || ["ADMIN", "ORGANIZER", "MEMBER"].includes(p.my_role));
      if (!canCreate) document.getElementById("btn-create-task").style.display = "none";
    }).catch(() => {});
  }
  document.getElementById("btn-create-task").addEventListener("click", () => {
    openTaskModal({ projectId: state.project_id, onSaved: () => { loadTasks(); loadMaintenanceStats(); refreshQueueBadge(); } });
  });
  document.getElementById("btn-sync").addEventListener("click", async () => {
    const r = await syncQueue();
    toast(`Sync complete: ${r.synced} applied, ${r.conflicts} conflict(s).`, r.conflicts ? "warn" : "success");
    loadTasks(); loadMaintenanceStats(); refreshQueueBadge();
  });
  onSyncChange(() => refreshQueueBadge());
}

async function refreshQueueBadge() {
  const q = await listQueue();
  const el = document.getElementById("task-queue-count");
  if (el) el.textContent = String(q.length);
  const banner = document.getElementById("task-offline-banner");
  if (banner) {
    banner.innerHTML = q.length ? `<div class="alert alert-warn">You have <strong>${q.length}</strong> offline change(s) queued (new tasks and status updates). ${navigator.onLine ? `<button class="btn btn-sm btn-primary ml-2" id="banner-sync-btn">Sync Now</button>` : "They will sync once you are online and click Sync."}</div>` : "";
    document.getElementById("banner-sync-btn")?.addEventListener("click", async () => {
      const r = await syncQueue();
      toast(`Synced ${r.synced} offline change(s).`);
      loadTasks(); loadMaintenanceStats(); refreshQueueBadge();
    });
  }
}

async function loadMaintenanceStats() {
  try {
    const r = await api("/analytics/maintenance" + (state.project_id ? `?project_id=${encodeURIComponent(state.project_id)}` : ""));
    const m = r.data.maintenance;
    document.getElementById("maint-stats").innerHTML = `
      <div class="stat-card accent"><div class="stat-label">Maintenance Completion</div><div class="stat-value">${m.completion_rate}%</div><div class="stat-sub">Completed ÷ non-cancelled tasks</div></div>
      <div class="stat-card accent"><div class="stat-label">Completed Tasks</div><div class="stat-value">${m.completed}</div><div class="stat-sub">Marked complete</div></div>
      <div class="stat-card"><div class="stat-label">Non-Cancelled Tasks</div><div class="stat-value">${m.total_due}</div><div class="stat-sub">${esc(m.reporting_period || "")}</div></div>
      <div class="stat-card danger"><div class="stat-label">Overdue Tasks</div><div class="stat-value">${m.overdue}</div><div class="stat-sub">Past due &amp; unfinished</div></div>`;
  } catch {
    document.getElementById("maint-stats").innerHTML = `<div class="muted">Maintenance completion statistics unavailable.</div>`;
  }
}

async function loadTasks() {
  const me = getCurrentUser();
  const qs = new URLSearchParams({ page: String(state.page), pageSize: String(state.pageSize) });
  if (state.q) qs.set("q", state.q);
  if (state.status) qs.set("status", state.status);
  if (state.project_id) qs.set("project_id", state.project_id);
  if (state.tree_id) qs.set("tree_id", state.tree_id);
  if (state.overdue) qs.set("overdue", "true");
  if (state.mine && me) qs.set("assigned_to", me.user_id);

  try {
    const r = await api(`/tasks?${qs}`);
    state.tasks = r.data.tasks || [];
    state.total = r.data.total || 0;
    await cacheRecords("tasks:list", state.tasks);
    renderTable(false);
  } catch (err) {
    const cached = await getCachedRecords("tasks:list");
    if (cached && (!navigator.onLine || !err.status || err.status >= 500)) {
      state.tasks = cached.data || [];
      state.total = state.tasks.length;
      renderTable(true);
    } else {
      document.getElementById("task-table").innerHTML = `<div class="alert alert-danger">Could not load tasks: ${esc(formErrorMessage(err))}</div>`;
    }
  }
}

function renderTable(isCached) {
  document.getElementById("task-count").textContent = `${state.total} task(s) found${isCached ? " — offline cached view" : ""}`;
  const box = document.getElementById("task-table");
  if (!state.tasks.length) {
    box.innerHTML = `<div class="empty-state"><div class="empty-icon">🧰</div><h3>No maintenance tasks found</h3><p>Create a care task and assign a caretaker with a due date.</p><button class="btn btn-primary mt-2" id="empty-create-task">Create Task</button></div>`;
    document.getElementById("empty-create-task")?.addEventListener("click", () => openTaskModal({ onSaved: loadTasks }));
    document.getElementById("task-pagination").innerHTML = "";
    return;
  }

  const me = getCurrentUser();
  const active = t => !["COMPLETED", "CANCELLED"].includes(t.task_status);
  const canManage = t => me && (me.role === "ADMIN" || t.created_by === me.user_id || t.organizer_id === me.user_id);
  const canWork = t => me && (canManage(t) || t.assigned_to === me.user_id);
  box.innerHTML = `<div class="table-wrap"><table class="data-table responsive-table">
    <thead><tr><th>Task Type &amp; Description</th><th>Tree / Project</th><th>Assignee</th><th>Due Date</th><th>Status</th><th>Actions</th></tr></thead>
    <tbody>${state.tasks.map(t => `
      <tr>
        <td data-label="Task">
          <strong>${esc(fmtLabel(t.task_type))}</strong>
          <div class="muted" style="font-size:12px">${esc(t.description || "")}</div>
        </td>
        <td data-label="Tree / Project">
          ${t.tree_id && t.tree_code ? `<a class="mono" href="tree-details.html?id=${esc(t.tree_id)}">${esc(t.tree_code)}</a>` : '<span class="muted">Project-wide</span>'}
          <div class="muted" style="font-size:11.5px">${esc(t.project_name || "")}</div>
        </td>
        <td data-label="Assignee">${esc(t.assigned_name || "Unassigned")}</td>
        <td data-label="Due Date">${fmtDate(t.due_date)} ${t.is_overdue || t.task_status === "OVERDUE" ? '<span class="badge badge-red">Overdue</span>' : ""}</td>
        <td data-label="Status">${badge(t.task_status)}${t.completed_at ? `<div class="muted" style="font-size:11px">${fmtDate(t.completed_at)}</div>` : ""}</td>
        <td data-label="Actions">
          <div class="actions">
            ${canWork(t) && (t.task_status === "PENDING" || t.task_status === "OVERDUE") ? `<button class="btn btn-sm" data-progress="${esc(t.task_id)}">Start</button>` : ""}
            ${canWork(t) && active(t) ? `<button class="btn btn-sm btn-primary" data-complete="${esc(t.task_id)}">Complete</button>` : ""}
            ${canManage(t) && active(t) ? `<button class="btn btn-sm btn-ghost" data-cancel="${esc(t.task_id)}">Cancel</button>` : ""}
            ${!canWork(t) ? '<span class="muted" style="font-size:12px">View only</span>' : ""}
          </div>
        </td>
      </tr>`).join("")}</tbody>
  </table></div>`;

  box.querySelectorAll("[data-progress]").forEach(b => b.addEventListener("click", async () => {
    const taskId = b.dataset.progress;
    if (!navigator.onLine) {
      await queueItem({ kind: "TASK_UPDATE", payload: { task_id: taskId, patch: { task_status: "IN_PROGRESS" } } });
      toast("Offline: progress update queued."); refreshQueueBadge(); return;
    }
    try {
      await api(`/tasks/${taskId}`, { method: "PUT", body: { task_status: "IN_PROGRESS" } });
      toast("Task marked In Progress."); loadTasks(); loadMaintenanceStats();
    } catch (err) { toast(formErrorMessage(err), "error"); }
  }));

  box.querySelectorAll("[data-complete]").forEach(b => b.addEventListener("click", () => openCompleteModal(b.dataset.complete)));

  box.querySelectorAll("[data-cancel]").forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Cancel this maintenance task? Cancelled tasks are excluded from the maintenance completion denominator.")) return;
    try {
      await api(`/tasks/${b.dataset.cancel}/cancel`, { method: "POST" });
      toast("Task cancelled."); loadTasks(); loadMaintenanceStats();
    } catch (err) { toast(formErrorMessage(err), "error"); }
  }));

  renderPagination(document.getElementById("task-pagination"), { page: state.page, pageSize: state.pageSize, total: state.total }, pg => { state.page = pg; loadTasks(); });
}

function openCompleteModal(taskId) {
  openModal("Complete Maintenance Task", `
    <p>Record this task as completed now?</p>
    <div class="form-group"><label for="comp-notes">Completion notes (optional)</label><textarea id="comp-notes" rows="2" placeholder="e.g. Watered 5L per sapling; mulch topped up"></textarea></div>`,
    { footerHtml: `<button class="btn btn-ghost" id="comp-cancel">Back</button><button class="btn btn-primary" id="comp-ok">Mark Completed</button>` });
  document.getElementById("comp-cancel").addEventListener("click", closeModal);
  document.getElementById("comp-ok").addEventListener("click", async () => {
    const notes = document.getElementById("comp-notes").value.trim();
    if (!navigator.onLine) {
      await queueItem({ kind: "TASK_UPDATE", payload: { task_id: taskId, patch: { task_status: "COMPLETED" } } });
      closeModal(); toast("Offline: completion queued for sync."); refreshQueueBadge(); return;
    }
    try {
      await api(`/tasks/${taskId}/complete`, { method: "POST", body: { notes: notes || undefined } });
      closeModal(); toast("Task marked completed."); loadTasks(); loadMaintenanceStats();
    } catch (err) {
      if (!err.status) {
        await queueItem({ kind: "TASK_UPDATE", payload: { task_id: taskId, patch: { task_status: "COMPLETED" } } });
        closeModal(); toast("Connection lost — completion queued for sync."); refreshQueueBadge();
      } else toast(formErrorMessage(err), "error");
    }
  });
}

(async () => {
  if (await ready) {
    renderShell();
    refreshQueueBadge();
    await Promise.all([loadTasks(), loadMaintenanceStats()]);
  }
})();
