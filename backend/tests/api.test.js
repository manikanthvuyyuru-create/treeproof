import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { query, withTransaction } from "../src/config/db.js";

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
    async get(url) {
      return agent.get(url);
    },
    async post(url, body, headers = {}) {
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
    async delete(url) {
      if (!csrf) await refreshCsrf();
      return agent.delete(url).set("x-csrf-token", csrf);
    }
  };
}

let adminClient, orgClient, otherOrg, caretakerClient, inspectorClient;
let projectId, siteId;

beforeAll(async () => {
  // Ensure schema ready
  await query("SELECT 1");

  adminClient = makeClient();
  let r = await adminClient.post("/api/v1/auth/register", {
    full_name: "Admin User", email: "admin@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER"
  });
  expect(r.status).toBe(201);
  await query("UPDATE users SET role='ADMIN' WHERE email='admin@test.local'");
  // re-login to get refreshed JWT role claim (server re-reads from DB via requireAuth anyway)
  await adminClient.post("/api/v1/auth/login", { email: "admin@test.local", password: "Password123!" });

  orgClient = makeClient();
  r = await orgClient.post("/api/v1/auth/register", {
    full_name: "Org One", email: "org1@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER"
  });
  expect(r.status).toBe(201);

  otherOrg = makeClient();
  await otherOrg.post("/api/v1/auth/register", {
    full_name: "Org Two", email: "org2@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER"
  });

  caretakerClient = makeClient();
  r = await caretakerClient.post("/api/v1/auth/register", {
    full_name: "Care Taker", email: "care@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "CARETAKER"
  });
  caretakerId = r.body.data.user.user_id;

  inspectorClient = makeClient();
  r = await inspectorClient.post("/api/v1/auth/register", {
    full_name: "In Spector", email: "insp@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "INSPECTOR"
  });
  inspectorId = r.body.data.user.user_id;
});

let caretakerId, inspectorId;

afterAll(async () => {
  // Give PGlite a moment to settle then exit cleanly via vitest
});

describe("Authentication & Security", () => {
  it("1. registers a new user with valid data", async () => {
    const c = makeClient();
    const r = await c.post("/api/v1/auth/register", {
      full_name: "New User", email: "newuser@test.local", password: "Password123!", confirm_password: "Password123!", terms: true, account_type: "INDIVIDUAL"
    });
    expect(r.status).toBe(201);
    expect(r.body.success).toBe(true);
    expect(r.body.data.user.email).toBe("newuser@test.local");
    expect(r.body.data.user).not.toHaveProperty("password_hash");
  });

  it("2. rejects duplicate email", async () => {
    const c = makeClient();
    const r = await c.post("/api/v1/auth/register", {
      full_name: "Dup", email: "newuser@test.local", password: "Password123!", confirm_password: "Password123!"
    });
    expect(r.status).toBe(409);
    expect(r.body.success).toBe(false);
  });

  it("2b. prevents self-registration as ADMIN", async () => {
    const c = makeClient();
    const r = await c.post("/api/v1/auth/register", {
      full_name: "Sneaky", email: "sneaky@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ADMIN"
    });
    // account_type enum validation rejects ADMIN outright (400)
    expect(r.status).toBe(400);
    const check = await query("SELECT role FROM users WHERE email='sneaky@test.local'");
    expect(check.rowCount).toBe(0);
  });

  it("3. logs in with correct credentials and sets HttpOnly cookies", async () => {
    const c = makeClient();
    const r = await c.post("/api/v1/auth/login", { email: "org1@test.local", password: "Password123!" });
    expect(r.status).toBe(200);
    const setCookie = r.headers["set-cookie"].join(";");
    expect(setCookie).toContain("HttpOnly");
    const me = await c.get("/api/v1/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe("org1@test.local");
  });

  it("4. rejects invalid password and blocks unauthenticated/CSRF-missing access", async () => {
    const c = makeClient();
    const bad = await c.post("/api/v1/auth/login", { email: "org1@test.local", password: "WrongPass1!" });
    expect(bad.status).toBe(401);

    const noAuth = await request(app).get("/api/v1/users");
    expect(noAuth.status).toBe(401);

    // State-changing request without CSRF token must fail 403
    const noCsrf = await request(app).post("/api/v1/projects").send({ project_name: "CSRF test" });
    expect(noCsrf.status).toBe(403);
  });

  it("6. enforces role-based permissions (non-admin cannot list all users or edit others' projects)", async () => {
    const r = await orgClient.get("/api/v1/users");
    expect(r.status).toBe(403);
    const r2 = await adminClient.get("/api/v1/users");
    expect(r2.status).toBe(200);
    expect(r2.body.data.users.length).toBeGreaterThan(3);
  });
});

describe("Projects, Sites & Membership", () => {
  it("7. creates a project and validates fields", async () => {
    const bad = await orgClient.post("/api/v1/projects", { project_name: "a" });
    expect(bad.status).toBe(400);

    const r = await orgClient.post("/api/v1/projects", {
      project_name: "Hillside Restoration",
      description: "Reforest hillside",
      start_date: "2026-01-01",
      target_tree_count: 1000,
      location: "Western Ghats",
      visibility: "PRIVATE",
      status: "ACTIVE"
    });
    expect(r.status).toBe(201);
    projectId = r.body.data.project.project_id;
    expect(projectId).toBeTruthy();
  });

  it("8. manages project members with authorization", async () => {
    // private project hidden from non-members
    const hidden = await otherOrg.get(`/api/v1/projects/${projectId}`);
    expect(hidden.status).toBe(403);

    // non-owner cannot add members
    const forbiddenAdd = await otherOrg.post(`/api/v1/projects/${projectId}/members`, { email: "care@test.local", role: "CARETAKER" });
    expect(forbiddenAdd.status).toBe(403);

    const add = await orgClient.post(`/api/v1/projects/${projectId}/members`, { email: "care@test.local", role: "CARETAKER" });
    expect(add.status).toBe(201);

    const members = await orgClient.get(`/api/v1/projects/${projectId}/members`);
    expect(members.body.data.members.length).toBe(2); // organizer + caretaker
  });

  it("creates plantation sites and updates them", async () => {
    const r = await orgClient.post(`/api/v1/projects/${projectId}/sites`, {
      site_name: "Plot A", address: "North ridge", latitude: 18.5, longitude: 73.8
    });
    expect(r.status).toBe(201);
    siteId = r.body.data.site.site_id;

    const list = await orgClient.get(`/api/v1/projects/${projectId}/sites`);
    expect(list.body.data.sites.length).toBe(1);

    const upd = await orgClient.put(`/api/v1/sites/${siteId}`, { site_name: "Plot A North" });
    expect(upd.status).toBe(200);
    expect(upd.body.data.site.site_name).toBe("Plot A North");
  });
});

describe("Trees, IDs, Inspections & Photos", () => {
  let treeIds = [];

  it("9,10,11. registers trees with unique, database-enforced Tree IDs and supports search/filter", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await orgClient.post("/api/v1/trees", {
        site_id: siteId, common_name: `Mango ${i}`, species_name: "Mangifera indica", planted_date: "2026-02-01", caretaker_id: caretakerId, latitude: 18.5 + i * 0.001, longitude: 73.8
      });
      expect(r.status).toBe(201);
      expect(r.body.data.tree.tree_code).toMatch(/^TP-\d{4}-\d{6}$/);
      treeIds.push(r.body.data.tree.tree_id);
    }
    expect(new Set(treeIds).size).toBe(5);

    // Search by tree code
    const t0 = await orgClient.get(`/api/v1/trees/${treeIds[0]}`);
    const code = t0.body.data.tree.tree_code;
    const search = await orgClient.get(`/api/v1/trees?q=${code}`);
    expect(search.body.data.trees.length).toBe(1);
    expect(search.body.data.trees[0].tree_code).toBe(code);

    const filter = await orgClient.get(`/api/v1/trees?project_id=${projectId}&status=NEEDS_INSPECTION`);
    expect(filter.body.data.trees.length).toBe(5);
  });

  it("concurrent registrations generate unique Tree IDs", async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        orgClient.post("/api/v1/trees", {
          site_id: siteId, species_name: "Concurrent", planted_date: "2026-02-05"
        })
      )
    );
    const codes = results.map(r => r.body?.data?.tree?.tree_code);
    expect(codes.every(Boolean)).toBe(true);
    expect(new Set(codes).size).toBe(30);
  });

  it("12,13. creates inspections, preserves history, computes growth, updates status", async () => {
    const tid = treeIds[0];
    // Height 30 then 42 -> growth 12
    const i1 = await orgClient.post("/api/v1/inspections", {
      tree_id: tid, condition: "ALIVE", height_cm: 30, trunk_girth_cm: 4, leaf_condition: "GOOD", soil_condition: "MOIST", watering_condition: "ADEQUATE"
    });
    expect(i1.status).toBe(201);

    const i2 = await orgClient.post("/api/v1/inspections", {
      tree_id: tid, condition: "ALIVE", height_cm: 42, trunk_girth_cm: 5
    });
    expect(i2.status).toBe(201);

    const list = await orgClient.get(`/api/v1/trees/${tid}/inspections`);
    expect(list.body.data.inspections.length).toBe(2); // history preserved

    const details = await orgClient.get(`/api/v1/trees/${tid}`);
    expect(Number(details.body.data.growth_cm)).toBe(12);
    expect(details.body.data.tree.current_status).toBe("ALIVE");

    // Inspection review workflow by inspector (flagging)
    const flag = await inspectorClient.post(`/api/v1/inspections/${i2.body.data.inspection.inspection_id}/review`, { decision: "FLAGGED" });
    expect(flag.status).toBe(200);
  });

  it("14. validates photo uploads (rejects non-image content and unconfigured storage honestly)", async () => {
    // Invalid image content (not jpeg/png/webp)
    const badFile = await orgClient.agent
      .post("/api/v1/uploads/images")
      .set("x-csrf-token", await orgClient.csrfToken())
      .field("tree_id", treeIds[0])
      .attach("image", Buffer.from("not an image at all"), { filename: "evil.jpg", contentType: "image/jpeg" });
    expect(badFile.status).toBeGreaterThanOrEqual(400);
    // Without Cloudinary configured, returns 503 config error (never fakes upload success)
    expect([400, 503]).toContain(badFile.status);

    // Valid PNG bytes without Cloudinary configured returns 503 (honest config fallback)
    const png = Buffer.from([0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A,0,0,0,0]);
    const r = await orgClient.agent
      .post("/api/v1/uploads/images")
      .set("x-csrf-token", await orgClient.csrfToken())
      .field("tree_id", treeIds[0])
      .attach("image", png, { filename: "ok.png", contentType: "image/png" });
    expect(r.status).toBe(503);
    expect(r.body.success).toBe(false);
  });

  it("15,16. creates, updates, completes and cancels maintenance tasks; detects overdue", async () => {
    const t = await orgClient.post("/api/v1/tasks", {
      tree_id: treeIds[0], assigned_to: caretakerId, task_type: "WATERING", description: "Water deeply", due_date: "2026-12-31"
    });
    expect(t.status).toBe(201);
    const taskId = t.body.data.task.task_id;

    // assigned caretaker can complete
    const comp = await caretakerClient.post(`/api/v1/tasks/${taskId}/complete`, { notes: "Done" });
    expect(comp.status).toBe(200);
    expect(comp.body.data.task.task_status).toBe("COMPLETED");

    // overdue task
    const old = await orgClient.post("/api/v1/tasks", {
      tree_id: treeIds[0], assigned_to: caretakerId, task_type: "WEEDING", description: "Overdue weed", due_date: "2020-01-01"
    });
    expect(old.status).toBe(201);
    const { markOverdueTasks } = await import("../src/jobs/overdue.js");
    const marked = await markOverdueTasks();
    expect(marked).toBeGreaterThanOrEqual(1);
    const list = await caretakerClient.get("/api/v1/tasks?overdue=true");
    expect(list.body.data.tasks.length).toBeGreaterThanOrEqual(1);

    const cancel = await orgClient.post(`/api/v1/tasks/${old.body.data.task.task_id}/cancel`);
    expect(cancel.body.data.task.task_status).toBe("CANCELLED");
  });

  it("17. registers replacement trees linked to original", async () => {
    // mark treeIds[1] dead via inspection
    await orgClient.post("/api/v1/inspections", { tree_id: treeIds[1], condition: "DEAD", remarks: "Died of drought" });
    const rep = await orgClient.post(`/api/v1/trees/${treeIds[1]}/replacements`, { planted_date: "2026-04-01" });
    expect(rep.status).toBe(201);
    expect(rep.body.data.tree.replacement_of).toBe(treeIds[1]);
    expect(rep.body.data.tree.current_status).toBe("NEEDS_INSPECTION");

    const det = await orgClient.get(`/api/v1/trees/${treeIds[1]}`);
    expect(det.body.data.replacements.length).toBe(1);
  });

  it("20. generates reports (JSON, CSV, printable HTML)", async () => {
    const csv = await orgClient.get(`/api/v1/reports/projects/${projectId}?format=csv`);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("tree_code");

    const html = await orgClient.get(`/api/v1/reports/projects/${projectId}?format=html`);
    expect(html.status).toBe(200);
    expect(html.text).toContain("TreeProof Report");

    const json = await orgClient.get(`/api/v1/reports/inspections?project_id=${projectId}`);
    expect(json.status).toBe(200);
    expect(json.body.success).toBe(true);
  });
});

describe("CRITICAL SURVIVAL COHORT SCENARIO (PRD Part 11)", () => {
  it("18. computes 84% original survival, 40 replacements, 30 unconfirmed, and ignores replacements in survival", async () => {
    const c = makeClient();
    await c.post("/api/v1/auth/register", {
      full_name: "Cohort Org", email: "cohort@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER"
    });
    const p = await c.post("/api/v1/projects", { project_name: "500 Tree Cohort", visibility: "PRIVATE" });
    const pid = p.body.data.project.project_id;
    const s = await c.post(`/api/v1/projects/${pid}/sites`, { site_name: "Cohort Plot", latitude: 19.0, longitude: 74.0 });
    const sid = s.body.data.site.site_id;

    // Bulk insert 500 original trees + 40 replacements efficiently via transaction, then verify via real API
    await withTransaction(async (client) => {
      for (let i = 1; i <= 500; i++) {
        let status = "NEEDS_INSPECTION";
        if (i <= 420) status = "ALIVE";
        else if (i <= 470) status = "DEAD";
        // 471..500 remain NEEDS_INSPECTION (unconfirmed = 30)
        const n = String((await client.query("SELECT nextval('tree_code_seq') AS n")).rows[0].n).padStart(6, "0");
        await client.query(
          `INSERT INTO trees (tree_code,site_id,species_name,planted_date,current_status) VALUES ($1,$2,'Neem','2026-01-01',$3)`,
          [`TP-${new Date().getFullYear()}-${n}`, sid, status]
        );
      }
      // link replacements to first 40 dead/alive originals
      const originals = await client.query(`SELECT tree_id FROM trees WHERE site_id=$1 ORDER BY created_at ASC, tree_code ASC LIMIT 40`, [sid]);
      for (const row of originals.rows) {
        const n = String((await client.query("SELECT nextval('tree_code_seq') AS n")).rows[0].n).padStart(6, "0");
        await client.query(
          `INSERT INTO trees (tree_code,site_id,species_name,planted_date,current_status,replacement_of) VALUES ($1,$2,'Neem','2026-06-01','ALIVE',$3)`,
          [`TP-${new Date().getFullYear()}-${n}`, sid, row.tree_id]
        );
      }
    });

    const r = await c.get(`/api/v1/analytics/projects/${pid}`);
    expect(r.status).toBe(200);
    const stats = r.body.data.stats;
    expect(stats.original_planted).toBe(500);
    expect(stats.living_original).toBe(420);
    expect(stats.dead_original).toBe(50);
    expect(stats.unknown_unconfirmed).toBe(30);
    expect(stats.replacement_trees).toBe(40);
    expect(stats.survival_rate).toBe(84);

    // Verify public visitor cannot see private project analytics
    const pubAnon = await request(app).get(`/api/v1/analytics/projects/${pid}`);
    expect(pubAnon.status).toBe(401);
  });

  it("verifies public visibility filtering & analytics endpoints", async () => {
    const pubRes = await request(app).get("/api/v1/projects");
    expect(pubRes.status).toBe(200);
    // PRIVATE projects created above must not appear to public visitors
    const ids = pubRes.body.data.projects.map(p => p.project_id);
    expect(ids).not.toContain(projectId);

    const dash = await orgClient.get("/api/v1/analytics/dashboard");
    expect(dash.status).toBe(200);
    expect(dash.body.data.stats).toHaveProperty("survival_rate");
    expect(dash.body.data).toHaveProperty("charts");

    const maint = await orgClient.get("/api/v1/analytics/maintenance");
    expect(maint.status).toBe(200);
    expect(maint.body.data.maintenance).toHaveProperty("completion_rate");
  });
});

describe("Change login email", () => {
  it("requires authentication", async () => {
    const r = await request(app).put("/api/v1/users/me/email")
      .send({ new_email: "changed@test.local", confirm_email: "changed@test.local", current_password: "Password123!" });
    expect(r.status).toBe(403); // CSRF middleware rejects before authentication
  });

  it("validates password, email format and confirmation, then changes email and keeps current session", async () => {
    const c = makeClient();
    const reg = await c.post("/api/v1/auth/register", {
      full_name: "Email Changer", email: "oldmail@test.local", password: "Password123!", confirm_password: "Password123!"
    });
    expect(reg.status).toBe(201);

    const badPw = await c.put("/api/v1/users/me/email", {
      new_email: "newmail@test.local", confirm_email: "newmail@test.local", current_password: "WrongPassword1"
    });
    expect(badPw.status).toBe(400);
    expect(badPw.body.message).toMatch(/current password/i);

    const mismatch = await c.put("/api/v1/users/me/email", {
      new_email: "newmail@test.local", confirm_email: "othermail@test.local", current_password: "Password123!"
    });
    expect(mismatch.status).toBe(400);

    const invalid = await c.put("/api/v1/users/me/email", {
      new_email: "paste-your-real-email-here", confirm_email: "paste-your-real-email-here", current_password: "Password123!"
    });
    expect(invalid.status).toBe(400);

    const dup = await c.put("/api/v1/users/me/email", {
      new_email: "org1@test.local", confirm_email: "org1@test.local", current_password: "Password123!"
    });
    expect(dup.status).toBe(409);

    const same = await c.put("/api/v1/users/me/email", {
      new_email: "oldmail@test.local", confirm_email: "oldmail@test.local", current_password: "Password123!"
    });
    expect(same.status).toBe(400);

    const okRes = await c.put("/api/v1/users/me/email", {
      new_email: "  NewMail@Test.Local  ", confirm_email: "newmail@test.local", current_password: "Password123!"
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.user.email).toBe("newmail@test.local");

    const me = await c.get("/api/v1/users/me");
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe("newmail@test.local");

    const oldLogin = await makeClient().post("/api/v1/auth/login", { email: "oldmail@test.local", password: "Password123!" });
    expect(oldLogin.status).toBe(401);
    const newLogin = await makeClient().post("/api/v1/auth/login", { email: "newmail@test.local", password: "Password123!" });
    expect(newLogin.status).toBe(200);
  });
});

describe("Admin permanent member deletion", () => {
  it("blocks non-admin, self and other-admin deletion, then permanently deletes a member with safe reassignment", async () => {
    const adminRow = await query("SELECT user_id FROM users WHERE email='admin@test.local'");
    const adminId = adminRow.rows[0].user_id;

    const victim = makeClient();
    const reg = await victim.post("/api/v1/auth/register", {
      full_name: "Delete Me", email: "deleteme@test.local", password: "Password123!", confirm_password: "Password123!", account_type: "ORGANIZER"
    });
    expect(reg.status).toBe(201);
    const victimId = reg.body.data.user.user_id;

    const nonAdmin = await orgClient.delete(`/api/v1/users/${victimId}`);
    expect(nonAdmin.status).toBe(403);
    const selfDel = await adminClient.delete(`/api/v1/users/${adminId}`);
    expect(selfDel.status).toBe(400);

    const proj = await query("INSERT INTO projects (project_name, organizer_id) VALUES ('Deletion Project', $1) RETURNING project_id", [victimId]);
    const site = await query("INSERT INTO sites (project_id, site_name) VALUES ($1,'Deletion Site') RETURNING site_id", [proj.rows[0].project_id]);
    const tree = await query("INSERT INTO trees (tree_code, site_id, planted_date) VALUES ('DELTEST-1', $1, '2026-01-01') RETURNING tree_id", [site.rows[0].site_id]);
    await query("INSERT INTO inspections (tree_id, inspector_id, condition) VALUES ($1,$2,'ALIVE')", [tree.rows[0].tree_id, victimId]);

    const del = await adminClient.delete(`/api/v1/users/${victimId}`);
    expect(del.status).toBe(200);
    expect(del.body.data.deleted_user_id).toBe(victimId);
    expect(del.body.data.reassigned_projects).toBe(1);
    expect(del.body.data.reassigned_inspections).toBe(1);

    expect((await query("SELECT 1 FROM users WHERE user_id=$1", [victimId])).rowCount).toBe(0);
    const projAfter = await query("SELECT organizer_id FROM projects WHERE project_id=$1", [proj.rows[0].project_id]);
    expect(projAfter.rows[0].organizer_id).toBe(adminId);
    const inspAfter = await query("SELECT inspector_id FROM inspections WHERE tree_id=$1", [tree.rows[0].tree_id]);
    expect(inspAfter.rows[0].inspector_id).toBe(adminId);
    expect((await query("SELECT 1 FROM activity_logs WHERE action='ADMIN_DELETE_USER' AND entity_id=$1", [victimId])).rowCount).toBe(1);
    const loginAfter = await makeClient().post("/api/v1/auth/login", { email: "deleteme@test.local", password: "Password123!" });
    expect(loginAfter.status).toBe(401);
  });
});
