import { fail } from "../utils/response.js";

export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function notFound(req, res) {
  return fail(res, "Route not found", 404);
}

export function errorHandler(err, req, res, next) { // eslint-disable-line
  if (err.name === "ZodError") {
    return fail(res, "Validation failed", 400, err.errors.map(e => ({ path: e.path.join("."), message: e.message })));
  }
  if (err.code === "23505") {
    return fail(res, "A record with this value already exists", 409);
  }
  if (err.code === "23503") {
    return fail(res, "Related record not found", 400);
  }
  if (["22P02", "22007", "22008"].includes(err.code)) {
    return fail(res, "Invalid input format (check UUID, date or numeric values)", 400);
  }
  if (err.code === "22001") return fail(res, "A value is too long for its field", 400);
  if (err.code === "22003") return fail(res, "A numeric value is out of range", 400);
  if (err.code === "23502") return fail(res, "A required field is missing", 400);
  if (err.code === "23514") return fail(res, "A value violates a data constraint", 400);
  const status = err.status || 500;
  if (status >= 500) console.error("[error]", err.stack || err.message);
  const message = status === 500 ? "Internal server error" : err.message;
  return fail(res, message, status);
}
