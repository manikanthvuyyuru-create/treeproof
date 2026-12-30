// Offline & PWA structured storage via IndexedDB.
// - Caches only records the signed-in user explicitly viewed (never auth responses, never HTTP Cache API for /api/).
// - Queues offline inspection submissions, task creation and task status updates for later sync.
// - Uses idempotency keys so retries never create duplicates.
// - 4xx responses during sync are surfaced as conflicts in a visible report instead of silently looping or vanishing.

const DB_NAME = "treeproof-offline";
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("cache")) db.createObjectStore("cache", { keyPath: "key" });
      if (!db.objectStoreNames.contains("queue")) db.createObjectStore("queue", { keyPath: "qid", autoIncrement: true });
      if (!db.objectStoreNames.contains("drafts")) db.createObjectStore("drafts", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function reqInStore(storeName, mode, makeReq) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const r = makeReq(t.objectStore(storeName));
    t.oncomplete = () => resolve(r.result);
    t.onerror = () => reject(t.error);
  });
}

export async function cacheRecords(key, data) {
  try {
    if (localStorage.getItem("tp_offline_cache_disabled") === "1") return;
    await reqInStore("cache", "readwrite", s => s.put({ key, data, savedAt: Date.now() }));
  } catch {}
}

export async function getCachedRecords(key) {
  try { return await reqInStore("cache", "readonly", s => s.get(key)) || null; } catch { return null; }
}

export async function saveDraft(key, data) {
  return reqInStore("drafts", "readwrite", s => s.put({ key, data, savedAt: Date.now() }));
}

export async function getDraft(key) {
  return reqInStore("drafts", "readonly", s => s.get(key)).then(r => r || null).catch(() => null);
}

export async function deleteDraft(key) {
  return reqInStore("drafts", "readwrite", s => s.delete(key)).catch(() => {});
}

export async function queueItem(item) {
  const entry = {
    ...item,
    idempotencyKey: item.idempotencyKey || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + "-" + Math.random().toString(36).slice(2)),
    createdAt: new Date().toISOString()
  };
  await reqInStore("queue", "readwrite", s => s.add(entry));
  notifySyncListeners();
  return entry;
}

export async function listQueue() {
  return reqInStore("queue", "readonly", s => s.getAll()).catch(() => []);
}

export async function removeQueueItem(qid) {
  return reqInStore("queue", "readwrite", s => s.delete(qid));
}

export async function getOfflineSummary() {
  const [queue, cacheEntries, draftCount] = await Promise.all([
    listQueue(),
    reqInStore("cache", "readonly", s => s.getAll()).then(a => a || []).catch(() => []),
    reqInStore("drafts", "readonly", s => s.getAll()).then(a => (a || []).length).catch(() => 0)
  ]);
  const draftList = await reqInStore("drafts", "readonly", s => s.getAll()).then(a => a || []).catch(() => []);
  return {
    queueCount: queue.length,
    queueItems: queue,
    cachedRecordSets: cacheEntries.length,
    cachedItems: cacheEntries,
    draftCount,
    drafts: draftList
  };
}

const listeners = new Set();
export function onSyncChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

let lastBannerMessage = "";
let lastSyncReport = { synced: 0, conflicts: 0, conflictDetails: [], finishedAt: null };

export function getLastSyncReport() { return lastSyncReport; }
export function clearLastSyncReport() {
  lastSyncReport = { synced: 0, conflicts: 0, conflictDetails: [], finishedAt: null };
  lastBannerMessage = "";
  notifySyncListeners();
}

function renderBanner() {
  const banner = document.getElementById("sync-banner");
  if (!banner) return;
  listQueue().then(q => {
    const msg = lastBannerMessage || (q.length
      ? `${q.length} offline change(s) pending synchronization. ${navigator.onLine ? "Click Sync to push them to the server." : "You are offline; reconnect and click Sync."}`
      : "");
    banner.style.display = msg ? "block" : "none";
    banner.textContent = msg;
  }).catch(() => {});
}

function notifySyncListeners(extra = {}) {
  if (extra.message !== undefined) lastBannerMessage = extra.message;
  renderBanner();
  listQueue().then(q => listeners.forEach(fn => fn(q, extra))).catch(() => {});
}

let syncing = false;
export async function syncQueue() {
  if (syncing || !navigator.onLine) {
    return { synced: 0, conflicts: 0, skipped: true, conflictDetails: [] };
  }
  syncing = true;
  let synced = 0, conflicts = 0;
  const conflictDetails = [];
  lastBannerMessage = "Synchronizing offline changes…";
  renderBanner();
  try {
    const { api } = await import("./api.js");
    const items = await listQueue();
    for (const item of items) {
      try {
        if (item.kind === "INSPECTION") {
          const payload = { ...item.payload, idempotency_key: item.idempotencyKey };
          await api("/inspections", { method: "POST", body: payload });
          await removeQueueItem(item.qid);
          synced++;
        } else if (item.kind === "TASK_CREATE") {
          const payload = { ...item.payload, idempotency_key: item.idempotencyKey };
          await api("/tasks", { method: "POST", body: payload });
          await removeQueueItem(item.qid);
          synced++;
        } else if (item.kind === "TASK_UPDATE") {
          await api(`/tasks/${item.payload.task_id}`, { method: "PUT", body: item.payload.patch });
          await removeQueueItem(item.qid);
          synced++;
        } else {
          await removeQueueItem(item.qid);
        }
      } catch (err) {
        if (err.status && err.status >= 400 && err.status < 500) {
          // Permanent rejection (validation / permission / missing record) — report as conflict and remove from queue
          conflicts++;
          conflictDetails.push({
            kind: item.kind,
            qid: item.qid,
            message: err.message || "Rejected by server",
            detail: (err.errors || []).map(e => `${e.path}: ${e.message}`).join("; "),
            summary: item.kind === "INSPECTION"
              ? `Inspection (${item.payload?.condition || "—"})`
              : item.kind === "TASK_CREATE"
                ? `New task (${item.payload?.task_type || "OTHER"})`
                : `Task update (${item.payload?.patch?.task_status || "edit"})`
          });
          await removeQueueItem(item.qid);
        } else {
          // Network / server outage — leave remaining items in queue and retry later
          break;
        }
      }
    }
  } finally {
    syncing = false;
    lastSyncReport = { synced, conflicts, conflictDetails, finishedAt: new Date().toISOString() };
    const summary = (synced || conflicts)
      ? `Sync finished: ${synced} applied${conflicts ? `, ${conflicts} conflict(s) rejected by server — see Sync Status in Settings or on the Inspections page for details` : ""}.`
      : "";
    lastBannerMessage = summary;
    notifySyncListeners();
  }
  return lastSyncReport;
}

export async function clearOfflineData() {
  for (const store of ["cache", "queue", "drafts"]) {
    await reqInStore(store, "readwrite", s => s.clear()).catch(() => {});
  }
  clearLastSyncReport();
  notifySyncListeners({ message: "" });
}

export async function clearRecordCache() {
  await reqInStore("cache", "readwrite", s => s.clear()).catch(() => {});
  notifySyncListeners();
}
