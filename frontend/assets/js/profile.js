import { api } from "./api.js";
import { ready, setPageContent, esc, fmtDate, fmtLabel, badge, toast, formErrorMessage } from "./ui.js";

function initials(name) {
  return (name || "U").trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase() || "").join("") || "U";
}

(async () => {
  if (!await ready) return;

  setPageContent(`
    <div id="profile-root"><div class="loading-box"><span class="spinner"></span> Loading profile…</div></div>
  `);
  await loadProfile();
})();

async function loadProfile() {
  const root = document.getElementById("profile-root");
  let user;
  try {
    const r = await api("/users/me");
    user = r.data.user;
  } catch (err) {
    root.innerHTML = `<div class="alert alert-danger">Unable to load profile: ${esc(formErrorMessage(err))}</div>`;
    return;
  }

  const isAdmin = user.role === "ADMIN";
  root.innerHTML = `
    <div class="grid grid-2" style="align-items:start">
      <div>
        <div class="card">
          <div class="flex items-center gap-3 mb-4">
            <div class="avatar-lg" id="avatar-box">
              ${user.profile_image ? `<img src="${esc(user.profile_image)}" alt="Profile photo of ${esc(user.full_name)}">` : esc(initials(user.full_name))}
            </div>
            <div>
              <h2 class="mt-0 mb-0" style="margin-bottom:4px">${esc(user.full_name)}</h2>
              <div class="flex gap-2 flex-wrap items-center">${badge(user.role)} ${user.is_active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-red">Inactive</span>'}</div>
            </div>
          </div>
          <dl class="kv-list">
            <dt>Email</dt><dd id="pf-email-display">${esc(user.email)} <span class="muted">(sign-in identifier)</span></dd>
            <dt>Phone</dt><dd>${esc(user.phone || "Not provided")}</dd>
            <dt>Role</dt><dd>${esc(fmtLabel(user.role))}</dd>
            <dt>Registration date</dt><dd>${fmtDate(user.created_at)}</dd>
          </dl>
        </div>

        <form class="card" id="edit-profile-form" novalidate>
          <h3 class="card-title mb-3">Edit Profile</h3>
          <div class="form-group">
            <label for="pf-name">Full name *</label>
            <input type="text" id="pf-name" value="${esc(user.full_name)}" minlength="2" maxlength="120" required>
          </div>
          <div class="form-group">
            <label for="pf-email">Email address</label>
            <input type="email" id="pf-email" value="${esc(user.email)}" disabled>
            <div class="form-hint">To change your sign-in email, use the Change Email form below (your current password is required).</div>
          </div>
          <div class="form-group">
            <label for="pf-phone">Phone number</label>
            <input type="tel" id="pf-phone" value="${esc(user.phone || "")}" maxlength="40" placeholder="+91 …">
          </div>
          <div class="form-group">
            <label for="pf-photo-file">Upload profile photo</label>
            <input type="file" id="pf-photo-file" accept="image/jpeg,image/png,image/webp">
            <div class="form-hint">JPEG, PNG or WebP up to 5MB. Stored via Cloudinary. If Cloudinary is not configured, upload returns an honest error without changing your profile.</div>
            <div id="pf-upload-status" style="margin-top:8px"></div>
          </div>
          <div class="form-group">
            <label for="pf-image-url">Or profile image URL (optional)</label>
            <input type="url" id="pf-image-url" value="${esc(user.profile_image || "")}" placeholder="https://…">
          </div>
          <div class="alert alert-danger" id="pf-err" style="display:none"></div>
          <button type="submit" class="btn btn-primary" id="pf-save-btn">Save Profile Changes</button>
        </form>
      </div>

      <div>
        <form class="card" id="pw-form" novalidate>
          <h3 class="card-title mb-3">Change Password</h3>
          <p class="muted" style="font-size:13px">Use at least 8 characters with uppercase, lowercase and a number. Changing your password signs out your other active sessions.</p>
          <div class="form-group">
            <label for="pw-cur">Current password *</label>
            <input type="password" id="pw-cur" autocomplete="current-password" required>
          </div>
          <div class="form-group">
            <label for="pw-new">New password *</label>
            <input type="password" id="pw-new" autocomplete="new-password" minlength="8" maxlength="128" required>
            <div class="pw-meter"><div class="pw-meter-bar" id="pw-meter-bar"></div></div>
            <div class="form-hint" id="pw-hint">Must contain uppercase, lowercase and a digit.</div>
          </div>
          <div class="form-group">
            <label for="pw-confirm">Confirm new password *</label>
            <input type="password" id="pw-confirm" autocomplete="new-password" required>
          </div>
          <div class="alert alert-danger" id="pw-err" style="display:none"></div>
          <div class="alert alert-success" id="pw-ok" style="display:none"></div>
          <button type="submit" class="btn btn-primary" id="pw-btn">Update Password</button>
        </form>

        <form class="card" id="email-form" novalidate>
          <h3 class="card-title mb-3">Change Email</h3>
          <p class="muted" style="font-size:13px">Your email is your sign-in identifier. Confirm your current password to change it. Other sessions are signed out.</p>
          <div class="form-group">
            <label for="em-new">New email address *</label>
            <input type="email" id="em-new" autocomplete="email" maxlength="160" placeholder="you@example.com" required>
          </div>
          <div class="form-group">
            <label for="em-confirm">Confirm new email address *</label>
            <input type="email" id="em-confirm" autocomplete="email" maxlength="160" placeholder="you@example.com" required>
          </div>
          <div class="form-group" id="em-verify-group" style="display:none">
            <label for="em-code">Verification code sent to new email *</label>
            <div class="flex gap-2">
              <input type="text" id="em-code" inputmode="numeric" maxlength="6" placeholder="6-digit code" autocomplete="one-time-code">
              <button type="button" class="btn" id="em-send-code">Send code</button>
            </div>
            <div class="form-hint" id="em-code-hint">Click Send code, then enter the 6-digit code sent to your new email address (expires in 10 minutes).</div>
          </div>
          <div class="form-group">
            <label for="em-cur">Current password *</label>
            <input type="password" id="em-cur" autocomplete="current-password" required>
          </div>
          <div class="alert alert-danger" id="em-err" style="display:none"></div>
          <div class="alert alert-success" id="em-ok" style="display:none"></div>
          <button type="submit" class="btn btn-primary" id="em-btn">Update Email</button>
        </form>

        <div class="card">
          <h3 class="card-title mb-3">Account Security &amp; Sessions</h3>
          <ul style="padding-left:18px;font-size:13.5px;line-height:1.7">
            <li>Authentication uses secure HttpOnly cookies (never localStorage JWTs).</li>
            <li>Access tokens expire after 15 minutes; rotating refresh tokens extend your session up to 7 days.</li>
            <li>All state-changing requests are protected by CSRF tokens.</li>
            <li>Need account or preference controls? Visit <a href="settings.html">Settings</a>.</li>
          </ul>
        </div>
      </div>
    </div>

    ${isAdmin ? `
    <div class="card" style="margin-top:20px">
      <div class="card-header">
        <h3 class="card-title">Administrator — User Management</h3>
        <span class="badge badge-amber">ADMIN only</span>
      </div>
      <p class="muted" style="font-size:13px">Change roles, deactivate, or permanently delete members. Owned projects and inspections are reassigned to you so monitoring records stay intact. For security, you cannot demote, deactivate or delete your own administrator account. New accounts cannot self-register as ADMIN.</p>
      <div class="toolbar">
        <input type="search" class="grow" id="adm-q" placeholder="Search users by name or email…">
        <button class="btn" id="adm-search">Search</button>
      </div>
      <div id="adm-users-box"><div class="loading-box"><span class="spinner"></span> Loading users…</div></div>
    </div>` : ""}
  `;

  // Profile photo upload (standalone immediate upload)
  document.getElementById("pf-photo-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    const status = document.getElementById("pf-upload-status");
    status.innerHTML = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { status.innerHTML = `<div class="alert alert-danger">Image exceeds 5MB limit.</div>`; return; }
    status.innerHTML = `<span class="muted">Uploading photograph…</span>`;
    const fd = new FormData();
    fd.append("image", file);
    fd.append("purpose", "profile");
    try {
      const r = await api("/uploads/images", { method: "POST", body: fd });
      const url = r.data.profile_image;
      document.getElementById("pf-image-url").value = url;
      document.getElementById("avatar-box").innerHTML = `<img src="${esc(url)}" alt="Profile photo">`;
      status.innerHTML = `<div class="alert alert-success" style="margin:0">Profile photo uploaded and saved.</div>`;
      toast("Profile photo updated.");
    } catch (err) {
      status.innerHTML = `<div class="alert ${err.status === 503 ? "alert-warn" : "alert-danger"}" style="margin:0">${esc(formErrorMessage(err))}</div>`;
    }
  });

  // Edit profile submit
  document.getElementById("edit-profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("pf-err");
    errEl.style.display = "none";
    const full_name = document.getElementById("pf-name").value.trim();
    const phone = document.getElementById("pf-phone").value.trim();
    const profile_image = document.getElementById("pf-image-url").value.trim();
    if (full_name.length < 2) { errEl.textContent = "Full name must be at least 2 characters."; errEl.style.display = "block"; return; }
    if (profile_image && !/^https?:\/\//i.test(profile_image)) { errEl.textContent = "Profile image URL must start with http:// or https:// (or leave blank)."; errEl.style.display = "block"; return; }
    const btn = document.getElementById("pf-save-btn");
    btn.disabled = true; btn.textContent = "Saving…";
    try {
      await api("/users/me", { method: "PUT", body: { full_name, phone, profile_image } });
      toast("Profile saved.");
      await loadProfile();
    } catch (err) {
      errEl.textContent = formErrorMessage(err); errEl.style.display = "block";
      btn.disabled = false; btn.textContent = "Save Profile Changes";
    }
  });

  // Password strength meter
  const pwNew = document.getElementById("pw-new");
  pwNew.addEventListener("input", () => {
    const v = pwNew.value;
    let score = 0;
    if (v.length >= 8) score += 25;
    if (/[A-Z]/.test(v)) score += 25;
    if (/[a-z]/.test(v)) score += 25;
    if (/[0-9]/.test(v)) score += 15;
    if (/[^A-Za-z0-9]/.test(v) || v.length >= 12) score += 10;
    const bar = document.getElementById("pw-meter-bar");
    bar.style.width = Math.min(100, score) + "%";
    bar.style.background = score >= 90 ? "#176B3A" : score >= 65 ? "#E9A23B" : "#DC4545";
  });

  document.getElementById("pw-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("pw-err");
    const okEl = document.getElementById("pw-ok");
    errEl.style.display = "none"; okEl.style.display = "none";
    const current_password = document.getElementById("pw-cur").value;
    const new_password = pwNew.value;
    const confirm_password = document.getElementById("pw-confirm").value;
    if (new_password.length < 8 || !/[A-Z]/.test(new_password) || !/[a-z]/.test(new_password) || !/[0-9]/.test(new_password)) {
      errEl.textContent = "New password must be at least 8 characters and include uppercase, lowercase and a number.";
      errEl.style.display = "block"; return;
    }
    if (new_password !== confirm_password) {
      errEl.textContent = "New password and confirmation do not match.";
      errEl.style.display = "block"; return;
    }
    const btn = document.getElementById("pw-btn");
    btn.disabled = true; btn.textContent = "Updating…";
    try {
      await api("/users/me/password", { method: "PUT", body: { current_password, new_password, confirm_password } });
      okEl.textContent = "Password updated successfully. Other sessions have been signed out.";
      okEl.style.display = "block";
      document.getElementById("pw-form").reset();
      document.getElementById("pw-meter-bar").style.width = "0";
      toast("Password updated.");
    } catch (err) {
      errEl.textContent = formErrorMessage(err);
      errEl.style.display = "block";
    } finally {
      btn.disabled = false; btn.textContent = "Update Password";
    }
  });

  let emailVerificationRequired = false;
  api("/auth/verification-config").then(r => {
    emailVerificationRequired = Boolean(r?.data?.required);
    document.getElementById("em-verify-group").style.display = emailVerificationRequired ? "block" : "none";
    if (emailVerificationRequired && !r?.data?.deliveryConfigured) {
      document.getElementById("em-code-hint").textContent = "Email delivery is not configured on this server. Ask the administrator to set up Gmail SMTP.";
    }
  }).catch(() => {});

  document.getElementById("em-send-code").addEventListener("click", async () => {
    const errEl = document.getElementById("em-err");
    const okEl = document.getElementById("em-ok");
    errEl.style.display = "none"; okEl.style.display = "none";
    const email = document.getElementById("em-new").value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errEl.textContent = "Enter a valid new email address first.";
      errEl.style.display = "block"; return;
    }
    const btn = document.getElementById("em-send-code");
    btn.disabled = true; btn.textContent = "Sending…";
    try {
      const r = await api("/auth/send-verification-code", { method: "POST", body: { email, purpose: "change_email" } });
      okEl.textContent = r.message || `Verification code sent to ${email}.`;
      okEl.style.display = "block";
      document.getElementById("em-code-hint").textContent = `Code sent to ${email}. Check your inbox (including Spam). Expires in 10 minutes.`;
      let left = r?.data?.resend_after_seconds || 60;
      const timer = setInterval(() => {
        left--;
        if (left <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = "Send code"; }
        else btn.textContent = `Resend in ${left}s`;
      }, 1000);
    } catch (err) {
      errEl.textContent = formErrorMessage(err);
      errEl.style.display = "block";
      btn.disabled = false; btn.textContent = "Send code";
    }
  });

  document.getElementById("email-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("em-err");
    const okEl = document.getElementById("em-ok");
    errEl.style.display = "none"; okEl.style.display = "none";
    const new_email = document.getElementById("em-new").value.trim().toLowerCase();
    const confirm_email = document.getElementById("em-confirm").value.trim().toLowerCase();
    const current_password = document.getElementById("em-cur").value;
    const verification_code = document.getElementById("em-code").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(new_email)) {
      errEl.textContent = "Enter a valid email address (with @ and a domain).";
      errEl.style.display = "block"; return;
    }
    if (new_email !== confirm_email) {
      errEl.textContent = "New email and confirmation do not match.";
      errEl.style.display = "block"; return;
    }
    if (emailVerificationRequired && !/^\d{6}$/.test(verification_code)) {
      errEl.textContent = "Enter the 6-digit verification code sent to your new email.";
      errEl.style.display = "block"; return;
    }
    if (!current_password) {
      errEl.textContent = "Enter your current password to confirm this change.";
      errEl.style.display = "block"; return;
    }
    const btn = document.getElementById("em-btn");
    btn.disabled = true; btn.textContent = "Updating…";
    try {
      const r = await api("/users/me/email", { method: "PUT", body: { new_email, confirm_email, current_password, verification_code } });
      const updatedEmail = r?.data?.user?.email || new_email;
      document.getElementById("pf-email-display").innerHTML = `${esc(updatedEmail)} <span class="muted">(sign-in identifier)</span>`;
      document.getElementById("pf-email").value = updatedEmail;
      okEl.textContent = "Email updated successfully. Use your new email the next time you log in; other sessions have been signed out.";
      okEl.style.display = "block";
      document.getElementById("email-form").reset();
      toast("Login email updated.");
    } catch (err) {
      errEl.textContent = formErrorMessage(err);
      errEl.style.display = "block";
    } finally {
      btn.disabled = false; btn.textContent = "Update Email";
    }
  });

  if (isAdmin) {
    const loadUsers = async () => {
      const box = document.getElementById("adm-users-box");
      box.innerHTML = `<div class="loading-box"><span class="spinner"></span> Loading users…</div>`;
      try {
        const q = document.getElementById("adm-q").value.trim();
        const r = await api(`/users${q ? `?q=${encodeURIComponent(q)}` : ""}`);
        const users = r.data.users || [];
        box.innerHTML = `<div class="table-wrap"><table class="data-table responsive-table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th>Action</th></tr></thead>
          <tbody>${users.map(u => {
            const self = u.user_id === user.user_id;
            return `<tr data-uid="${esc(u.user_id)}">
              <td data-label="Name"><strong>${esc(u.full_name)}</strong>${self ? ' <span class="badge badge-blue">You</span>' : ""}</td>
              <td data-label="Email">${esc(u.email)}</td>
              <td data-label="Role"><select class="u-role" ${self ? "disabled title='Cannot change your own admin role'" : ""}>${["INDIVIDUAL","ORGANIZER","CARETAKER","INSPECTOR","ADMIN"].map(role => `<option value="${role}" ${u.role === role ? "selected" : ""}>${fmtLabel(role)}</option>`).join("")}</select></td>
              <td data-label="Status"><label class="checkbox-label" style="margin:0"><input type="checkbox" class="u-active" ${u.is_active ? "checked" : ""} ${self ? "disabled title='Cannot deactivate your own account'" : ""}> Active</label></td>
              <td data-label="Joined">${fmtDate(u.created_at)}</td>
              <td data-label="Action">${self ? '<span class="muted" style="font-size:12px">Protected</span>' : `<div class="flex gap-2"><button class="btn btn-sm btn-primary u-save">Save</button><button class="btn btn-sm btn-danger u-del" type="button">Delete</button></div>`}</td>
            </tr>`;
          }).join("")}</tbody>
        </table></div>`;
        box.querySelectorAll(".u-save").forEach(btn => btn.addEventListener("click", async () => {
          const tr = btn.closest("tr");
          const role = tr.querySelector(".u-role").value;
          const is_active = tr.querySelector(".u-active").checked;
          btn.disabled = true;
          try {
            await api(`/users/${tr.dataset.uid}`, { method: "PUT", body: { role, is_active } });
            toast("User updated.");
          } catch (err) { toast(formErrorMessage(err), "error"); btn.disabled = false; }
        }));
        box.querySelectorAll(".u-del").forEach(btn => btn.addEventListener("click", async () => {
          const tr = btn.closest("tr");
          const cells = tr.querySelectorAll("td");
          const label = `${cells[0].textContent.trim()} (${cells[1].textContent.trim()})`;
          if (!window.confirm(`Permanently delete ${label}?\n\nAny projects or inspections they own will be reassigned to you. This cannot be undone.`)) return;
          btn.disabled = true;
          try {
            const r = await api(`/users/${tr.dataset.uid}`, { method: "DELETE" });
            toast(r?.message || "Member permanently deleted.");
            await loadUsers();
          } catch (err) { toast(formErrorMessage(err), "error"); btn.disabled = false; }
        }));
      } catch (err) {
        box.innerHTML = `<div class="alert alert-danger">${esc(formErrorMessage(err))}</div>`;
      }
    };
    document.getElementById("adm-search").addEventListener("click", loadUsers);
    document.getElementById("adm-q").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); loadUsers(); } });
    await loadUsers();
  }
}
