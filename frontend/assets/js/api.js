// TreeProof API client (ES module)
// Uses HttpOnly cookies for auth (never stores JWT in localStorage) and double-submit CSRF token.

export function getApiBase() {
  return (localStorage.getItem("tp_api_base") || window.TREEPROOF_API_BASE || "/api/v1").replace(/\/$/, "");
}

export class ApiError extends Error {
  constructor(message, status, errors, data) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.errors = errors || [];
    this.data = data;
  }
}

function getCookie(name) {
  const match = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : null;
}

let csrfToken = null;
let refreshing = null;

export async function ensureCsrf() {
  const cookieToken = getCookie("tp_csrf");
  if (cookieToken) { csrfToken = cookieToken; return csrfToken; }
  if (csrfToken) return csrfToken;
  const res = await fetch(`${getApiBase()}/auth/csrf`, { credentials: "include" });
  const body = await res.json().catch(() => ({}));
  csrfToken = body?.data?.csrfToken || getCookie("tp_csrf");
  return csrfToken;
}

async function rawFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const method = (options.method || "GET").toUpperCase();
  if (!(options.body instanceof FormData) && options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const t = await ensureCsrf();
    if (t) headers.set("x-csrf-token", t);
  }
  return fetch(`${getApiBase()}${path}`, {
    ...options,
    method,
    headers,
    credentials: "include"
  });
}

async function tryRefresh() {
  if (!refreshing) {
    refreshing = rawFetch("/auth/refresh", { method: "POST" })
      .then(async (r) => {
        if (!r.ok) return false;
        const b = await r.json().catch(() => ({}));
        if (b?.data?.csrfToken) csrfToken = b.data.csrfToken;
        return true;
      })
      .catch(() => false)
      .finally(() => { setTimeout(() => { refreshing = null; }, 100); });
  }
  return refreshing;
}

export async function api(path, options = {}) {
  const opts = { ...options };
  if (opts.body !== undefined && !(opts.body instanceof FormData) && typeof opts.body !== "string") {
    opts.body = JSON.stringify(opts.body);
  }
  const noRefreshPaths = ["/auth/login", "/auth/verify-login", "/auth/resend-login-code", "/auth/register", "/auth/refresh", "/auth/forgot-password", "/auth/reset-password", "/auth/send-verification-code"];
  let res = await rawFetch(path, opts);
  if (res.status === 401 && !noRefreshPaths.some(p => path.startsWith(p)) && opts._retried !== true) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      res = await rawFetch(path, { ...opts, _retried: true });
    }
  }
  const text = await res.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { message: text || "Unexpected response" }; }
  if (body?.data?.csrfToken) csrfToken = body.data.csrfToken;
  if (!res.ok || body.success === false) {
    throw new ApiError(body.message || `Request failed (${res.status})`, res.status, body.errors || [], body.data);
  }
  return body;
}

export function downloadUrl(path) {
  const base = getApiBase();
  return `${base}${path}`;
}
