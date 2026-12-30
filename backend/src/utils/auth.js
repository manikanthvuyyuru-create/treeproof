import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import crypto from "crypto";

export function makeCsrfToken() {
  return crypto.randomBytes(24).toString("hex");
}

const ACCESS_TTL = process.env.JWT_ACCESS_TTL || "15m";
const REFRESH_TTL_DAYS = Number(process.env.JWT_REFRESH_TTL_DAYS || 7);

export async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}
export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function signAccessToken(payload) {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error("JWT_ACCESS_SECRET not configured");
  return jwt.sign(payload, secret, { expiresIn: ACCESS_TTL });
}
export function signRefreshToken(payload) {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new Error("JWT_REFRESH_SECRET not configured");
  return jwt.sign(payload, secret, { expiresIn: `${REFRESH_TTL_DAYS}d` });
}
export function verifyAccessToken(token) {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error("JWT_ACCESS_SECRET not configured");
  return jwt.verify(token, secret);
}
export function verifyRefreshToken(token) {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (!secret) throw new Error("JWT_REFRESH_SECRET not configured");
  return jwt.verify(token, secret);
}

export function cookieOptions(maxAgeMs) {
  const secure = process.env.COOKIE_SECURE === "true";
  const sameSite = process.env.COOKIE_SAMESITE || "lax";
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
    maxAge: maxAgeMs,
  };
}
export const accessCookieName = "tp_access";
export const refreshCookieName = "tp_refresh";
export const csrfCookieName = "tp_csrf";
export const refreshMaxAgeMs = REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000;
export const accessMaxAgeMs = 15 * 60 * 1000;
