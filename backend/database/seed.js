import "dotenv/config";
import bcrypt from "bcrypt";
import { withTransaction, pool } from "../src/config/db.js";

// NOTE: All records created here are SAMPLE / DEMONSTRATION data.
// Every project name, site name and remark is explicitly labelled "Sample".
export async function seedDatabase() {
  let already = false;
  let codeCounter = 0;
  await withTransaction(async (client) => {
    const existing = await client.query("SELECT 1 FROM users WHERE email=$1", ["admin@treeproof.local"]);
    if (existing.rowCount > 0) { already = true; return; }

    const hash = await bcrypt.hash("Password123!", 12);
    const mk = async (name, email, phone, role) => (await client.query(
      `INSERT INTO users (full_name,email,phone,password_hash,role) VALUES ($1,$2,$3,$4,$5) RETURNING user_id`,
      [name, email, phone, hash, role]
    )).rows[0].user_id;

    const adminId = await mk("Sample Admin", "admin@treeproof.local", "9000000000", "ADMIN");
    const orgId = await mk("Sample Organizer", "organizer@treeproof.local", "9000000001", "ORGANIZER");
    const org2Id = await mk("Sample Organizer Two", "organizer2@treeproof.local", "9000000004", "ORGANIZER");
    const caretakerId = await mk("Sample Caretaker", "caretaker@treeproof.local", "9000000002", "CARETAKER");
    const inspectorId = await mk("Sample Inspector", "inspector@treeproof.local", "9000000003", "INSPECTOR");

    const mkProject = async (name, desc, organizer, start, target, location, visibility, status) => {
      const pid = (await client.query(
        `INSERT INTO projects (project_name,description,organizer_id,start_date,target_tree_count,location,visibility,status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING project_id`,
        [name, desc, organizer, start, target, location, visibility, status]
      )).rows[0].project_id;
      await client.query(
        `INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,'ORGANIZER'),($1,$3,'CARETAKER'),($1,$4,'INSPECTOR') ON CONFLICT DO NOTHING`,
        [pid, organizer, caretakerId, inspectorId]
      );
      return pid;
    };

    const p1 = await mkProject(
      "Sample Urban Greening Drive",
      "Sample data: demonstration urban tree plantation project in Pune.",
      orgId, "2026-01-15", 50, "Pune, Maharashtra", "PUBLIC", "ACTIVE"
    );
    const p2 = await mkProject(
      "Sample Campus Biodiversity Park",
      "Sample data: native species plantation across a college campus.",
      orgId, "2026-03-01", 40, "Bengaluru, Karnataka", "PUBLIC", "ACTIVE"
    );
    const p3 = await mkProject(
      "Sample Coastal Shelterbelt Pilot",
      "Sample data: coastal windbreak planting pilot (private project).",
      org2Id, "2026-06-10", 60, "Kochi, Kerala", "PRIVATE", "PLANNED"
    );
    // Add primary organizer as member of p3 so sample organizer can see it too
    await client.query(`INSERT INTO project_members (project_id,user_id,role) VALUES ($1,$2,'MEMBER') ON CONFLICT DO NOTHING`, [p3, orgId]);

    const mkSite = async (pid, name, address, lat, lng) => (await client.query(
      `INSERT INTO sites (project_id,site_name,address,latitude,longitude) VALUES ($1,$2,$3,$4,$5) RETURNING site_id`,
      [pid, name, address, lat, lng]
    )).rows[0].site_id;

    const s1 = await mkSite(p1, "Sample Riverside Park Plot A", "Sample address: Riverside promenade north", 18.5204, 73.8567);
    const s2 = await mkSite(p1, "Sample Hill Slope Plot B", "Sample address: Hill slope sector 2", 18.5310, 73.8440);
    const s3 = await mkSite(p2, "Sample Main Campus Lawn", "Sample address: Campus quadrangle", 12.9716, 77.5946);
    const s4 = await mkSite(p3, "Sample Backwater Bund", "Sample address: Coastal bund west", 9.9312, 76.2673);

    const speciesList = [
      ["Azadirachta indica", "Neem"],
      ["Ficus religiosa", "Peepal"],
      ["Mangifera indica", "Mango"],
      ["Tectona grandis", "Teak"],
      ["Moringa oleifera", "Drumstick"],
      ["Pongamia pinnata", "Pongam"]
    ];

    const nextCode = async () => {
      const n = (await client.query("SELECT nextval('tree_code_seq') AS n")).rows[0].n;
      codeCounter = Number(n);
      return `TP-${new Date().getFullYear()}-${String(n).padStart(6, "0")}`;
    };

    const insertTree = async (siteId, i, plantedDate, status, replacementOf = null, createdBy = orgId) => {
      const code = await nextCode();
      const sp = speciesList[i % speciesList.length];
      const lat = siteId === s1 ? 18.52 + (i % 7) * 0.0012 : siteId === s2 ? 18.53 + (i % 7) * 0.0012 : siteId === s3 ? 12.97 + (i % 7) * 0.0012 : 9.931 + (i % 7) * 0.0012;
      const lng = siteId === s1 ? 73.856 + (i % 7) * 0.0012 : siteId === s2 ? 73.844 + (i % 7) * 0.0012 : siteId === s3 ? 77.594 + (i % 7) * 0.0012 : 76.267 + (i % 7) * 0.0012;
      const t = (await client.query(
        `INSERT INTO trees (tree_code,site_id,species_name,common_name,planted_date,planted_by,caretaker_id,current_status,replacement_of,latitude,longitude,remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING tree_id`,
        [code, siteId, sp[0], sp[1], plantedDate, createdBy, caretakerId, status, replacementOf, Number(lat.toFixed(6)), Number(lng.toFixed(6)), "Sample data tree"]
      )).rows[0].tree_id;
      await client.query(
        `INSERT INTO activity_logs (user_id,entity_type,entity_id,action,description) VALUES ($1,'TREE',$2,'REGISTER',$3)`,
        [createdBy, t, `Sample registration of tree ${code}`]
      );
      return { id: t, code, status, siteId, species: sp[1], plantedDate };
    };

    // Project 1: 30 originals + 3 replacements
    const p1Trees = [];
    for (let i = 0; i < 30; i++) {
      const status = i < 22 ? "ALIVE" : i < 24 ? "NEEDS_ATTENTION" : i < 27 ? "DEAD" : i < 28 ? "MISSING" : "NEEDS_INSPECTION";
      const month = i < 12 ? "2026-01-20" : i < 22 ? "2026-02-14" : "2026-03-05";
      const t = await insertTree(s1, i, month, status);
      p1Trees.push(t);
    }
    // Historical approved inspections for growth trends & status alignment
    let seq = 0;
    for (const t of p1Trees) {
      seq++;
      if (t.status === "ALIVE" || t.status === "NEEDS_ATTENTION") {
        await client.query(
          `INSERT INTO inspections (tree_id,inspector_id,inspection_date,condition,height_cm,trunk_girth_cm,leaf_condition,soil_condition,watering_condition,remarks,review_status,reviewed_by,reviewed_at)
           VALUES ($1,$2,'2026-03-10T09:00:00Z',$3,$4,$5,'HEALTHY','MOIST','ADEQUATE','Sample baseline inspection','APPROVED',$2,'2026-03-10T10:00:00Z')`,
          [t.id, inspectorId, t.status, 40 + (seq % 15), 3 + (seq % 3)]
        );
        await client.query(
          `INSERT INTO inspections (tree_id,inspector_id,inspection_date,condition,height_cm,trunk_girth_cm,leaf_condition,soil_condition,watering_condition,remarks,review_status,reviewed_by,reviewed_at)
           VALUES ($1,$2,'2026-08-15T09:00:00Z',$3,$4,$5,'HEALTHY','MOIST','ADEQUATE','Sample follow-up inspection showing growth','APPROVED',$2,'2026-08-15T10:00:00Z')`,
          [t.id, inspectorId, t.status, 75 + (seq % 30), 6 + (seq % 4)]
        );
      }
    }

    // Replacements for dead originals in project 1
    const deadOnes = p1Trees.filter(t => t.status === "DEAD");
    for (let i = 0; i < 2 && i < deadOnes.length; i++) {
      await insertTree(s1, 40 + i, "2026-07-01", "ALIVE", deadOnes[i].id);
    }

    // Project 2: 18 originals + 1 replacement
    const p2Trees = [];
    for (let i = 0; i < 18; i++) {
      const status = i < 14 ? "ALIVE" : i < 15 ? "DEAD" : i < 17 ? "NEEDS_INSPECTION" : "UNDER_REVIEW";
      const month = i < 9 ? "2026-03-05" : "2026-06-12";
      const t = await insertTree(s3, i + 10, month, status, null, orgId);
      p2Trees.push(t);
      if (status === "ALIVE") {
        await client.query(
          `INSERT INTO inspections (tree_id,inspector_id,inspection_date,condition,height_cm,trunk_girth_cm,remarks,review_status,reviewed_by,reviewed_at)
           VALUES ($1,$2,'2026-09-05T09:00:00Z','ALIVE',$3,$4,'Sample campus inspection','APPROVED',$2,'2026-09-05T10:00:00Z')`,
          [t.id, inspectorId, 50 + i * 2, 4 + (i % 3)]
        );
      }
    }
    await insertTree(s3, 90, "2026-10-02", "ALIVE", p2Trees.find(t => t.status === "DEAD").id);

    // Project 3: 12 originals (planned pilot)
    for (let i = 0; i < 12; i++) {
      await insertTree(s4, i + 20, "2026-10-15", i < 6 ? "NEEDS_INSPECTION" : "ALIVE", null, org2Id);
    }

    // Care tasks: pending, in progress, overdue, completed, cancelled
    const mkTask = (treeId, pid, type, desc, dueExpr, status, extra = "") => client.query(
      `INSERT INTO care_tasks (tree_id,project_id,assigned_to,created_by,task_type,description,due_date,task_status ${extra ? ",completed_at" : ""})
       VALUES ($1,$2,$3,$4,$5,$6,${dueExpr},$7 ${extra ? ",NOW() - INTERVAL '1 day'" : ""})`,
      [treeId, pid, caretakerId, orgId, type, desc, status]
    );
    await mkTask(p1Trees[0].id, p1, "WATERING", "Sample: Water 5L per sapling early morning", "CURRENT_DATE + INTERVAL '2 days'", "PENDING");
    await mkTask(p1Trees[1].id, p1, "WEEDING", "Sample: Clear weeds around tree basin", "CURRENT_DATE + INTERVAL '4 days'", "IN_PROGRESS");
    await mkTask(p1Trees[2].id, p1, "MULCHING", "Sample: Apply organic mulch layer", "CURRENT_DATE + INTERVAL '7 days'", "PENDING");
    await mkTask(p1Trees[3].id, p1, "WATERING", "Sample: Overdue watering round", "CURRENT_DATE - INTERVAL '3 days'", "OVERDUE");
    await mkTask(p1Trees[4].id, p1, "TREE_PROTECTION", "Sample: Repair tree guard", "CURRENT_DATE - INTERVAL '6 days'", "PENDING");
    await mkTask(p1Trees[5].id, p1, "SOIL_MAINTENANCE", "Sample: Loosen compacted soil", "CURRENT_DATE - INTERVAL '2 days'", "COMPLETED", "yes");
    await mkTask(p1Trees[6].id, p1, "TREE_INSPECTION", "Sample: Verify stakes after storm", "CURRENT_DATE + INTERVAL '10 days'", "CANCELLED");
    await mkTask(p2Trees[0].id, p2, "WATERING", "Sample: Campus lawn watering", "CURRENT_DATE + INTERVAL '3 days'", "PENDING");

    await client.query(
      `INSERT INTO notifications (user_id,type,title,body,entity_type,entity_id) VALUES
       ($1,'WELCOME','Welcome to TreeProof (Sample)','Sample notification: demo seed data has been loaded.','USER',$1),
       ($1,'TASK_ASSIGNED','Sample watering task assigned','Sample notification: you have been assigned watering tasks.','USER',$1)`,
      [caretakerId]
    );
    await client.query(
      `INSERT INTO notifications (user_id,type,title,body) VALUES ($1,'WELCOME','Welcome to TreeProof','Sample notification: your demo workspace is ready.')`,
      [orgId]
    );
  });

  // Only close DB connections when invoked as a standalone CLI script — never when imported by server.js!
  if (process.argv[1] && process.argv[1].endsWith("seed.js")) {
    await pool.end();
  }

  if (already) { console.log("Seed already applied (admin@treeproof.local exists)."); return; }
  console.log("Sample data seed complete. All seeded projects/trees are explicitly labelled as sample data.");
  console.log("Sample accounts (password for all: Password123!)");
  console.log("  admin@treeproof.local (ADMIN)");
  console.log("  organizer@treeproof.local (ORGANIZER)");
  console.log("  organizer2@treeproof.local (ORGANIZER)");
  console.log("  caretaker@treeproof.local (CARETAKER)");
  console.log("  inspector@treeproof.local (INSPECTOR)");
}

if (process.argv[1] && process.argv[1].endsWith("seed.js")) {
  seedDatabase().catch(async (e) => {
    console.error("Seed failed:", e);
    try { await pool.end(); } catch {}
    process.exit(1);
  });
}
