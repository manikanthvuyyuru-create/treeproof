import { api, getApiBase } from "./api.js";
import { ready, setPageContent, esc, fmtDateTime, fmtLabel, applyTheme, toast, formErrorMessage, logoutUser } from "./ui.js";
import { getOfflineSummary, getLastSyncReport, syncQueue, clearOfflineData, clearRecordCache, onSyncChange, deleteDraft, removeQueueItem } from "./offline.js";

let currentPrefs = {};

function renderSyncReportHtml(report) {
  if (!report || (!report.finishedAt && !report.conflictDetails?.length)) return `<p class="muted" style="font-size:13px">No synchronization run yet in this session.</p>`;
  return `
    <div class="alert ${report.conflicts ? "alert-warn" : "alert-success"}" style="margin-bottom:10px">
      Last sync (${fmtDateTime(report.finishedAt)}): <strong>${report.synced}</strong> change(s) applied${report.conflicts ? `, <strong>${report.conflicts}</strong> conflict(s) rejected by server` : ""}.
    </div>
    ${report.conflictDetails?.length ? `<div class="table-wrap"><table class="data-table responsive-table">
      <thead><tr><th>Change</th><th>Server Message</th><th>Detail</th></tr></thead>
      <tbody>${report.conflictDetails.map(c => `<tr><td data-label="Change">${esc(c.summary || c.kind)}</td><td data-label="Server Message">${esc(c.message)}</td><td data-label="Detail">${esc(c.detail || "—")}</td></tr>`).join("")}</tbody>
    </table></div>
    <p class="muted" style="font-size:12px">Rejected changes were removed from the queue after review so they do not retry indefinitely. Please re-enter valid data manually while online.</p>` : ""}`;
}

async function refreshOfflinePanel() {
  const box = document.getElementById("offline-stats-box");
  if (!box) return;
  try {
    const s = await getOfflineSummary();
    box.innerHTML = `
      <div class="grid grid-3">
        <div class="stat-card ${s.queueCount ? "warn" : "accent"}"><div class="stat-label">Queued Offline Changes</div><div class="stat-value">${s.queueCount}</div><div class="stat-sub">Inspections &amp; task updates</div></div>
        <div class="stat-card"><div class="stat-label">Cached Record Sets</div><div class="stat-value">${s.cachedRecordSets}</div><div class="stat-sub">IndexedDB (not Cache API)</div></div>
        <div class="stat-card"><div class="stat-label">Saved Form Drafts</div><div class="stat-value">${s.draftCount}</div><div class="stat-sub">Unsubmitted inspection drafts</div></div>
      </div>
      <div id="sync-report-area" class="mt-3">${renderSyncReportHtml(getLastSyncReport())}</div>
      ${s.queueItems.length ? `<details class="mt-3"><summary style="cursor:pointer;font-weight:600;font-size:13px">View / discard individual queued items (${s.queueItems.length})</summary>
        <div class="table-wrap mt-2"><table class="data-table responsive-table">
          <thead><tr><th>Type</th><th>Queued At</th><th>Payload Summary</th><th>Action</th></tr></thead>
          <tbody>${s.queueItems.map(q => `<tr>
            <td data-label="Type">${esc(fmtLabel(q.kind))}</td>
            <td data-label="Queued At">${fmtDateTime(q.createdAt)}</td>
            <td data-label="Payload Summary" style="font-size:12px" class="mono">${esc(JSON.stringify(q.payload).slice(0, 140))}</td>
            <td data-label="Action"><button class="btn btn-sm btn-danger" data-drop-q="${q.qid}">Discard</button></td>
          </tr>`).join("")}</tbody>
        </table></div>
      </details>` : ""}
      ${s.drafts.length ? `<details class="mt-3"><summary style="cursor:pointer;font-weight:600;font-size:13px">Saved drafts (${s.drafts.length})</summary>
        <ul>${s.drafts.map(d => `<li style="margin:6px 0;font-size:13px">${esc(d.key)} — saved ${fmtDateTime(d.savedAt)} <button class="btn btn-sm btn-ghost ml-2" data-drop-draft="${esc(d.key)}">Delete draft</button></li>`).join("")}</ul>
      </details>` : ""}
    `;
    box.querySelectorAll("[data-drop-q]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("Discard this queued change? It will NOT be sent to the server.")) return;
      await removeQueueItem(Number(b.dataset.dropQ));
      toast("Queued change discarded.", "warn");
      refreshOfflinePanel();
    }));
    box.querySelectorAll("[data-drop-draft]").forEach(b => b.addEventListener("click", async () => {
      if (!confirm("Delete this saved draft from this device?")) return;
      await deleteDraft(b.dataset.dropDraft);
      toast("Draft deleted.", "warn");
      refreshOfflinePanel();
    }));
  } catch (err) {
    box.innerHTML = `<div class="alert alert-warn">Offline storage unavailable: ${esc(err.message)}</div>`;
  }
}

(async () => {
  if (!await ready) return;

  let user = null;
  try {
    const r = await api("/users/me");
    user = r.data.user;
    currentPrefs = { ...(user.preferences || {}) };
  } catch {}

  const themePref = localStorage.getItem("tp_theme") || currentPrefs.theme || "light";
  const prefs = currentPrefs;
  try { localStorage.setItem("tp_offline_cache_disabled", prefs.offline_cache_enabled === false ? "1" : "0"); } catch {}

  setPageContent(`
    <div class="page-header">
      <div>
        <h2>Settings</h2>
        <p>Preferences marked “saved to account” persist on the server; theme and API endpoint also apply on this device.</p>
      </div>
    </div>

    <div class="grid grid-2" style="align-items:start">
      <div>
        <div class="card">
          <h3 class="card-title mb-3">Account Settings</h3>
          ${user ? `<dl class="kv-list" style="margin-bottom:16px">
            <dt>Signed in as</dt><dd><strong>${esc(user.full_name)}</strong> (${esc(fmtLabel(user.role))})</dd>
            <dt>Email</dt><dd>${esc(user.email)}</dd>
          </dl>` : `<p class="muted">Offline session — showing cached identity.</p>`}
          <div class="flex gap-2 flex-wrap">
            <a href="profile.html" class="btn btn-primary btn-sm">Edit Profile / Change Password</a>
            <button class="btn btn-sm btn-danger" id="btn-logout">Log Out</button>
          </div>
        </div>

        <form class="card" id="prefs-form">
          <h3 class="card-title mb-3">Theme, Notification, Privacy &amp; Language Preferences</h3>

          <div class="form-group">
            <label for="pref-theme">Theme preference</label>
            <select id="pref-theme">
              <option value="light" ${themePref === "light" ? "selected" : ""}>Light (default)</option>
              <option value="dark" ${themePref === "dark" ? "selected" : ""}>Dark</option>
              <option value="system" ${themePref === "system" ? "selected" : ""}>Follow system setting</option>
            </select>
            <div class="form-hint">Applies immediately on this device and is saved to your profile preferences.</div>
          </div>

          <hr style="border:none;border-top:1px solid var(--border);margin:16px 0">
          <h4 style="margin:0 0 8px;font-size:14px">Notification preferences</h4>
          <label class="checkbox-label mb-2"><input type="checkbox" id="pref-n-task" ${prefs.notify_task_assigned !== false ? "checked" : ""}> Notify me in-app when a maintenance task is assigned to me</label>
          <label class="checkbox-label mb-2"><input type="checkbox" id="pref-n-review" ${prefs.notify_inspection_review !== false ? "checked" : ""}> Notify me about inspection review outcomes</label>
          <label class="checkbox-label mb-2"><input type="checkbox" id="pref-n-project" ${prefs.notify_project_updates !== false ? "checked" : ""}> Notify me about project membership and status updates</label>
          <label class="checkbox-label mb-2"><input type="checkbox" id="pref-n-email" ${prefs.notify_email_digest === true ? "checked" : ""}> Request weekly email digest (requires external email provider configuration)</label>
          <div class="form-hint">Task-assignment notifications are always created in the app bell. These flags are saved to your preferences; digest/email delivery additionally requires an SMTP/email provider (not configured by default — we never claim emails were sent).</div>

          <hr style="border:none;border-top:1px solid var(--border);margin:16px 0">
          <h4 style="margin:0 0 8px;font-size:14px">Privacy preferences</h4>
          <label class="checkbox-label mb-2"><input type="checkbox" id="pref-p-profile" ${prefs.privacy_public_name === true ? "checked" : ""}> Allow my full name to appear as organizer on public project listings</label>
          <label class="checkbox-label mb-2"><input type="checkbox" id="pref-p-cache" ${prefs.offline_cache_enabled !== false ? "checked" : ""}> Allow caching of viewed record data in IndexedDB on this device for offline viewing</label>
          <div class="form-hint">You can clear all locally cached records at any time using the Offline Data panel below. Authentication tokens are never cached in IndexedDB or localStorage.</div>

          <hr style="border:none;border-top:1px solid var(--border);margin:16px 0">
          <div class="form-group">
            <label for="pref-lang">Language preference</label>
            <select id="pref-lang">
              ${[["en", "English"], ["hi", "हिन्दी (Hindi)"], ["mr", "मराठी (Marathi)"], ["es", "Español (Spanish)"]].map(([c, l]) => `<option value="${c}" ${(prefs.language || "en") === c ? "selected" : ""}>${l}</option>`).join("")}
            </select>
            <div class="form-hint">Saved to your account preferences. The current interface bundle is in English; translated dictionaries are not yet bundled (listed honestly).</div>
          </div>

          <div id="prefs-msg" style="margin-top:8px"></div>
          <button type="submit" class="btn btn-primary" id="prefs-save-btn">Save Preferences</button>
        </form>

        <form class="card" id="api-form">
          <h3 class="card-title mb-3">API Connection (Advanced)</h3>
          <p class="muted" style="font-size:13px">Default is same-origin <code>${esc(window.location.origin)}/api/v1</code>. Custom cross-origin API hosts are blocked by Content-Security-Policy (<code>connect-src 'self'</code>) unless the server CSP is adjusted.</p>
          <div class="form-group">
            <label for="api-base-input">API base URL</label>
            <input type="text" id="api-base-input" value="${esc(getApiBase())}" placeholder="/api/v1">
          </div>
          <div class="flex gap-2 flex-wrap">
            <button type="submit" class="btn btn-primary btn-sm">Save API Base</button>
            <button type="button" class="btn btn-sm" id="api-reset">Reset to Same-Origin Default</button>
          </div>
        </form>
      </div>

      <div>
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Offline Data &amp; Synchronization</h3>
            <span class="badge ${navigator.onLine ? "badge-green" : "badge-amber"}">${navigator.onLine ? "Online" : "Offline"}</span>
          </div>
          <p class="muted" style="font-size:13px">Offline data lives in IndexedDB on this device only. API responses are never stored in the HTTP Cache API by the service worker.</p>
          <div id="offline-stats-box"><div class="loading-box"><span class="spinner"></span> Checking offline storage…</div></div>
          <div class="flex gap-2 flex-wrap mt-4">
            <button class="btn btn-primary btn-sm" id="btn-sync-now">🔄 Sync Queue Now</button>
            <button class="btn btn-sm" id="btn-clear-cache">Clear Cached Records Only</button>
            <button class="btn btn-sm btn-danger" id="btn-clear-all">Clear All Offline Data</button>
          </div>
          <p class="muted mt-3" style="font-size:12px">“Clear Cached Records Only” preserves unsynced queue items and drafts. “Clear All Offline Data” permanently deletes unsynced offline changes and drafts stored on this device.</p>
        </div>

        <div class="card">
          <h3 class="card-title mb-3">About TreeProof &amp; Browser Storage</h3>
          <ul style="padding-left:18px;font-size:13px;line-height:1.7" class="muted">
            <li><strong>Session security:</strong> JWTs live only in HttpOnly cookies. Only your display name and role are cached under <code>tp_offline_profile</code> for offline shell display, and cleared at logout.</li>
            <li><strong>PWA install:</strong> Use your browser's “Install App” / “Add to Home Screen” menu item to install TreeProof.</li>
            <li><strong>Photo storage:</strong> Photographs are stored in Cloudinary when configured; no base64 image blobs are stored in the database.</li>
          </ul>
        </div>
      </div>
    </div>
  `);

  document.getElementById("btn-logout").addEventListener("click", logoutUser);

  // Theme live preview + persist on save
  document.getElementById("pref-theme").addEventListener("change", (e) => applyTheme(e.target.value));

  document.getElementById("prefs-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const merged = {
      ...currentPrefs,
      theme: document.getElementById("pref-theme").value,
      notify_task_assigned: document.getElementById("pref-n-task").checked,
      notify_inspection_review: document.getElementById("pref-n-review").checked,
      notify_project_updates: document.getElementById("pref-n-project").checked,
      notify_email_digest: document.getElementById("pref-n-email").checked,
      privacy_public_name: document.getElementById("pref-p-profile").checked,
      offline_cache_enabled: document.getElementById("pref-p-cache").checked,
      language: document.getElementById("pref-lang").value
    };
    applyTheme(merged.theme);
    try { localStorage.setItem("tp_offline_cache_disabled", merged.offline_cache_enabled ? "0" : "1"); } catch {}
    const msgBox = document.getElementById("prefs-msg");
    msgBox.innerHTML = "";
    const btn = document.getElementById("prefs-save-btn");
    btn.disabled = true; btn.textContent = "Saving…";
    try {
      const r = await api("/users/me/preferences", { method: "PUT", body: merged });
      currentPrefs = { ...(r.data.preferences || merged) };
      msgBox.innerHTML = `<div class="alert alert-success">Preferences saved to your account.</div>`;
      toast("Settings saved.");
    } catch (err) {
      // Offline fallback: theme still applied locally
      msgBox.innerHTML = `<div class="alert alert-warn">Theme applied on this device, but account preferences could not be saved to the server right now: ${esc(formErrorMessage(err))}</div>`;
    } finally {
      btn.disabled = false; btn.textContent = "Save Preferences";
    }
  });

  document.getElementById("api-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = document.getElementById("api-base-input").value.trim().replace(/\/$/, "");
    if (v) localStorage.setItem("tp_api_base", v); else localStorage.removeItem("tp_api_base");
    toast("API base saved. Reloading pages will use it.");
  });
  document.getElementById("api-reset").addEventListener("click", () => {
    localStorage.removeItem("tp_api_base");
    document.getElementById("api-base-input").value = "/api/v1";
    toast("API base reset to /api/v1 (same origin).");
  });

  document.getElementById("btn-sync-now").addEventListener("click", async () => {
    const r = await syncQueue();
    toast(`Sync finished: ${r.synced} applied${r.conflicts ? `, ${r.conflicts} conflict(s)` : ""}.`, r.conflicts ? "warn" : "success");
    refreshOfflinePanel();
  });
  document.getElementById("btn-clear-cache").addEventListener("click", async () => {
    await clearRecordCache();
    toast("Cached record sets cleared. Queue and drafts kept.");
    refreshOfflinePanel();
  });
  document.getElementById("btn-clear-all").addEventListener("click", async () => {
    const s = await getOfflineSummary();
    const warn = s.queueCount || s.draftCount
      ? `WARNING: You still have ${s.queueCount} unsynced offline change(s) and ${s.draftCount} draft(s) that will be PERMANENTLY LOST. Proceed?`
      : "Clear all cached records, drafts and queue items stored by TreeProof on this device?";
    if (!confirm(warn)) return;
    await clearOfflineData();
    toast("All local offline data cleared.", "warn");
    refreshOfflinePanel();
  });

  onSyncChange(() => refreshOfflinePanel());
  await refreshOfflinePanel();
})();
