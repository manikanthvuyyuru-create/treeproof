import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { query } from "../src/config/db.js";
import { runScheduledJobs, markOverdueTasks, notifyMaintenanceDue, sendInspectionReminders } from "../src/jobs/overdue.js";
import crypto from "crypto";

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
      return agent.delete(url).set("x-csrf-token", csrf);
    },
    async get(url) { return agent.get(url); }
  };
}

let org, otherOrg, caretaker, member, projA, siteA, tree1, taskId;
const PASS = "Password123!";

beforeAll(async () => {
  org = makeClient();
  await org.post("/api/v1/auth/register", { full_name: "Sync Organizer", email: "syncorg@test.local", password: PASS, confirm_password: PASS, account_type: "ORGANIZER" });

  otherOrg = makeClient();
  await otherOrg.post("/api/v1/auth/register", { full_name: "Other Organizer", email: "syncotherorg@test.local", password: PASS, confirm_password: PASS, account_type: "ORGANIZER" });

  caretaker = makeClient();
  await caretaker.post("/api/v1/auth/register", { full_name: "Sync Caretaker", email: "synccare@test.local", password: PASS, confirm_password: PASS, account_type: "CARETAKER" });

  member = makeClient();
  await member.post("/api/v1/auth/register", { full_name: "Sync Member", email: "syncmember@test.local", password: PASS, confirm_password: PASS, account_type: "INDIVIDUAL" });

  const p = await org.post("/api/v1/projects", { project_name: "Sync Private Grove", visibility: "PRIVATE" });
  expect(p.status).toBe(201);
  projA = p.body.data.project.project_id;

  const s = await org.post(`/api/v1/projects/${projA}/sites`, { site_name: "Sync Plot 1", latitude: 12.97, longitude: 77.59 });
  expect(s.status).toBe(201);
  siteA = s.body.data.site.site_id;

  const t = await org.post("/api/v1/trees", { site_id: siteA, species_name: "Neem", common_name: "Sync Neem", planted_date: "2026-08-01" });
  expect(t.status).toBe(201);
  tree1 = t.body.data.tree;
});

describe("Offline synchronization idempotency & conflict semantics", () => {
  it("deduplicates inspection submissions carrying the same idempotency_key (offline retry safety)", async () => {
    const key = "idem-insp-" + Date.now();
    const payload = { tree_id: tree1.tree_id, condition: "ALIVE", height_cm: 120, idempotency_key: key };
    const r1 = await org.post("/api/v1/inspections", payload);
    expect(r1.status).toBe(201);
    const r2 = await org.post("/api/v1/inspections", payload);
    expect(r2.status).toBe(200);
    expect(r2.body.data.deduplicated).toBe(true);
    expect(r2.body.data.inspection.inspection_id).toBe(r1.body.data.inspection.inspection_id);

    const count = await query("SELECT COUNT(*)::int AS c FROM inspections WHERE idempotency_key=$1", [key]);
    expect(count.rows[0].c).toBe(1);
  });

  it("deduplicates offline TASK_CREATE submissions with idempotency_key and does not duplicate notifications", async () => {
    const careId = (await caretaker.get("/api/v1/users/me")).body.data.user.user_id;
    const key = "idem-task-" + Date.now();
    const payload = { project_id: projA, tree_id: tree1.tree_id, task_type: "WATERING", assigned_to: careId, due_date: "2026-12-30", idempotency_key: key };
    const r1 = await org.post("/api/v1/tasks", payload);
    expect(r1.status).toBe(201);
    taskId = r1.body.data.task.task_id;

    const r2 = await org.post("/api/v1/tasks", payload);
    expect(r2.status).toBe(200);
    expect(r2.body.data.deduplicated).toBe(true);
    expect(r2.body.data.task.task_id).toBe(taskId);

    const c = await query("SELECT COUNT(*)::int AS c FROM care_tasks WHERE idempotency_key=$1", [key]);
    expect(c.rows[0].c).toBe(1);
    const notifs = await query("SELECT COUNT(*)::int AS c FROM notifications WHERE entity_id=$1 AND type='TASK_ASSIGNED'", [taskId]);
    expect(notifs.rows[0].c).toBe(1);
  });

  it("exposes validation errors as 4xx with structured errors (sync conflict classification relies on 4xx vs 5xx)", async () => {
    const r = await caretaker.post("/api/v1/inspections", { tree_id: tree1.tree_id, condition: "NOT_A_CONDITION", height_cm: -5 });
    expect(r.status).toBe(400);
    expect(r.body.success).toBe(false);
    expect(Array.isArray(r.body.errors)).toBe(true);
  });
});

describe("Task RBAC, validation & lifecycle integrity", () => {
  it("lets assignee start and complete tasks via PUT (offline TASK_UPDATE), maintains completed_at, and blocks assignee cancel/reassign", async () => {
    const start = await caretaker.put(`/api/v1/tasks/${taskId}`, { task_status: "IN_PROGRESS" });
    expect(start.status).toBe(200);
    expect(start.body.data.task.task_status).toBe("IN_PROGRESS");

    // Assignee trying to cancel via PUT is forbidden
    const cancelPut = await caretaker.put(`/api/v1/tasks/${taskId}`, { task_status: "CANCELLED" });
    expect(cancelPut.status).toBe(403);

    // Assignee cannot reassign task to someone else via PUT
    const careId = (await caretaker.get("/api/v1/users/me")).body.data.user.user_id;
    const reassign = await caretaker.put(`/api/v1/tasks/${taskId}`, { assigned_to: careId });
    expect(reassign.status).toBe(400); // no permitted fields left for non-manager

    // Invalid enum values return 400 instead of a 500 database enum error
    const badStatus = await caretaker.put(`/api/v1/tasks/${taskId}`, { task_status: "BOGUS" });
    expect(badStatus.status).toBe(400);
    const badType = await org.put(`/api/v1/tasks/${taskId}`, { task_type: "BOGUS" });
    expect(badType.status).toBe(400);

    // Complete via PUT (offline TASK_UPDATE path) sets completed_at
    const done = await caretaker.put(`/api/v1/tasks/${taskId}`, { task_status: "COMPLETED" });
    expect(done.status).toBe(200);
    expect(done.body.data.task.task_status).toBe("COMPLETED");
    expect(done.body.data.task.completed_at).toBeTruthy();
  });

  it("enforces manager-only cancel and completion idempotency (no duplicate notes)", async () => {
    const p2 = await org.post("/api/v1/tasks", { tree_id: tree1.tree_id, task_type: "WEEDING", description: "Base desc" });
    const tid = p2.body.data.task.task_id;

    const cancelByCaretaker = await caretaker.post(`/api/v1/tasks/${tid}/cancel`);
    expect(cancelByCaretaker.status).toBe(403);

    const c1 = await org.post(`/api/v1/tasks/${tid}/complete`, { notes: "Weeded north side" });
    expect(c1.status).toBe(200);
    const c2 = await org.post(`/api/v1/tasks/${tid}/complete`, { notes: "Weeded north side" });
    expect(c2.status).toBe(200);
    expect(c2.body.data.task.description).toBe(c1.body.data.task.description);
    expect(c2.body.message).toMatch(/already/i);

    const p3 = await org.post("/api/v1/tasks", { tree_id: tree1.tree_id, task_type: "MULCHING" });
    const tid3 = p3.body.data.task.task_id;
    const canc = await org.post(`/api/v1/tasks/${tid3}/cancel`);
    expect(canc.status).toBe(200);
    const compCancelled = await org.put(`/api/v1/tasks/${tid3}`, { task_status: "COMPLETED" });
    expect(compCancelled.status).toBe(400);
  });

  it("sends TASK_ASSIGNED notification when a manager reassigns a task", async () => {
    const memberUser = (await member.get("/api/v1/users/me")).body.data.user;
    const r = await org.put(`/api/v1/tasks/${taskId}`, { task_status: "PENDING", assigned_to: memberUser.user_id });
    expect(r.status).toBe(200);
    const n = await query("SELECT * FROM notifications WHERE user_id=$1 AND entity_id=$2 AND type='TASK_ASSIGNED'", [memberUser.user_id, taskId]);
    expect(n.rowCount).toBe(1);
    // Restore caretaker assignment for later tests
    const careUser = (await caretaker.get("/api/v1/users/me")).body.data.user;
    await org.put(`/api/v1/tasks/${taskId}`, { assigned_to: careUser.user_id });
  });
});

describe("Inspection review workflow & Part 9 notifications", () => {
  let submittedId;

  it("non-organizer submission stays SUBMITTED, marks tree UNDER_REVIEW (unconfirmed), and notifies organizer", async () => {
    // Assign tree to caretaker so caretaker is authorized to inspect it
    await org.put(`/api/v1/trees/${tree1.tree_id}`, { caretaker_id: (await caretaker.get("/api/v1/users/me")).body.data.user.user_id });

    const r = await caretaker.post("/api/v1/inspections", { tree_id: tree1.tree_id, condition: "ALIVE", height_cm: 140, remarks: "Looks healthy" });
    expect(r.status).toBe(201);
    expect(r.body.data.inspection.review_status).toBe("SUBMITTED");
    submittedId = r.body.data.inspection.inspection_id;

    const t = await org.get(`/api/v1/trees/${tree1.tree_id}`);
    expect(t.body.data.tree.current_status).toBe("UNDER_REVIEW");
    expect(t.body.data.access_role).toBe("ORGANIZER");
    expect(t.body.data.tree.organizer_id).toBeTruthy();

    const stats = (await org.get(`/api/v1/analytics/survival?project_id=${projA}`)).body.data.stats;
    // tree1 is UNDER_REVIEW so it is counted in unconfirmed, not living_original
    expect(stats.unknown_unconfirmed).toBeGreaterThanOrEqual(1);
    expect(stats.living_original + stats.dead_original + stats.missing_original + stats.unknown_unconfirmed).toBe(stats.original_planted);

    const notifs = await org.get("/api/v1/notifications");
    expect(notifs.body.data.notifications.some(n => n.type === "INSPECTION_SUBMITTED" && n.entity_id === submittedId)).toBe(true);
  });

  it("unrelated global ORGANIZER cannot review another project’s inspection", async () => {
    const r = await otherOrg.post(`/api/v1/inspections/${submittedId}/review`, { decision: "APPROVED" });
    expect(r.status).toBe(403);
  });

  it("project organizer review APPROVED applies condition and sends INSPECTION_REVIEWED notification", async () => {
    const r = await org.post(`/api/v1/inspections/${submittedId}/review`, { decision: "APPROVED" });
    expect(r.status).toBe(200);

    const t = await org.get(`/api/v1/trees/${tree1.tree_id}`);
    expect(t.body.data.tree.current_status).toBe("ALIVE");
    expect(Number(t.body.data.latest_inspection.height_cm)).toBe(140);

    const careNotifs = await caretaker.get("/api/v1/notifications");
    expect(careNotifs.body.data.notifications.some(n => n.type === "INSPECTION_REVIEWED" && n.entity_id === submittedId)).toBe(true);

    // Approved inspection cannot be resubmitted or edited by submitter
    const resub = await caretaker.post(`/api/v1/inspections/${submittedId}/submit`);
    expect(resub.status).toBe(400);
    const editApproved = await caretaker.put(`/api/v1/inspections/${submittedId}`, { height_cm: 999 });
    expect(editApproved.status).toBe(403);

    // Notification read-all marks everything read for current user
    const markAll = await caretaker.post("/api/v1/notifications/read-all");
    expect(markAll.status).toBe(200);
    const after = await caretaker.get("/api/v1/notifications");
    expect(after.body.data.unread_count).toBe(0);
  });

  it("validates inspection PUT input cleanly (400 on invalid enum or negative measurement) and blocks editing approved inspections", async () => {
    const freshTree = (await org.post("/api/v1/trees", { site_id: siteA, species_name: "Neem", planted_date: "2026-11-01" })).body.data.tree;
    const careId = (await caretaker.get("/api/v1/users/me")).body.data.user.user_id;
    await org.put(`/api/v1/trees/${freshTree.tree_id}`, { caretaker_id: careId });
    const fresh = await caretaker.post("/api/v1/inspections", { tree_id: freshTree.tree_id, condition: "ALIVE", height_cm: 60 });
    expect(fresh.status).toBe(201);
    const fid = fresh.body.data.inspection.inspection_id;

    const r1 = await caretaker.put(`/api/v1/inspections/${fid}`, { condition: "INVALID" });
    expect(r1.status).toBe(400);
    const r2 = await caretaker.put(`/api/v1/inspections/${fid}`, { height_cm: -10 });
    expect(r2.status).toBe(400);
    const okEdit = await caretaker.put(`/api/v1/inspections/${fid}`, { height_cm: 65, remarks: "Corrected before review" });
    expect(okEdit.status).toBe(200);

    // Previously approved inspection cannot be edited by submitter
    const approvedEdit = await caretaker.put(`/api/v1/inspections/${submittedId}`, { height_cm: 999 });
    expect(approvedEdit.status).toBe(403);
  });

  it("notifications preferences gate and profile image clearing work", async () => {
    const p = await caretaker.put("/api/v1/users/me/preferences", { theme: "dark", language: "hi", offline_cache_enabled: false, custom_flag: 1 });
    expect(p.status).toBe(200);
    expect(p.body.data.preferences.language).toBe("hi");
    expect(p.body.data.preferences.offline_cache_enabled).toBe(false);

    const withImg = await caretaker.put("/api/v1/users/me", { profile_image: "https://example.com/avatar.png" });
    expect(withImg.body.data.user.profile_image).toBe("https://example.com/avatar.png");
    const cleared = await caretaker.put("/api/v1/users/me", { profile_image: "" });
    expect(cleared.body.data.user.profile_image).toBeNull();
  });
});

describe("Caretaker access on private projects, public-record privacy & input hardening", () => {
  it("lets assigned caretaker view their tree/inspections and upload-authz pass on private projects, without granting edit rights or sibling-tree access", async () => {
    const careId = (await caretaker.get("/api/v1/users/me")).body.data.user.user_id;
    // tree1 already has caretaker assigned from earlier test; verify directly
    await query("UPDATE trees SET caretaker_id=$1 WHERE tree_id=$2", [careId, tree1.tree_id]);

    const tView = await caretaker.get(`/api/v1/trees/${tree1.tree_id}`);
    expect(tView.status).toBe(200);
    expect(tView.body.data.access_role).toBe("CARETAKER");

    // Caretaker can inspect own inspection detail
    const inspList = await caretaker.get(`/api/v1/inspections?tree_id=${tree1.tree_id}`);
    expect(inspList.status).toBe(200);
    const firstId = inspList.body.data.inspections[0].inspection_id;
    const det = await caretaker.get(`/api/v1/inspections/${firstId}`);
    expect(det.status).toBe(200);

    // Caretaker cannot edit tree attributes or create replacement trees
    const edit = await caretaker.put(`/api/v1/trees/${tree1.tree_id}`, { species_name: "Hacked" });
    expect(edit.status).toBe(403);
    const rep = await caretaker.post(`/api/v1/trees/${tree1.tree_id}/replacements`, { planted_date: "2026-12-01" });
    expect(rep.status).toBe(403);

    // Sibling private tree in same private project NOT assigned to caretaker stays hidden
    const sibling = await org.post("/api/v1/trees", { site_id: siteA, species_name: "Neem", planted_date: "2026-10-01" });
    const sibId = sibling.body.data.tree.tree_id;
    const sibView = await caretaker.get(`/api/v1/trees/${sibId}`);
    expect(sibView.status).toBe(403);

    // Upload authorization passes RBAC for assigned caretaker (reaches Cloudinary check -> 503 when unconfigured)
    const pngBuf = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
    const up = await caretaker.agent.post("/api/v1/uploads/images").set("x-csrf-token", await caretaker.csrfToken()).field("tree_id", tree1.tree_id).attach("image", pngBuf, "leaf.png");
    expect(up.status).toBe(503);
  });

  it("hides unapproved inspections on public projects from public/non-member viewers across list, detail, tree timeline and report exports", async () => {
    const pubP = (await org.post("/api/v1/projects", { project_name: "Public Transparency Grove", visibility: "PUBLIC" })).body.data.project.project_id;
    const pubS = (await org.post(`/api/v1/projects/${pubP}/sites`, { site_name: "Public Plot", latitude: 12.9, longitude: 77.6 })).body.data.site.site_id;
    const pubT = (await org.post("/api/v1/trees", { site_id: pubS, species_name: "Banyan", planted_date: "2026-07-01", current_status: "ALIVE" })).body.data.tree;
    const careId = (await caretaker.get("/api/v1/users/me")).body.data.user.user_id;
    await org.put(`/api/v1/trees/${pubT.tree_id}`, { caretaker_id: careId });

    const sub = await caretaker.post("/api/v1/inspections", { tree_id: pubT.tree_id, condition: "NEEDS_ATTENTION", height_cm: 75, remarks: "Unreviewed observation" });
    expect(sub.status).toBe(201);
    expect(sub.body.data.inspection.review_status).toBe("SUBMITTED");
    const subId = sub.body.data.inspection.inspection_id;

    const anon = makeClient();
    const pubList = await anon.get(`/api/v1/inspections?tree_id=${pubT.tree_id}`);
    expect(pubList.status).toBe(200);
    expect(pubList.body.data.inspections.some(i => i.inspection_id === subId)).toBe(false);

    const pubDetail = await anon.get(`/api/v1/inspections/${subId}`);
    expect(pubDetail.status).toBe(403);

    const pubTreeInsp = await anon.get(`/api/v1/trees/${pubT.tree_id}/inspections`);
    expect(pubTreeInsp.body.data.inspections.every(i => i.review_status === "APPROVED")).toBe(true);

    const pubRep = await anon.get(`/api/v1/reports/inspections?project_id=${pubP}&format=json`);
    expect(pubRep.body.data.rows.every(r => r.review_status === "APPROVED")).toBe(true);

    // Non-member authenticated user also cannot read unapproved inspection or member emails on public project
    const nonMember = await otherOrg.get(`/api/v1/inspections/${subId}`);
    expect(nonMember.status).toBe(403);
    const membersList = await otherOrg.get(`/api/v1/projects/${pubP}/members`);
    expect(membersList.status).toBe(403);
  });

  it("validates member roles, project/tree task consistency, and returns 400 (not 500) for malformed UUIDs", async () => {
    const badRole = await org.post(`/api/v1/projects/${projA}/members`, { email: "syncmember@test.local", role: "SUPERADMIN" });
    expect(badRole.status).toBe(400);

    const memberUser = (await member.get("/api/v1/users/me")).body.data.user;
    const okAdd = await org.post(`/api/v1/projects/${projA}/members`, { user_id: memberUser.user_id, role: "MEMBER" });
    expect(okAdd.status).toBe(201);
    const inv = await member.get("/api/v1/notifications");
    expect(inv.body.data.notifications.some(n => n.type === "PROJECT_INVITATION" && n.entity_id === projA)).toBe(true);

    const badTask = await org.post("/api/v1/tasks", { tree_id: tree1.tree_id, project_id: crypto.randomUUID(), task_type: "WATERING" });
    expect(badTask.status).toBe(400);

    const badUuid = await org.get("/api/v1/trees/not-a-uuid");
    expect(badUuid.status).toBe(400);
    const badInspUuid = await org.get("/api/v1/inspections/not-a-uuid");
    expect(badInspUuid.status).toBe(400);
    const badProjUuid = await org.get("/api/v1/projects/not-a-uuid");
    expect(badProjUuid.status).toBe(400);
  });
});

describe("Scheduled jobs (overdue, maintenance due, inspection reminders)", () => {
  it("marks past-due tasks OVERDUE with deduplicated TASK_OVERDUE notifications and sends MAINTENANCE_DUE for due-soon tasks", async () => {
    const careId = (await caretaker.get("/api/v1/users/me")).body.data.user.user_id;
    const past = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    const tPast = await org.post("/api/v1/tasks", { tree_id: tree1.tree_id, task_type: "TREE_PROTECTION", assigned_to: careId, due_date: past });
    const tSoon = await org.post("/api/v1/tasks", { tree_id: tree1.tree_id, task_type: "SOIL_MAINTENANCE", assigned_to: careId, due_date: soon });
    expect(tPast.status).toBe(201);
    expect(tSoon.status).toBe(201);

    const summary = await runScheduledJobs();
    expect(summary.overdueMarked).toBeGreaterThanOrEqual(1);

    const tAfter = await org.get(`/api/v1/tasks/${tPast.body.data.task.task_id}`);
    expect(tAfter.body.data.task.task_status).toBe("OVERDUE");

    // Run again same day: TASK_OVERDUE and MAINTENANCE_DUE counts must not grow
    const countFor = async (type, id) => (await query("SELECT COUNT(*)::int AS c FROM notifications WHERE type=$1 AND entity_id=$2", [type, id])).rows[0].c;
    const odBefore = await countFor("TASK_OVERDUE", tPast.body.data.task.task_id);
    const mdBefore = await countFor("MAINTENANCE_DUE", tSoon.body.data.task.task_id);
    expect(odBefore).toBeGreaterThanOrEqual(1);
    expect(mdBefore).toBeGreaterThanOrEqual(1);

    await markOverdueTasks();
    await notifyMaintenanceDue();
    expect(await countFor("TASK_OVERDUE", tPast.body.data.task.task_id)).toBe(odBefore);
    expect(await countFor("MAINTENANCE_DUE", tSoon.body.data.task.task_id)).toBe(mdBefore);
  });

  it("sends deduplicated INSPECTION_REMINDER for old uninspected trees and suppresses once inspected", async () => {
    const oldDate = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    const tOld = await org.post("/api/v1/trees", { site_id: siteA, species_name: "Pongamia", planted_date: oldDate });
    expect(tOld.status).toBe(201);

    // Reset any reminder emitted earlier by runScheduledJobs so this test is order-independent
    await query("DELETE FROM notifications WHERE type='INSPECTION_REMINDER' AND entity_id=$1", [projA]);
    const first = await sendInspectionReminders();
    expect(first).toBeGreaterThanOrEqual(1);

    const countReminders = async () => (await query("SELECT COUNT(*)::int AS c FROM notifications WHERE type='INSPECTION_REMINDER' AND entity_id=$1", [projA])).rows[0].c;
    const c1 = await countReminders();
    await sendInspectionReminders();
    expect(await countReminders()).toBe(c1); // deduplicated within 7 days

    // Approve an inspection for all stale trees via direct inspection creation by organizer (auto-approved)
    const staleTrees = await query(
      `SELECT t.tree_id FROM trees t WHERE t.site_id=$1 AND t.current_status IN ('ALIVE','NEEDS_ATTENTION','NEEDS_INSPECTION') AND t.planted_date <= (CURRENT_DATE - INTERVAL '7 days')::date`,
      [siteA]
    );
    for (const row of staleTrees.rows) {
      const r = await org.post("/api/v1/inspections", { tree_id: row.tree_id, condition: "ALIVE", height_cm: 100 });
      expect(r.status).toBe(201);
      expect(r.body.data.inspection.review_status).toBe("APPROVED");
    }
    await query("DELETE FROM notifications WHERE type='INSPECTION_REMINDER' AND entity_id=$1", [projA]);
    await sendInspectionReminders();
    expect(await countReminders()).toBe(0);
  });
});

describe("Scoped analytics, maintenance reports & session security", () => {
  it("scopes /analytics/maintenance and /reports/maintenance by project_id and membership", async () => {
    // A second private project belonging to otherOrg
    const pB = (await otherOrg.post("/api/v1/projects", { project_name: "Other Private Grove", visibility: "PRIVATE" })).body.data.project.project_id;
    const sB = (await otherOrg.post(`/api/v1/projects/${pB}/sites`, { site_name: "Other Site" })).body.data.site.site_id;
    await otherOrg.post("/api/v1/trees", { site_id: sB, species_name: "Teak", planted_date: "2026-09-01" });
    await otherOrg.post("/api/v1/tasks", { project_id: pB, task_type: "WATERING", description: "Other project task" });

    // A second project owned by org itself so org's unfiltered total spans more projects than projA alone
    const pC = (await org.post("/api/v1/projects", { project_name: "Sync Second Grove", visibility: "PRIVATE" })).body.data.project.project_id;
    await org.post("/api/v1/tasks", { project_id: pC, task_type: "WATERING", description: "Second grove task" });

    const mAll = (await org.get("/api/v1/analytics/maintenance")).body.data.maintenance;
    const mA = (await org.get(`/api/v1/analytics/maintenance?project_id=${projA}`)).body.data.maintenance;
    expect(mA.total_due).toBeGreaterThan(0);
    expect(mA.total_due).toBeLessThan(mAll.total_due);
    // Completion formula: completed / non-cancelled * 100
    expect(mA.completion_rate).toBe(Number(((mA.completed / mA.total_due) * 100).toFixed(2)));

    const repA = (await org.get(`/api/v1/reports/maintenance?project_id=${projA}&format=json`)).body.data;
    expect(repA.rows.length).toBeGreaterThan(0);
    expect(repA.rows.every(r => r.project_name === "Sync Private Grove")).toBe(true);

    // Add member to projA and verify member can now read maintenance analytics/report rows for projA, but not otherOrg's private project
    const memberUser = (await member.get("/api/v1/users/me")).body.data.user;
    await org.post(`/api/v1/projects/${projA}/members`, { user_id: memberUser.user_id, role: "MEMBER" });
    const mAsMember = await member.get(`/api/v1/analytics/maintenance?project_id=${projA}`);
    expect(mAsMember.status).toBe(200);
    expect(mAsMember.body.data.maintenance.total_due).toBe(mA.total_due);

    const mOtherPrivate = await member.get(`/api/v1/analytics/maintenance?project_id=${pB}`);
    // Non-member filtering must not leak otherOrg's private task counts into projA's numbers; direct project analytics also 403
    const projStatsOther = await member.get(`/api/v1/analytics/projects/${pB}`);
    expect(projStatsOther.status).toBe(403);
    expect(mOtherPrivate.status).toBe(200);
    expect(mOtherPrivate.body.data.maintenance.total_due).toBe(0);
  });

  it("revokes other sessions' refresh tokens on password change while keeping the current session", async () => {
    const pwUser = makeClient();
    await pwUser.post("/api/v1/auth/register", { full_name: "Session Tester", email: "sessiontest@test.local", password: PASS, confirm_password: PASS });

    const sessionB = makeClient();
    const loginB = await sessionB.post("/api/v1/auth/login", { email: "sessiontest@test.local", password: PASS });
    expect(loginB.status).toBe(200);

    // Change password on primary session (pwUser)
    const chg = await pwUser.put("/api/v1/users/me/password", { current_password: PASS, new_password: "NewPassw0rd9!", confirm_password: "NewPassw0rd9!" });
    expect(chg.status).toBe(200);

    // Session B's refresh token must be rejected
    const refB = await sessionB.post("/api/v1/auth/refresh", {});
    expect(refB.status).toBe(401);

    // Primary session's refresh token remains valid (rotates cleanly)
    const refA = await pwUser.post("/api/v1/auth/refresh", {});
    expect(refA.status).toBe(200);
    const relogin = await sessionB.post("/api/v1/auth/login", { email: "sessiontest@test.local", password: "NewPassw0rd9!" });
    expect(relogin.status).toBe(200);
  });
});
