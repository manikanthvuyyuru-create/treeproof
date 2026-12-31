import crypto from "crypto";
import { query } from "../config/db.js";
import { emailVerificationRequired, sendVerificationCodeEmail } from "./email.js";

const CODE_TTL_SECONDS = 600;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 5;

function hashCode(email, code, purpose) {
  const secret = process.env.JWT_ACCESS_SECRET || process.env.JWT_REFRESH_SECRET || "treeproof-verification-dev";
  return crypto.createHmac("sha256", secret).update(`${email}|${purpose}|${code}`).digest("hex");
}

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export async function issueEmailCode(rawEmail, purpose) {
  if (!emailVerificationRequired()) {
    throw httpError("Email verification is not enabled on this server.", 400);
  }
  if (!["register", "change_email", "login"].includes(purpose)) {
    throw httpError("Invalid verification purpose.", 400);
  }
  const email = String(rawEmail || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw httpError("Enter a valid email address before requesting a code.", 400);
  }
  const recent = await query(
    `SELECT created_at FROM email_verifications
     WHERE LOWER(email)=$1 AND purpose=$2 AND used_at IS NULL
       AND created_at > NOW() - ($3 || ' seconds')::interval
     ORDER BY created_at DESC LIMIT 1`,
    [email, purpose, String(RESEND_COOLDOWN_SECONDS)]
  );
  if (recent.rowCount > 0) {
    throw httpError("A verification code was just sent. Please wait 60 seconds before requesting another.", 429);
  }
  const code = String(crypto.randomInt(100000, 1000000));
  await query("UPDATE email_verifications SET used_at=NOW() WHERE LOWER(email)=$1 AND purpose=$2 AND used_at IS NULL", [email, purpose]);
  await query(
    `INSERT INTO email_verifications (email, purpose, code_hash, expires_at)
     VALUES ($1, $2, $3, NOW() + ($4 || ' seconds')::interval)`,
    [email, purpose, hashCode(email, code, purpose), String(CODE_TTL_SECONDS)]
  );
  await sendVerificationCodeEmail(email, code, purpose);
  return { expires_in_seconds: CODE_TTL_SECONDS, resend_after_seconds: RESEND_COOLDOWN_SECONDS };
}

export async function consumeEmailCode(rawEmail, rawCode, purpose) {
  if (!emailVerificationRequired()) return;
  const email = String(rawEmail || "").trim().toLowerCase();
  const code = String(rawCode || "").trim();
  if (!/^\d{6}$/.test(code)) {
    throw httpError("Enter the 6-digit verification code sent to your email address.", 400);
  }
  const r = await query(
    `SELECT verification_id, code_hash, attempts, expires_at FROM email_verifications
     WHERE LOWER(email)=$1 AND purpose=$2 AND used_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [email, purpose]
  );
  if (r.rowCount === 0) {
    throw httpError("No verification code found for this email. Click 'Send verification code' first.", 400);
  }
  const row = r.rows[0];
  const given = Buffer.from(hashCode(email, code, purpose), "hex");
  const expected = Buffer.from(row.code_hash, "hex");
  const match = given.length === expected.length && crypto.timingSafeEqual(given, expected);
  const expired = new Date(row.expires_at).getTime() < Date.now();
  if (!match || expired || row.attempts >= MAX_ATTEMPTS) {
    await query("UPDATE email_verifications SET attempts=attempts+1 WHERE verification_id=$1", [row.verification_id]);
    throw httpError(
      expired ? "Verification code has expired. Request a new code." : "Incorrect verification code.",
      400
    );
  }
  await query("UPDATE email_verifications SET used_at=NOW() WHERE verification_id=$1", [row.verification_id]);
}
