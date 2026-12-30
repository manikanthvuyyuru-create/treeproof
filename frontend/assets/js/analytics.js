import { api } from "./api.js";
import { ready, setPageContent, esc, fmtLabel, badge, formErrorMessage } from "./ui.js";
import { fillProjectSelect } from "./forms.js";

const params = new URLSearchParams(window.location.search);
const charts = {};
const PALETTE = ["#176B3A", "#2E8B57", "#A3D977", "#E9A23B", "#DC4545", "#3B82F6", "#8B5CF6", "#0EA5E9", "#64748B", "#F97316"];

function destroyCharts() {
  for (const k of Object.keys(charts)) { try { charts[k].destroy(); } catch {} delete charts[k]; }
}

function makeChart(id, config) {
  const canvas = document.getElementById(id);
  if (!canvas) return;
  if (typeof window.Chart === "undefined") {
    canvas.parentElement.innerHTML = `<div class="empty-state">Chart.js could not be loaded from the CDN (offline or blocked). Exact figures are shown in the cards and tables on this page.</div>`;
    return;
  }
  const style = getComputedStyle(document.documentElement);
  window.Chart.defaults.color = style.getPropertyValue("--muted").trim() || "#5B6573";
  window.Chart.defaults.borderColor = "rgba(148,163,184,0.18)";
  charts[id] = new window.Chart(canvas, config);
}

(async () => {
  if (!await ready) return;

  setPageContent(`
    <div class="page-header">
      <div>
        <h2>Plantation Analytics</h2>
        <p>All figures come from live database records in your permitted scope. Replacement trees never inflate original survival.</p>
      </div>
      <div class="page-actions">
        <label for="an-project" style="margin:0">Project scope:</label>
        <select id="an-project" style="min-width:220px"><option value="">All accessible projects</option></select>
        <a href="reports.html${params.get("project_id") ? `?project_id=${esc(params.get("project_id"))}` : ""}" class="btn btn-sm">Export Reports →</a>
      </div>
    </div>

    <div class="alert alert-info" style="font-size:13px">
      <strong>How survival is calculated:</strong> Survival rate = (living original trees: <code>ALIVE</code> + <code>NEEDS_ATTENTION</code>) ÷ original trees planted × 100.
      Unconfirmed trees (<code>NEEDS_INSPECTION</code> + <code>UNDER_REVIEW</code>) are reported separately from <code>MISSING</code> and <code>DEAD</code>.
    </div>

    <div id="an-body">
      <div class="loading-box"><span class="spinner"></span> Computing analytics…</div>
    </div>
  `);

  const projSel = document.getElementById("an-project");
  await fillProjectSelect(projSel, { selected: params.get("project_id") || "", blankLabel: "All accessible projects" });
  projSel.addEventListener("change", () => loadAnalytics(projSel.value));
  await loadAnalytics(projSel.value);
})();

async function loadAnalytics(projectId) {
  destroyCharts();
  const body = document.getElementById("an-body");
  body.innerHTML = `<div class="loading-box"><span class="spinner"></span> Loading analytics…</div>`;

  const qs = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
  try {
    const [dashScoped, speciesR, maintR] = await Promise.all([
      api(`/analytics/dashboard${qs}`),
      api(`/analytics/species${qs}`),
      api(`/analytics/maintenance${qs}`).catch(() => null)
    ]);
    // Project comparison always compares across accessible projects (unfiltered), highlighting selection if any
    const dashAll = projectId ? await api("/analytics/dashboard").catch(() => dashScoped) : dashScoped;
    const siteStats = projectId ? await api(`/analytics/projects/${encodeURIComponent(projectId)}`).catch(() => null) : null;

    const s = dashScoped.data.stats;
    const m = maintR?.data?.maintenance || null;
    const species = speciesR.data.species || [];
    const growth = dashScoped.data.charts?.growth_trends || [];
    const comparison = dashAll.data.project_comparison || [];
    const scopeLabel = projectId ? (document.getElementById("an-project")?.selectedOptions[0]?.textContent || "Selected project") : "All accessible projects";

    body.innerHTML = `
      <p class="muted" style="font-size:13px;margin:0 0 12px">Showing scope: <strong>${esc(scopeLabel)}</strong></p>
      <div class="grid grid-4" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));display:grid">
        <div class="stat-card"><div class="stat-label">Original Plantation Count</div><div class="stat-value">${s.original_planted}</div><div class="stat-sub">Excludes replacement saplings</div></div>
        <div class="stat-card accent"><div class="stat-label">Living Original Trees</div><div class="stat-value text-success">${s.living_original}</div><div class="stat-sub">Alive ${s.living_original - (s.needs_attention_original || 0)} + Needs attention ${s.needs_attention_original || 0}</div></div>
        <div class="stat-card danger"><div class="stat-label">Dead Original Trees</div><div class="stat-value text-danger">${s.dead_original}</div><div class="stat-sub">Confirmed dead (original cohort)</div></div>
        <div class="stat-card warn"><div class="stat-label">Unknown / Uninspected</div><div class="stat-value">${s.unknown_unconfirmed}</div><div class="stat-sub">Needs inspection + Under review · Missing: ${s.missing_original}</div></div>
        <div class="stat-card"><div class="stat-label">Replacement Tree Count</div><div class="stat-value">${s.replacement_trees}</div><div class="stat-sub">${s.living_replacement || 0} living replacements</div></div>
        <div class="stat-card accent"><div class="stat-label">Survival Rate</div><div class="stat-value">${s.survival_rate}%</div><div class="stat-sub">${s.living_original} of ${s.original_planted} original trees living</div></div>
      </div>

      <div class="card mt-3" style="padding:12px 16px;font-size:13px">
        <strong>Original cohort reconciliation:</strong> ${s.living_original} living + ${s.dead_original} dead + ${s.missing_original} missing + ${s.unknown_unconfirmed} unconfirmed = <strong>${s.living_original + s.dead_original + s.missing_original + s.unknown_unconfirmed}</strong> of ${s.original_planted} original trees.
        ${siteStats && s.original_planted > 0 ? "" : ""}
      </div>

      <div class="grid grid-2 mt-2">
        <div class="card">
          <h3 class="card-title mb-3">Original Cohort Outcome</h3>
          <div class="chart-box"><canvas id="ch-outcome"></canvas></div>
        </div>
        <div class="card">
          <h3 class="card-title mb-3">Species Distribution</h3>
          <div class="chart-box"><canvas id="ch-species"></canvas></div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title mb-3">Growth Trends (Monthly Average Height — Approved Inspections)</h3>
        ${growth.length ? `<div class="chart-box"><canvas id="ch-growth"></canvas></div>` : `<div class="empty-state">No approved inspections with height measurements in this scope yet.</div>`}
      </div>

      <div class="grid grid-2">
        <div class="card">
          <h3 class="card-title mb-3">Project Comparison (Survival Rate %)</h3>
          ${comparison.length ? `<div class="chart-box"><canvas id="ch-compare"></canvas></div>` : `<div class="empty-state">Sign in with project memberships to compare projects.</div>`}
        </div>
        <div class="card">
          <h3 class="card-title mb-3">Maintenance Completion</h3>
          ${m ? `
            <div class="stat-value mb-2">${m.completion_rate}%</div>
            <p class="muted" style="font-size:13px">Completed ${m.completed} of ${m.total_due} non-cancelled tasks (${m.overdue} overdue). Reporting period: ${esc(m.reporting_period)}</p>
            <div class="chart-box-sm"><canvas id="ch-maint"></canvas></div>
          ` : `<div class="empty-state">Maintenance statistics require an online session with project access.</div>`}
        </div>
      </div>

      <div class="grid grid-2">
        <div class="card">
          <h3 class="card-title mb-3">Species Breakdown Table</h3>
          ${species.length ? `<div class="table-wrap"><table class="data-table responsive-table">
            <thead><tr><th>Species</th><th>Total Trees</th><th>Original Cohort</th><th>Replacement</th><th>Share</th></tr></thead>
            <tbody>${species.map(sp => {
              const total = species.reduce((a, b) => a + Number(b.count), 0) || 1;
              return `<tr><td data-label="Species"><em>${esc(sp.species)}</em></td><td data-label="Total Trees">${sp.count}</td><td data-label="Original Cohort">${sp.original_count}</td><td data-label="Replacement">${sp.count - sp.original_count}</td><td data-label="Share">${((Number(sp.count) / total) * 100).toFixed(1)}%</td></tr>`;
            }).join("")}</tbody>
          </table></div>` : `<div class="empty-state">No trees in this scope yet.</div>`}
        </div>
        <div class="card">
          <h3 class="card-title mb-3">Project Survival Table</h3>
          ${comparison.length ? `<div class="table-wrap"><table class="data-table responsive-table">
            <thead><tr><th>Project</th><th>Original</th><th>Living</th><th>Replacements</th><th>Survival</th></tr></thead>
            <tbody>${comparison.map(p => `<tr><td data-label="Project"><a href="analytics.html?project_id=${esc(p.project_id)}">${esc(p.project_name)}</a></td><td data-label="Original">${p.original_planted}</td><td data-label="Living">${p.living_original}</td><td data-label="Replacements">${p.replacement_trees}</td><td data-label="Survival">${badge(p.survival_rate >= 80 ? "ALIVE" : p.survival_rate >= 60 ? "NEEDS_ATTENTION" : "DEAD")} ${p.survival_rate}%</td></tr>`).join("")}</tbody>
          </table></div>` : `<p class="muted">No project comparison data available.</p>`}
        </div>
      </div>

      ${siteStats && siteStats.data?.sites?.length ? `
      <div class="card">
        <h3 class="card-title mb-3">Site-by-Site Survival in Selected Project</h3>
        <div class="table-wrap"><table class="data-table responsive-table">
          <thead><tr><th>Site</th><th>Original Planted</th><th>Living Original</th><th>Site Survival Rate</th><th>Trees</th></tr></thead>
          <tbody>${siteStats.data.sites.map(st => {
            const rate = st.original_count > 0 ? ((st.living_count / st.original_count) * 100).toFixed(2) : "—";
            return `<tr><td data-label="Site">${esc(st.site_name)}</td><td data-label="Original Planted">${st.original_count}</td><td data-label="Living Original">${st.living_count}</td><td data-label="Site Survival Rate">${rate === "—" ? "No original trees" : `${rate}%`}</td><td data-label="Trees"><a href="trees.html?site_id=${esc(st.site_id)}">View trees →</a></td></tr>`;
          }).join("")}</tbody>
        </table></div>
      </div>` : ""}
    `;

    // Render charts after DOM insertion
    makeChart("ch-outcome", {
      type: "doughnut",
      data: {
        labels: ["Living (Alive + Needs Attention)", "Dead (Original)", "Missing (Original)", "Unconfirmed (Needs Insp. + Review)"],
        datasets: [{ data: [s.living_original, s.dead_original, s.missing_original, s.unknown_unconfirmed], backgroundColor: ["#176B3A", "#DC4545", "#991B1B", "#E9A23B"] }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
    });

    makeChart("ch-species", {
      type: "bar",
      data: {
        labels: species.slice(0, 10).map(x => x.species),
        datasets: [
          { label: "Original", data: species.slice(0, 10).map(x => x.original_count), backgroundColor: "#176B3A" },
          { label: "Replacements", data: species.slice(0, 10).map(x => x.count - x.original_count), backgroundColor: "#A3D977" }
        ]
      },
      options: { indexAxis: "y", responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }, y: { stacked: true } } }
    });

    if (growth.length) {
      makeChart("ch-growth", {
        type: "line",
        data: {
          labels: growth.map(g => g.month),
          datasets: [
            { label: "Avg height (cm)", data: growth.map(g => Number(g.avg_height_cm)), borderColor: "#176B3A", backgroundColor: "rgba(23,107,58,0.12)", fill: true, tension: 0.25, yAxisID: "y" },
            { label: "Avg trunk girth (cm)", data: growth.map(g => g.avg_girth_cm != null ? Number(g.avg_girth_cm) : null), borderColor: "#E9A23B", tension: 0.25, spanGaps: true, yAxisID: "y1" }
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

    if (comparison.length) {
      makeChart("ch-compare", {
        type: "bar",
        data: {
          labels: comparison.map(p => p.project_name),
          datasets: [
            { label: "Survival Rate (%)", data: comparison.map(p => p.survival_rate), backgroundColor: comparison.map(p => p.project_id === projectId ? "#A3D977" : "#176B3A"), borderColor: "#176B3A", borderWidth: 1 }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { min: 0, max: 100 } }, plugins: { legend: { display: false } } }
      });
    }

    if (m) {
      const nonCompletedActive = Math.max(0, m.total_due - m.completed - m.overdue);
      makeChart("ch-maint", {
        type: "doughnut",
        data: {
          labels: ["Completed", "Overdue (unfinished)", "Scheduled / In Progress"],
          datasets: [{ data: [m.completed, m.overdue, nonCompletedActive], backgroundColor: ["#176B3A", "#DC4545", "#E9A23B"] }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
      });
    }
  } catch (err) {
    body.innerHTML = `<div class="card"><div class="alert alert-danger">Unable to load analytics: ${esc(formErrorMessage(err))}</div><button class="btn btn-primary" id="an-retry">Retry</button></div>`;
    document.getElementById("an-retry")?.addEventListener("click", () => loadAnalytics(projectId));
  }
}
