import { fail } from "../utils/response.js";
import { makeCsrfToken, csrfCookieName, cookieOptions } from "../utils/auth.js";

// Double-submit cookie CSRF protection for cookie-authenticated state-changing requests.
export function ensureCsrfCookie(req, res, next) {
  let token = req.cookies?.[csrfCookieName];
  if (!token) {
    token = makeCsrfToken();
    res.cookie(csrfCookieName, token, { ...cookieOptions(7 * 24 * 60 * 60 * 1000), httpOnly: false });
  }
  req.csrfToken = token;
  next();
}

export function requireCsrf(req, res, next) {
  const method = req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return next();
  const cookie = req.cookies?.[csrfCookieName];
  const header = req.get("x-csrf-token");
  if (!cookie || !header || cookie !== header) {
    return fail(res, "Invalid CSRF token", 403);
  }
  next();
}

export function csrfTokenHandler(req, res) {
  // ensureCsrfCookie already set it
  return res.json({ success: true, data: { csrfToken: req.csrfToken } });
}
