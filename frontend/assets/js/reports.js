import { api, getApiBase } from "./api.js";
import { ready, setPageContent, esc, fmtDateTime, formErrorMessage } from "./ui.js";
import { fillProjectSelect } from "./forms.js";

const REPORT_TYPES = [
  { key: "project", label: "Project Report", path: id => `/reports/projects/${encodeURIComponent(id)}`, desc: "Full register of trees in a single project, with cohort labels and summary statistics.", needsProject: true },
  { key: "plantation", label: "Plantation Report", path: () => "/reports/plantation", desc: "Chronological plantation register (Tree IDs, species, planting dates, sites, statuses)." },
  { key: "survival", label: "Survival Report", path: () => "/reports/survival", desc: "Original cohort survival summary excluding replacement saplings from the denominator." },
  { key: "inspections", label: "Inspection Report", path: () => "/reports/inspections", desc: "Inspection log with conditions, heights, trunk girth, review statuses and inspectors." },
  { key: "maintenance", label: "Maintenance Report", path: () => "/reports/maintenance", desc: "Care tasks, due dates, completion timestamps and assignees." },
  { key: "species", label: "Species Report", path: () => "/reports/species", desc: "Species-wise totals, original vs replacement breakdown and living/dead counts." },
  { key: "replacements", label: "Replacement Report", path: () => "/reports/replacements", desc: "Links between replacement saplings and the original trees they replace." }
];

const params = new URLSearchParams(window.location.search);
let currentType = REPORT_TYPES.find(r => r.key === params.get("type")) || REPORT_TYPES[1];
let projectId = params.get("project_id") || "";
let previewRows = [];
let previewMeta = {};

function humanizeKey(k) {
  return String(k).replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

function formatCell(k, v) {
  if (v === null || v === undefined || v === "") return '<span class="muted">—</span>';
  if (typeof v === "object") return esc(JSON.stringify(v));
  if (/(_date$|_at$)/.test(k)) {
    const s = String(v);
    return esc(s.length <= 10 ? s : fmtDateTime(s));
  }
  if (typeof v === "string" && v.length > 80) return `<span title="${esc(v)}">${esc(v.slice(0, 80))}…</span>`;
  return esc(v);
}

function buildExportUrl(format) {
  const base = getApiBase();
  const qs = new URLSearchParams({ format });
  if (!currentType.needsProject && projectId) qs.set("project_id", projectId);
  return `${base}${currentType.path(projectId)}?${qs.toString()}`;
}

function updateExportLinks() {
  const wrap = document.getElementById("export-links");
  const errBox = document.getElementById("report-err");
  if (errBox) errBox.style.display = "none";
  if (currentType.needsProject && !projectId) {
    wrap.innerHTML = `<span class="muted" style="font-size:13px">Choose a project to enable export links.</span>`;
    return;
  }
  wrap.innerHTML = `
    <a class="btn btn-primary" href="${esc(buildExportUrl("pdf"))}" target="_blank" rel="noopener">⬇ Export PDF</a>
    <a class="btn" href="${esc(buildExportUrl("csv"))}" target="_blank" rel="noopener">⬇ Export CSV</a>
    <a class="btn" href="${esc(buildExportUrl("html"))}" target="_blank" rel="noopener">🖨 Printable HTML</a>`;
}

async function loadPreview() {
  const errBox = document.getElementById("report-err");
  const metaBox = document.getElementById("report-meta");
  const tableBox = document.getElementById("report-preview-table");
  errBox.style.display = "none";
  metaBox.innerHTML = "";
  if (currentType.needsProject && !projectId) {
    errBox.textContent = "Please select a project for the Project Report.";
    errBox.style.display = "block";
    tableBox.innerHTML = `<div class="empty-state">Select a project above, then click Preview.</div>`;
    return;
  }
  tableBox.innerHTML = `<div class="loading-box"><span class="spinner"></span> Generating preview…</div>`;
  try {
    const qs = new URLSearchParams({ format: "json" });
    if (!currentType.needsProject && projectId) qs.set("project_id", projectId);
    const r = await api(`${currentType.path(projectId)}?${qs.toString()}`);
    previewRows = r.data.rows || [];
    previewMeta = r.data.meta || {};

    const metaKeys = Object.keys(previewMeta);
    metaBox.innerHTML = metaKeys.length ? `<div class="card" style="background:var(--surface-2);padding:14px;margin-bottom:16px">
      <strong style="font-size:13px">Report Summary</strong>
      <div class="flex gap-3 flex-wrap mt-2">${metaKeys.map(k => `<div style="font-size:13px;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:6px 12px"><span class="muted">${esc(humanizeKey(k))}:</span> <strong>${esc(previewMeta[k])}</strong></div>`).join("")}</div>
    </div>` : "";

    if (!previewRows.length) {
      tableBox.innerHTML = `<div class="empty-state">No records found for this report scope. Exporting will still produce a valid file with headers/note.</div>`;
      return;
    }
    const headers = Object.keys(previewRows[0]);
    const limit = 200;
    tableBox.innerHTML = `
      <div class="flex justify-between items-center flex-wrap mb-2" style="font-size:13px">
        <span><strong>${previewRows.length}</strong> row(s) returned from live database</span>
        ${previewRows.length > limit ? `<span class="muted">Showing first ${limit} rows below — download PDF/CSV/HTML for full dataset</span>` : ""}
      </div>
      <div class="table-wrap"><table class="data-table responsive-table">
        <thead><tr>${headers.map(h => `<th>${esc(humanizeKey(h))}</th>`).join("")}</tr></thead>
        <tbody>${previewRows.slice(0, limit).map(row => `<tr>${headers.map(h => `<td data-label="${esc(humanizeKey(h))}">${formatCell(h, row[h])}</td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>`;
  } catch (err) {
    tableBox.innerHTML = "";
    errBox.textContent = "Could not generate report preview: " + formErrorMessage(err);
    errBox.style.display = "block";
  }
}

(async () => {
  if (!await ready) return;

  setPageContent(`
    <div class="page-header">
      <div>
        <h2>Reports &amp; Exports</h2>
        <p>Preview live records in your permitted scope, then export as PDF, CSV or printable HTML.</p>
      </div>
    </div>

    <div class="card">
      <h3 class="card-title mb-3">1. Choose a Report Type</h3>
      <div class="grid grid-3" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr));display:grid" id="report-type-cards">
        ${REPORT_TYPES.map(rt => `
          <button type="button" class="report-pick card ${rt.key === currentType.key ? "active-report" : ""}" data-type="${rt.key}" style="margin:0;text-align:left;cursor:pointer;border:2px solid ${rt.key === currentType.key ? "var(--primary)" : "var(--border)"}">
            <strong style="color:var(--primary)">${esc(rt.label)}</strong>
            <div class="muted" style="font-size:12.5px;margin-top:6px;font-weight:400">${esc(rt.desc)}</div>
          </button>`).join("")}
      </div>

      <hr style="border:none;border-top:1px solid var(--border);margin:20px 0">
      <h3 class="card-title mb-3">2. Scope &amp; Filters</h3>
      <div class="toolbar">
        <div id="project-pick-wrap" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <label for="rep-project" style="margin:0">Project:</label>
          <select id="rep-project" style="min-width:240px"></select>
        </div>
        <button class="btn btn-primary" id="btn-preview">Preview Report</button>
      </div>
      <div class="form-hint" id="scope-hint"></div>
      <div class="alert alert-danger mt-2" id="report-err" style="display:none" role="alert"></div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">3. Export &amp; Preview — <span id="active-report-title">${esc(currentType.label)}</span></h3>
        <div class="flex gap-2 flex-wrap" id="export-links"></div>
      </div>
      <div id="report-meta"></div>
      <div id="report-preview-table"><div class="empty-state">Click <strong>Preview Report</strong> to load live data, or use the export buttons to download immediately.</div></div>
    </div>
  `);

  await fillProjectSelect(document.getElementById("rep-project"), { selected: projectId, blankLabel: currentType.needsProject ? "— Select project —" : "All accessible projects" });
  projectId = document.getElementById("rep-project").value;
  syncScopeUi();
  updateExportLinks();

  document.getElementById("rep-project").addEventListener("change", (e) => {
    projectId = e.target.value;
    updateExportLinks();
    loadPreview();
  });

  document.querySelectorAll(".report-pick").forEach(btn => btn.addEventListener("click", () => {
    currentType = REPORT_TYPES.find(r => r.key === btn.dataset.type);
    document.querySelectorAll(".report-pick").forEach(b => {
      const on = b.dataset.type === currentType.key;
      b.style.borderColor = on ? "var(--primary)" : "var(--border)";
    });
    document.getElementById("active-report-title").textContent = currentType.label;
    syncScopeUi();
    updateExportLinks();
    loadPreview();
  }));

  document.getElementById("btn-preview").addEventListener("click", loadPreview);
  // Initial preview so users see real data immediately
  loadPreview();
})();

function syncScopeUi() {
  const sel = document.getElementById("rep-project");
  const opts = Array.from(sel.options);
  if (currentType.needsProject) {
    if (opts[0]) opts[0].textContent = "— Select project —";
    document.getElementById("scope-hint").textContent = "Project Report always refers to one specific project.";
  } else {
    if (opts[0]) opts[0].textContent = "All accessible projects";
    document.getElementById("scope-hint").textContent = currentType.key === "maintenance"
      ? "Optional project filter applies to the maintenance report (combined with your permission scope)."
      : "Optional: narrow the report to one project's records.";
  }
}
