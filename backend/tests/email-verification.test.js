import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { query } from "../src/config/db.js";
import { setMailTransportOverride } from "../src/utils/email.js";

function makeClient() {
  const agent = request.agent(app);
  let csrf = "";
  async function refreshCsrf() {
    const res = await agent.get("/api/v1/auth/csrf");
    csrf = res.body?.data?.csrfToken || "";
    return csrf;
  }
  return {
    async get(url) {
      return agent.get(url);
    },
    async post(url, body) {
      if (!csrf) await refreshCsrf();
      const r = await agent.post(url).set("x-csrf-token", csrf).send(body || {});
      if (r.body?.data?.csrfToken) csrf = r.body.data.csrfToken;
      return r;
    },
    async put(url, body) {
      if (!csrf) await refreshCsrf();
      const r = await agent.put(url).set("x-csrf-token", csrf).send(body || {});
      if (r.body?.data?.csrfToken) csrf = r.body.data.csrfToken;
      return r;
    }
  };
}

const sent = [];

beforeAll(() => {
  process.env.EMAIL_VERIFICATION_REQUIRED = "true";
  setMailTransportOverride(async (mail) => { sent.push(mail); return { accepted: [mail.to] }; });
});

afterAll(() => {
  setMailTransportOverride(null);
  delete process.env.EMAIL_VERIFICATION_REQUIRED;
  delete process.env.LOGIN_OTP_REQUIRED;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;
});

function codeFrom(to, purposeIndex = 0) {
  const mails = sent.filter(m => m.to === to);
  const last = mails[mails.length - 1 - purposeIndex];
  const match = String(last?.text || "").match(/\b(\d{6})\b/);
  return match ? match[1] : "";
}

describe("Email verification codes", () => {
  it("advertises that verification is required", async () => {
    const r = await request(app).get("/api/v1/auth/verification-config");
    expect(r.status).toBe(200);
    expect(r.body.data.required).toBe(true);
  });

  it("sends a 6-digit code, enforces resend cooldown, and requires it for registration", async () => {
    const email = "verify-register@test.local";
    const bad = await makeClient().post("/api/v1/auth/send-verification-code", { email: "not-an-email", purpose: "register" });
    expect(bad.status).toBe(400);

    const send = await makeClient().post("/api/v1/auth/send-verification-code", { email, purpose: "register" });
    expect(send.status).toBe(200);
    const code = codeFrom(email);
    expect(code).toMatch(/^\d{6}$/);
    expect(sent[sent.length - 1].subject).toMatch(/verification code/i);

    const cooldown = await makeClient().post("/api/v1/auth/send-verification-code", { email, purpose: "register" });
    expect(cooldown.status).toBe(429);

    const payload = {
      full_name: "Verified User", email, password: "Password123!", confirm_password: "Password123!",
      account_type: "INDIVIDUAL"
    };
    const missing = await makeClient().post("/api/v1/auth/register", payload);
    expect(missing.status).toBe(400);
    expect((await query("SELECT 1 FROM users WHERE LOWER(email)=$1", [email])).rowCount).toBe(0);

    const wrong = await makeClient().post("/api/v1/auth/register", { ...payload, verification_code: "000000" === code ? "111111" : "000000" });
    expect(wrong.status).toBe(400);

    const created = await makeClient().post("/api/v1/auth/register", { ...payload, verification_code: code });
    expect(created.status).toBe(201);
    expect(created.body.data.user.email).toBe(email);
  });

  it("requires a code sent to the NEW email before changing login email", async () => {
    const email = "verify-change@test.local";
    const newEmail = "verify-changed@test.local";
    const c = makeClient();
    const send = await c.post("/api/v1/auth/send-verification-code", { email, purpose: "register" });
    expect(send.status).toBe(200);
    const regCode = codeFrom(email);
    const reg = await c.post("/api/v1/auth/register", {
      full_name: "Change Verifier", email, password: "Password123!", confirm_password: "Password123!",
      verification_code: regCode
    });
    expect(reg.status).toBe(201);

    const sendNew = await c.post("/api/v1/auth/send-verification-code", { email: newEmail, purpose: "change_email" });
    expect(sendNew.status).toBe(200);
    const changeCode = codeFrom(newEmail);
    expect(changeCode).toMatch(/^\d{6}$/);

    const body = { new_email: newEmail, confirm_email: newEmail, current_password: "Password123!" };
    expect((await c.put("/api/v1/users/me/email", body)).status).toBe(400);
    expect((await c.put("/api/v1/users/me/email", { ...body, verification_code: changeCode === "000000" ? "111111" : "000000" })).status).toBe(400);
    const ok = await c.put("/api/v1/users/me/email", { ...body, verification_code: changeCode });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.email).toBe(newEmail);
  });

  it("emails password reset tokens when SMTP is configured instead of exposing them", async () => {
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_USER = "sender@example.com";
    process.env.SMTP_PASS = "app-password";
    const c = makeClient();
    await c.post("/api/v1/auth/send-verification-code", { email: "reset-mail@test.local", purpose: "register" });
    const code = codeFrom("reset-mail@test.local");
    expect((await c.post("/api/v1/auth/register", {
      full_name: "Reset Mail", email: "reset-mail@test.local", password: "Password123!",
      confirm_password: "Password123!", verification_code: code
    })).status).toBe(201);

    const before = sent.length;
    const r = await c.post("/api/v1/auth/forgot-password", { email: "reset-mail@test.local" });
    expect(r.status).toBe(200);
    expect(r.body.data.configured).toBe(true);
    expect(r.body.data.devToken).toBeUndefined();
    expect(sent.length).toBe(before + 1);
    expect(sent[sent.length - 1].to).toBe("reset-mail@test.local");
  });

  it("requires a login OTP sent to the user's email before issuing session cookies", async () => {
    delete process.env.SMTP_HOST; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
    const email = "login-otp@test.local";
    const c = makeClient();

    // Public send-code endpoint must not be usable to spam login codes.
    const publicLoginCode = await c.post("/api/v1/auth/send-verification-code", { email, purpose: "login" });
    expect(publicLoginCode.status).toBe(400);

    const regSend = await c.post("/api/v1/auth/send-verification-code", { email, purpose: "register" });
    expect(regSend.status).toBe(200);
    const reg = await c.post("/api/v1/auth/register", {
      full_name: "Login OTP User", email, password: "Password123!", confirm_password: "Password123!",
      verification_code: codeFrom(email)
    });
    expect(reg.status).toBe(201);

    const fresh = makeClient();
    const login = await fresh.post("/api/v1/auth/login", { email, password: "Password123!" });
    expect(login.status).toBe(200);
    expect(login.body.data.requires_otp).toBe(true);
    expect(login.body.data.challenge).toBeTruthy();
    expect(login.body.data.csrfToken).toBeUndefined();
    expect(String(login.headers["set-cookie"] || "")).not.toContain("tp_access=");
    expect(sent[sent.length - 1].to).toBe(email);
    expect(sent[sent.length - 1].text).toMatch(/sign in to your TreeProof account/);
    expect((await fresh.get("/api/v1/auth/me")).status).toBe(401);

    // Resend requires a valid challenge and honours cooldown.
    const earlyResend = await fresh.post("/api/v1/auth/resend-login-code", { challenge: login.body.data.challenge });
    expect(earlyResend.status).toBe(429);
    expect((await fresh.post("/api/v1/auth/resend-login-code", { challenge: "invalid.challenge.token" })).status).toBe(400);

    const challenge = login.body.data.challenge;
    const code = codeFrom(email);
    expect((await fresh.post("/api/v1/auth/verify-login", { challenge: "bad.challenge", code })).status).toBe(400);
    const wrongCode = code === "000000" ? "111111" : "000000";
    expect((await fresh.post("/api/v1/auth/verify-login", { challenge, code: wrongCode })).status).toBe(400);

    const verified = await fresh.post("/api/v1/auth/verify-login", { challenge, code });
    expect(verified.status).toBe(200);
    expect(verified.body.data.user.email).toBe(email);
    expect(String(verified.headers["set-cookie"] || "")).toContain("tp_access=");
    expect((await fresh.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("allows disabling login OTP independently via LOGIN_OTP_REQUIRED=false", async () => {
    process.env.LOGIN_OTP_REQUIRED = "false";
    const fresh = makeClient();
    const login = await fresh.post("/api/v1/auth/login", { email: "login-otp@test.local", password: "Password123!" });
    expect(login.status).toBe(200);
    expect(login.body.data.requires_otp).toBeUndefined();
    expect(login.body.data.user.email).toBe("login-otp@test.local");
    expect((await fresh.get("/api/v1/auth/me")).status).toBe(200);
    delete process.env.LOGIN_OTP_REQUIRED;
  });
});
