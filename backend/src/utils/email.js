import nodemailer from "nodemailer";

// Test hook: allows unit tests to capture outgoing mail without a real SMTP server.
let transportOverride = null;

export function setMailTransportOverride(fn) {
  transportOverride = fn;
}

export function emailDeliveryConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export function emailVerificationRequired() {
  if (process.env.EMAIL_VERIFICATION_REQUIRED === "false") return false;
  if (process.env.EMAIL_VERIFICATION_REQUIRED === "true") return true;
  return emailDeliveryConfigured();
}

export function loginOtpRequired() {
  if (process.env.LOGIN_OTP_REQUIRED === "false") return false;
  if (process.env.LOGIN_OTP_REQUIRED === "true") return true;
  return emailVerificationRequired();
}

export async function sendEmail({ to, subject, text, html }) {
  if (transportOverride) return transportOverride({ to, subject, text, html });
  if (!emailDeliveryConfigured()) {
    const err = new Error("Email delivery is not configured on this server. Ask the administrator to configure Gmail SMTP in Render → Environment.");
    err.status = 503;
    throw err;
  }
  const port = Number(process.env.SMTP_PORT || 465);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000
  });
  return transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    text,
    html
  });
}

export async function sendVerificationCodeEmail(to, code, purpose) {
  const action = purpose === "change_email"
    ? "change your TreeProof login email"
    : purpose === "login"
      ? "sign in to your TreeProof account"
      : "create your TreeProof account";
  return sendEmail({
    to,
    subject: "Your TreeProof verification code",
    text: `Your TreeProof verification code to ${action} is: ${code}\n\nThis code expires in 10 minutes. If you did not request it, you can ignore this message.`,
    html: `<p>Your TreeProof verification code to <strong>${action}</strong> is:</p>
           <p style="font-size:26px;font-weight:700;letter-spacing:4px;color:#176B3A">${code}</p>
           <p>This code expires in 10 minutes. If you did not request it, you can ignore this message.</p>`
  });
}
