import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, fmtLabel, toast, getCurrentUser } from "./ui.js";
import { fillProjectSelect } from "./forms.js";

const params = new URLSearchParams(window.location.search);
let map = null;
let treeLayer = null;
let siteLayer = null;
let userMarker = null;
let allProjects = [];
let selectedLatLng = null;

const STATUS_COLORS = {
  ALIVE: "#176B3A",
  NEEDS_ATTENTION: "#E9A23B",
  UNDER_REVIEW: "#3B82F6",
  NEEDS_INSPECTION: "#64748B",
  DEAD: "#DC4545",
  MISSING: "#991B1B"
};

function markerColor(status) { return STATUS_COLORS[status] || "#64748B"; }

function circleIcon(status) {
  const c = markerColor(status);
  return window.L.divIcon({
    className: "",
    html: `<div style="width:16px;height:16px;border-radius:50%;background:${c};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,0.45)"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    popupAnchor: [0, -8]
  });
}

function siteIcon() {
  return window.L.divIcon({
    className: "",
    html: `<div style="width:28px;height:28px;border-radius:6px;background:#123E24;color:#A3D977;border:2px solid #A3D977;display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 1px 5px rgba(0,0,0,0.35)">📍</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14]
  });
}

(async () => {
  if (!await ready) return;

  setPageContent(`
    <div class="page-header">
      <div>
        <h2>Plantation &amp; Tree Map</h2>
        <p>Interactive OpenStreetMap showing individual tree locations and plantation sites.</p>
      </div>
      <div class="page-actions">
        ${(() => { const u = getCurrentUser(); return u && ["ADMIN", "ORGANIZER", "INDIVIDUAL"].includes(u.role) ? `<a href="add-tree.html" class="btn btn-primary btn-sm">+ Register Tree</a>` : ""; })()}
      </div>
    </div>

    <div class="card">
      <div class="toolbar">
        <select id="map-project" aria-label="Filter map by project"></select>
        <select id="map-status" aria-label="Filter map by tree status">
          <option value="">All statuses</option>
          ${["ALIVE","NEEDS_ATTENTION","NEEDS_INSPECTION","UNDER_REVIEW","DEAD","MISSING"].map(s => `<option value="${s}">${fmtLabel(s)}</option>`).join("")}
        </select>
        <label class="checkbox-label" style="margin:0"><input type="checkbox" id="map-show-sites" checked> Show site markers</label>
        <button class="btn btn-sm" id="map-reset-view">Reset View</button>
      </div>

      <div class="alert alert-info" style="font-size:13px">
        <strong>Why does TreeProof ask for your location?</strong> Your GPS position is used <em>only</em> to show your position relative to plantation sites on this map so you can navigate to trees. Your location is never uploaded to the server, never shared with third parties, and is requested <em>only</em> when you click the button below.
      </div>
      <div class="flex gap-2 flex-wrap mb-3">
        <button class="btn btn-sm" id="map-locate-btn">📍 Show my location on map</button>
        <span class="muted" id="map-status-text" style="font-size:13px;align-self:center"></span>
      </div>

      <div id="map-el" class="map-container"></div>

      <div class="flex gap-3 flex-wrap mt-3" style="font-size:12.5px">
        ${Object.entries({ ALIVE: "Alive", NEEDS_ATTENTION: "Needs attention", UNDER_REVIEW: "Under review", NEEDS_INSPECTION: "Needs inspection", DEAD: "Dead", MISSING: "Missing" }).map(([k, v]) =>
          `<span class="flex items-center gap-2"><span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${markerColor(k)};border:1px solid #fff;box-shadow:0 0 0 1px #ccc"></span>${v}</span>`).join("")}
        <span class="muted">| Square green badges = Plantation sites. Map data © OpenStreetMap contributors.</span>
      </div>
    </div>
  `);

  // Initialize map once Leaflet is ready (script is deferred; bounded retry with graceful fallback if CDN unreachable)
  let leafletTries = 0;
  const initWhenLeaflet = () => {
    if (!window.L) {
      leafletTries++;
      if (leafletTries > 100) {
        document.getElementById("map-el").innerHTML = `<div class="empty-state" style="padding-top:120px">
          <div class="empty-icon">🗺</div>
          <h3>Map library could not be loaded</h3>
          <p>Leaflet and OpenStreetMap tiles are loaded from public CDNs. Connect to the internet (or disable content blockers for unpkg.com) and reload this page to view the interactive map.</p>
          <button class="btn btn-primary mt-2" id="map-retry-btn">Retry Loading Map</button>
        </div>`;
        document.getElementById("map-retry-btn")?.addEventListener("click", () => window.location.reload());
        return;
      }
      setTimeout(initWhenLeaflet, 60);
      return;
    }
    map = window.L.map("map-el", { scrollWheelZoom: true }).setView([20.5937, 78.9629], 5); // India default view until data loads
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(map);
    treeLayer = window.L.layerGroup().addTo(map);
    siteLayer = window.L.layerGroup().addTo(map);

    loadProjects();
  };
  initWhenLeaflet();

  document.getElementById("map-project").addEventListener("change", () => loadMarkersAndFit(true));
  document.getElementById("map-status").addEventListener("change", () => loadMarkersAndFit(false));
  document.getElementById("map-show-sites").addEventListener("change", (e) => {
    if (!map || !siteLayer) return;
    if (e.target.checked) siteLayer.addTo(map); else map.removeLayer(siteLayer);
  });
  document.getElementById("map-reset-view").addEventListener("click", () => loadMarkersAndFit(true));

  document.getElementById("map-locate-btn").addEventListener("click", () => {
    const txt = document.getElementById("map-status-text");
    if (!navigator.geolocation) { toast("Geolocation is not supported by this browser.", "error"); return; }
    if (!confirm("Allow TreeProof to show your current device location on this map? Your coordinates stay in your browser and are not sent to any server.")) return;
    txt.textContent = "Requesting browser location permission…";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude, lng = pos.coords.longitude;
        selectedLatLng = [lat, lng];
        if (userMarker) map.removeLayer(userMarker);
        userMarker = window.L.circleMarker([lat, lng], { radius: 9, color: "#2563EB", fillColor: "#3B82F6", fillOpacity: 0.85, weight: 3 })
          .bindPopup("Your current device location (only visible to you in this session)")
          .addTo(map);
        map.setView([lat, lng], Math.max(map.getZoom(), 14));
        txt.textContent = `Showing your position (${lat.toFixed(5)}, ${lng.toFixed(5)}).`;
      },
      (err) => { txt.textContent = `Location unavailable: ${err.message}`; toast("Could not read location: " + err.message, "error"); },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  });
})();

async function loadProjects() {
  try {
    const r = await api("/projects?pageSize=100");
    allProjects = r.data.projects || [];
    await fillProjectSelect(document.getElementById("map-project"), { selected: params.get("project_id") || "", blankLabel: "All accessible projects" });
    // Override with full project list including public ones for centring
    const sel = document.getElementById("map-project");
    sel.innerHTML = `<option value="">All accessible projects</option>` + allProjects.map(p => `<option value="${esc(p.project_id)}" ${p.project_id === (params.get("project_id") || "") ? "selected" : ""}>${esc(p.project_name)}</option>`).join("");
  } catch {}
  await loadMarkersAndFit(true);
}

async function loadMarkersAndFit(fitView) {
  if (!map) return;
  const pid = document.getElementById("map-project").value;
  const status = document.getElementById("map-status").value;
  const statusText = document.getElementById("map-status-text");

  treeLayer.clearLayers();
  siteLayer.clearLayers();
  const bounds = [];
  let plottedTrees = 0;

  try {
    // Load up to 500 trees matching filters
    const qs = new URLSearchParams({ pageSize: "100", sort: "created_desc" });
    if (pid) qs.set("project_id", pid);
    if (status) qs.set("status", status);

    let trees = [];
    for (let page = 1; page <= 5; page++) {
      qs.set("page", String(page));
      const r = await api(`/trees?${qs}`);
      const batch = r.data.trees || [];
      trees = trees.concat(batch);
      if (trees.length >= (r.data.total || 0) || batch.length === 0) break;
    }

    for (const t of trees) {
      if (t.latitude == null || t.longitude == null) continue;
      const lat = Number(t.latitude), lng = Number(t.longitude);
      if (Number.isNaN(lat) || Number.isNaN(lng)) continue;
      bounds.push([lat, lng]);
      plottedTrees++;
      const m = window.L.marker([lat, lng], { icon: circleIcon(t.current_status), title: `${t.tree_code} — ${t.common_name || t.species_name}` });
      const html = `
        <div style="min-width:200px;font-family:inherit">
          <div style="font-weight:700;color:#176B3A;font-size:14px">${esc(t.tree_code)}</div>
          <div><strong>${esc(t.common_name || "Tree")}</strong> <em>${esc(t.species_name || "")}</em></div>
          <div style="margin:4px 0">Status: <strong>${esc(fmtLabel(t.current_status))}</strong>${t.replacement_of ? " (Replacement)" : ""}</div>
          <div style="font-size:12px;color:#555">Planted: ${fmtDate(t.planted_date)}<br>Site: ${esc(t.site_name || "—")}<br>Project: ${esc(t.project_name || "—")}<br>GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}</div>
          <div style="margin-top:8px"><a href="tree-details.html?id=${esc(t.tree_id)}" style="font-weight:600">Open full tree details →</a></div>
        </div>`;
      m.bindPopup(html, { maxWidth: 280 });
      m.addTo(treeLayer);
      if (params.get("focus") && t.tree_id === params.get("focus")) {
        selectedLatLng = [lat, lng];
        setTimeout(() => m.openPopup(), 300);
      }
    }

    // Load site markers
    const targetProjects = pid ? allProjects.filter(p => p.project_id === pid) : allProjects.slice(0, 15);
    for (const p of targetProjects) {
      try {
        const sr = await api(`/projects/${p.project_id}/sites`);
        for (const s of (sr.data.sites || [])) {
          if (s.latitude == null || s.longitude == null) continue;
          const lat = Number(s.latitude), lng = Number(s.longitude);
          if (Number.isNaN(lat) || Number.isNaN(lng)) continue;
          bounds.push([lat, lng]);
          window.L.marker([lat, lng], { icon: siteIcon(), title: `Site: ${s.site_name}` })
            .bindPopup(`<div style="min-width:180px"><strong style="color:#123E24">${esc(s.site_name)}</strong><div style="font-size:12px;margin-top:4px">${esc(p.project_name)}</div><div style="font-size:12px">Address: ${esc(s.address || "—")}</div><div style="font-size:12px">Trees at site: ${s.tree_count}</div><div style="margin-top:6px"><a href="trees.html?site_id=${esc(s.site_id)}">View trees at this site →</a></div></div>`)
            .addTo(siteLayer);
        }
      } catch {}
    }

    const noCoordCount = trees.length - plottedTrees;
    statusText.textContent = `${trees.length} tree(s) matched filter; ${plottedTrees} plotted with GPS coordinates${noCoordCount > 0 ? ` (${noCoordCount} without GPS coordinates)` : ""}.`;
    if (map.hasLayer(siteLayer) === false && document.getElementById("map-show-sites").checked) siteLayer.addTo(map);

    if (fitView) {
      if (selectedLatLng) map.setView(selectedLatLng, 16);
      else if (bounds.length === 1) map.setView(bounds[0], 15);
      else if (bounds.length > 1) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
      else if (pid) {
        map.setView([20.5937, 78.9629], 5);
        toast("No GPS coordinates recorded yet for this project's trees/sites.", "warn");
      }
    }
  } catch (err) {
    statusText.textContent = `Could not load map data: ${err.message}`;
    toast("Map data error: " + err.message, "error");
  }
}
