import { api } from "./api.js";
import { esc, fmtDate, badge, fmtLabel } from "./ui.js";

// Public nav mobile responsiveness
function setupMenu() {
  const links = document.getElementById("pub-links");
  const btn = document.getElementById("pub-menu-btn");
  function sync() {
    if (window.innerWidth < 860) {
      btn.style.display = "inline-block";
      if (!links.dataset.toggled) links.style.display = "none";
      links.style.flexDirection = "column";
      links.style.alignItems = "flex-start";
    } else {
      btn.style.display = "none";
      links.style.display = "flex";
      links.style.flexDirection = "row";
    }
  }
  btn.addEventListener("click", () => {
    const hidden = links.style.display === "none";
    links.style.display = hidden ? "flex" : "none";
    links.dataset.toggled = hidden ? "1" : "";
  });
  window.addEventListener("resize", sync);
  sync();
}

// FAQ accordion
document.querySelectorAll(".faq-q").forEach(btn => {
  btn.addEventListener("click", () => {
    const item = btn.closest(".faq-item");
    item.classList.toggle("open");
  });
});

async function loadPublicStats() {
  const box = document.getElementById("public-stats");
  try {
    const r = await api("/analytics/survival");
    const s = r.data.stats;
    box.innerHTML = `
      <div class="stat-card"><div class="stat-label">Original Trees (Public)</div><div class="stat-value">${s.original_planted}</div></div>
      <div class="stat-card accent"><div class="stat-label">Living Original Trees</div><div class="stat-value">${s.living_original}</div></div>
      <div class="stat-card"><div class="stat-label">Original Survival Rate</div><div class="stat-value">${s.survival_rate}%</div><div class="stat-sub">Replacements excluded</div></div>
      <div class="stat-card warn"><div class="stat-label">Replacement Trees</div><div class="stat-value">${s.replacement_trees}</div><div class="stat-sub">Tracked separately</div></div>`;
  } catch (err) {
    box.innerHTML = `<div class="alert alert-warn" style="grid-column:1/-1">Public statistics are currently unavailable (${esc(err.message)}). Ensure the backend is running.</div>`;
  }
}

async function loadPublicProjects(q = "") {
  const box = document.getElementById("public-projects-grid");
  try {
    const r = await api(`/projects?pageSize=6${q ? `&q=${encodeURIComponent(q)}` : ""}`);
    const list = r.data.projects || [];
    if (!list.length) {
      box.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">🌱</div><h3>No public projects yet</h3><p>Be the first to create and publish a plantation project.</p><a href="create-project.html" class="btn btn-primary mt-2">Create a Project</a></div>`;
      return;
    }
    box.innerHTML = list.map(p => `
      <div class="card" style="margin-bottom:0">
        <div class="flex justify-between items-center flex-wrap gap-2 mb-2">
          <h3 style="margin:0;font-size:17px">${esc(p.project_name)}</h3>
          ${badge(p.status)}
        </div>
        <p class="muted" style="margin:4px 0 12px">${esc(p.description || "No description provided.")}</p>
        <div class="flex gap-3 flex-wrap" style="font-size:13px;color:var(--muted)">
          <span>📍 ${esc(p.location || "Location not specified")}</span>
          <span>🌳 ${p.tree_count || 0} registered / ${p.target_tree_count ?? "—"} target</span>
          <span>Organizer: ${esc(p.organizer_name || "—")}</span>
        </div>
        <div class="flex gap-2 mt-3">
          <a class="btn btn-sm btn-outline" href="login.html?next=analytics.html">Login to view analytics</a>
          <a class="btn btn-sm" href="map.html">View on map</a>
        </div>
      </div>`).join("");
  } catch (err) {
    box.innerHTML = `<div class="alert alert-warn" style="grid-column:1/-1">Unable to load public projects: ${esc(err.message)}</div>`;
  }
}

setupMenu();
loadPublicStats();
loadPublicProjects();
document.getElementById("public-proj-search-btn").addEventListener("click", () => {
  loadPublicProjects(document.getElementById("public-proj-search").value.trim());
});
document.getElementById("public-proj-search").addEventListener("keydown", (e) => {
  if (e.key === "Enter") loadPublicProjects(e.target.value.trim());
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("service-worker.js").catch(() => {});
