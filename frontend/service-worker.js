// TreeProof Service Worker
// Caches static app-shell HTML/JS/CSS assets so previously installed pages open offline.
// NEVER caches /api/ responses (private records or auth tokens) in the Cache Storage API.

const CACHE_NAME = "treeproof-static-v4";
const PRECACHE = [
  "./offline.html",
  "./index.html",
  "./login.html",
  "./register.html",
  "./dashboard.html",
  "./projects.html",
  "./create-project.html",
  "./trees.html",
  "./add-tree.html",
  "./tree-details.html",
  "./inspections.html",
  "./tasks.html",
  "./map.html",
  "./analytics.html",
  "./reports.html",
  "./profile.html",
  "./settings.html",
  "./manifest.json",
  "./assets/css/styles.css",
  "./assets/js/api.js",
  "./assets/js/ui.js",
  "./assets/js/offline.js",
  "./assets/js/forms.js",
  "./assets/js/public.js",
  "./assets/js/auth.js",
  "./assets/js/dashboard.js",
  "./assets/js/projects.js",
  "./assets/js/create-project.js",
  "./assets/js/trees.js",
  "./assets/js/add-tree.js",
  "./assets/js/tree-details.js",
  "./assets/js/inspections.js",
  "./assets/js/tasks.js",
  "./assets/js/map-page.js",
  "./assets/js/analytics.js",
  "./assets/js/reports.js",
  "./assets/js/profile.js",
  "./assets/js/settings.js",
  "./assets/icons/icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // Cache individually so a single missing file never aborts SW installation
      .then(cache => Promise.allSettled(PRECACHE.map(u => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Never intercept API calls — let network handle them (offline handled by IndexedDB)
  if (url.pathname.startsWith("/api/")) return;
  if (req.method !== "GET") return;
  if (url.origin !== self.location.origin) return;

  // App navigations & static shell files: network-first, fall back to cached copy offline
  if (req.mode === "navigate" || url.pathname.startsWith("/assets/") || /\.(html|css|js|svg|png|json)$/.test(url.pathname)) {
    event.respondWith(
      fetch(req).then(res => {
        if (res && res.ok && res.type === "basic") {
          const clone = res.clone();
          // Store navigations under their path-only URL (avoids unbounded ?id=... cache entries)
          const key = req.mode === "navigate" ? url.origin + url.pathname : req;
          caches.open(CACHE_NAME).then(c => c.put(key, clone)).catch(() => {});
        }
        return res;
      }).catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === "navigate") {
          return (await caches.match("./offline.html")) || new Response("Offline", { status: 503 });
        }
        return new Response("", { status: 503 });
      })
    );
  }
});
