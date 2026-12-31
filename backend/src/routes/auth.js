import { Router } from "express";
import { asyncHandler } from "../middleware/errors.js";
import { validate, registerSchema, loginSchema, verifyLoginSchema, loginChallengeSchema } from "../validators/schemas.js";
import { query } from "../config/db.js";
import { hashPassword, verifyPassword, signAccessToken, signRefreshToken, verifyRefreshToken, cookieOptions, accessCookieName, refreshCookieName, csrfCookieName, makeCsrfToken, refreshMaxAgeMs, accessMaxAgeMs } from "../utils/auth.js";
import { ok, fail } from "../utils/response.js";
import { requireAuth } from "../middleware/auth.js";
import { emailVerificationRequired, loginOtpRequired, emailDeliveryConfigured, sendEmail } from "../utils/email.js";
import { issueEmailCode, consumeEmailCode } from "../utils/email-verification.js";
import crypto from "crypto";
import jwt from "jsonwebtoken";

const router = Router();

function setAuthCookies(res, accessToken, refreshToken) {
  res.cookie(accessCookieName, accessToken, cookieOptions(accessMaxAgeMs));
  res.cookie(refreshCookieName, refreshToken, cookieOptions(refreshMaxAgeMs));
  // rotate csrf too
  const csrf = makeCsrfToken();
  res.cookie(csrfCookieName, csrf, { ...cookieOptions(refreshMaxAgeMs), httpOnly: false });
  return csrf;
}

function publicUser(u) {
  return { user_id: u.user_id, full_name: u.full_name, email: u.email, phone: u.phone, role: u.role, profile_image: u.profile_image, created_at: u.created_at, preferences: u.preferences || {}, is_active: u.is_active !== false };
}

function maskedEmail(email) {
  const [local, domain] = String(email || "").split("@");
  if (!domain || local.length < 2) return email;
  return `${local[0]}${"•".repeat(Math.min(local.length - 1, 4))}${local[local.length - 1]}@${domain}`;
}

function signLoginChallenge(userId) {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new Error("JWT_REFRESH_SECRET not configured");
  return jwt.sign({ sub: userId, purpose: "login_otp" }, secret, { expiresIn: "10m" });
}

function verifyLoginChallenge(token) {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new Error("JWT_REFRESH_SECRET not configured");
  const payload = jwt.verify(token, secret);
  if (!payload || payload.purpose !== "login_otp" || !payload.sub) {
    const err = new Error("Invalid login challenge.");
    err.status = 400;
    throw err;
  }
  return payload;
}

async function issueLoginSession(res, user) {
  const access = signAccessToken({ sub: user.user_id, role: user.role });
  const refresh = signRefreshToken({ sub: user.user_id, role: user.role, jti: crypto.randomUUID() });
  const refreshHash = crypto.createHash("sha256").update(refresh).digest("hex");
  await query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, NOW() + ($3 || ' days')::interval)",
    [user.user_id, refreshHash, String(Number(process.env.JWT_REFRESH_TTL_DAYS || 7))]);
  const csrf = setAuthCookies(res, access, refresh);
  await query(`INSERT INTO activity_logs (user_id, entity_type, entity_id, action, description) VALUES ($1,'USER',$2,'LOGIN','User logged in')`, [user.user_id, user.user_id]);
  return { user: publicUser(user), csrfToken: csrf };
}

async function startLoginOtp(res, user) {
  const challenge = signLoginChallenge(user.user_id);
  try {
    const data = await issueEmailCode(user.email, "login");
    return ok(res, {
      requires_otp: true, challenge, masked_email: maskedEmail(user.email),
      resend_after_seconds: data.resend_after_seconds
    }, `Verification code sent to ${user.email}`);
  } catch (err) {
    // A code was just issued (resend cooldown): password was already verified, so
    // let the user continue with the code already in their inbox or resend shortly.
    if (err.status === 429) {
      return ok(res, { requires_otp: true, challenge, masked_email: maskedEmail(user.email), resend_after_seconds: 60 },
        err.message);
    }
    throw err;
  }
}

router.get("/verification-config", (req, res) => {
  return ok(res, { required: emailVerificationRequired(), loginOtpRequired: loginOtpRequired(), deliveryConfigured: emailDeliveryConfigured() });
});

router.post("/send-verification-code", asyncHandler(async (req, res) => {
  const { email, purpose } = req.body || {};
  if (!["register", "change_email"].includes(purpose)) {
    return fail(res, "Invalid verification purpose for this endpoint.", 400);
  }
  const data = await issueEmailCode(email, purpose);
  return ok(res, data, `Verification code sent to ${String(email).trim().toLowerCase()}`);
}));

router.post("/register", validate(registerSchema), asyncHandler(async (req, res) => {
  const { full_name, email, phone, password, account_type, verification_code } = req.body;
  // Never allow self-register as ADMIN
  const role = ["INDIVIDUAL","ORGANIZER","CARETAKER","INSPECTOR"].includes(account_type) ? account_type : "INDIVIDUAL";
  const existing = await query("SELECT 1 FROM users WHERE LOWER(email)=LOWER($1)", [email]);
  if (existing.rowCount > 0) return fail(res, "Email is already registered", 409);
  await consumeEmailCode(email, verification_code, "register");
  const password_hash = await hashPassword(password);
  const r = await query(
    `INSERT INTO users (full_name,email,phone,password_hash,role) VALUES ($1,$2,$3,$4,$5)
     RETURNING user_id, full_name, email, phone, role, profile_image, created_at`,
    [full_name, email.toLowerCase(), phone || null, password_hash, role]
  );
  const user = r.rows[0];
  const access = signAccessToken({ sub: user.user_id, role: user.role });
  const refresh = signRefreshToken({ sub: user.user_id, role: user.role, jti: crypto.randomUUID() });
  const refreshHash = crypto.createHash("sha256").update(refresh).digest("hex");
  await query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, NOW() + ($3 || ' days')::interval)",
    [user.user_id, refreshHash, String(Number(process.env.JWT_REFRESH_TTL_DAYS || 7))]);
  const csrf = setAuthCookies(res, access, refresh);
  await query(`INSERT INTO activity_logs (user_id, entity_type, entity_id, action, description) VALUES ($1,'USER',$2,'REGISTER','User registered')`, [user.user_id, user.user_id]);
  return ok(res, { user: publicUser(user), csrfToken: csrf }, "Registration successful", 201);
}));

router.post("/login", validate(loginSchema), asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const r = await query("SELECT * FROM users WHERE LOWER(email)=LOWER($1)", [email]);
  if (r.rowCount === 0) return fail(res, "Invalid email or password", 401);
  const user = r.rows[0];
  if (!user.is_active) return fail(res, "Account is disabled", 403);
  const match = await verifyPassword(password, user.password_hash);
  if (!match) return fail(res, "Invalid email or password", 401);
  if (loginOtpRequired()) {
    return startLoginOtp(res, user);
  }
  const session = await issueLoginSession(res, user);
  return ok(res, session, "Login successful");
}));

router.post("/verify-login", validate(verifyLoginSchema), asyncHandler(async (req, res) => {
  let payload;
  try { payload = verifyLoginChallenge(req.body.challenge); }
  catch { return fail(res, "Login session expired or invalid. Please sign in again.", 400); }
  const r = await query("SELECT * FROM users WHERE user_id=$1", [payload.sub]);
  if (r.rowCount === 0 || !r.rows[0].is_active) return fail(res, "Account invalid", 401);
  await consumeEmailCode(r.rows[0].email, req.body.code, "login");
  const session = await issueLoginSession(res, r.rows[0]);
  return ok(res, session, "Login successful");
}));

router.post("/resend-login-code", validate(loginChallengeSchema), asyncHandler(async (req, res) => {
  let payload;
  try { payload = verifyLoginChallenge(req.body.challenge); }
  catch { return fail(res, "Login session expired. Please sign in again.", 400); }
  const r = await query("SELECT user_id, email, is_active FROM users WHERE user_id=$1", [payload.sub]);
  if (r.rowCount === 0 || !r.rows[0].is_active) return fail(res, "Account invalid", 401);
  const data = await issueEmailCode(r.rows[0].email, "login");
  return ok(res, data, `Verification code sent to ${r.rows[0].email}`);
}));

router.post("/logout", asyncHandler(async (req, res) => {
  const token = req.cookies?.[refreshCookieName];
  if (token) {
    const hash = crypto.createHash("sha256").update(token).digest("hex");
    await query("UPDATE refresh_tokens SET revoked_at=NOW() WHERE token_hash=$1 AND revoked_at IS NULL", [hash]);
  }
  const opts = cookieOptions(0);
  res.clearCookie(accessCookieName, { ...opts, maxAge: 0 });
  res.clearCookie(refreshCookieName, { ...opts, maxAge: 0 });
  // keep csrf cookie (harmless) or clear; clear it
  res.clearCookie(csrfCookieName, { ...opts, httpOnly: false, maxAge: 0 });
  return ok(res, null, "Logged out");
}));

router.post("/refresh", asyncHandler(async (req, res) => {
  const token = req.cookies?.[refreshCookieName];
  if (!token) return fail(res, "No refresh token", 401);
  let payload;
  try { payload = verifyRefreshToken(token); } catch { return fail(res, "Invalid refresh token", 401); }
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const r = await query("SELECT * FROM refresh_tokens WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > NOW()", [hash]);
  if (r.rowCount === 0) return fail(res, "Refresh token revoked or expired", 401);
  // rotate
  await query("UPDATE refresh_tokens SET revoked_at=NOW() WHERE token_hash=$1", [hash]);
  const u = await query("SELECT user_id, role, is_active FROM users WHERE user_id=$1", [payload.sub]);
  if (u.rowCount === 0 || !u.rows[0].is_active) return fail(res, "Account invalid", 401);
  const access = signAccessToken({ sub: u.rows[0].user_id, role: u.rows[0].role });
  const refresh = signRefreshToken({ sub: u.rows[0].user_id, role: u.rows[0].role, jti: crypto.randomUUID() });
  const newHash = crypto.createHash("sha256").update(refresh).digest("hex");
  await query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1,$2, NOW() + ($3 || ' days')::interval)",
    [u.rows[0].user_id, newHash, String(Number(process.env.JWT_REFRESH_TTL_DAYS || 7))]);
  const csrf = setAuthCookies(res, access, refresh);
  return ok(res, { csrfToken: csrf }, "Token refreshed");
}));

router.get("/me", requireAuth, asyncHandler(async (req, res) => {
  return ok(res, { user: publicUser(req.user) });
}));

// Password reset flow (token stored as hash; email delivery not configured -> return dev token in non-prod)
router.post("/forgot-password", asyncHandler(async (req, res) => {
  const email = (req.body?.email || "").toLowerCase().trim();
  if (!email) return fail(res, "Email is required", 400);
  const r = await query("SELECT user_id FROM users WHERE LOWER(email)=LOWER($1)", [email]);
  // Always respond ok to avoid account enumeration
  if (r.rowCount === 0) return ok(res, { configured: false }, "If the account exists, a reset token was generated.");
  const token = crypto.randomBytes(24).toString("hex");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  await query(`INSERT INTO activity_logs (user_id, entity_type, entity_id, action, description)
               VALUES ($1,'USER',$1,'PASSWORD_RESET_REQUEST',$2)`, [r.rows[0].user_id, `token_hash:${hash}`]);
  if (emailDeliveryConfigured()) {
    await sendEmail({
      to: email,
      subject: "TreeProof password reset token",
      text: `Use this token to reset your TreeProof password (valid for 30 minutes): ${token}\n\nIf you did not request this, ignore this email.`,
      html: `<p>Use this token to reset your TreeProof password (valid for 30 minutes):</p>
             <p style="font-size:18px;font-weight:700;font-family:monospace">${token}</p>
             <p>If you did not request this, ignore this email.</p>`
    });
    return ok(res, { configured: true }, "A password reset token has been sent to your email address.");
  }
  // No email provider configured - surface token only in development for testing.
  const devToken = process.env.NODE_ENV !== "production" ? token : undefined;
  const message = devToken
    ? "Password reset token generated. Email delivery is not configured; use the dev token in development."
    : "Email delivery is not configured on this server, so a reset token cannot be delivered to your inbox. Please contact an administrator to reset your password.";
  return ok(res, { configured: false, devToken }, message);
}));

router.post("/reset-password", asyncHandler(async (req, res) => {
  const { token, password } = req.body || {};
  const pw = String(password || "");
  if (!token || pw.length < 8 || pw.length > 128 || !/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[0-9]/.test(pw)) {
    return fail(res, "Token and a strong new password (min 8 chars with uppercase, lowercase and number) are required", 400);
  }
  const hash = crypto.createHash("sha256").update(String(token)).digest("hex");
  // find recent reset request (last 30 min)
  const r = await query(`SELECT activity_id, user_id FROM activity_logs WHERE action='PASSWORD_RESET_REQUEST' AND description=$1 AND created_at > NOW() - INTERVAL '30 minutes' ORDER BY created_at DESC LIMIT 1`,
    [`token_hash:${hash}`]);
  if (r.rowCount === 0) return fail(res, "Invalid, used or expired reset token", 400);
  const pwHash = await hashPassword(String(password));
  await query("UPDATE activity_logs SET description=$1 WHERE activity_id=$2", [`token_hash:${hash}:used`, r.rows[0].activity_id]);
  await query("UPDATE users SET password_hash=$1, updated_at=NOW() WHERE user_id=$2", [pwHash, r.rows[0].user_id]);
  await query("UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL", [r.rows[0].user_id]);
  await query(`INSERT INTO activity_logs (user_id, entity_type, entity_id, action, description) VALUES ($1,'USER',$1,'PASSWORD_RESET','Password reset completed')`, [r.rows[0].user_id]);
  return ok(res, null, "Password has been reset. Please log in.");
}));

export default router;
