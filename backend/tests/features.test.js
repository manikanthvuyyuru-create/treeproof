import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { query } from "../src/config/db.js";

function makeClient() {
  const agent = request.agent(app);
  let csrf = "";
  async function refreshCsrf() {
    const res = await agent.get("/api/v1/auth/csrf");
    csrf = res.body?.data?.csrfToken || "";
    return csrf;
  }
  return {
    agent,
    async csrfToken() { return csrf || refreshCsrf(); },
    async get(url) { return agent.get(url); },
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
    },
    async del(url) {
      if (!csrf) await refreshCsrf();
      const r = await agent.delete(url).set("x-csrf-token", csrf);
      if (r.body?.data?.csrfToken) csrf = r.body.data.csrfToken;
      return r;
    }
  };
}

let admin, org, org2, caretaker, projectId, siteId, treeA;

beforeAll(async () => {
  admin = makeClient();
  await admin.post("/api/v1/auth/register", { full_name: "Root Admin", email: "rootadmin@test.local", password: "Password123!", confirm_password: "Password123!" });
  await query("UPDATE users SET role='ADMIN' WHERE email='rootadmin@test.local'");

  org = makeClient();
  await org.post("/api/v1/auth/register", { full_name: "Feature Org", email: "featorg@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER" });

  org2 = makeClient();
  await org2.post("/api/v1/auth/register", { full_name: "Other Org", email: "otherorg@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER" });

  caretaker = makeClient();
  await caretaker.post("/api/v1/auth/register", { full_name: "Feature Caretaker", email: "featcare@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "CARETAKER" });
});

describe("Additional PRD coverage & security", () => {
  it("5. rejects unauthorized API access with 401 and hides private records from non-members", async () => {
    const unauth = await request(app).get("/api/v1/tasks");
    expect(unauth.status).toBe(401);

    const p = await org.post("/api/v1/projects", { project_name: "Secret Grove", visibility: "PRIVATE" });
    projectId = p.body.data.project.project_id;
    const s = await org.post(`/api/v1/projects/${projectId}/sites`, { site_name: "Private Plot", latitude: 10.5, longitude: 76.2 });
    siteId = s.body.data.site.site_id;

    const forbiddenProject = await org2.get(`/api/v1/projects/${projectId}`);
    expect(forbiddenProject.status).toBe(403);
    const forbiddenSites = await org2.get(`/api/v1/projects/${projectId}/sites`);
    expect(forbiddenSites.status).toBe(403);
  });

  it("10,11. prevents duplicate Tree IDs at database level (unique constraint)", async () => {
    const t = await org.post("/api/v1/trees", { site_id: siteId, species_name: "Banyan", common_name: "Banyan A", planted_date: "2026-03-01" });
    expect(t.status).toBe(201);
    treeA = t.body.data.tree;
    await expect(query(
      `INSERT INTO trees (tree_code,site_id,planted_date) VALUES ($1,$2,'2026-03-02')`,
      [treeA.tree_code, siteId]
    )).rejects.toThrow();
    const c = await query("SELECT COUNT(*)::int AS c FROM trees WHERE tree_code=$1", [treeA.tree_code]);
    expect(c.rows[0].c).toBe(1);
  });

  it("19. search and filtering on trees, inspections, tasks and projects works with pagination", async () => {
    await org.post("/api/v1/trees", { site_id: siteId, species_name: "Teak", common_name: "Teak A", planted_date: "2026-04-01" });
    const byCode = await org.get(`/api/v1/trees?q=${encodeURIComponent(treeA.tree_code)}`);
    expect(byCode.body.data.trees.length).toBe(1);
    expect(byCode.body.data.total).toBe(1);

    const bySpecies = await org.get(`/api/v1/trees?project_id=${projectId}&q=Teak`);
    expect(bySpecies.body.data.trees.length).toBe(1);

    const page = await org.get(`/api/v1/trees?page=1&pageSize=1`);
    expect(page.body.data.trees.length).toBe(1);
    expect(page.body.data.pageSize).toBe(1);

    const pSearch = await org.get("/api/v1/projects?q=Secret+Grove&sort=name_asc");
    expect(pSearch.body.data.projects.some(p => p.project_id === projectId)).toBe(true);

    const insp = await org.post("/api/v1/inspections", { tree_id: treeA.tree_id, condition: "ALIVE", height_cm: 50 });
    expect(insp.status).toBe(201);
    const inspSearch = await org.get(`/api/v1/inspections?q=${encodeURIComponent(treeA.tree_code)}`);
    expect(inspSearch.body.data.inspections.length).toBe(1);
    expect(inspSearch.body.data.total).toBe(1);

    await org.post("/api/v1/tasks", { tree_id: treeA.tree_id, task_type: "MULCHING", description: "Special mulch task xyz" });
    const taskSearch = await org.get(`/api/v1/tasks?q=xyz`);
    expect(taskSearch.body.data.tasks.length).toBe(1);
  });

  it("20b. generates real PDF (%PDF magic bytes), CSV and printable HTML without inline JS", async () => {
    const pdf = await org.get(`/api/v1/reports/projects/${projectId}?format=pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    const buf = pdf.body && pdf.body.length ? pdf.body : Buffer.from(pdf.text || "", "binary");
    expect(buf.slice(0, 4).toString()).toBe("%PDF");

    for (const url of ["/api/v1/reports/plantation?format=pdf", "/api/v1/reports/survival?format=csv", "/api/v1/reports/species?format=pdf", "/api/v1/reports/replacements?format=html"]) {
      const r = await org.get(url);
      expect(r.status).toBe(200);
    }
    const html = await org.get(`/api/v1/reports/projects/${projectId}?format=html`);
    expect(html.text).not.toContain("onclick=");
    expect(html.text).toContain("print-helper.js");
  });

  it("admin-only user management, profile update, preferences and password reset", async () => {
    const orgUsers = await org.get("/api/v1/users");
    expect(orgUsers.status).toBe(403);

    const list = await admin.get("/api/v1/users?q=featcare");
    expect(list.status).toBe(200);
    const uid = list.body.data.users[0].user_id;

    // Non-admin cannot change role
    const forbiddenPut = await org.put(`/api/v1/users/${uid}`, { role: "ADMIN" });
    expect(forbiddenPut.status).toBe(403);

    // Admin cannot self-register, but can promote another user; cannot demote self
    const promote = await admin.put(`/api/v1/users/${uid}`, { role: "INSPECTOR" });
    expect(promote.status).toBe(200);
    expect(promote.body.data.user.role).toBe("INSPECTOR");

    const meAdmin = await admin.get("/api/v1/auth/me");
    const selfDemote = await admin.put(`/api/v1/users/${meAdmin.body.data.user.user_id}`, { role: "INDIVIDUAL" });
    expect(selfDemote.status).toBe(400);

    // Profile update & preferences
    const prof = await org.put("/api/v1/users/me", { full_name: "Feature Org Updated", phone: "9876543210" });
    expect(prof.status).toBe(200);
    expect(prof.body.data.user.full_name).toBe("Feature Org Updated");

    const pref = await org.put("/api/v1/users/me/preferences", { theme: "dark", language: "en", notifications: { taskAssigned: false } });
    expect(pref.status).toBe(200);
    const me = await org.get("/api/v1/auth/me");
    expect(me.body.data.user.preferences.theme).toBe("dark");

    // Password change with wrong current password rejected
    const wrongCur = await org.put("/api/v1/users/me/password", { current_password: "Wrong123!", new_password: "NewPassword123!", confirm_password: "NewPassword123!" });
    expect(wrongCur.status).toBe(400);

    // Forgot + reset password flow
    const fp = await org.post("/api/v1/auth/forgot-password", { email: "featorg@test.local" });
    expect(fp.status).toBe(200);
    expect(fp.body.data.devToken).toBeTruthy();
    expect(fp.body.data.configured).toBe(false); // honest: email not configured

    const weakReset = await org.post("/api/v1/auth/reset-password", { token: fp.body.data.devToken, password: "short" });
    expect(weakReset.status).toBe(400);

    const reset = await org.post("/api/v1/auth/reset-password", { token: fp.body.data.devToken, password: "BrandNewPass123!" });
    expect(reset.status).toBe(200);

    const relogin = makeClient();
    const login = await relogin.post("/api/v1/auth/login", { email: "featorg@test.local", password: "BrandNewPass123!" });
    expect(login.status).toBe(200);
  });

  it("upload validation returns 400 for invalid files even without Cloudinary and enforces permissions", async () => {
    const r = await org.agent.post("/api/v1/uploads/images")
      .set("x-csrf-token", await org.csrfToken())
      .field("tree_id", treeA.tree_id)
      .attach("image", Buffer.from("GIF89a fake gif header"), { filename: "x.gif", contentType: "image/gif" });
    expect(r.status).toBe(400);

    // unauthorized user uploading valid PNG to private project tree
    const png = Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,0,0,0,0]);
    const f = await org2.agent.post("/api/v1/uploads/images")
      .set("x-csrf-token", await org2.csrfToken())
      .field("tree_id", treeA.tree_id)
      .attach("image", png, { filename: "ok.png", contentType: "image/png" });
    expect(f.status).toBe(403);
  });

  it("dashboard analytics returns all required chart series including growth trends", async () => {
    const d = await org.get("/api/v1/analytics/dashboard");
    expect(d.status).toBe(200);
    expect(d.body.data.charts).toHaveProperty("growth_trends");
    expect(d.body.data.charts).toHaveProperty("monthly_planting");
    expect(d.body.data.charts).toHaveProperty("inspection_activity");
    expect(d.body.data.charts).toHaveProperty("species");
    expect(Array.isArray(d.body.data.project_comparison)).toBe(true);
  });

  it("project creation and membership management follow PRD role permissions", async () => {
    const care = makeClient();
    await care.post("/api/v1/auth/register", { full_name: "Proj RBAC Caretaker", email: "rbaccare@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "CARETAKER" });
    const insp = makeClient();
    await insp.post("/api/v1/auth/register", { full_name: "Proj RBAC Inspector", email: "rbacinsp@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "INSPECTOR" });
    const ind = makeClient();
    await ind.post("/api/v1/auth/register", { full_name: "Proj RBAC Individual", email: "rbacind@test.local", password: "Password123!", confirm_password: "Password123!" });

    // PRD 2.1/2.2 vs 2.3/2.4: caretaker/inspector cannot create projects; individual/organizer can
    expect((await care.post("/api/v1/projects", { project_name: "Care Project" })).status).toBe(403);
    expect((await insp.post("/api/v1/projects", { project_name: "Insp Project" })).status).toBe(403);
    const indProj = await ind.post("/api/v1/projects", { project_name: "Individual Grove", visibility: "PUBLIC" });
    expect(indProj.status).toBe(201);

    // Organizer adds caretaker as MEMBER; my_role exposed on GET /projects
    const addCare = await org.post(`/api/v1/projects/${projectId}/members`, { email: "rbaccare@test.local", role: "MEMBER" });
    expect([200, 201]).toContain(addCare.status);
    const careList = await care.get("/api/v1/projects?pageSize=100");
    expect(careList.status).toBe(200);
    const seen = careList.body.data.projects.find(p => p.project_id === projectId);
    expect(seen.my_role).toBe("MEMBER");

    // Primary organizer membership cannot be removed (even by themselves or admin)
    const orgMe = await org.get("/api/v1/auth/me");
    expect((await org.del(`/api/v1/projects/${projectId}/members/${orgMe.body.data.user.user_id}`)).status).toBe(400);
    expect((await admin.del(`/api/v1/projects/${projectId}/members/${orgMe.body.data.user.user_id}`)).status).toBe(400);

    // Non-primary ORGANIZER-role member can be removed
    const addOrg2 = await org.post(`/api/v1/projects/${projectId}/members`, { email: "otherorg@test.local", role: "ORGANIZER" });
    expect([200, 201]).toContain(addOrg2.status);
    const org2Me = await org2.get("/api/v1/auth/me");
    expect((await org.del(`/api/v1/projects/${projectId}/members/${org2Me.body.data.user.user_id}`)).status).toBe(200);

    // Project-role ORGANIZER membership lets non-global-ORGANIZER manage trees
    const indMe = await ind.get("/api/v1/auth/me");
    await org.post(`/api/v1/projects/${projectId}/members`, { email: "rbacind@test.local", role: "ORGANIZER" });
    expect((await ind.put(`/api/v1/trees/${treeA.tree_id}`, { remarks: "Updated by project organizer" })).status).toBe(200);
    expect(indMe.status).toBe(200);

    // Review permissions: project ADMIN role member can review; plain MEMBER (global caretaker) cannot
    const subForReview = await care.post("/api/v1/inspections", { tree_id: treeA.tree_id, condition: "NEEDS_ATTENTION", remarks: "RBAC review perm check" });
    expect(subForReview.status).toBe(201);
    expect(subForReview.body.data.inspection.review_status).toBe("SUBMITTED");
    const subId = subForReview.body.data.inspection.inspection_id;
    expect((await care.post(`/api/v1/inspections/${subId}/review`, { decision: "APPROVED" })).status).toBe(403);

    await org.post(`/api/v1/projects/${projectId}/members`, { email: "otherorg@test.local", role: "ADMIN" });
    const org2List = await org2.get(`/api/v1/inspections?tree_id=${treeA.tree_id}&review_status=SUBMITTED`);
    const org2Row = org2List.body.data.inspections.find(i => i.inspection_id === subId);
    expect(org2Row?.can_review).toBe(true);
    expect((await org2.post(`/api/v1/inspections/${subId}/review`, { decision: "APPROVED" })).status).toBe(200);

    const careListInsp = await care.get(`/api/v1/inspections?tree_id=${treeA.tree_id}`);
    expect(careListInsp.body.data.inspections.find(i => i.inspection_id === subId)?.can_review).toBe(false);

    // Project-role ORGANIZER (non-global-ORGANIZER) also reviews; INDIVIDUAL primary organizer sees can_review=true
    const sub2 = await care.post("/api/v1/inspections", { tree_id: treeA.tree_id, condition: "ALIVE", remarks: "Second RBAC review check" });
    const sub2Id = sub2.body.data.inspection.inspection_id;
    expect((await ind.post(`/api/v1/inspections/${sub2Id}/review`, { decision: "APPROVED" })).status).toBe(200);
    // INDIVIDUAL primary organizer gets can_review=true in inspection list and can review on own project
    const indOwnProj = await ind.post("/api/v1/projects", { project_name: "Individual Review Grove", visibility: "PUBLIC" });
    expect(indOwnProj.status).toBe(201);
    const indPid = indOwnProj.body.data.project.project_id;
    const indSite = await ind.post(`/api/v1/projects/${indPid}/sites`, { site_name: "Ind Owner Plot" });
    const careMeId = (await care.get("/api/v1/auth/me")).body.data.user.user_id;
    const indTree = await ind.post("/api/v1/trees", { site_id: indSite.body.data.site.site_id, planted_date: "2026-03-01", species_name: "Neem", caretaker_id: careMeId });
    const indTid = indTree.body.data.tree.tree_id;
    const subByCare = await care.post("/api/v1/inspections", { tree_id: indTid, condition: "ALIVE", remarks: "Caretaker on individual project" });
    expect(subByCare.body.data.inspection.review_status).toBe("SUBMITTED");
    const indList = await ind.get(`/api/v1/inspections?tree_id=${indTid}`);
    expect(indList.body.data.inspections[0].can_review).toBe(true);
    expect((await ind.post(`/api/v1/inspections/${subByCare.body.data.inspection.inspection_id}/review`, { decision: "APPROVED" })).status).toBe(200);
  });

  it("protects personal names from public visitors (privacy preference), scopes tasks, and allows public APPROVED inspection detail", async () => {
    const pubOrg = makeClient();
    await pubOrg.post("/api/v1/auth/register", { full_name: "Privacy Organizer Person", email: "privorg@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER" });
    const care = makeClient();
    await care.post("/api/v1/auth/register", { full_name: "Privacy Caretaker Person", email: "privcare@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "CARETAKER" });
    const insp = makeClient();
    await insp.post("/api/v1/auth/register", { full_name: "Privacy Inspector Person", email: "privinsp@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "INSPECTOR" });
    const careMe = (await care.get("/api/v1/auth/me")).body.data.user;

    const p = await pubOrg.post("/api/v1/projects", { project_name: "Privacy Public Grove", visibility: "PUBLIC" });
    expect(p.status).toBe(201);
    const pid = p.body.data.project.project_id;
    const s = await pubOrg.post(`/api/v1/projects/${pid}/sites`, { site_name: "Public Privacy Plot" });
    const sid = s.body.data.site.site_id;
    const t = await pubOrg.post("/api/v1/trees", { site_id: sid, planted_date: "2026-02-01", species_name: "Neem", caretaker_id: careMe.user_id });
    expect(t.status).toBe(201);
    const tid = t.body.data.tree.tree_id;
    await pubOrg.post("/api/v1/tasks", { tree_id: tid, project_id: pid, task_type: "WATERING", assigned_to: careMe.user_id, due_date: "2027-01-01" });

    // Inspector's own inspection is auto-approved; caretaker's is SUBMITTED for review
    const apInsp = await insp.post("/api/v1/inspections", { tree_id: tid, condition: "ALIVE", height_cm: 30, remarks: "Public approved inspection" });
    expect(apInsp.status).toBe(201);
    expect(apInsp.body.data.inspection.review_status).toBe("APPROVED");
    const apId = apInsp.body.data.inspection.inspection_id;
    const subInsp = await care.post("/api/v1/inspections", { tree_id: tid, condition: "NEEDS_ATTENTION", remarks: "Needs review privacy" });
    expect(subInsp.status).toBe(201);
    expect(subInsp.body.data.inspection.review_status).toBe("SUBMITTED");
    const subId = subInsp.body.data.inspection.inspection_id;

    // Anonymous public project responses mask organizer full name by default (privacy_public_name unset)
    const pubDetail = await request(app).get(`/api/v1/projects/${pid}`);
    expect(pubDetail.status).toBe(200);
    expect(pubDetail.body.data.project.organizer_name).toBe("Organizer");
    expect(pubDetail.body.data.project).not.toHaveProperty("organizer_public_name_pref");

    const pubList = await request(app).get("/api/v1/projects?q=Privacy%20Public%20Grove");
    expect(pubList.body.data.projects[0].organizer_name).toBe("Organizer");
    // Project members/organizer still see real organizer name
    expect((await pubOrg.get(`/api/v1/projects/${pid}`)).body.data.project.organizer_name).toBe("Privacy Organizer Person");

    // Public tree views mask caretaker name and omit maintenance task list; organizers see both
    const pubTreeList = await request(app).get(`/api/v1/trees?project_id=${pid}`);
    expect(pubTreeList.body.data.trees[0].caretaker_name).toBe("Assigned Caretaker");
    const pubTree = await request(app).get(`/api/v1/trees/${tid}`);
    expect(pubTree.status).toBe(200);
    expect(pubTree.body.data.tree.caretaker_name).toBe("Assigned Caretaker");
    expect(pubTree.body.data.tasks).toEqual([]);
    const orgTree = await pubOrg.get(`/api/v1/trees/${tid}`);
    expect(orgTree.body.data.tree.caretaker_name).toBe("Privacy Caretaker Person");
    expect(orgTree.body.data.tasks.length).toBeGreaterThanOrEqual(1);

    // Public visitors only see APPROVED inspections, with inspector name masked, and CAN open approved detail (no 403)
    const pubInspList = await request(app).get(`/api/v1/inspections?tree_id=${tid}`);
    expect(pubInspList.body.data.inspections.length).toBe(1);
    expect(pubInspList.body.data.inspections[0].review_status).toBe("APPROVED");
    expect(pubInspList.body.data.inspections[0].inspector_name).toBe("Inspector");
    const pubInspDetail = await request(app).get(`/api/v1/inspections/${apId}`);
    expect(pubInspDetail.status).toBe(200);
    expect(pubInspDetail.body.data.inspection.remarks).toBe("Public approved inspection");
    expect(pubInspDetail.body.data.inspection.inspector_name).toBe("Inspector");
    expect((await request(app).get(`/api/v1/inspections/${subId}`)).status).toBe(403);
    expect((await request(app).get(`/api/v1/trees/${tid}/inspections`)).body.data.inspections.length).toBe(1);

    // Insiders see real inspector name
    expect((await pubOrg.get(`/api/v1/inspections/${apId}`)).body.data.inspection.inspector_name).toBe("Privacy Inspector Person");

    // Public inspections report export also masks inspector full name
    const pubRep = await request(app).get(`/api/v1/reports/inspections?project_id=${pid}&format=json`);
    expect(pubRep.status).toBe(200);
    expect(pubRep.body.data.rows.length).toBe(1);
    expect(pubRep.body.data.rows[0].inspector_name).toBe("Inspector");

    // Opt-in privacy_public_name=true exposes organizer name on public listings
    expect((await pubOrg.put("/api/v1/users/me/preferences", { privacy_public_name: true })).status).toBe(200);
    expect((await request(app).get(`/api/v1/projects/${pid}`)).body.data.project.organizer_name).toBe("Privacy Organizer Person");
  });
});
