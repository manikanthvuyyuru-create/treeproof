import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, badge, toast, getCurrentUser } from "./ui.js";
import { cacheRecords, getCachedRecords } from "./offline.js";
import { fillProjectSelect } from "./forms.js";

const charts = {};
const COLORS = ["#176B3A", "#E9A23B", "#DC4545", "#64748B", "#2E8B57", "#3B82F6", "#8B5CF6", "#0EA5E9"];

function destroyCharts() {
  for (const k of Object.keys(charts)) { try { charts[k].destroy(); } catch {} delete charts[k]; }
}

function makeChart(id, config) {
  const canvas = document.getElementById(id);
  if (!canvas) return;
  if (typeof window.Chart === "undefined") {
    const parent = canvas.parentElement;
    parent.innerHTML = `<div class="empty-state">Chart.js library could not be loaded (check internet connection for CDN). Values are shown in the statistics cards.</div>`;
    return;
  }
  const style = getComputedStyle(document.documentElement);
  window.Chart.defaults.color = style.getPropertyValue("--muted").trim() || "#5B6573";
  window.Chart.defaults.borderColor = "rgba(148,163,184,0.18)";
  charts[id] = new window.Chart(canvas, config);
}

function renderShell() {
  setPageContent(`
    <div class="toolbar" style="justify-content:space-between">
      <div class="flex gap-2 items-center flex-wrap">
        <label for="dash-project" style="margin:0">Scope:</label>
        <select id="dash-project"><option value="">All accessible projects</option></select>
      </div>
      <div class="page-actions">
        <a href="create-project.html" class="btn btn-sm btn-outline">+ New Project</a>
        <a href="inspections.html" class="btn btn-sm">Record Inspection</a>
      </div>
    </div>

    <div id="dash-content">
      <div class="grid grid-4" id="stat-grid">
        ${Array.from({ length: 8 }).map(() => `<div class="stat-card"><div class="stat-label">&nbsp;</div><div class="stat-value"><span class="spinner"></span></div></div>`).join("")}
      </div>

      <div class="grid grid-2 mt-4">
        <div class="card"><h3 class="card-title mb-3">Survival Statistics (Original Cohort)</h3><div class="chart-box"><canvas id="chart-survival"></canvas></div><p class="muted mt-2" style="font-size:12px" id="survival-note"></p></div>
        <div class="card"><h3 class="card-title mb-3">Tree Species Distribution</h3><div class="chart-box"><canvas id="chart-species"></canvas></div></div>
        <div class="card"><h3 class="card-title mb-3">Monthly Plantation Activity</h3><div class="chart-box"><canvas id="chart-monthly"></canvas></div></div>
        <div class="card"><h3 class="card-title mb-3">Inspection Activity</h3><div class="chart-box"><canvas id="chart-inspections"></canvas></div></div>
      </div>
      <div class="card"><h3 class="card-title mb-3">Growth Trends (Average Height from Approved Inspections)</h3><div class="chart-box"><canvas id="chart-growth"></canvas></div></div>

      <div class="grid grid-2 mt-2">
        <div class="card">
          <div class="card-header"><h3 class="card-title">Recent Projects</h3><a href="projects.html" class="btn btn-sm btn-ghost">View all →</a></div>
          <div id="recent-projects"></div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Recently Registered Trees</h3><a href="trees.html" class="btn btn-sm btn-ghost">View all →</a></div>
          <div id="recent-trees"></div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Recent Inspections</h3><a href="inspections.html" class="btn btn-sm btn-ghost">View all →</a></div>
          <div id="recent-inspections"></div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">Pending Tasks</h3><a href="tasks.html" class="btn btn-sm btn-ghost">Maintenance →</a></div>
          <div id="pending-tasks"></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Recent Notifications</h3></div>
        <div id="recent-notifications"></div>
      </div>
    </div>
  `);
  fillProjectSelect(document.getElementById("dash-project"), { blankLabel: "All accessible projects" });
  document.getElementById("dash-project").addEventListener("change", loadDashboard);
}

async function loadDashboard() {
  const projectId = document.getElementById("dash-project")?.value || "";
  const cacheKey = `dashboard:${projectId || "all"}`;
  try {
    const r = await api(`/analytics/dashboard${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`);
    await cacheRecords(cacheKey, r.data);
    renderDashboardData(r.data, false);
  } catch (err) {
    const cached = await getCachedRecords(cacheKey);
    if (cached && !navigator.onLine) {
      renderDashboardData(cached.data, true);
      toast("Offline: showing cached dashboard data.", "warn");
    } else {
      document.getElementById("stat-grid").innerHTML = `<div class="alert alert-danger" style="grid-column:1/-1">Could not load dashboard statistics: ${esc(err.message)}</div>`;
    }
  }

  // Independent lists (pending tasks & notifications) — fail gracefully
  try {
    const tasksR = await api("/tasks?status=PENDING&pageSize=5");
    const tasks = tasksR.data.tasks || [];
    document.getElementById("pending-tasks").innerHTML = tasks.length
      ? `<div class="table-wrap"><table class="data-table responsive-table"><thead><tr><th>Type</th><th>Tree / Project</th><th>Due</th><th>Status</th></tr></thead><tbody>${tasks.map(t => `
          <tr>
            <td data-label="Type">${esc(t.task_type.replace(/_/g, " "))}</td>
            <td data-label="Tree / Project">${t.tree_code ? `<a href="tree-details.html?id=${esc(t.tree_id)}">${esc(t.tree_code)}</a>` : esc(t.project_name || "Project task")}</td>
            <td data-label="Due">${fmtDate(t.due_date)}</td>
            <td data-label="Status">${badge(t.task_status)}</td>
          </tr>`).join("")}</tbody></table></div>`
      : `<div class="empty-state">No pending tasks</div>`;
  } catch (e) {
    document.getElementById("pending-tasks").innerHTML = `<div class="empty-state">Task list unavailable</div>`;
  }

  try {
    const nR = await api("/notifications");
    const ns = (nR.data.notifications || []).slice(0, 6);
    document.getElementById("recent-notifications").innerHTML = ns.length
      ? `<div class="timeline">${ns.map(n => `
          <div class="timeline-item" style="padding-bottom:12px">
            <div class="timeline-date">${fmtDate(n.created_at)} ${!n.is_read ? '<span class="badge badge-green">New</span>' : ""}</div>
            <div class="timeline-title">${esc(n.title)}</div>
            <div class="muted" style="font-size:12.5px">${esc(n.body || "")}</div>
          </div>`).join("")}</div>`
      : `<div class="empty-state">No notifications yet</div>`;
  } catch {
    document.getElementById("recent-notifications").innerHTML = `<div class="empty-state">Notifications unavailable</div>`;
  }
}

function renderDashboardData(d, isCached) {
  const s = d.stats;
  const missingOrUnknown = (s.missing_original || 0) + (s.unknown_unconfirmed || 0);
  const me = getCurrentUser();
  document.getElementById("stat-grid").innerHTML = `
    <div class="stat-card"><div class="stat-label">Original Trees Planted</div><div class="stat-value">${s.original_planted}</div><div class="stat-sub">Excludes replacements</div></div>
    <div class="stat-card accent"><div class="stat-label">Living Original Trees</div><div class="stat-value">${s.living_original}</div><div class="stat-sub">Alive + needs attention</div></div>
    <div class="stat-card danger"><div class="stat-label">Dead Original Trees</div><div class="stat-value">${s.dead_original}</div><div class="stat-sub">Confirmed dead</div></div>
    <div class="stat-card warn"><div class="stat-label">Missing or Unknown</div><div class="stat-value">${missingOrUnknown}</div><div class="stat-sub">${s.missing_original} missing · ${s.unknown_unconfirmed} unconfirmed</div></div>
    <div class="stat-card accent"><div class="stat-label">Replacement Trees</div><div class="stat-value">${s.replacement_trees}</div><div class="stat-sub">Tracked separately</div></div>
    <div class="stat-card"><div class="stat-label">Survival Percentage</div><div class="stat-value">${s.survival_rate}%</div><div class="stat-sub">Living original ÷ original planted</div></div>
    <div class="stat-card warn"><div class="stat-label">Pending Inspections</div><div class="stat-value">${s.pending_inspections}</div><div class="stat-sub">Awaiting review</div></div>
    <div class="stat-card danger"><div class="stat-label">Overdue Maintenance</div><div class="stat-value">${s.overdue_tasks}</div><div class="stat-sub">Past due date</div></div>
  `;

  if (isCached) toast("Showing cached dashboard snapshot.", "warn", 2500);

  destroyCharts();
  const emptyNote = s.original_planted === 0 ? "No original trees recorded in this scope yet." : `Original cohort: ${s.original_planted} planted · ${s.replacement_trees} replacement trees tracked separately (not in survival denominator).${me?.role === "ADMIN" ? " Scope: all platform records visible to administrator." : ""}`;
  document.getElementById("survival-note").textContent = emptyNote;

  makeChart("chart-survival", {
    type: "doughnut",
    data: {
      labels: ["Living original", "Dead original", "Missing original", "Unconfirmed / needs inspection"],
      datasets: [{
        data: [s.living_original, s.dead_original, s.missing_original, s.unknown_unconfirmed],
        backgroundColor: ["#176B3A", "#DC4545", "#64748B", "#E9A23B"]
      }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
  });

  const sp = d.charts?.species || [];
  makeChart("chart-species", {
    type: "bar",
    data: {
      labels: sp.map(x => x.species),
      datasets: [{ label: "Trees", data: sp.map(x => x.count), backgroundColor: "#2E8B57", borderRadius: 6 }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  const mp = d.charts?.monthly_planting || [];
  makeChart("chart-monthly", {
    type: "bar",
    data: {
      labels: mp.map(x => x.month),
      datasets: [{ label: "Trees planted", data: mp.map(x => x.planted), backgroundColor: "#A3D977", borderColor: "#176B3A", borderWidth: 1, borderRadius: 6 }]
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  const ia = d.charts?.inspection_activity || [];
  makeChart("chart-inspections", {
    type: "line",
    data: {
      labels: ia.map(x => x.month),
      datasets: [{ label: "Inspections", data: ia.map(x => x.count), borderColor: "#176B3A", backgroundColor: "rgba(23,107,58,0.12)", fill: true, tension: 0.3 }]
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  const gt = d.charts?.growth_trends || [];
  makeChart("chart-growth", {
    type: "line",
    data: {
      labels: gt.map(x => x.month),
      datasets: [
        { label: "Avg height (cm)", data: gt.map(x => Number(x.avg_height_cm)), borderColor: "#176B3A", backgroundColor: "rgba(23,107,58,0.1)", fill: true, tension: 0.3, yAxisID: "y" },
        { label: "Avg trunk girth (cm)", data: gt.map(x => x.avg_girth_cm ? Number(x.avg_girth_cm) : null), borderColor: "#E9A23B", tension: 0.3, yAxisID: "y1" }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      scales: {
        y: { type: "linear", position: "left", beginAtZero: true, title: { display: true, text: "Height (cm)" } },
        y1: { type: "linear", position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, title: { display: true, text: "Girth (cm)" } }
      }
    }
  });

  const rp = d.recent?.projects || [];
  document.getElementById("recent-projects").innerHTML = rp.length
    ? `<div class="table-wrap"><table class="data-table responsive-table"><thead><tr><th>Project</th><th>Status</th><th>Trees</th></tr></thead><tbody>${rp.map(p => `
        <tr><td data-label="Project"><a href="projects.html?open=${esc(p.project_id)}">${esc(p.project_name)}</a></td><td data-label="Status">${badge(p.status)}</td><td data-label="Trees">${p.tree_count}</td></tr>`).join("")}</tbody></table></div>`
    : `<div class="empty-state">No projects yet. <a href="create-project.html">Create your first project</a>.</div>`;

  const rt = d.recent?.trees || [];
  document.getElementById("recent-trees").innerHTML = rt.length
    ? `<div class="table-wrap"><table class="data-table responsive-table"><thead><tr><th>Tree ID</th><th>Species</th><th>Status</th></tr></thead><tbody>${rt.map(t => `
        <tr><td data-label="Tree ID"><a href="tree-details.html?id=${esc(t.tree_id)}" class="mono">${esc(t.tree_code)}</a></td><td data-label="Species">${esc(t.common_name || t.species_name || "—")}</td><td data-label="Status">${badge(t.current_status)}</td></tr>`).join("")}</tbody></table></div>`
    : `<div class="empty-state">No trees registered yet.</div>`;

  const ri = d.recent?.inspections || [];
  document.getElementById("recent-inspections").innerHTML = ri.length
    ? `<div class="table-wrap"><table class="data-table responsive-table"><thead><tr><th>Tree</th><th>Condition</th><th>Date</th></tr></thead><tbody>${ri.map(i => `
        <tr><td data-label="Tree" class="mono">${esc(i.tree_code)}</td><td data-label="Condition">${badge(i.condition)}</td><td data-label="Date">${fmtDate(i.inspection_date)}</td></tr>`).join("")}</tbody></table></div>`
    : `<div class="empty-state">No inspections recorded yet.</div>`;
}

(async () => {
  if (await ready) {
    renderShell();
    await loadDashboard();
  }
})();
