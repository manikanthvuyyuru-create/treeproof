import crypto from "crypto";

export function newId() {
  return crypto.randomUUID();
}

export function makeCsrfToken() {
  return crypto.randomBytes(24).toString("hex");
}

export function safeNumber(v, fallback = null) {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function parsePagination(query) {
  const page = Math.max(1, parseInt(query.page || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize || "20", 10) || 20));
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset, limit: pageSize };
}
