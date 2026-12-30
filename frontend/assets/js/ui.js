import { api } from "./api.js";

// ---------- Formatting & safe DOM helpers ----------
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function fmtDate(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
export function fmtDateTime(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function fmtLabel(s) {
  return String(s || "").toLowerCase().replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

const STATUS_STYLES = {
  ALIVE: "badge-green", NEEDS_ATTENTION: "badge-amber", DEAD: "badge-red", MISSING: "badge-red",
  NEEDS_INSPECTION: "badge-gray", UNDER_REVIEW: "badge-blue",
  APPROVED: "badge-green", SUBMITTED: "badge-blue", PENDING: "badge-amber", REJECTED: "badge-red", FLAGGED: "badge-red",
  ACTIVE: "badge-green", PLANNED: "badge-blue", COMPLETED: "badge-green", ARCHIVED: "badge-gray",
  IN_PROGRESS: "badge-blue", OVERDUE: "badge-red", CANCELLED: "badge-gray", PUBLIC: "badge-green", PRIVATE: "badge-gray"
};
export function badge(status) {
  return `<span class="badge ${STATUS_STYLES[status] || "badge-gray"}">${esc(fmtLabel(status))}</span>`;
}

// ---------- Toast & Modal ----------
let toastTimerEl = null;
export function toast(message, type = "success", duration = 3800) {
  let box = document.querySelector(".toast-container");
  if (!box) { box = document.createElement("div"); box.className = "toast-container"; document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.setAttribute("role", type === "error" ? "alert" : "status");
  t.textContent = message;
  box.appendChild(t);
  setTimeout(() => { t.remove(); }, duration);
}

export function formErrorMessage(err) {
  if (err.errors && err.errors.length) {
    return `${err.message}: ` + err.errors.slice(0, 4).map(e => `${e.path || "field"} — ${e.message}`).join("; ");
  }
  return err.message || "Something went wrong";
}

export function openModal(title, bodyHtml, { wide = false, footerHtml = "" } = {}) {
  closeModal();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.id = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal ${wide ? "modal-lg" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-header">
        <h3>${esc(title)}</h3>
        <button type="button" class="modal-close" id="modal-close-btn" aria-label="Close dialog">&times;</button>
      </div>
      <div class="modal-body" id="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ""}
    </div>`;
  document.body.appendChild(backdrop);
  document.getElementById("modal-close-btn").addEventListener("click", closeModal);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeModal(); });
  document.addEventListener("keydown", escClose);
  return backdrop;
}
function escClose(e) { if (e.key === "Escape") closeModal(); }
export function closeModal() {
  const b = document.getElementById("modal-backdrop");
  if (b) b.remove();
  document.removeEventListener("keydown", escClose);
}

export function renderPagination(container, { page, pageSize, total }, onPage) {
  const pages = Math.max(1, Math.ceil((total || 0) / (pageSize || 20)));
  container.innerHTML = `
    <span>Showing ${total === 0 ? 0 : ((page - 1) * pageSize) + 1}–${Math.min(page * pageSize, total || 0)} of ${total || 0}</span>
    <div class="flex gap-2">
      <button type="button" class="btn btn-sm" id="pg-prev" ${page <= 1 ? "disabled" : ""}>Previous</button>
      <span>Page ${page} of ${pages}</span>
      <button type="button" class="btn btn-sm" id="pg-next" ${page >= pages ? "disabled" : ""}>Next</button>
    </div>`;
  container.querySelector("#pg-prev")?.addEventListener("click", () => onPage(page - 1));
  container.querySelector("#pg-next")?.addEventListener("click", () => onPage(page + 1));
}

// ---------- Theme ----------
export function applyTheme(theme) {
  const pref = theme || localStorage.getItem("tp_theme") || "light";
  const resolved = pref === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : pref;
  document.documentElement.setAttribute("data-theme", resolved);
  localStorage.setItem("tp_theme", pref);
}

// ---------- Icons (inline SVG, clean minimal) ----------
const ICONS = {
  dashboard: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
  projects: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/></svg>`,
  trees: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l6 7h-3l4 5h-5v6h-4v-6H5l4-5H6l6-7z"/></svg>`,
  inspections: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>`,
  tasks: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  map: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="1 6 8 3 16 6 23 3 23 18 16 21 8 18 1 21 1 6"/><line x1="8" y1="3" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="21"/></svg>`,
  analytics: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  reports: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`,
  profile: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 7 0 0114 0v1"/></svg>`,
  settings: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06A1.65 1.65 0 0015 19.4a1.65 1.65 0 00-1 .6V20a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.6 15 1.65 1.65 0 004 14H4a2 2 0 010-4h.09A1.65 1.65 0 005 9l-.06-.06A2 2 0 017.77 6.1L7.83 6.16A1.65 1.65 0 009 6.09V6a2 2 0 014 0v.09A1.65 1.65 0 0015 7.6l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 11v.5"/></svg>`,
  globe: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 010 18M12 3a15 15 0 000 18"/></svg>`
};

export const NAV_ITEMS = [
  { key: "dashboard", href: "dashboard.html", label: "Dashboard", icon: "dashboard" },
  { key: "projects", href: "projects.html", label: "Projects", icon: "projects" },
  { key: "trees", href: "trees.html", label: "Trees", icon: "trees" },
  { key: "inspections", href: "inspections.html", label: "Inspections", icon: "inspections" },
  { key: "tasks", href: "tasks.html", label: "Maintenance", icon: "tasks" },
  { key: "map", href: "map.html", label: "Map", icon: "map" },
  { key: "analytics", href: "analytics.html", label: "Analytics", icon: "analytics" },
  { key: "reports", href: "reports.html", label: "Reports", icon: "reports" },
  { key: "profile", href: "profile.html", label: "Profile", icon: "profile" },
  { key: "settings", href: "settings.html", label: "Settings", icon: "settings" }
];

export const logoSvg = (size = 30) => `<svg width="${size}" height="${size}" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect width="40" height="40" rx="10" fill="#176B3A"/>
  <path d="M20 7L30 19H25L31 27H22V33H18V27H9L15 19H10L20 7Z" fill="#A3D977"/>
</svg>`;

let currentUser = null;
export function getCurrentUser() { return currentUser; }

export async function logoutUser() {
  try {
    const off = await import("./offline.js");
    const pending = await off.listQueue();
    if (pending.length && !confirm(`You have ${pending.length} unsynced offline change(s). Logging out will discard them so they cannot be submitted under another account. Log out anyway?`)) {
      return;
    }
  } catch {}
  try { await api("/auth/logout", { method: "POST" }); } catch {}
  try { localStorage.removeItem("tp_offline_profile"); } catch {}
  try { const off = await import("./offline.js"); await off.clearOfflineData(); } catch {}
  window.location.href = "login.html";
}

function updateNotifBadge(count) {
  const badgeEl = document.getElementById("notif-count");
  if (badgeEl) {
    badgeEl.style.display = count > 0 ? "inline-flex" : "none";
    badgeEl.textContent = count > 99 ? "99+" : String(count);
  }
}

async function refreshNotifBadge() {
  try {
    const r = await api("/notifications");
    updateNotifBadge(r.data.unread_count || 0);
  } catch {}
}

async function loadNotificationsInto(bellBtn) {
  try {
    const r = await api("/notifications");
    const count = r.data.unread_count || 0;
    updateNotifBadge(count);
    const list = document.getElementById("notif-list");
    if (list) {
      const items = r.data.notifications || [];
      const linkFor = (n) => {
        if (n.entity_type === "TASK") return "tasks.html";
        if (n.entity_type === "PROJECT") return n.type === "INSPECTION_REMINDER" ? `trees.html?project_id=${encodeURIComponent(n.entity_id || "")}` : `projects.html?open=${encodeURIComponent(n.entity_id || "")}`;
        if (n.entity_type === "TREE") return `tree-details.html?id=${encodeURIComponent(n.entity_id || "")}`;
        if (n.entity_type === "INSPECTION") return "inspections.html";
        return null;
      };
      list.innerHTML = items.length ? items.map(n => {
        const href = linkFor(n);
        return `
        <div class="dropdown-item ${n.is_read ? "" : "unread"}">
          <div class="flex justify-between gap-2"><strong>${esc(n.title)}</strong><small class="muted">${fmtDate(n.created_at)}</small></div>
          <div class="muted" style="font-size:12.5px">${esc(n.body || "")}</div>
          <div class="flex gap-2 mt-2 flex-wrap">
            ${href ? `<a class="btn btn-sm btn-primary" href="${href}" data-open-notif="${esc(n.notification_id)}">Open</a>` : ""}
            ${!n.is_read ? `<button class="btn btn-sm btn-ghost" data-read="${esc(n.notification_id)}">Mark read</button>` : ""}
          </div>
        </div>`;
      }).join("") : `<div class="empty-state" style="padding:22px">No notifications</div>`;
      list.querySelectorAll("[data-read]").forEach(b => b.addEventListener("click", async () => {
        await api(`/notifications/${b.dataset.read}/read`, { method: "POST" });
        loadNotificationsInto();
      }));
      list.querySelectorAll("[data-open-notif]").forEach(a => a.addEventListener("click", () => {
        api(`/notifications/${a.dataset.openNotif}/read`, { method: "POST" }).catch(() => {});
      }));
    }
  } catch {}
}

// Build the authenticated application shell (sidebar + topbar) around #app.
async function initAppShell() {
  applyTheme();
  const page = document.body.dataset.page || "";
  const title = document.body.dataset.title || "TreeProof";
  const subtitle = document.body.dataset.subtitle || "";
  const appEl = document.getElementById("app");

  let offlineSession = false;
  try {
    const me = await api("/auth/me");
    currentUser = me.data.user;
    // Cache only non-sensitive display identity (never tokens/passwords) for offline shell rendering
    try {
      localStorage.setItem("tp_offline_profile", JSON.stringify({ user_id: currentUser.user_id, full_name: currentUser.full_name, role: currentUser.role }));
    } catch {}
    if (currentUser.preferences?.theme && !localStorage.getItem("tp_theme")) applyTheme(currentUser.preferences.theme);
  } catch (err) {
    // Only allow offline shell when the failure is a network/connectivity error and we have a cached profile
    const isNetworkError = !err.status || err.status >= 500 || err.status === 0;
    let cachedProfile = null;
    try { cachedProfile = JSON.parse(localStorage.getItem("tp_offline_profile") || "null"); } catch {}
    if (isNetworkError && !navigator.onLine && cachedProfile) {
      currentUser = { ...cachedProfile, preferences: {} };
      offlineSession = true;
    } else if (isNetworkError && !navigator.onLine && !cachedProfile) {
      // Offline with no cached session: show offline notice instead of infinite redirect loop
      appEl.innerHTML = `<div class="auth-wrap"><div class="auth-card" style="text-align:center">
        <h2>You are offline</h2>
        <p class="muted">Sign in once while online to enable offline record viewing, or open a previously cached page.</p>
        <div class="flex gap-2 mt-3" style="justify-content:center"><a class="btn btn-primary" href="login.html">Go to Login</a><a class="btn" href="index.html">Home</a></div>
      </div></div>`;
      return false;
    } else {
      const next = encodeURIComponent(window.location.pathname.split("/").pop() + window.location.search);
      window.location.href = `login.html?next=${next}`;
      return false;
    }
  }

  // Register service worker (PWA) — non-blocking
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js").catch(() => {});
  }

  const initial = (currentUser.full_name || "U").trim().charAt(0).toUpperCase();
  const linksHtml = NAV_ITEMS.map(i => `<a href="${i.href}" class="${i.key === page ? "active" : ""}">${ICONS[i.icon] || ""}<span>${i.label}</span></a>`).join("");

  appEl.innerHTML = `
    <div class="app-shell">
      <div class="mobile-overlay" id="mobile-overlay"></div>
      <aside class="sidebar" id="sidebar" aria-label="Main navigation">
        <a class="sidebar-brand" href="index.html">${logoSvg(32)}<span>TreeProof</span></a>
        <nav>
          <div class="nav-section">Workspace</div>
          ${linksHtml}
          <div class="nav-section">Public</div>
          <a href="index.html">${ICONS.globe}<span>Landing Page</span></a>
        </nav>
        <div style="padding:14px 18px;border-top:1px solid rgba(255,255,255,.1);font-size:12px;color:#9ED1AE">
          Signed in as <strong style="color:#fff">${esc(currentUser.full_name)}</strong><br>${esc(currentUser.role)}
        </div>
      </aside>
      <div class="app-main">
        <header class="topbar">
          <div class="topbar-left">
            <button class="hamburger" id="hamburger" aria-label="Toggle navigation">☰</button>
            <div>
              <h1>${esc(title)}</h1>
              ${subtitle ? `<div class="muted" style="font-size:12px">${esc(subtitle)}</div>` : ""}
            </div>
          </div>
          <div class="topbar-right">
            <span id="net-status" class="badge ${navigator.onLine ? "badge-green" : "badge-amber"}" style="display:none"></span>
            <a href="add-tree.html" class="btn btn-primary btn-sm" style="display:none" id="quick-add-tree">+ Add Tree</a>
            <button class="btn btn-sm" id="bell-btn" aria-label="Notifications" style="position:relative">🔔
              <span id="notif-count" class="badge badge-red" style="display:none;position:absolute;top:-6px;right:-6px;padding:1px 5px;font-size:10px"></span>
            </button>
            <div class="flex items-center gap-2">
              <div style="width:32px;height:32px;border-radius:50%;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700">${esc(initial)}</div>
              <div style="line-height:1.2" class="hide-sm"><strong style="font-size:13px">${esc(currentUser.full_name)}</strong><br><small class="muted">${esc(fmtLabel(currentUser.role))}</small></div>
            </div>
            <button class="btn btn-sm" id="logout-btn">Logout</button>
          </div>
          <div class="dropdown" id="notif-dropdown" style="display:none">
            <div class="dropdown-header"><span>Notifications</span><div class="flex gap-1"><button class="btn btn-sm btn-ghost" id="notif-read-all" type="button">Mark all read</button><button class="btn btn-sm btn-ghost" id="notif-close" type="button">Close</button></div></div>
            <div class="dropdown-list" id="notif-list"><div class="loading-box">Loading…</div></div>
          </div>
        </header>
        <div id="sync-banner" style="display:none;padding:8px 24px;background:var(--warning-bg);color:#854D0E;font-size:13px;border-bottom:1px solid var(--border)"></div>
        <main class="page-content" id="page-content">
          <div class="loading-box"><span class="spinner"></span> Loading data…</div>
        </main>
      </div>
    </div>`;

  // Hide quick-add for roles that primarily inspect/care
  if (["ADMIN", "ORGANIZER", "INDIVIDUAL"].includes(currentUser.role)) {
    document.getElementById("quick-add-tree").style.display = "inline-flex";
  }

  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("mobile-overlay");
  const closeNav = () => { sidebar.classList.remove("open"); overlay.classList.remove("show"); };
  document.getElementById("hamburger").addEventListener("click", () => { sidebar.classList.toggle("open"); overlay.classList.toggle("show"); });
  overlay.addEventListener("click", closeNav);

  document.getElementById("logout-btn").addEventListener("click", logoutUser);
  const dd = document.getElementById("notif-dropdown");
  document.getElementById("bell-btn").addEventListener("click", () => {
    const shown = dd.style.display === "block";
    dd.style.display = shown ? "none" : "block";
    if (!shown) loadNotificationsInto();
  });
  document.getElementById("notif-close").addEventListener("click", () => { dd.style.display = "none"; });
  document.getElementById("notif-read-all").addEventListener("click", async () => {
    try { await api("/notifications/read-all", { method: "POST" }); await loadNotificationsInto(); } catch {}
  });

  // Connectivity indicator
  const netStatus = document.getElementById("net-status");
  const updateNet = () => {
    const online = navigator.onLine;
    netStatus.style.display = "inline-flex";
    netStatus.className = online ? "badge badge-green" : "badge badge-amber";
    netStatus.textContent = online ? "Online" : "Offline";
  };
  updateNet();
  refreshNotifBadge();
  if (offlineSession) {
    const banner = document.getElementById("sync-banner");
    if (banner) { banner.style.display = "block"; banner.textContent = "Offline mode: showing previously cached records on this device. Reconnect to load live data."; }
  }
  window.addEventListener("online", () => { updateNet(); import("./offline.js").then(m => m.syncQueue()).catch(() => {}); });
  window.addEventListener("offline", updateNet);

  return true;
}

export const ready = (async () => {
  applyTheme();
  if (document.body.dataset.layout === "public") return true;
  return initAppShell();
})();

export function setPageContent(html) {
  const el = document.getElementById("page-content");
  if (el) el.innerHTML = html;
}
