import { api } from "./api.js";
import { esc, toast, openModal, closeModal, formErrorMessage } from "./ui.js";

const mode = document.body.dataset.auth;
const alertBox = document.getElementById("auth-alert");

function showAlert(msg, type = "danger") {
  alertBox.className = `alert alert-${type}`;
  alertBox.innerHTML = msg;
  alertBox.style.display = "block";
}

function clearFieldErrors() {
  document.querySelectorAll("[data-err]").forEach(el => { el.textContent = ""; });
}

// If already signed in and visiting login, go straight to dashboard? Keep optional to allow switching accounts.

if (mode === "login") {
  const savedEmail = localStorage.getItem("tp_remember_email");
  if (savedEmail) {
    document.getElementById("email").value = savedEmail;
    document.getElementById("remember-me").checked = true;
  }

  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    alertBox.style.display = "none";
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    if (!email || !password) { showAlert("Email and password are required."); return; }
    const btn = document.getElementById("login-btn");
    btn.disabled = true; btn.textContent = "Signing in…";
    try {
      if (document.getElementById("remember-me").checked) localStorage.setItem("tp_remember_email", email);
      else localStorage.removeItem("tp_remember_email");
      await api("/auth/login", { method: "POST", body: { email, password } });
      showAlert("Login successful. Redirecting…", "success");
      const next = new URLSearchParams(window.location.search).get("next");
      setTimeout(() => { window.location.href = next || "dashboard.html"; }, 400);
    } catch (err) {
      showAlert(esc(formErrorMessage(err)));
      btn.disabled = false; btn.textContent = "Login";
    }
  });

  // Forgot password flow — honest about email provider configuration
  document.getElementById("forgot-link").addEventListener("click", (e) => {
    e.preventDefault();
    openModal("Reset your password", `
      <div id="fp-step1">
        <p class="muted">Enter your account email. A password reset token will be generated. Note: email delivery is only used when an email provider is configured on the server; in development the reset token is displayed directly so you can complete the reset.</p>
        <div class="form-group"><label for="fp-email">Account email</label><input type="email" id="fp-email" value="${esc(document.getElementById("email").value)}"></div>
        <div id="fp-err" class="form-error" style="display:none"></div>
        <button type="button" class="btn btn-primary" id="fp-request-btn">Generate Reset Token</button>
      </div>
      <div id="fp-step2" style="display:none;margin-top:14px;border-top:1px solid var(--border);padding-top:14px">
        <div id="fp-token-note"></div>
        <div class="form-group"><label for="fp-token">Reset token</label><input type="text" id="fp-token"></div>
        <div class="form-group"><label for="fp-pw">New password</label><input type="password" id="fp-pw" placeholder="Min 8 chars, upper, lower, number"></div>
        <button type="button" class="btn btn-primary" id="fp-reset-btn">Reset Password</button>
      </div>
    `);
    document.getElementById("fp-request-btn").addEventListener("click", async () => {
      const email = document.getElementById("fp-email").value.trim();
      const errEl = document.getElementById("fp-err");
      errEl.style.display = "none";
      try {
        const r = await api("/auth/forgot-password", { method: "POST", body: { email } });
        document.getElementById("fp-step2").style.display = "block";
        document.getElementById("fp-token-note").innerHTML = `
          <div class="alert alert-warn" style="font-size:12.5px">
            Email delivery is <strong>not configured</strong> on this server — no email was sent.<br>
            ${r.data.devToken ? "Development reset token (valid 30 min):" : "Contact your administrator for the reset token."}
          </div>`;
        if (r.data.devToken) document.getElementById("fp-token").value = r.data.devToken;
      } catch (err) {
        errEl.textContent = formErrorMessage(err); errEl.style.display = "block";
      }
    });
    document.getElementById("fp-reset-btn").addEventListener("click", async () => {
      const token = document.getElementById("fp-token").value.trim();
      const password = document.getElementById("fp-pw").value;
      try {
        await api("/auth/reset-password", { method: "POST", body: { token, password } });
        closeModal();
        showAlert("Password reset successful. Please log in with your new password.", "success");
      } catch (err) {
        toast(formErrorMessage(err), "error");
      }
    });
  });
}

if (mode === "register") {
  const pwInput = document.getElementById("password");
  const pwBar = document.getElementById("pw-bar");
  const pwHint = document.getElementById("pw-hint");
  const verifyGroup = document.getElementById("verify-group");
  const codeBtn = document.getElementById("send-code-btn");
  let verificationRequired = false;

  api("/auth/verification-config").then(r => {
    verificationRequired = Boolean(r?.data?.required);
    verifyGroup.style.display = verificationRequired ? "block" : "none";
    if (verificationRequired && !r?.data?.deliveryConfigured) {
      document.getElementById("verify-hint").textContent = "Email delivery is not configured on this server. Ask the administrator to set up Gmail SMTP.";
    }
  }).catch(() => {});

  codeBtn.addEventListener("click", async () => {
    clearFieldErrors();
    const email = document.getElementById("email").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      document.querySelector('[data-err="email"]').textContent = "Enter a valid email address first.";
      return;
    }
    codeBtn.disabled = true; codeBtn.textContent = "Sending…";
    try {
      const r = await api("/auth/send-verification-code", { method: "POST", body: { email, purpose: "register" } });
      showAlert(esc(r.message || "Verification code sent to your email."), "success");
      let left = r?.data?.resend_after_seconds || 60;
      document.getElementById("verify-hint").textContent = `Code sent to ${email}. Check your inbox (including Spam). Expires in 10 minutes.`;
      const timer = setInterval(() => {
        left--;
        if (left <= 0) { clearInterval(timer); codeBtn.disabled = false; codeBtn.textContent = "Send code"; }
        else codeBtn.textContent = `Resend in ${left}s`;
      }, 1000);
    } catch (err) {
      showAlert(esc(formErrorMessage(err)), "danger");
      codeBtn.disabled = false; codeBtn.textContent = "Send code";
    }
  });

  function scorePassword(pw) {
    if (!pw) return { score: 0, label: "enter a password", color: "#E5E7EB", valid: false };
    let s = 0;
    if (pw.length >= 8) s++;
    if (pw.length >= 12) s++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
    if (/[0-9]/.test(pw)) s++;
    if (/[^A-Za-z0-9]/.test(pw)) s++;
    const hasAll = pw.length >= 8 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[0-9]/.test(pw);
    const labels = ["Very weak", "Weak", "Fair", "Good", "Strong", "Very strong"];
    const colors = ["#DC4545", "#DC4545", "#E9A23B", "#E9A23B", "#2E8B57", "#176B3A"];
    return { score: s, label: hasAll ? labels[s] + " (meets minimum)" : labels[s] + " (need 8+ chars, upper, lower, number)", color: colors[s], valid: hasAll };
  }

  pwInput.addEventListener("input", () => {
    const s = scorePassword(pwInput.value);
    pwBar.style.width = Math.max(8, s.score * 20) + "%";
    pwBar.style.background = s.color;
    pwHint.textContent = "Password strength: " + s.label;
  });

  document.getElementById("register-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearFieldErrors();
    alertBox.style.display = "none";

    const full_name = document.getElementById("full_name").value.trim();
    const email = document.getElementById("email").value.trim();
    const phone = document.getElementById("phone").value.trim();
    const password = pwInput.value;
    const confirm_password = document.getElementById("confirm_password").value;
    const account_type = document.getElementById("account_type").value;
    const terms = document.getElementById("terms").checked;
    const verification_code = document.getElementById("verification_code").value.trim();

    let valid = true;
    const setErr = (f, m) => { document.querySelector(`[data-err="${f}"]`).textContent = m; valid = false; };
    if (full_name.length < 2) setErr("full_name", "Full name must be at least 2 characters.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) setErr("email", "Enter a valid email address.");
    const s = scorePassword(password);
    if (!s.valid) setErr("password", "Use at least 8 characters with uppercase, lowercase and numbers.");
    if (password !== confirm_password) setErr("confirm_password", "Passwords do not match.");
    if (!terms) setErr("terms", "You must accept the terms to register.");
    if (verificationRequired && !/^\d{6}$/.test(verification_code)) setErr("verification_code", "Enter the 6-digit code sent to your email.");

    if (!valid) { showAlert("Please fix the highlighted fields before continuing.", "danger"); return; }

    const btn = document.getElementById("register-btn");
    btn.disabled = true; btn.textContent = "Creating account…";
    try {
      await api("/auth/register", {
        method: "POST",
        body: { full_name, email, phone: phone || null, password, confirm_password, account_type, terms, verification_code }
      });
      showAlert("Account created successfully! Redirecting to your dashboard…", "success");
      setTimeout(() => { window.location.href = "dashboard.html"; }, 600);
    } catch (err) {
      if (err.status === 409) setErr("email", err.message);
      if (Array.isArray(err.errors)) {
        for (const item of err.errors) {
          const el = document.querySelector(`[data-err="${item.path}"]`);
          if (el) el.textContent = item.message;
        }
      }
      showAlert(esc(formErrorMessage(err)), "danger");
      btn.disabled = false; btn.textContent = "Create Account";
    }
  });
}
